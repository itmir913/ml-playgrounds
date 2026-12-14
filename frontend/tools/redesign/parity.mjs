// Tabular/image parity (#52, decision 123: "the tabular and image paths do not split — a shared stretch is one
// part, no per-path copies"). Fails when:
//   - a part in a pair's MUST_SHARE is not imported AND used in the template by both panels
//   - a panel imports a part it never uses in its template (an import kept only to satisfy this check)
//   - a new views/**/Tabular*.vue or Image*.vue appears that the base did not have (a per-path copy, or a
//     new pair that must be added to PAIRS)
// Parts used by only one side are reported. Direct imports only; a part used through a child is not seen.
// Failures can be allowed in parity-allow.txt.
//
// Usage (from frontend/): node tools/redesign/parity.mjs [--repo dir] [--ref sha] [--pin commit] [--self-test]

import { posix } from 'node:path'
import { createRequire } from 'node:module'
import { init, reader, listFiles, finish, selfTest, allowCases } from './lib.mjs'

const { parse } = createRequire(import.meta.url)('vue/compiler-sfc')
const V = 'frontend/src/views/'

/**
 * Pairs and what they must share. Source: the imports of each pair at base 555e1c0 (0.39.1), read by a person.
 * MUST_SHARE holds only substantive shared parts — the step frame (StepHeader, StepActionBar, StepFacts) and
 * the prediction parts (AnswerList, PredictFilters). Generic App* parts are left out: every panel uses them, so
 * they say nothing about the two paths staying one. A pair with an empty list still runs the unused-import check
 * and the only-one-side report. Panels are wired through registries: data/kinds.ts (panel, prepPanel,
 * trainContext, predictPanel) and ml/metric-panels.ts (cluster panels).
 */
export const PAIRS = [
  {
    name: 'data',
    tabular: V + 'data/TabularPanel.vue',
    image: V + 'data/ImagePanel.vue',
    share: ['StepHeader', 'StepActionBar', 'StepFacts'], // StepChecklist became StepActionBar (#52 step 2); StepFacts is the stage-3 count row
  },
  {
    name: 'preprocess',
    tabular: V + 'preprocess/TabularPrepPanel.vue',
    image: V + 'preprocess/ImagePrepPanel.vue',
    share: [], // only App* parts are common at base
  },
  {
    name: 'train',
    tabular: V + 'train/TabularTrainContext.vue',
    image: V + 'train/ImageTrainContext.vue',
    share: [], // only AppBadge is common at base
  },
  {
    name: 'predict',
    tabular: V + 'predict/TabularPredictPanel.vue',
    image: V + 'predict/ImagePredictPanel.vue',
    share: ['AnswerList', 'PredictFilters', 'StepActionBar'],
  },
  {
    name: 'cluster results',
    tabular: V + 'results/panels/ClusterResultPanel.vue',
    image: V + 'results/panels/ImageClusterPanel.vue',
    share: [], // only AppButton is common at base
  },
]

const pascal = (tag) => tag.replace(/(^|-)(\w)/g, (_, __, c) => c.toUpperCase())

/** Pure: .vue text → { imported, used } component name sets, or null. */
export function partsOf(text) {
  if (text === null) return null
  const imported = new Set()
  for (const m of text.matchAll(/(?:from\s+|import\(\s*)'([^']+\.vue)'/g))
    imported.add(posix.basename(m[1], '.vue'))
  const used = new Set()
  const { descriptor } = parse(text)
  const walk = (n) => {
    if (n.type === 1) used.add(pascal(n.tag))
    for (const c of n.children ?? []) walk(c)
  }
  if (descriptor.template && descriptor.template.ast) walk(descriptor.template.ast)
  return { imported, used }
}

/** Pure: pair + both sides → { failures, notes }. */
export function checkPair(pair, tab, img) {
  const failures = []
  const notes = []
  if (tab === null || img === null) {
    failures.push(`[${pair.name}] panel file missing: ${tab === null ? pair.tabular : pair.image}`)
    return { failures, notes }
  }
  for (const [side, p, path] of [
    ['tabular', tab, pair.tabular],
    ['image', img, pair.image],
  ]) {
    for (const s of pair.share)
      if (!p.imported.has(s) || !p.used.has(s))
        failures.push(`[${pair.name}] shared part ${s} not used by ${path}`)
    for (const s of p.imported)
      if (!p.used.has(s))
        failures.push(`[${pair.name}] ${side} imports ${s} without using it: ${path}`)
  }
  const real = (p) => new Set([...p.imported].filter((x) => p.used.has(x)))
  const t = real(tab)
  const i = real(img)
  const only = (a, b) => [...a].filter((x) => !b.has(x)).sort()
  notes.push(
    `[${pair.name}] tabular only: ${only(t, i).join(', ') || '-'} | image only: ${only(i, t).join(', ') || '-'}`,
  )
  return { failures, notes }
}

const PATH_FILE = /^frontend\/src\/views\/.*\/(Tabular|Image)[^/]*\.vue$/

/** Pure: base and work file lists → new per-path files. */
export function newPathFiles(baseFiles, workFiles) {
  const b = new Set(baseFiles)
  return workFiles
    .filter((p) => PATH_FILE.test(p) && !b.has(p))
    .map((p) => `new per-path file: ${p}`)
}

function main() {
  const ctx = init('parity')
  const work = reader(ctx, null)
  if (ctx.o.selfTest) {
    const p = PAIRS[3]
    const tab = partsOf(work(p.tabular))
    const img = partsOf(work(p.image))
    const without = (s, x) => ({
      imported: new Set([...s.imported].filter((y) => y !== x)),
      used: new Set([...s.used].filter((y) => y !== x)),
    })
    const importedOnly = (s, x) => ({
      imported: s.imported,
      used: new Set([...s.used].filter((y) => y !== x)),
    })
    selfTest(ctx, [
      [
        'image predict drops AnswerList',
        () => checkPair(p, tab, without(img, 'AnswerList')).failures,
      ],
      [
        'tabular predict keeps the import of StepActionBar but not the use',
        () => checkPair(p, importedOnly(tab, 'StepActionBar'), tab).failures,
      ],
      ['panel file deleted', () => checkPair(p, null, img).failures],
      [
        'new ImageAnswerList.vue copy',
        () => newPathFiles([p.image], [p.image, V + 'predict/ImageAnswerList.vue']),
      ],
      [
        'template use parsed from source',
        () =>
          checkPair(
            { name: 'x', tabular: 'a', image: 'b', share: ['AnswerList'] },
            partsOf(
              "<script setup>import AnswerList from './AnswerList.vue'</script><template><answer-list /></template>",
            ),
            partsOf(
              "<script setup>import AnswerList from './AnswerList.vue'</script><template><p /></template>",
            ),
          ).failures,
      ],
      ['control: current predict pair', () => checkPair(p, tab, img).failures, 'silent'],
      ['control: existing per-path files', () => newPathFiles([p.image], [p.image]), 'silent'],
      ...allowCases(),
    ])
    return
  }
  const failures = []
  const notes = []
  const base = reader(ctx, ctx.base)
  for (const pair of PAIRS) {
    const r = checkPair(pair, partsOf(work(pair.tabular)), partsOf(work(pair.image)))
    failures.push(...r.failures)
    notes.push(...r.notes)
    const bt = partsOf(base(pair.tabular))
    const bi = partsOf(base(pair.image))
    if (bt && bi)
      for (const s of pair.share)
        if (!bt.used.has(s) || !bi.used.has(s))
          notes.push(`[${pair.name}] table stale at base: ${s}`)
  }
  failures.push(...newPathFiles(listFiles(ctx, ctx.base, V), listFiles(ctx, null, V)))
  finish(ctx, failures, notes)
}

main()
