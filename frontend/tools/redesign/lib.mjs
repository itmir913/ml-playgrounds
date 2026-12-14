// Shared helpers for the redesign (#52) static discriminators. Not app code, not part of `npm run ci`.
// Every tool compares the pinned base commit (base.txt) with the working tree of --repo.
//
// Common arguments:
//   --repo <dir>    repository to inspect (default: the one this folder lives in)
//   --ref <sha>     override the base; must be a commit SHA (a moving ref such as `main` exits 1)
//   --pin <commit>  read the allow lists from that commit; lines only in the working copy are PENDING FAIL
//   --self-test     run the planted cases in memory instead of the real check
//
// Allow lists (`<tool>-allow.txt`, next to this file): one failure message per line, then `  # reason`.
// One line allows one occurrence. A used line prints `allowed:`; a line without a reason fails.
// The last line of every run is `base= head= tools= dirty=`.

import { spawnSync } from 'node:child_process'
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join, dirname, resolve, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

export const TOOLS = dirname(fileURLToPath(import.meta.url))
const TOOLS_REL = 'frontend/tools/redesign'

export function parseArgs(argv = process.argv.slice(2)) {
  const o = { ref: null, repo: null, pin: null, selfTest: false, json: null, capture: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--self-test') o.selfTest = true
    else if (a === '--capture') o.capture = true
    else if (a === '--ref') o.ref = argv[++i]
    else if (a === '--repo') o.repo = argv[++i]
    else if (a === '--pin') o.pin = argv[++i]
    else if (a === '--json') o.json = argv[++i]
  }
  return o
}

export function gitIn(repo, ...a) {
  const r = spawnSync('git', a, { cwd: repo, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  if (r.status !== 0) throw new Error(`git ${a.join(' ')} failed: ${r.stderr}`)
  return r.stdout
}

const lines = (s) => s.split('\n').filter(Boolean)

/** Build the run context. Exits 1 on an unpinned ref. */
export function init(name) {
  const o = parseArgs()
  const repo = resolve(o.repo ?? join(TOOLS, '..', '..', '..'))
  const git = (...a) => gitIn(repo, ...a)
  const pinned = readFileSync(join(TOOLS, 'base.txt'), 'utf8').trim()
  const want = o.ref ?? pinned
  if (!/^[0-9a-f]{7,40}$/.test(want)) {
    console.log(`${name}: FAILED (unpinned ref '${want}': give a commit SHA, not a branch or tag)`)
    process.exit(1)
  }
  const base = git('rev-parse', '--verify', `${want}^{commit}`).trim()
  return { name, o, repo, git, base }
}

/** Changed paths (repo-relative) between base and the working tree, plus untracked files. */
export function changedPaths(ctx, ...pathspec) {
  const tracked = lines(ctx.git('diff', ctx.base, '--name-only', '--', ...pathspec))
  const untracked = lines(ctx.git('ls-files', '--others', '--exclude-standard', '--', ...pathspec))
  return [...new Set([...tracked, ...untracked])].sort()
}

/** A file reader for one side. side = null → working tree, otherwise a commit. Paths are repo-relative. */
export function reader(ctx, side) {
  if (side === null) {
    return (p) => (existsSync(join(ctx.repo, p)) ? readFileSync(join(ctx.repo, p), 'utf8') : null)
  }
  const known = new Set(lines(ctx.git('ls-tree', '-r', '--name-only', side, '--', 'frontend')))
  const cache = new Map()
  return (p) => {
    if (!known.has(p)) return null
    if (!cache.has(p)) cache.set(p, ctx.git('show', `${side}:${p}`))
    return cache.get(p)
  }
}

/** Repo-relative file list under a prefix, for one side. */
export function listFiles(ctx, side, prefix) {
  if (side === null) {
    return lines(
      ctx.git('ls-files', '--cached', '--others', '--exclude-standard', '--', prefix),
    ).filter((p) => existsSync(join(ctx.repo, p)))
  }
  return lines(ctx.git('ls-tree', '-r', '--name-only', side, '--', prefix))
}

/** Line-multiset diff: lines of a not matched in b (removed), and the reverse (added). Order is ignored. */
export function multisetDiff(a, b) {
  const count = new Map()
  for (const l of a) count.set(l, (count.get(l) ?? 0) + 1)
  const added = []
  for (const l of b) {
    const c = count.get(l) ?? 0
    if (c > 0) count.set(l, c - 1)
    else added.push(l)
  }
  const removed = []
  for (const [l, c] of count) for (let i = 0; i < c; i++) removed.push(l)
  return { removed, added }
}

/** Pure: allow-list text → { entries: [{ item, reason }], errors }. */
export function parseAllow(text) {
  const entries = []
  const errors = []
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r$/, '').trim()
    if (!line || line.startsWith('#')) continue
    const at = line.lastIndexOf('  # ')
    const reason = at < 0 ? '' : line.slice(at + 4).trim()
    if (!reason) errors.push(`allow line without a reason: ${line}`)
    else entries.push({ item: line.slice(0, at).trim(), reason })
  }
  return { entries, errors }
}

/** Load `<file>` from the tools folder, or from --pin; working-copy lines missing at the pin are pending. */
export function loadAllow(ctx, file) {
  const path = join(TOOLS, file)
  const work = existsSync(path) ? readFileSync(path, 'utf8') : ''
  if (!ctx.o.pin) return { ...parseAllow(work), pending: [] }
  let pinned = ''
  try {
    pinned = gitIn(ctx.repo, 'show', `${ctx.o.pin}:${TOOLS_REL}/${file}`)
  } catch {
    pinned = ''
  }
  const p = parseAllow(pinned)
  const w = parseAllow(work)
  const left = new Map()
  for (const e of p.entries) left.set(e.item, (left.get(e.item) ?? 0) + 1)
  const pending = []
  for (const e of w.entries) {
    const n = left.get(e.item) ?? 0
    if (n > 0) left.set(e.item, n - 1)
    else pending.push(`PENDING FAIL allow line not at pin ${ctx.o.pin}: ${e.item}`)
  }
  return { entries: p.entries, errors: p.errors, pending }
}

/** Pure: failures × allow entries → { failed, allowed, unused }. */
export function applyAllow(failures, entries) {
  const left = new Map()
  for (const e of entries) {
    const v = left.get(e.item) ?? { n: 0, reason: e.reason }
    v.n++
    left.set(e.item, v)
  }
  const failed = []
  const allowed = []
  for (const f of failures) {
    const v = left.get(f)
    if (v && v.n > 0) {
      v.n--
      allowed.push(`allowed: ${f}  (${v.reason})`)
    } else failed.push(f)
  }
  const unused = []
  for (const [item, v] of left) for (let i = 0; i < v.n; i++) unused.push(item)
  return { failed, allowed, unused }
}

function toolsHash() {
  const h = createHash('sha1')
  const walk = (d) => {
    for (const f of readdirSync(d).sort()) {
      if (f === '.base' || f === 'node_modules') continue
      const p = join(d, f)
      if (statSync(p).isDirectory()) walk(p)
      else h.update(relative(TOOLS, p).replace(/\\/g, '/') + '\0').update(readFileSync(p))
    }
  }
  walk(TOOLS)
  return h.digest('hex').slice(0, 12)
}

export function footer(ctx) {
  const head = ctx.git('rev-parse', 'HEAD').trim()
  const dirty = lines(ctx.git('status', '--porcelain')).length
  console.log(
    `base=${ctx.base.slice(0, 12)} head=${head.slice(0, 12)} tools=${toolsHash()} dirty=${dirty}`,
  )
}

/** Apply `<tool>-allow.txt`, print, set the exit code, print the footer last. */
export function finish(ctx, failures, notes = []) {
  const allow = loadAllow(ctx, `${ctx.name}-allow.txt`)
  const { failed, allowed, unused } = applyAllow(failures, allow.entries)
  const all = [...allow.errors, ...allow.pending, ...failed]
  for (const n of notes) console.log(`  ${n}`)
  for (const a of allowed) console.log(`  ${a}`)
  for (const u of unused) console.log(`  unused allow (stale, remove it): ${u}`)
  for (const f of all) console.log(`  FAIL ${f}`)
  console.log(
    all.length
      ? `${ctx.name}: FAILED (${all.length})`
      : `${ctx.name}: OK (${allowed.length} allowed)`,
  )
  if (all.length) process.exitCode = 1
  footer(ctx)
}

/**
 * Self-test runner. A planted case ('cries') must produce a failure; a control case ('silent')
 * must produce none — otherwise the tool cries at everything and proves nothing.
 */
export function selfTest(ctx, cases) {
  let bad = 0
  for (const [label, fn, expect = 'cries'] of cases) {
    const failures = fn()
    const cried = failures.length > 0
    const ok = cried === (expect === 'cries')
    if (!ok) bad++
    console.log(
      `  ${ok ? 'ok' : 'WRONG'} [expect ${expect}] ${label}${cried ? ` -> ${failures[0]}` : ''}`,
    )
  }
  console.log(
    `${ctx.name} --self-test: ${bad ? `FAILED (${bad} wrong)` : `OK (${cases.length} cases)`}`,
  )
  if (bad) process.exitCode = 1
  footer(ctx)
}

/** Shared self-test cases for the allow channel (every tool runs them through its own finish path). */
export function allowCases() {
  return [
    ['allow: line without a reason', () => parseAllow('some failure\n').errors],
    [
      'allow: one line allows one occurrence only',
      () => applyAllow(['x', 'x'], [{ item: 'x', reason: 'r' }]).failed,
    ],
    [
      'allow: control, allowed failure',
      () => applyAllow(['x'], [{ item: 'x', reason: 'r' }]).failed,
      'silent',
    ],
  ]
}
