// Shared helpers for the redesign (#52) static discriminators. Not app code, not part of `npm run ci`.
// Every tool compares a base ref (default `main`) with the working tree.

import { spawnSync } from 'node:child_process'
import { readFileSync, existsSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const FRONTEND = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const REPO = resolve(FRONTEND, '..')

export function args(argv = process.argv.slice(2)) {
  const out = { ref: 'main', selfTest: false, json: null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--self-test') out.selfTest = true
    else if (a === '--ref') out.ref = argv[++i]
    else if (a === '--json') out.json = argv[++i]
  }
  return out
}

export function git(...a) {
  const r = spawnSync('git', a, { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.status !== 0) throw new Error(`git ${a.join(' ')} failed: ${r.stderr}`)
  return r.stdout
}

/** Changed paths (repo-relative) between ref and the working tree, plus untracked files. */
export function changedPaths(ref, ...pathspec) {
  const tracked = git('diff', ref, '--name-only', '--', ...pathspec)
    .split('\n')
    .filter(Boolean)
  const untracked = git('ls-files', '--others', '--exclude-standard', '--', ...pathspec)
    .split('\n')
    .filter(Boolean)
  return [...new Set([...tracked, ...untracked])].sort()
}

/** A file reader for one side. side = null → working tree, otherwise a git ref. Paths are repo-relative. */
export function reader(side) {
  if (side === null) {
    return (p) => (existsSync(join(REPO, p)) ? readFileSync(join(REPO, p), 'utf8') : null)
  }
  const known = new Set(
    git('ls-tree', '-r', '--name-only', side, '--', 'frontend').split('\n').filter(Boolean),
  )
  return (p) => (known.has(p) ? git('show', `${side}:${p}`) : null)
}

/** Repo-relative file list under a prefix, for one side. */
export function listFiles(side, prefix) {
  if (side === null) {
    const t = git('ls-files', '--cached', '--others', '--exclude-standard', '--', prefix)
      .split('\n')
      .filter(Boolean)
    return t.filter((p) => existsSync(join(REPO, p)))
  }
  return git('ls-tree', '-r', '--name-only', side, '--', prefix).split('\n').filter(Boolean)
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

export function finish(name, failures, notes = []) {
  for (const n of notes) console.log(`  ${n}`)
  if (failures.length) {
    for (const f of failures) console.log(`  FAIL ${f}`)
    console.log(`${name}: FAILED (${failures.length})`)
    process.exitCode = 1
  } else console.log(`${name}: OK`)
}

/**
 * Self-test runner. A planted case ('cries') must produce a failure; a control case ('silent')
 * must produce none — otherwise the tool cries at everything and proves nothing.
 */
export function selfTest(name, cases) {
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
  console.log(`${name} --self-test: ${bad ? `FAILED (${bad} wrong)` : 'OK'}`)
  if (bad) process.exitCode = 1
}
