// Wiring inventory (#52, decision 123). Extracts, per screen, from the template AST of
// frontend/src/views/** and frontend/src/components/**:
//   handlers  @x="expr"            models   v-model targets         locks  :lock / :disabled exprs
//   components used tags           keys     t('…') keys (and `t(\`a.${x}\`)` → 'a.*')
//   terms     <TermPopover title/body> (its props; it has no `term` prop)   conds    v-if / v-else-if / v-show exprs
// A screen = its root view (views/XView.vue) + views/<x>/** + every .vue reached by static or dynamic import.
// Registry-loaded panels (data/kinds.ts, ml/metric-panels.ts) are reached through views/<x>/**, not imports.
// Remaining components/** files go to the 'shared' screen.
// Base side is read with `git show <ref>:<path>`, so both sides run the same extraction.
// Fails on a handler, model, lock, condition, key or term that exists on the base side and not on the work
// side (per screen). Components and new keys are reported; new keys are listed as NEW KEY (owner approval).
// Expressions are compared after whitespace collapse — a renamed variable is a "missing" handler on purpose.
//
// Usage (from frontend/): node tools/redesign/wiring.mjs [--ref main] [--json out.json] [--self-test]

import { writeFileSync } from 'node:fs'
import { dirname, posix } from 'node:path'
import { createRequire } from 'node:module'
import { args, reader, listFiles, finish, selfTest } from './lib.mjs'

const { parse } = createRequire(import.meta.url)('vue/compiler-sfc')
const SRC = 'frontend/src/'
const CATS = ['handlers', 'models', 'locks', 'components', 'keys', 'terms', 'conds']
const FAIL_CATS = ['handlers', 'models', 'locks', 'keys', 'terms', 'conds']
const ELEMENT = 1
const ATTRIBUTE = 6
const DIRECTIVE = 7
const COMPONENT = 1 // tagType

const norm = (s) => s.replace(/\s+/g, ' ').trim()

/** Pure: one .vue source → sets per category (tagged with the file for reporting). */
export function extract(text) {
  const out = Object.fromEntries(CATS.map((c) => [c, new Set()]))
  const { descriptor } = parse(text)
  for (const m of text.matchAll(/\bt\(\s*(['"])([^'"]+)\1/g)) out.keys.add(m[2])
  for (const m of text.matchAll(/\bt\(\s*`([^`$]*)\$\{/g)) out.keys.add(`${m[1]}*`)
  for (const m of text.matchAll(/\bt\(\s*`([^`$]+)`/g)) out.keys.add(m[1])
  const walk = (node) => {
    if (node.type === ELEMENT) {
      if (node.tagType === COMPONENT) out.components.add(node.tag)
      for (const p of node.props) {
        if (p.type === DIRECTIVE) {
          const exp = p.exp ? norm(p.exp.content) : ''
          const arg = p.arg && p.arg.content
          if (p.name === 'on') out.handlers.add(`${node.tag}@${arg}=${exp}`)
          else if (p.name === 'model') out.models.add(`${node.tag}:${arg ?? 'modelValue'}=${exp}`)
          else if (p.name === 'bind' && (arg === 'lock' || arg === 'disabled'))
            out.locks.add(`${node.tag}:${arg}=${exp}`)
          else if (
            p.name === 'bind' &&
            (arg === 'title' || arg === 'body') &&
            node.tag === 'TermPopover'
          )
            out.terms.add(`${arg}=${exp}`)
          else if (p.name === 'if' || p.name === 'else-if' || p.name === 'show')
            out.conds.add(`${p.name}=${exp}`)
        } else if (
          p.type === ATTRIBUTE &&
          (p.name === 'title' || p.name === 'body') &&
          node.tag === 'TermPopover'
        ) {
          out.terms.add(`${p.name}="${p.value ? p.value.content : ''}"`)
        }
      }
    }
    for (const c of node.children ?? []) walk(c)
    for (const b of node.branches ?? []) walk(b)
  }
  if (descriptor.template && descriptor.template.ast) walk(descriptor.template.ast)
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
export function screens(side) {
  const read = reader(side)
  const all = listFiles(side, 'frontend/src').filter(
    (p) =>
      p.endsWith('.vue') && (p.startsWith(SRC + 'views/') || p.startsWith(SRC + 'components/')),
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
      for (const i of importsOf(f, text))
        if (!seen.has(i) && read(i) !== null) {
          seen.add(i)
          queue.push(i)
        }
    }
    result[name] = [...seen].sort()
    for (const f of seen) claimed.add(f)
  }
  result.shared = all.filter((p) => !claimed.has(p))
  return { result, read }
}

export function inventory(side) {
  const { result, read } = screens(side)
  const inv = {}
  for (const [screen, files] of Object.entries(result)) {
    const sets = Object.fromEntries(CATS.map((c) => [c, new Map()]))
    for (const f of files) {
      const text = read(f)
      if (text === null) continue
      const e = extract(text)
      for (const c of CATS) for (const v of e[c]) if (!sets[c].has(v)) sets[c].set(v, f)
    }
    inv[screen] = { files, ...sets }
  }
  return inv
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
      for (const [v, f] of b[c]) {
        if (w[c].has(v)) continue
        if (c === 'components') notes.push(`[${screen}] component no longer used: ${v} (${f})`)
        else if (FAIL_CATS.includes(c))
          failures.push(`[${screen}] ${c} missing: ${v}  (was in ${f})`)
      }
      for (const [v, f] of w[c]) {
        if (b[c].has(v)) continue
        if (c === 'keys') notes.push(`NEW KEY [${screen}] ${v}  (${f})`)
        else notes.push(`[${screen}] ${c} added: ${v}  (${f})`)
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

function dropFirst(inv, screen, cat) {
  const c = clone(inv)
  const first = c[screen][cat].keys().next().value
  c[screen][cat].delete(first)
  return c
}

function main() {
  const o = args()
  const work = inventory(null)
  if (o.selfTest) {
    // Planted in memory on the real working-tree inventory; no file is touched.
    selfTest('wiring', [
      [
        'one handler removed (data)',
        () => compare(work, dropFirst(work, 'data', 'handlers')).failures,
      ],
      [
        'one locale key removed (predict)',
        () => compare(work, dropFirst(work, 'predict', 'keys')).failures,
      ],
      [
        'one v-if condition removed (train)',
        () => compare(work, dropFirst(work, 'train', 'conds')).failures,
      ],
      [
        'one TermPopover term removed (preprocess)',
        () => compare(work, dropFirst(work, 'preprocess', 'terms')).failures,
      ],
      ['one :lock removed (data)', () => compare(work, dropFirst(work, 'data', 'locks')).failures],
      [
        'extract: handler gone from a real template',
        () => {
          const text =
            '<template><AppButton @click="save()" v-if="ok">{{ t(\'a.b\') }}</AppButton></template>'
          const gone = '<template><AppButton v-if="ok">{{ t(\'a.b\') }}</AppButton></template>'
          const asInv = (t) => ({
            s: {
              files: [],
              ...Object.fromEntries(
                CATS.map((c) => [c, new Map([...extract(t)[c]].map((v) => [v, 'x.vue']))]),
              ),
            },
          })
          return compare(asInv(text), asInv(gone)).failures
        },
      ],
      ['control: identical inventories', () => compare(work, clone(work)).failures, 'silent'],
    ])
    return
  }
  const base = inventory(o.ref)
  if (o.json) {
    const plain = (inv) =>
      Object.fromEntries(
        Object.entries(inv).map(([s, v]) => [
          s,
          { files: v.files, ...Object.fromEntries(CATS.map((c) => [c, [...v[c].keys()].sort()])) },
        ]),
      )
    writeFileSync(
      o.json,
      JSON.stringify({ ref: o.ref, base: plain(base), work: plain(work) }, null, 2),
    )
  }
  const { failures, notes } = compare(base, work)
  for (const [s, v] of Object.entries(work)) {
    notes.push(`${s}: ${v.files.length} files, ` + CATS.map((c) => `${c} ${v[c].size}`).join(', '))
  }
  finish('wiring', failures, notes)
}

main()
