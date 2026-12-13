// Logic freeze (#52, decision 123: the redesign changes screens only).
// Fails when a non-screen file under frontend/src differs from the base ref and is not in freeze-allow.txt.
// Screen files are `.vue`, `src/mockups/`, `src/styles/`. For changed `.vue` files the <script> blocks are
// extracted and their line-multiset diff is reported (report only, not a failure — a human reads it).
//
// Usage (from frontend/): node tools/redesign/freeze.mjs [--ref main] [--self-test]

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { args, changedPaths, reader, multisetDiff, finish, selfTest } from './lib.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const { parse } = createRequire(import.meta.url)('vue/compiler-sfc')

export function isScreen(p) {
  return (
    p.endsWith('.vue') ||
    p.startsWith('frontend/src/mockups/') ||
    p.startsWith('frontend/src/styles/')
  )
}

export function parseAllow(text) {
  const allow = new Map()
  const errors = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const m = line.match(/^(\S+)\s+#\s*(\S.*)$/)
    if (!m) errors.push(`allow line without a reason: ${line}`)
    else allow.set(m[1], m[2])
  }
  return { allow, errors }
}

/** Pure check: changed paths + allow map → failures. */
export function checkFreeze(changed, allow) {
  return changed.filter((p) => !isScreen(p) && !allow.has(p)).map((p) => `logic file changed: ${p}`)
}

export function scriptLines(text) {
  if (text === null) return []
  const { descriptor } = parse(text)
  return [descriptor.script, descriptor.scriptSetup]
    .filter(Boolean)
    .flatMap((b) => b.content.split('\n'))
    .map((l) => l.trim())
    .filter(Boolean)
}

function main() {
  const o = args()
  if (o.selfTest) {
    const { allow } = parseAllow(readFileSync(join(here, 'freeze-allow.txt'), 'utf8'))
    selfTest('freeze', [
      ['a .ts logic file changed', () => checkFreeze(['frontend/src/project/mlpx.ts'], allow)],
      [
        'a store changed next to allowed files',
        () =>
          checkFreeze(
            [
              'frontend/src/router/index.ts',
              'frontend/src/stores/project.ts',
              'frontend/src/views/DataView.vue',
            ],
            allow,
          ),
      ],
      ['allow line without a reason', () => parseAllow('frontend/src/locks.ts\n').errors],
      [
        'control: only screens and allowed files',
        () =>
          checkFreeze(
            [
              'frontend/src/router/index.ts',
              'frontend/src/views/DataView.vue',
              'frontend/src/mockups/x.ts',
              'frontend/src/styles/a.css',
            ],
            allow,
          ),
        'silent',
      ],
    ])
    return
  }
  const { allow, errors } = parseAllow(readFileSync(join(here, 'freeze-allow.txt'), 'utf8'))
  const changed = changedPaths(o.ref, 'frontend/src')
  const failures = [...errors, ...checkFreeze(changed, allow)]
  const notes = []
  for (const p of changed.filter((p) => allow.has(p)))
    notes.push(`allowed: ${p}  (${allow.get(p)})`)
  const base = reader(o.ref)
  const work = reader(null)
  for (const p of changed.filter(
    (p) => p.endsWith('.vue') && !p.startsWith('frontend/src/mockups/'),
  )) {
    const d = multisetDiff(scriptLines(base(p)), scriptLines(work(p)))
    notes.push(`vue <script> diff: ${p}  -${d.removed.length} +${d.added.length}`)
  }
  notes.push(
    `changed under frontend/src: ${changed.length} (screen files skipped: ${changed.filter(isScreen).length})`,
  )
  finish('freeze', failures, notes)
}

main()
