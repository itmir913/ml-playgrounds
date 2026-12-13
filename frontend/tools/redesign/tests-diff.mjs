// Check-diff audit (#52, decision 123: the redesign never weakens a check).
// Scope: frontend/tests/ and frontend/tools/mutants.json against the pinned base. Comment lines are ignored.
// Fails on:
//   - a deleted test file (`+++ /dev/null`)
//   - a net decrease of `expect(` / `it(` / `test(` lines in a file
//   - an added exemption: .skip .skipIf .runIf .only .todo .fails, `return []`, bare `return`, `continue`
//   - an added weak assertion: toBe(true), toBeDefined(), toBeTruthy(), expect(<literal>)
//   - an added line inside a block whose opener names an allow/known/exempt/ignore/skip list
//   - a removed line inside an `.each(` table or a cases/rows/table block (base side)
//   - a mutant (identity: file + find) present on the base and gone now
// A rewritten assertion counts as one removed + one added; whether it is stronger is for a human to read.
// Failures can be allowed in tests-diff-allow.txt.
//
// Usage (from frontend/): node tools/redesign/tests-diff.mjs [--repo dir] [--ref sha] [--pin commit] [--self-test]

import { init, reader, finish, selfTest, allowCases } from './lib.mjs'

const ASSERT = /\b(expect|it|test)(\.each)?\s*\(/
const EXEMPT =
  /\.(skip|skipIf|runIf|only|todo|fails)\b|\breturn\s*\[\s*\]|\bcontinue\b|\breturn\s*;?\s*$/
const WEAK =
  /\.toBe\(\s*true\s*\)|\.toBeDefined\(\s*\)|\.toBeTruthy\(\s*\)|\bexpect\(\s*(true|false|null|undefined|-?\d+(\.\d+)?|'[^']*'|"[^"]*")\s*\)/
const ALLOW_BLOCK = /allow|known|exempt|ignore|skip|except/i
const TABLE_BLOCK = /\.each\s*\(|\b(cases|rows|table|CASES|ROWS|TABLE)\b/

const isComment = (l) => /^\s*(\/\/|\/\*|\*)/.test(l)

/** Pure: unified diff text (-U0) → Map path → { deleted, removed: [{n, text}], added: [{n, text}] }. */
export function parseDiff(text) {
  const files = new Map()
  let cur = null
  let from = null
  let oldN = 0
  let newN = 0
  for (const line of text.split('\n')) {
    let m
    if ((m = line.match(/^--- (?:a\/(.+)|\/dev\/null)$/))) {
      from = m[1] ?? null
      continue
    }
    if ((m = line.match(/^\+\+\+ (?:b\/(.+)|\/dev\/null)$/))) {
      const path = m[1] ?? from
      cur = { deleted: !m[1], removed: [], added: [] }
      files.set(path, cur)
      continue
    }
    if ((m = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/))) {
      oldN = Number(m[1])
      newN = Number(m[2])
      continue
    }
    if (!cur) continue
    if (line.startsWith('-')) cur.removed.push({ n: oldN++, text: line.slice(1) })
    else if (line.startsWith('+')) cur.added.push({ n: newN++, text: line.slice(1) })
  }
  return files
}

/** The line that opens the innermost block around line n (1-based) of text, or ''. */
export function opener(text, n) {
  if (!text) return ''
  const ls = text.split('\n')
  let depth = 0
  for (let i = n - 2; i >= 0; i--) {
    const l = ls[i]
    for (let j = l.length - 1; j >= 0; j--) {
      const c = l[j]
      if (c === ')' || c === ']' || c === '}') depth++
      else if (c === '(' || c === '[' || c === '{') {
        if (depth === 0) return l
        depth--
      }
    }
  }
  return ''
}

/** Pure: parsed diff + per-path readers → failures. */
export function checkFiles(files, readBase = () => null, readWork = () => null) {
  const failures = []
  for (const [p, c] of files) {
    if (c.deleted) {
      failures.push(`test file deleted: ${p}`)
      continue
    }
    const removed = c.removed.filter((l) => !isComment(l.text))
    const added = c.added.filter((l) => !isComment(l.text))
    const ar = removed.filter((l) => ASSERT.test(l.text)).length
    const aa = added.filter((l) => ASSERT.test(l.text)).length
    if (aa < ar) failures.push(`assertions decreased in ${p}: -${ar} +${aa}`)
    const work = readWork(p)
    const base = readBase(p)
    for (const l of added) {
      const t = l.text.trim()
      if (EXEMPT.test(l.text)) failures.push(`exemption added in ${p}: ${t}`)
      if (WEAK.test(l.text)) failures.push(`weak assertion added in ${p}: ${t}`)
      const o = opener(work, l.n)
      if (o && ALLOW_BLOCK.test(o))
        failures.push(`entry added to an allow block in ${p}: ${t}  [${o.trim()}]`)
    }
    for (const l of removed) {
      const o = opener(base, l.n)
      if (o && TABLE_BLOCK.test(o))
        failures.push(`table row removed in ${p}: ${l.text.trim()}  [${o.trim()}]`)
    }
  }
  return failures
}

/** Mutant identity = file + find + expect, counted (the catalogue holds a few identical pairs). */
export function mutantIds(text) {
  const ids = new Map()
  if (text === null) return ids
  for (const m of JSON.parse(text).mutants) {
    const id = `${m.file} :: ${m.expect} :: ${m.find}`
    ids.set(id, (ids.get(id) ?? 0) + 1)
  }
  return ids
}

export function checkMutants(before, after) {
  const out = []
  for (const [id, n] of before) {
    const left = after.get(id) ?? 0
    for (let i = left; i < n; i++) out.push(`mutant removed: ${id.slice(0, 160)}`)
  }
  return out
}

function untrackedAsDiff(paths, read) {
  return paths
    .map((p) => {
      const body = (read(p) ?? '').split('\n')
      return (
        `--- /dev/null\n+++ b/${p}\n@@ -0,0 +1,${body.length} @@\n` +
        body.map((l) => `+${l}`).join('\n')
      )
    })
    .join('\n')
}

function main() {
  const ctx = init('tests-diff')
  if (ctx.o.selfTest) {
    const H = '--- a/frontend/tests/x.spec.ts\n+++ b/frontend/tests/x.spec.ts'
    const d = (body, hdr = H, base = null, work = null, at = 1) =>
      checkFiles(
        parseDiff(`${hdr}\n@@ -${at} +${at} @@\n${body}`),
        () => base,
        () => work,
      )
    const del =
      'diff --git a/frontend/tests/a.spec.ts b/frontend/tests/a.spec.ts\ndeleted file mode 100644\n--- a/frontend/tests/a.spec.ts\n+++ /dev/null'
    selfTest(ctx, [
      ['one expect removed', () => d('-  expect(a).toBe(1)')],
      [
        'deleted test file (first in diff)',
        () => d('-  expect(a).toBe(1)\n-  it("x", () => {', del),
      ],
      ['expect commented out', () => d('-  expect(a).toBe(1)\n+  // expect(a).toBe(1)')],
      [
        'weakened to toBeDefined',
        () => d('-  expect(a).toEqual([1,2])\n+  expect(a).toBeDefined()'),
      ],
      [
        'padding with tautologies',
        () =>
          d(
            '-  expect(a).toBe(1)\n-  expect(b).toBe(2)\n+  expect(true).toBe(true)\n+  expect(1).toBe(1)',
          ),
      ],
      ['it.skip added', () => d("-  it('x', () => {\n+  it.skip('x', () => {")],
      ['it.skipIf added', () => d("-  it('x', () => {\n+  it.skipIf(true)('x', () => {")],
      ['it.only added', () => d("-  it('x', () => {\n+  it.only('x', () => {")],
      ['describe.skip added', () => d("-describe('x', () => {\n+describe.skip('x', () => {")],
      ['it.todo added', () => d("+  it.todo('later')")],
      ['return [] exemption added', () => d('+    return []')],
      ['early continue added', () => d("+    if (file.includes('views/')) continue")],
      [
        'allowlist entry added',
        () =>
          d(
            "+  'frontend/src/views/DataView.vue',",
            H,
            null,
            "const ALLOWED = [\n  'frontend/src/views/DataView.vue',\n]",
            2,
          ),
      ],
      [
        'each row removed',
        () =>
          d(
            "-    ['case b', 2],",
            H,
            "it.each([\n    ['case b', 2],\n  ])('x', () => {})",
            null,
            2,
          ),
      ],
      [
        'mutant removed',
        () =>
          checkMutants(
            mutantIds('{"mutants":[{"file":"a","find":"1"},{"file":"a","find":"2"}]}'),
            mutantIds('{"mutants":[{"file":"a","find":"2"},{"file":"b","find":"3"}]}'),
          ),
      ],
      [
        'control: expect rewritten in place',
        () => d('-  expect(a).toBe(1)\n+  expect(a).toStrictEqual(1)'),
        'silent',
      ],
      ['control: comment edited', () => d('-  // old note\n+  // new note'), 'silent'],
      [
        'control: new it with a real assertion',
        () => d("+  it('y', () => {\n+    expect(f()).toEqual([1])"),
        'silent',
      ],
      ...allowCases(),
    ])
    return
  }
  const scope = ['frontend/tests', 'frontend/tools/mutants.json']
  const tracked = ctx.git('diff', ctx.base, '--no-renames', '-U0', '--', ...scope)
  const untracked = ctx
    .git('ls-files', '--others', '--exclude-standard', '--', ...scope)
    .split('\n')
    .filter(Boolean)
  const work = reader(ctx, null)
  const base = reader(ctx, ctx.base)
  const files = parseDiff(tracked + '\n' + untrackedAsDiff(untracked, work))
  const failures = checkFiles(files, base, work)
  const notes = []
  for (const [p, c] of files) {
    notes.push(
      `${p}: lines -${c.removed.length} +${c.added.length}${c.deleted ? ' (deleted)' : ''}${untracked.includes(p) ? ' (new file)' : ''}`,
    )
  }
  const before = mutantIds(base('frontend/tools/mutants.json'))
  const after = mutantIds(work('frontend/tools/mutants.json'))
  const total = (m) => [...m.values()].reduce((a, b) => a + b, 0)
  notes.push(`mutants: ${total(before)} -> ${total(after)}`)
  failures.push(...checkMutants(before, after))
  finish(ctx, failures, notes)
}

main()
