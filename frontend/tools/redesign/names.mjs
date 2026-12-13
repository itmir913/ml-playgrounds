// Test-name audit (#52, decision 123). Compares the set of vitest test names (file + full name, from
// `vitest list --json`, collection only, no test body runs) with a baseline captured once at the pinned base.
// Fails when a base test name is gone, or when the baseline was captured at another base.
// New names are reported. Failures can be allowed in names-allow.txt.
//
// --capture (run once, heavy): `git archive <base> frontend docs CLAUDE.md` into tools/redesign/.base/,
// list the tests there (node_modules resolves upward to frontend/node_modules), write
// baseline/test-names.json, delete .base/. The working tree is never touched.
//
// Usage (from frontend/): node tools/redesign/names.mjs [--repo dir] [--ref sha] [--pin commit] [--capture] [--self-test]

import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, lstatSync } from 'node:fs'
import { join, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { init, TOOLS, finish, selfTest, allowCases } from './lib.mjs'

const BASELINE = join(TOOLS, 'baseline', 'test-names.json')

function list(root, vitestBin) {
  const out = join(tmpdir(), `redesign-names-${process.pid}.json`)
  const r = spawnSync(process.execPath, [vitestBin, 'list', `--json=${out}`, '--root', root], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  if (!existsSync(out))
    throw new Error(`vitest list failed (${r.status}): ${r.stderr.slice(-2000)}`)
  const rows = JSON.parse(readFileSync(out, 'utf8'))
  rmSync(out)
  return rows.map((x) => `${relative(root, x.file).replace(/\\/g, '/')} > ${x.name}`).sort()
}

/** Pure: base names vs work names (arrays, may repeat) → { failures, notes }. */
export function compareNames(base, work) {
  const left = new Map()
  for (const n of work) left.set(n, (left.get(n) ?? 0) + 1)
  const failures = []
  for (const n of base) {
    const c = left.get(n) ?? 0
    if (c > 0) left.set(n, c - 1)
    else failures.push(`test name missing: ${n}`)
  }
  const added = [...left].flatMap(([n, c]) => Array(c).fill(n))
  return {
    failures,
    notes: [
      `tests: base ${base.length}, now ${work.length}, new ${added.length}`,
      ...added.map((n) => `new test: ${n}`),
    ],
  }
}

function capture(ctx) {
  const dir = join(TOOLS, '.base')
  if (existsSync(dir)) throw new Error(`${dir} exists; remove it first`)
  mkdirSync(dir)
  try {
    const tar = join(dir, 'base.tar')
    ctx.git('archive', '--format=tar', '-o', tar, ctx.base, 'frontend', 'docs', 'CLAUDE.md')
    // Relative name and cwd: GNU tar reads `C:` in a path as a remote host.
    const r = spawnSync('tar', ['-xf', 'base.tar'], { cwd: dir, encoding: 'utf8' })
    if (r.status !== 0) throw new Error(`tar failed: ${r.stderr}`)
    rmSync(tar)
    const vitest = join(ctx.repo, 'frontend', 'node_modules', 'vitest', 'vitest.mjs')
    const names = list(join(dir, 'frontend'), vitest)
    mkdirSync(join(TOOLS, 'baseline'), { recursive: true })
    writeFileSync(
      BASELINE,
      JSON.stringify(
        { base: ctx.base, source: `git archive ${ctx.base}`, count: names.length, names },
        null,
        1,
      ) + '\n',
    )
    console.log(`captured ${names.length} test names at ${ctx.base}`)
  } finally {
    // .base holds only extracted files (no junctions), so a recursive delete stays inside it.
    if (lstatSync(dir).isDirectory()) rmSync(dir, { recursive: true, force: true })
  }
}

function main() {
  const ctx = init('names')
  if (ctx.o.selfTest) {
    selfTest(ctx, [
      ['a test renamed', () => compareNames(['a > x', 'a > y'], ['a > x', 'a > y2']).failures],
      [
        'one of two identical names gone',
        () => compareNames(['a > x', 'a > x'], ['a > x']).failures,
      ],
      ['a spec file dropped', () => compareNames(['a > x', 'b > y'], ['a > x']).failures],
      [
        'control: new test added',
        () => compareNames(['a > x'], ['a > x', 'a > z']).failures,
        'silent',
      ],
      ...allowCases(),
    ])
    return
  }
  if (ctx.o.capture) return capture(ctx)
  const failures = []
  if (!existsSync(BASELINE)) {
    finish(ctx, ['baseline missing: run names.mjs --capture once'])
    return
  }
  const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'))
  if (baseline.base !== ctx.base)
    failures.push(`baseline captured at ${baseline.base}, base is ${ctx.base}`)
  const front = join(ctx.repo, 'frontend')
  const now = list(front, join(front, 'node_modules', 'vitest', 'vitest.mjs'))
  const r = compareNames(baseline.names, now)
  finish(ctx, [...failures, ...r.failures], r.notes.slice(0, 40))
}

main()
