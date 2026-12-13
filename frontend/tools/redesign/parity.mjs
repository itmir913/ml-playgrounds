// Tabular/image parity (#52, decision 123: "the tabular and image paths do not split — a shared stretch is one
// part, no per-path copies"). For each pair of path panels below, the parts in MUST_SHARE have to be imported
// by both panels. Fails when one side lost a shared part (or a part appears in MUST_SHARE on neither side).
// Parts imported by only one side are reported, not failed — a path may own parts the other has no use for.
// Direct `.vue` imports only (static or dynamic); a part pulled in through a child is not seen.
//
// Usage (from frontend/): node tools/redesign/parity.mjs [--ref main] [--self-test]

import { posix } from 'node:path'
import { args, reader, finish, selfTest } from './lib.mjs'

const V = 'frontend/src/views/'

/**
 * Pairs and their must-share sets. Source: the imports of each pair on `main` at 0.39.1 (read by a person,
 * then written here). The panels are wired through registries: data/kinds.ts (panel, prepPanel, trainContext,
 * predictPanel) and ml/metric-panels.ts (cluster panels).
 */
export const PAIRS = [
  {
    name: 'data',
    tabular: V + 'data/TabularPanel.vue',
    image: V + 'data/ImagePanel.vue',
    share: [
      'AppBadge',
      'AppButton',
      'AppDialog',
      'AppEmpty',
      'StepActionBar',
      'StepChecklist',
      'StepHeader',
    ],
  },
  {
    name: 'preprocess',
    tabular: V + 'preprocess/TabularPrepPanel.vue',
    image: V + 'preprocess/ImagePrepPanel.vue',
    share: ['AppButton', 'AppDialog', 'AppInput'],
  },
  {
    name: 'train',
    tabular: V + 'train/TabularTrainContext.vue',
    image: V + 'train/ImageTrainContext.vue',
    share: ['AppBadge'],
  },
  {
    name: 'predict',
    tabular: V + 'predict/TabularPredictPanel.vue',
    image: V + 'predict/ImagePredictPanel.vue',
    share: ['AppButton', 'AppEmpty', 'StepActionBar', 'AnswerList', 'PredictFilters'],
  },
  {
    name: 'cluster results',
    tabular: V + 'results/panels/ClusterResultPanel.vue',
    image: V + 'results/panels/ImageClusterPanel.vue',
    share: ['AppButton'],
  },
]

export function partsOf(text) {
  if (text === null) return null
  const out = new Set()
  for (const m of text.matchAll(/(?:from\s+|import\(\s*)'([^']+\.vue)'/g))
    out.add(posix.basename(m[1], '.vue'))
  return out
}

/** Pure: pair + both import sets → { failures, notes }. */
export function checkPair(pair, tab, img) {
  const failures = []
  const notes = []
  if (tab === null || img === null) {
    failures.push(`[${pair.name}] panel file missing: ${tab === null ? pair.tabular : pair.image}`)
    return { failures, notes }
  }
  for (const s of pair.share) {
    if (!tab.has(s))
      failures.push(`[${pair.name}] shared part ${s} not imported by ${pair.tabular}`)
    if (!img.has(s)) failures.push(`[${pair.name}] shared part ${s} not imported by ${pair.image}`)
  }
  const only = (a, b) => [...a].filter((x) => !b.has(x) && !pair.share.includes(x)).sort()
  notes.push(
    `[${pair.name}] tabular only: ${only(tab, img).join(', ') || '-'} | image only: ${only(img, tab).join(', ') || '-'}`,
  )
  return { failures, notes }
}

function main() {
  const o = args()
  const work = reader(null)
  if (o.selfTest) {
    const p = PAIRS[3]
    const tab = partsOf(work(p.tabular))
    const img = partsOf(work(p.image))
    const without = (s, x) => new Set([...s].filter((y) => y !== x))
    selfTest('parity', [
      [
        'image predict drops AnswerList (its own copy instead)',
        () => checkPair(p, tab, without(img, 'AnswerList')).failures,
      ],
      [
        'tabular predict drops StepActionBar',
        () => checkPair(p, without(tab, 'StepActionBar'), img).failures,
      ],
      ['panel file deleted', () => checkPair(p, null, img).failures],
      ['control: current predict pair', () => checkPair(p, tab, img).failures, 'silent'],
    ])
    return
  }
  const failures = []
  const notes = []
  const base = reader(o.ref)
  for (const pair of PAIRS) {
    const r = checkPair(pair, partsOf(work(pair.tabular)), partsOf(work(pair.image)))
    failures.push(...r.failures)
    notes.push(...r.notes)
    // A must-share part that the base ref already lacks means the table above is stale.
    const bt = partsOf(base(pair.tabular))
    const bi = partsOf(base(pair.image))
    if (bt && bi)
      for (const s of pair.share)
        if (!bt.has(s) || !bi.has(s)) notes.push(`[${pair.name}] table stale on ${o.ref}: ${s}`)
  }
  finish('parity', failures, notes)
}

main()
