// Check-diff audit (#52, decision 123: the redesign never weakens a check).
// For frontend/tests/ and frontend/tools/mutants.json versus the base ref, per file:
//   - removed/added lines that hold `expect(`, `it(`, `test(` (also `it.each(`, `test.each(`)
//   - added exemptions: `.skip`, `.todo`, `return []`
// Fails on a net decrease of assertion lines in a file, on any added exemption, and on fewer mutants.
// Line-based: a rewritten assertion counts as one removed + one added, so it nets to zero. Whether the
// rewrite is stronger is for a human to read (the list of changed files is printed for that).
//
// Usage (from frontend/): node tools/redesign/tests-diff.mjs [--ref main] [--self-test]

import { args, git, changedPaths, reader, finish, selfTest } from './lib.mjs'

const ASSERT = /\b(expect|it|test)(\.each)?\s*\(/
const EXEMPT = /\.(skip|todo)\b|\breturn\s*\[\s*\]/

/** Pure: unified diff text (-U0) → per-file counts. */
export function parseDiff(text) {
  const files = new Map()
  let cur = null
  for (const line of text.split('\n')) {
    const h = line.match(/^\+\+\+ b\/(.+)$/)
    if (h) {
      cur = { removed: 0, added: 0, assertRemoved: 0, assertAdded: 0, exemptAdded: [] }
      files.set(h[1], cur)
      continue
    }
    if (!cur || line.startsWith('---') || line.startsWith('+++')) continue
    if (line.startsWith('-')) {
      cur.removed++
      if (ASSERT.test(line)) cur.assertRemoved++
    } else if (line.startsWith('+')) {
      cur.added++
      if (ASSERT.test(line)) cur.assertAdded++
      if (EXEMPT.test(line)) cur.exemptAdded.push(line.slice(1).trim())
    }
  }
  return files
}

export function checkFiles(files) {
  const failures = []
  for (const [p, c] of files) {
    if (c.assertAdded < c.assertRemoved)
      failures.push(`assertions decreased in ${p}: -${c.assertRemoved} +${c.assertAdded}`)
    for (const e of c.exemptAdded) failures.push(`exemption added in ${p}: ${e}`)
  }
  return failures
}

export function mutantCount(text) {
  if (text === null) return 0
  return JSON.parse(text).mutants.length
}

function untrackedAsDiff(paths, read) {
  return paths
    .map(
      (p) =>
        `+++ b/${p}\n` +
        (read(p) ?? '')
          .split('\n')
          .map((l) => `+${l}`)
          .join('\n'),
    )
    .join('\n')
}

function main() {
  const o = args()
  if (o.selfTest) {
    const diff = (body) =>
      `--- a/frontend/tests/x.spec.ts\n+++ b/frontend/tests/x.spec.ts\n@@ -1 +1 @@\n${body}`
    selfTest('tests-diff', [
      ['one expect removed', () => checkFiles(parseDiff(diff('-  expect(a).toBe(1)')))],
      [
        'it.skip added',
        () => checkFiles(parseDiff(diff("-  it('x', () => {\n+  it.skip('x', () => {"))),
      ],
      ['it.todo added', () => checkFiles(parseDiff(diff("+  it.todo('later')")))],
      ['return [] exemption added', () => checkFiles(parseDiff(diff('+    return []')))],
      [
        'mutant removed',
        () =>
          mutantCount('{"mutants":[1]}') < mutantCount('{"mutants":[1,2]}')
            ? ['mutants decreased']
            : [],
      ],
      [
        'control: expect rewritten in place',
        () => checkFiles(parseDiff(diff('-  expect(a).toBe(1)\n+  expect(a).toStrictEqual(1)'))),
        'silent',
      ],
    ])
    return
  }
  const scope = ['frontend/tests', 'frontend/tools/mutants.json']
  const tracked = git('diff', o.ref, '-U0', '--', ...scope)
  const untracked = git('ls-files', '--others', '--exclude-standard', '--', ...scope)
    .split('\n')
    .filter(Boolean)
  const work = reader(null)
  const files = parseDiff(tracked + '\n' + untrackedAsDiff(untracked, work))
  const failures = checkFiles(files)
  const notes = []
  for (const [p, c] of files) {
    notes.push(
      `${p}: lines -${c.removed} +${c.added}, assertions -${c.assertRemoved} +${c.assertAdded}` +
        (untracked.includes(p) ? ' (new file)' : ''),
    )
  }
  const before = mutantCount(reader(o.ref)('frontend/tools/mutants.json'))
  const after = mutantCount(work('frontend/tools/mutants.json'))
  notes.push(`mutants: ${before} -> ${after}`)
  if (after < before) failures.push(`mutants decreased: ${before} -> ${after}`)
  notes.push(`changed check files: ${changedPaths(o.ref, ...scope).length}`)
  finish('tests-diff', failures, notes)
}

main()
