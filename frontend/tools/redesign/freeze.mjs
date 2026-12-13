// Logic freeze (#52, decision 123: the redesign changes screens only).
// Scope: the whole repository against the pinned base, except
//   docs/                      (decisions are written first, `docs/workflow.md` §1)
//   frontend/tests/, frontend/tools/mutants.json   (tests-diff.mjs owns them)
//   frontend/tools/redesign/   (this checker; its state is the `tools=` hash in the footer)
// Screen files (not frozen): `.vue` under src/views, src/components, src/App.vue; anything under src/mockups/
// (dev-only, removed before merge); `.css` under src/styles/. Everything else that changed fails.
// For changed screen `.vue` files the <script> blocks are compared as line multisets: every removed line is
// printed, and a removed line that is not an `import` fails. views/components/App.vue importing from
// src/mockups/ fails. Failures can be allowed in freeze-allow.txt.
//
// Usage (from frontend/): node tools/redesign/freeze.mjs [--repo dir] [--ref sha] [--pin commit] [--self-test]

import { createRequire } from 'node:module'
import { init, changedPaths, reader, multisetDiff, finish, selfTest, allowCases } from './lib.mjs'

const { parse } = createRequire(import.meta.url)('vue/compiler-sfc')
const S = 'frontend/src/'

export const isScreenVue = (p) =>
  p.endsWith('.vue') &&
  (p.startsWith(S + 'views/') || p.startsWith(S + 'components/') || p === S + 'App.vue')

export function isScreen(p) {
  return (
    isScreenVue(p) ||
    p.startsWith(S + 'mockups/') ||
    (p.startsWith(S + 'styles/') && p.endsWith('.css'))
  )
}

export function outOfScope(p) {
  return (
    p.startsWith('docs/') ||
    p.startsWith('frontend/tests/') ||
    p === 'frontend/tools/mutants.json' ||
    p.startsWith('frontend/tools/redesign/')
  )
}

/** Pure: changed paths → failures. */
export function checkFreeze(changed) {
  return changed
    .filter((p) => !outOfScope(p) && !isScreen(p))
    .map((p) => `logic file changed: ${p}`)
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

const isImport = (l) => /^import\s/.test(l) || /^}\s*from\s+'/.test(l)

/** Pure: one .vue file both sides → { failures, notes }. */
export function checkScript(path, baseText, workText) {
  const d = multisetDiff(scriptLines(baseText), scriptLines(workText))
  const failures = []
  const notes = [`vue <script> diff: ${path}  -${d.removed.length} +${d.added.length}`]
  for (const l of d.removed) {
    notes.push(`  - ${l}`)
    if (!isImport(l)) failures.push(`script line removed in ${path}: ${l}`)
  }
  return { failures, notes }
}

/** Pure: a screen file's text → failure if it imports from mockups. */
export function checkMockupImport(path, text) {
  if (text === null) return []
  return /from\s+'(@\/mockups\/|(\.\.\/)+mockups\/)|import\(\s*'(@\/mockups\/|(\.\.\/)+mockups\/)/.test(
    text,
  )
    ? [`screen imports from mockups: ${path}`]
    : []
}

function main() {
  const ctx = init('freeze')
  if (ctx.o.selfTest) {
    const vue = (s) => `<script setup lang="ts">\n${s}\n</script>\n<template><p /></template>`
    selfTest(ctx, [
      ['a .ts logic file changed', () => checkFreeze(['frontend/src/project/mlpx.ts'])],
      ['a .ts file under styles/', () => checkFreeze(['frontend/src/styles/x.ts'])],
      ['a .vue in stores/', () => checkFreeze(['frontend/src/stores/New.vue'])],
      ['backend file changed', () => checkFreeze(['backend/app/config.py'])],
      [
        'script line removed in a view',
        () =>
          checkScript(
            'v.vue',
            vue("import a from 'a'\nconst lock = computed(() => busy.value)"),
            vue("import a from 'a'"),
          ).failures,
      ],
      [
        'view imports a mockup',
        () =>
          checkMockupImport(
            'v.vue',
            "import G from '@/mockups/glass.css'\nimport X from '../mockups/X.vue'",
          ),
      ],
      [
        'control: import removed only',
        () =>
          checkScript('v.vue', vue("import a from 'a'\nconst x = 1"), vue('const x = 1')).failures,
        'silent',
      ],
      [
        'control: screens, docs and tests only',
        () =>
          checkFreeze([
            'frontend/src/views/DataView.vue',
            'frontend/src/mockups/logic.ts',
            'frontend/src/styles/a.css',
            'docs/x.md',
            'frontend/tests/a.spec.ts',
          ]),
        'silent',
      ],
      ...allowCases(),
    ])
    return
  }
  const changed = changedPaths(ctx)
  const failures = checkFreeze(changed)
  const notes = [
    `changed since base: ${changed.length} (out of scope ${changed.filter(outOfScope).length}, screen ${changed.filter((p) => !outOfScope(p) && isScreen(p)).length})`,
  ]
  const base = reader(ctx, ctx.base)
  const work = reader(ctx, null)
  for (const p of changed.filter(isScreenVue)) {
    const r = checkScript(p, base(p), work(p))
    failures.push(...r.failures)
    notes.push(...r.notes)
  }
  const screens = changedPaths(ctx, S).filter(isScreenVue)
  for (const p of new Set([...screens, S + 'App.vue']))
    failures.push(...checkMockupImport(p, work(p)))
  finish(ctx, failures, notes)
}

main()
