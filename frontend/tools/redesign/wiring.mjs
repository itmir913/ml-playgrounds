// Wiring inventory (#52, decision 123). Per screen, counted as multisets, from frontend/src/views/**,
// frontend/src/components/** and frontend/src/App.vue (template AST via @vue/compiler-sfc, plus <script>):
//   handlers  `[chain] event.mods=expr`  (no tag: a restyled tag keeps the handler; v-on="obj" → `on=obj`)
//   models    `[chain] arg.mods=expr`    chain = the v-if/else-if/else/show/for of the element and its ancestors
//   locks     `lock=expr` / `disabled=expr`
//   props     `Component:prop=expr` for every bound prop of a component (v-bind="obj" → `:bind=obj`)
//   attrs     `tag[name=value]` static type/accept/href/to/multiple/capture/download/target
//   conds     `if=` `else-if=` `show=` `for=` exprs, and `else` with its chain
//   interps   `{{ expr }}`
//   keys      t('…') keys after comments are stripped (`t(\`a.${x}\`)` → 'a.*'), keypath="…"
//   terms     <TermPopover title/body> (its props; it has no `term` prop)
//   hooks     <script> lines with addEventListener/useEventListener/watch/watchEffect/onMounted/onBeforeUnmount
//   components  used component tags (report only)
// A screen = its root view (views/XView.vue) + views/<x>/** + every .vue reached by static or dynamic import.
// Registry-loaded panels (data/kinds.ts, ml/metric-panels.ts) are reached through views/<x>/**.
// Everything else (components/**, App.vue) is the 'shared' screen.
// Fails when a counted item has fewer occurrences now than on the base (per screen), and on constant
// conditions (`v-if="false"`, `v-show="true"`, …) and `:disabled="true"` / `:lock="true"` on the work side.
// New keys are listed as NEW KEY (owner approval). Expressions are normalised (whitespace, trailing commas,
// padding inside brackets); a renamed variable shows as missing on purpose. Failures can be allowed in
// wiring-allow.txt.
//
// wiring OK is not "function preserved": it sees no logic in <script> beyond the hook lines, no
// t(variable) keys, and nothing at run time.
//
// Usage (from frontend/): node tools/redesign/wiring.mjs [--repo dir] [--ref sha] [--pin commit] [--json out] [--self-test]

import { writeFileSync } from 'node:fs'
import { dirname, posix } from 'node:path'
import { createRequire } from 'node:module'
import { init, reader, listFiles, finish, selfTest, allowCases } from './lib.mjs'

const { parse } = createRequire(import.meta.url)('vue/compiler-sfc')
const SRC = 'frontend/src/'
const CATS = [
  'handlers',
  'models',
  'locks',
  'props',
  'attrs',
  'conds',
  'interps',
  'keys',
  'terms',
  'hooks',
  'components',
]
const REPORT_ONLY = ['components']
const STATIC_ATTRS = ['type', 'accept', 'href', 'to', 'multiple', 'capture', 'download', 'target']
const CONST = /^(true|false|0|1|null|undefined|''|"")$/
const ELEMENT = 1
const ATTRIBUTE = 6
const DIRECTIVE = 7
const INTERPOLATION = 5
const COMPONENT = 1 // tagType

export const norm = (s) =>
  s
    .replace(/\s+/g, ' ')
    .replace(/,\s*([)\]}])/g, '$1')
    .replace(/([([{])\s+/g, '$1')
    .replace(/\s+([)\]}])/g, '$1')
    .trim()

export function stripComments(text) {
  return text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1')
}

/** Pure: one .vue source → Map per category (value → count). */
export function extract(text) {
  const out = Object.fromEntries(CATS.map((c) => [c, new Map()]))
  const add = (c, v) => out[c].set(v, (out[c].get(v) ?? 0) + 1)
  const { descriptor } = parse(text)
  const clean = stripComments(text)
  for (const m of clean.matchAll(/\bt\(\s*(['"])([^'"]+)\1/g)) add('keys', m[2])
  for (const m of clean.matchAll(/\bt\(\s*`([^`$]*)\$\{/g)) add('keys', `${m[1]}*`)
  for (const m of clean.matchAll(/\bt\(\s*`([^`$]+)`/g)) add('keys', m[1])
  for (const b of [descriptor.script, descriptor.scriptSetup].filter(Boolean)) {
    for (const l of stripComments(b.content).split('\n')) {
      if (
        /addEventListener|useEventListener|\bwatch(Effect)?\(|onMounted\(|onBeforeUnmount\(|onUnmounted\(/.test(
          l,
        )
      ) {
        add('hooks', norm(l))
      }
    }
  }
  const walk = (node, chain) => {
    let here = chain
    if (node.type === INTERPOLATION) add('interps', norm(node.content.content))
    if (node.type === ELEMENT) {
      if (node.tagType === COMPONENT) add('components', node.tag)
      const own = []
      for (const p of node.props) {
        if (p.type !== DIRECTIVE) continue
        const exp = p.exp ? norm(p.exp.content) : ''
        if (p.name === 'if' || p.name === 'else-if' || p.name === 'show' || p.name === 'for') {
          own.push(`${p.name}:${exp}`)
          add('conds', `${p.name}=${exp}`)
        } else if (p.name === 'else') own.push('else')
      }
      here = [...chain, ...own]
      const at = here.length ? ` [${here.join(' > ')}]` : ''
      if (own.includes('else')) add('conds', `else${at}`)
      for (const p of node.props) {
        if (p.type === DIRECTIVE) {
          const exp = p.exp ? norm(p.exp.content) : ''
          const arg = p.arg && p.arg.content
          const mods = (p.modifiers ?? []).map((m) => (typeof m === 'string' ? m : m.content))
          const ev = [arg, ...mods].filter(Boolean).join('.')
          if (p.name === 'on') add('handlers', `${ev || 'on'}=${exp}${at}`)
          else if (p.name === 'model')
            add('models', `${[arg ?? 'modelValue', ...mods].join('.')}=${exp}${at}`)
          else if (p.name === 'bind' && (arg === 'lock' || arg === 'disabled'))
            add('locks', `${arg}=${exp}`)
          else if (
            p.name === 'bind' &&
            node.tag === 'TermPopover' &&
            (arg === 'title' || arg === 'body')
          )
            add('terms', `${arg}=${exp}`)
          else if (p.name === 'bind' && !arg) add('props', `${node.tag}:bind=${exp}`)
          else if (
            p.name === 'bind' &&
            node.tagType === COMPONENT &&
            !['key', 'class', 'style'].includes(arg)
          )
            add('props', `${node.tag}:${arg}=${exp}`)
          else if (p.name === 'bind' && STATIC_ATTRS.includes(arg))
            add('attrs', `${node.tag}[:${arg}=${exp}]`)
        } else if (p.type === ATTRIBUTE) {
          const v = p.value ? p.value.content : ''
          if (node.tag === 'TermPopover' && (p.name === 'title' || p.name === 'body'))
            add('terms', `${p.name}="${v}"`)
          else if (p.name === 'keypath') add('keys', v)
          else if (STATIC_ATTRS.includes(p.name)) add('attrs', `${node.tag}[${p.name}=${v}]`)
        }
      }
    }
    for (const c of node.children ?? []) walk(c, here)
  }
  if (descriptor.template && descriptor.template.ast) walk(descriptor.template.ast, [])
  return out
}

/** Pure: constant conditions and literal locks on one side's extraction. */
export function constants(e) {
  const out = []
  for (const v of e.conds.keys()) {
    const m = v.match(/^(if|else-if|show)=(.*)$/)
    if (m && CONST.test(m[2])) out.push(`constant condition: v-${m[1]}="${m[2]}"`)
  }
  for (const v of e.locks.keys()) {
    const m = v.match(/^(lock|disabled)=(.*)$/)
    if (m && /^(true|1)$/.test(m[2])) out.push(`constant lock: :${m[1]}="${m[2]}"`)
  }
  return out
}

function importsOf(path, text) {
  const out = []
  for (const m of text.matchAll(/(?:from\s+|import\(\s*)'([^']+\.vue)'/g)) {
    const spec = m[1]
    if (spec.startsWith('@/')) out.push(SRC + spec.slice(2))
    else if (spec.startsWith('.'))
      out.push(posix.normalize(posix.join(dirname(path).replace(/\\/g, '/'), spec)))
  }
  return out
}

/** Screens → file lists for one side. */
export function screens(ctx, side) {
  const read = reader(ctx, side)
  const all = listFiles(ctx, side, 'frontend/src').filter(
    (p) =>
      p.endsWith('.vue') &&
      (p.startsWith(SRC + 'views/') || p.startsWith(SRC + 'components/') || p === SRC + 'App.vue'),
  )
  const roots = all.filter((p) => /^frontend\/src\/views\/[^/]+View\.vue$/.test(p))
  const result = {}
  const claimed = new Set()
  for (const root of roots) {
    const name = posix.basename(root, '.vue').replace(/View$/, '').toLowerCase()
    const folder = `${SRC}views/${name}/`
    const seen = new Set([root, ...all.filter((p) => p.startsWith(folder))])
    const queue = [...seen]
    while (queue.length) {
      const f = queue.pop()
      const text = read(f)
      if (text === null) continue
      for (const i of importsOf(f, text)) {
        if (!seen.has(i) && !i.startsWith(SRC + 'mockups/') && read(i) !== null) {
          seen.add(i)
          queue.push(i)
        }
      }
    }
    result[name] = [...seen].sort()
    for (const f of seen) claimed.add(f)
  }
  result.shared = all.filter((p) => !claimed.has(p))
  return { result, read }
}

export function inventory(ctx, side) {
  const { result, read } = screens(ctx, side)
  const inv = {}
  const consts = []
  for (const [screen, files] of Object.entries(result)) {
    const sets = Object.fromEntries(CATS.map((c) => [c, new Map()]))
    for (const f of files) {
      const text = read(f)
      if (text === null) continue
      const e = extract(text)
      if (side === null && screen !== 'shared')
        for (const c of constants(e)) consts.push(`${c}  (${f})`)
      for (const c of CATS) for (const [v, n] of e[c]) sets[c].set(v, (sets[c].get(v) ?? 0) + n)
    }
    inv[screen] = { files, ...sets }
  }
  return { inv, consts: [...new Set(consts)] }
}

/** Pure: base inventory vs work inventory → { failures, notes }. */
export function compare(base, work) {
  const failures = []
  const notes = []
  for (const screen of Object.keys(base)) {
    const b = base[screen]
    const w = work[screen]
    if (!w) {
      failures.push(`screen disappeared: ${screen}`)
      continue
    }
    for (const c of CATS) {
      for (const [v, n] of b[c]) {
        const m = w[c].get(v) ?? 0
        if (m >= n) continue
        if (REPORT_ONLY.includes(c)) notes.push(`[${screen}] ${c} fewer (${n}->${m}): ${v}`)
        else failures.push(`[${screen}] ${c} missing (${n}->${m}): ${v}`)
      }
      for (const [v, m] of w[c]) {
        if (b[c].has(v)) continue
        if (c === 'keys') notes.push(`NEW KEY [${screen}] ${v}`)
        else notes.push(`[${screen}] ${c} added (${m}): ${v}`)
      }
    }
  }
  return { failures, notes }
}

function clone(inv) {
  return Object.fromEntries(
    Object.entries(inv).map(([s, v]) => [
      s,
      { files: v.files, ...Object.fromEntries(CATS.map((c) => [c, new Map(v[c])])) },
    ]),
  )
}

function dropOne(inv, screen, cat) {
  const c = clone(inv)
  const [first, n] = c[screen][cat].entries().next().value
  if (n > 1) c[screen][cat].set(first, n - 1)
  else c[screen][cat].delete(first)
  return c
}

const asInv = (text) => ({ s: { files: [], ...extract(text) } })
const diffText = (a, b) => [...compare(asInv(a), asInv(b)).failures, ...constants(extract(b))]

/** Planted cases from the audit probe (scratchpad probe.mjs): expect = what a sound inventory must do. */
export const PROBE = [
  [
    'key kept in a comment',
    `<template><p>{{ t('a.b') }}</p></template>`,
    `<template><p><!-- t('a.b') --></p></template>`,
  ],
  [
    'handler under a v-if=false wrapper',
    `<template><AppButton @click="save()" /></template>`,
    `<template><template v-if="false"><AppButton @click="save()" /></template></template>`,
  ],
  [
    'condition moved to another element',
    `<template><a v-if="ok" @click="x()" /><b @click="y()" /></template>`,
    `<template><a @click="x()" /><b v-if="ok" @click="y()" /></template>`,
  ],
  [
    'disabled literal added',
    `<template><AppButton @click="save()" /></template>`,
    `<template><AppButton @click="save()" :disabled="true" /></template>`,
  ],
  [
    'duplicate handler in a file reduced',
    `<template><AppButton @click="save()" /><AppButton @click="save()" /></template>`,
    `<template><AppButton @click="save()" /></template>`,
  ],
  [
    'tag rename keeps the handler',
    `<template><button @click="save()" /></template>`,
    `<template><GlassButton @click="save()" /></template>`,
    'silent',
  ],
  [
    'prettier reflow keeps the handler',
    `<template><AppButton @click="save(a, b)" /></template>`,
    `<template><AppButton @click="save(\n a,\n b,\n)" /></template>`,
    'silent',
  ],
  [
    'handler modifier dropped',
    `<template><form @submit.prevent="save()" /><input @keydown.enter="go()" /></template>`,
    `<template><form @submit="save()" /><input @keydown="go()" /></template>`,
  ],
  [
    'v-else branch dropped',
    `<template><a v-if="ok" /><b v-else>{{ msg }}</b></template>`,
    `<template><a v-if="ok" /></template>`,
  ],
  [
    'v-for dropped',
    `<template><li v-for="r in rows" :key="r.id" /></template>`,
    `<template><li /></template>`,
  ],
  [
    'component prop binding dropped',
    `<template><AppTable :rows="rows" :error="err" /></template>`,
    `<template><AppTable /></template>`,
  ],
  [
    'interpolation dropped',
    `<template><p>{{ count }}</p></template>`,
    `<template><p></p></template>`,
  ],
  [
    'script listener dropped',
    `<script setup>window.addEventListener('keydown', onKey)</script><template><p/></template>`,
    `<script setup></script><template><p/></template>`,
  ],
  [
    'static to/accept dropped',
    `<template><RouterLink :to="{ name: 'x' }" /><input type="file" accept=".csv" /></template>`,
    `<template><RouterLink to="/" /><input type="file" /></template>`,
  ],
  [
    'v-on object dropped',
    `<template><AppDialog v-on="listeners" /></template>`,
    `<template><AppDialog /></template>`,
  ],
  [
    'keypath dropped',
    `<template><i18n-t keypath="a.b" /></template>`,
    `<template><i18n-t /></template>`,
  ],
  [
    'v-show made constant',
    `<template><p v-show="open" /></template>`,
    `<template><p v-show="true" v-if="open" /></template>`,
  ],
  [
    'control: identical template',
    `<template><a v-if="ok" @click.stop="x(1)">{{ t('k') }}</a></template>`,
    `<template><a v-if="ok" @click.stop="x(1)">{{ t('k') }}</a></template>`,
    'silent',
  ],
]

function main() {
  const ctx = init('wiring')
  const { inv: work, consts } = inventory(ctx, null)
  if (ctx.o.selfTest) {
    // Planted in memory on the real working-tree inventory and on the probe templates; no file is touched.
    selfTest(ctx, [
      [
        'real: one handler removed (data)',
        () => compare(work, dropOne(work, 'data', 'handlers')).failures,
      ],
      [
        'real: one locale key removed (predict)',
        () => compare(work, dropOne(work, 'predict', 'keys')).failures,
      ],
      [
        'real: one condition removed (train)',
        () => compare(work, dropOne(work, 'train', 'conds')).failures,
      ],
      [
        'real: one TermPopover removed (preprocess)',
        () => compare(work, dropOne(work, 'preprocess', 'terms')).failures,
      ],
      [
        'real: one :lock removed (data)',
        () => compare(work, dropOne(work, 'data', 'locks')).failures,
      ],
      [
        'real: one prop removed (results)',
        () => compare(work, dropOne(work, 'results', 'props')).failures,
      ],
      ['real: control, identical inventories', () => compare(work, clone(work)).failures, 'silent'],
      ...PROBE.map(([label, a, b, expect = 'cries']) => [
        `probe: ${label}`,
        () => diffText(a, b),
        expect,
      ]),
      ...allowCases(),
    ])
    return
  }
  const { inv: base } = inventory(ctx, ctx.base)
  if (ctx.o.json) {
    const plain = (inv) =>
      Object.fromEntries(
        Object.entries(inv).map(([s, v]) => [
          s,
          {
            files: v.files,
            ...Object.fromEntries(CATS.map((c) => [c, Object.fromEntries([...v[c]].sort())])),
          },
        ]),
      )
    writeFileSync(
      ctx.o.json,
      JSON.stringify({ base: ctx.base, base_inv: plain(base), work: plain(work) }, null, 2),
    )
  }
  const { failures, notes } = compare(base, work)
  failures.push(...consts)
  for (const [s, v] of Object.entries(work)) {
    notes.push(
      `${s}: ${v.files.length} files, ` +
        CATS.map((c) => `${c} ${[...v[c].values()].reduce((a, b) => a + b, 0)}`).join(', '),
    )
  }
  finish(ctx, failures, notes)
}

main()
