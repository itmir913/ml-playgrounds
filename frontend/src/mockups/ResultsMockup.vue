<script setup lang="ts">
/**
 * 목업 — 결과 화면 리디자인 (#52). 앱 코드가 아니다. 개발 서버에서만 라우트가 선다.
 *
 * **기존 화면의 항목을 하나도 빼지 않는다.** ResultsView와 views/results/**(ChangeList ·
 * ExperimentDetail · ExperimentList · RunDetail · panels/*)의 단추·표·차트·팝오버·대화상자·안내
 * 문구를 전부 옮겼다. 문구는 실제 로케일 키, (i)는 실제 `TermPopover`다. 값은 지어낸 것이다.
 *
 * 그림으로 바꾼 자리:
 *  - 실험 기록 → 대표 점수 꺾은선(최신이 오른쪽) + 한 줄짜리 목록(최신이 위). 실제 ExperimentList처럼
 *    **순위표가 아니라 변경 이력이다** — 정렬하지 않고, 가장 좋은 실험을 따로 칠하지 않는다.
 *  - 점수 표 → 칸마다 작은 막대(가장 좋은 값은 굵게 + 막대 진하게)
 *  - 혼동 행렬 → 진하기가 개수인 열지도, 대각선은 맞힌 칸
 *  - 범주별 점수 · 특성 중요도 → 가로 막대
 *  - 손실 곡선 · 회귀 산점도 · 결정 경계 · 군집 산점도 → 가벼운 SVG
 *  - 군집 크기 → 비율 막대
 */
import { fact, panel, empty, dashedIdle, cardTitle, cardHead, dialogBox, inner, innerList, factList } from './looks'
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import './glass.css'

import AppBadge from '@/components/AppBadge.vue'
import AppButton from '@/components/AppButton.vue'
import AppPopover from '@/components/AppPopover.vue'
import TermPopover from '@/components/TermPopover.vue'
import { NO_FACTS, stepTasks } from '@/router/steps'
import MockStepFrame from './MockStepFrame.vue'

/** 결과 단계에 들어올 수 있는 사실(학습까지 마침). 할 일 목록은 등록부(stepTasks)에서 온다. */
const RESULT_FACTS = { ...NO_FACTS, datasetReady: true, targetChosen: true, featuresChosen: true, taskTypeChosen: true, algorithmsChosen: true, trainingDone: true }
const resultTasks = stepTasks('results', RESULT_FACTS)

const { t, te } = useI18n()


/* ── 목업 상태 ── */
type View = 'empty' | 'one' | 'many' | 'failed'
type Task = 'cls' | 'reg' | 'clu' | 'img'
type Replay = 'ok' | 'failed' | 'mismatch'
const view = ref<View>('many')
const task = ref<Task>('cls')
const replay = ref<Replay>('ok')
const views: { id: View; label: string }[] = [
  { id: 'empty', label: '① 실험 없음' },
  { id: 'one', label: '② 첫 실험' },
  { id: 'many', label: '③ 여러 실험 비교' },
  { id: 'failed', label: '④ 모두 실패' },
]
const tasks: { id: Task; label: string }[] = [
  { id: 'cls', label: '분류' },
  { id: 'reg', label: '회귀' },
  { id: 'clu', label: '군집(표)' },
  { id: 'img', label: '군집(사진)' },
]
const replays: { id: Replay; label: string }[] = [
  { id: 'ok', label: '다시 예측 정상' },
  { id: 'failed', label: '다시 예측 실패' },
  { id: 'mismatch', label: '점수 불일치' },
]

/* ── 지표 ── */
type Display = { name: string; format: 'percent' | 'number'; lowerBetter?: boolean }
const displays = computed<Display[]>(() => {
  if (task.value === 'cls')
    return [
      { name: 'accuracy', format: 'percent' },
      { name: 'precision', format: 'percent' },
      { name: 'recall', format: 'percent' },
      { name: 'f1', format: 'percent' },
    ]
  if (task.value === 'reg')
    return [
      { name: 'r2', format: 'number' },
      { name: 'rmse', format: 'number', lowerBetter: true },
      { name: 'mae', format: 'number', lowerBetter: true },
    ]
  return [
    { name: 'silhouette', format: 'number' },
    { name: 'inertia', format: 'number', lowerBetter: true },
  ]
})
function formulaOf(name: string, part: 'top' | 'bottom'): string {
  const key = `metricFormula.${name}.${part}`
  return te(key) ? t(key) : ''
}
function show(value: number, format: 'percent' | 'number'): string {
  return format === 'percent' ? `${(value * 100).toFixed(1)}%` : value.toFixed(2)
}

/* ── run ── */
type Run = { id: string; algorithm: string; runtime: string; values: number[]; warning?: string; params: { key: string | null; name: string; text: string }[] }
const runs = computed<Run[]>(() => {
  if (view.value === 'failed') return []
  if (task.value === 'cls')
    return [
      { id: 'a', algorithm: 'decision_tree', runtime: 'mljs', values: [0.933, 0.934, 0.933, 0.933], params: [{ key: 'hyperparams.maxDepth', name: 'maxDepth', text: '10' }, { key: 'hyperparams.minNumSamples', name: 'minNumSamples', text: '3' }] },
      { id: 'b', algorithm: 'logistic_regression', runtime: 'pyodide-sklearn', values: [0.967, 0.968, 0.967, 0.966], warning: 'client.LOGISTIC_NOT_CONVERGED', params: [{ key: 'hyperparams.C', name: 'C', text: '1' }, { key: 'hyperparams.maxIter', name: 'maxIter', text: '100' }, { key: null, name: 'solver', text: 'lbfgs' }] },
      { id: 'c', algorithm: 'naive_bayes', runtime: 'mljs', values: [0.9, 0.91, 0.9, 0.899], params: [] },
      { id: 'd', algorithm: 'neural_network', runtime: 'mljs', values: [0.867, 0.87, 0.867, 0.864], warning: 'client.NEURAL_NOT_CONVERGED', params: [{ key: 'hyperparams.maxIter', name: 'maxIter', text: '200' }] },
    ]
  if (task.value === 'reg')
    return [
      { id: 'a', algorithm: 'linear_regression', runtime: 'mljs', values: [0.82, 4.12, 3.05], params: [] },
      { id: 'b', algorithm: 'random_forest', runtime: 'pyodide-sklearn', values: [0.88, 3.4, 2.51], params: [{ key: 'hyperparams.nEstimators', name: 'nEstimators', text: '100' }] },
      { id: 'd', algorithm: 'neural_network', runtime: 'mljs', values: [0.79, 4.5, 3.3], params: [{ key: 'hyperparams.maxIter', name: 'maxIter', text: '200' }] },
    ]
  return [{ id: 'a', algorithm: 'k_means', runtime: task.value === 'img' ? 'pyodide-sklearn' : 'mljs', values: [0.553, 78.94], params: [{ key: 'hyperparams.nClusters', name: 'nClusters', text: '3' }] }]
})
const failedRuns = computed(() =>
  view.value === 'failed' || task.value === 'cls'
    ? [{ algorithm: 'svm', runtime: 'server-sklearn', target: 'species', detail: 'ValueError: The number of classes has to be greater than one; got 1 class' }]
    : [],
)
function best(i: number): number {
  const d = displays.value[i]
  const vs = runs.value.map((r) => r.values[i] ?? 0)
  return d?.lowerBetter ? Math.min(...vs) : Math.max(...vs)
}
function barRatio(i: number, value: number): number {
  const d = displays.value[i]
  if (d?.format === 'percent') return value
  const vs = runs.value.map((r) => r.values[i] ?? 0)
  const max = Math.max(...vs)
  return max === 0 ? 0 : d?.lowerBetter ? Math.min(...vs) / value : value / max
}
const opened = ref('a')
const openedRun = computed(() => runs.value.find((r) => r.id === opened.value) ?? runs.value[0])

/* ── 실험 ── */
type Exp = { index: number; when: string; headline: number | null; kind: 'first' | 'same' | 'changed' }
const experiments = computed<Exp[]>(() => {
  if (view.value === 'empty') return []
  if (view.value === 'one') return [{ index: 1, when: '2026. 12. 13. 오전 10:02', headline: 0.9, kind: 'first' }]
  const list: Exp[] = [
    { index: 1, when: '2026. 12. 13. 오전 10:02', headline: 0.9, kind: 'first' },
    { index: 2, when: '2026. 12. 13. 오전 10:09', headline: 0.9, kind: 'same' },
    { index: 3, when: '2026. 12. 13. 오전 10:21', headline: 0.933, kind: 'changed' },
    { index: 4, when: '2026. 12. 13. 오전 10:34', headline: view.value === 'failed' ? null : 0.967, kind: 'changed' },
  ]
  if (!many.value) return list
  // 실험 100개: 점수가 오르내리며 대체로 오르는 흐름. 가끔 실패(null).
  return Array.from({ length: 100 }, (_, i): Exp => ({
    index: i + 1,
    when: `2026. 12. ${1 + Math.floor(i / 9)}. 오후 ${1 + (i % 9)}:${String((i * 7) % 60).padStart(2, '0')}`,
    headline: i % 23 === 17 ? null : Math.min(0.99, 0.62 + 0.3 * (i / 99) + 0.06 * Math.sin(i * 1.7)),
    kind: i === 0 ? 'first' : i % 11 === 5 ? 'same' : 'changed',
  }))
})
const many = ref(false)
const selected = ref(4)
watch(many, (m) => (selected.value = m ? 100 : 4))
/** 기록 목록: 최신이 위. */
const listed = computed(() => [...experiments.value].reverse())
/**
 * 흐름 그래프: 실험 수와 상관없이 한 폭에 꺾은선. 점을 누르는 것은 마우스의 지름길일 뿐이고,
 * 주 조작은 아래 ‹ › 단추와 목록이다(점은 키보드로 닿지 않는다).
 */
const trend = computed(() => {
  const list = experiments.value
  const n = list.length
  const xs = (i: number) => (n === 1 ? 150 : 6 + (i * 288) / (n - 1))
  const ys = (v: number) => 58 - v * 52
  const pts = list.map((e, i) => ({ e, x: xs(i), y: e.headline === null ? null : ys(e.headline) }))
  const line = pts.filter((p) => p.y !== null).map((p) => `${p.x.toFixed(1)},${(p.y as number).toFixed(1)}`).join(' ')
  return { pts, line, r: n > 30 ? 2 : 4 }
})
function step(by: number): void {
  const i = experiments.value.findIndex((e) => e.index === selected.value) + by
  const e = experiments.value[i]
  if (e) selected.value = e.index
}
/** 고른 줄이 목록 밖이면 끌어온다 — ‹ ›나 점으로 고르면 목록이 따라온다. */
const listEl = ref<HTMLElement | null>(null)
watch(selected, async () => {
  await nextTick()
  listEl.value?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' })
})
const current = computed(() => experiments.value.find((e) => e.index === selected.value) ?? experiments.value.at(-1))
const historyOpen = ref(true)
const deleting = ref(false)
const headlineName = computed(() => displays.value[0]?.name ?? 'accuracy')

/* ── 바뀐 것 (ChangeList) ── */

/* ── 혼동 행렬 ── */
const labels = ['setosa', 'versicolor', 'virginica']
const matrix = [
  [10, 0, 0],
  [0, 9, 1],
  [0, 0, 10],
]
const cell = ref<[number, number] | null>(null)
const cellRowsOpen = ref(false)
const cellPage = ref(1)

/* ── 재생(다시 예측) 패널 ── */
const boundaryDone = ref(false)
const importanceDone = ref(false)
async function wait(): Promise<void> {
  await new Promise((r) => setTimeout(r, 900))
}
const importance = computed(() =>
  task.value === 'reg'
    ? [{ f: 'rooms', m: 0.41, s: 0.04 }, { f: 'age', m: 0.12, s: 0.02 }, { f: 'tax', m: 0.05, s: 0.01 }, { f: 'zone', m: -0.01, s: 0.01 }]
    : [{ f: 'petal_length', m: 0.32, s: 0.03 }, { f: 'petal_width', m: 0.21, s: 0.02 }, { f: 'sepal_length', m: 0.02, s: 0.01 }, { f: 'sepal_width', m: 0, s: 0 }],
)

/* ── 손실 곡선 ── */
const loss = [1.1, 0.82, 0.61, 0.47, 0.38, 0.31, 0.27, 0.24, 0.22, 0.21]
const lossPath = computed(() => loss.map((v, i) => `${(i / (loss.length - 1)) * 300},${100 - (v / 1.1) * 90}`).join(' '))

/* ── 회귀 ── */
const regPoints = Array.from({ length: 24 }, (_, i) => {
  const actual = 10 + i * 1.6
  const predicted = actual + Math.sin(i * 1.7) * 3
  return { actual, predicted }
})
const regViews = ['actualVsPredicted', 'residualVsPredicted', 'line'] as const

/* ── 결정 경계 ── */
const boundaryCells = Array.from({ length: 12 * 8 }, (_, i) => {
  const x = i % 12
  const y = Math.floor(i / 12)
  return { x, y, c: x + y < 7 ? 1 : x - y > 5 ? 3 : 2 }
})
const boundaryPoints = Array.from({ length: 30 }, (_, i) => {
  const x = (i * 37) % 120
  const y = (i * 53) % 80
  const gx = Math.floor(x / 10)
  const gy = Math.floor(y / 10)
  return { x: x + 5, y: y + 5, c: gx + gy < 7 ? 1 : gx - gy > 5 ? 3 : 2 }
})

/* ── 군집 ── */
const clusters = [
  { id: 1, size: 50, means: [5.01, 3.42, 1.46], mode: 'setosa', color: 1 },
  { id: 2, size: 62, means: [5.9, 2.75, 4.39], mode: 'versicolor', color: 2 },
  { id: 3, size: 38, means: [6.85, 3.07, 5.74], mode: 'virginica', color: 3 },
]
const clusterAxes = ['sepal_length', 'sepal_width', 'petal_length']
const openedCluster = ref<number | null>(1)
const memberPage = ref(1)
const clusterPoints = Array.from({ length: 45 }, (_, i) => {
  const c = (i % 3) + 1
  const cx = [0, 50, 150, 240][c] ?? 0
  const cy = [0, 40, 100, 60][c] ?? 0
  return { x: cx + Math.sin(i * 2.3) * 28, y: cy + Math.cos(i * 1.9) * 22, c }
})
const imagePages = ref<Record<number, number>>({ 1: 1, 2: 1, 3: 1 })

/* 공통 모양 — StepsMockup과 같다 */
const seg = 'rounded-field px-3 py-1 font-bold'
const linkBtn = 'flex items-center gap-1 rounded-control py-2.5 text-brand underline decoration-dotted underline-offset-4 hover:text-brand-strong'
const chart = (n: number): string => `var(--color-chart-${n})`
const chartSoft = (n: number): string => `var(--color-chart-${n}-soft)`
</script>

<template>
  <div class="flex min-h-full flex-col">
    <!-- 목업 전용 -->
    <div data-mock-strip class="mx-4 mt-4 flex flex-wrap items-center gap-2 rounded-field border border-dashed border-line-strong px-3 py-2 sm:mx-5">
      <span class="font-bold text-ink-soft">목업 상태</span>
      <button v-for="s in views" :key="s.id" type="button" :class="[seg, view === s.id ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="view = s.id; selected = 4">{{ s.label }}</button>
      <button v-if="view === 'many'" type="button" :class="[seg, many ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="many = !many">실험 100개</button>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <button v-for="s in tasks" :key="s.id" type="button" :class="[seg, task === s.id ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="task = s.id; opened = 'a'">{{ s.label }}</button>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <button v-for="s in replays" :key="s.id" type="button" :class="[seg, replay === s.id ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="replay = s.id">{{ s.label }}</button>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <!-- 전부 켬: 이 화면에서 동시에 켤 수 있는 조건부(문구·경고·잠김 이유·배지·진행 막대 등)를 다 켠다. 배타적인 분기는 가장 긴 쪽 -->
      <button type="button" :class="[seg, 'text-ink-soft']" @click="view = 'many'; many = true; selected = 4">전부 켬</button>
    </div>

    <MockStepFrame
      thumb-below
      below-min="min-h-61.5"
      :title="t('steps.results.label')"
      :purpose="t('steps.results.purpose')"
      :tasks="resultTasks"
      :task="experiments.length === 0 ? t('results.emptyReason') : undefined"
    >
      <template #actions>
        <AppButton v-if="experiments.length > 0" variant="secondary" @click="deleting = true">{{ t('results.deleteExperiment') }} ({{ t('results.experimentName', { index: selected }) }})</AppButton>
        <AppButton>{{ experiments.length === 0 ? t('steps.train.label') : t('steps.predict.label') }} →</AppButton>
      </template>

      <!-- ② 한눈 요약 -->
      <template v-if="experiments.length > 0" #facts>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('results.experiment') }}</dt>
          <dd class="text-2xl font-bold tabular-nums">{{ t('results.experimentCount', experiments.length) }}</dd>
        </div>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t(`metrics.${headlineName}`) }}</dt>
          <dd class="text-2xl font-bold tabular-nums" :class="current?.headline == null ? 'text-ink-faint' : 'text-positive'">
            {{ current?.headline == null ? t('meta.none') : show(current.headline, 'percent') }}
          </dd>
        </div>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('results.model') }}</dt>
          <dd class="text-2xl font-bold tabular-nums">{{ t('meta.countUnit', { count: runs.length }) }}</dd>
        </div>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('results.failedTitle', failedRuns.length) }}</dt>
          <dd class="text-2xl font-bold tabular-nums" :class="failedRuns.length ? 'text-danger' : 'text-ink-faint'">{{ failedRuns.length }}</dd>
        </div>
      </template>

      <!-- 빈 상태 (AppEmpty와 같은 두 문장) -->
      <div v-if="experiments.length === 0" data-kind="empty" :class="[empty, dashedIdle]">
        <svg viewBox="0 0 120 60" class="h-16 w-32" aria-hidden="true">
          <rect v-for="i in 5" :key="i" :x="i * 22 - 14" :y="60 - i * 10" width="14" :height="i * 10" rx="3" fill="var(--color-line-strong)" />
        </svg>
        <p class="text-lg font-bold">{{ t('results.emptyReason') }}</p>
        <p class="text-ink-soft">{{ t('results.emptyNext') }}</p>
      </div>

      <!-- ③ 작업판: 왼쪽 실험 기록, 오른쪽 고른 실험 -->
      <div v-else class="flex flex-col gap-5" >
        <details :open="historyOpen" data-kind="panel" :class="panel" @toggle="historyOpen = ($event.target as HTMLDetailsElement).open">
          <summary class="cursor-pointer font-bold text-ink-soft">
            {{ t('results.experimentTitle') }}
            <span v-if="!historyOpen && current" class="ml-1 text-ink">{{ t('results.experimentName', { index: current.index }) }}</span>
          </summary>
          <!-- 그림: 대표 점수의 흐름(꺾은선). 실험이 몇 개든 한 폭. 최신이 오른쪽, 고른 실험은 큰 점, 실패는 아래 ✕ -->
          <svg viewBox="0 0 300 70" class="mt-3 w-full rounded-panel bg-surface-sunken" role="img" :aria-label="t('results.experimentTitle')">
            <polyline :points="trend.line" fill="none" stroke="var(--color-brand-line)" stroke-width="2" />
            <template v-for="p in trend.pts" :key="p.e.index">
              <text v-if="p.y === null" :x="p.x" y="68" text-anchor="middle" font-size="8" fill="var(--color-danger)">✕</text>
              <circle
                v-else
                :cx="p.x"
                :cy="p.y"
                :r="p.e.index === selected ? 5 : trend.r"
                :fill="p.e.index === selected ? 'var(--color-brand)' : 'var(--color-brand-line)'"
                class="cursor-pointer"
                @click="selected = p.e.index"
              >
                <title>{{ t('results.experimentName', { index: p.e.index }) }}</title>
              </circle>
            </template>
          </svg>
          <!-- 고른 실험 앞뒤로 넘기기 — 꺾은선의 점 대신 키보드·스크린 리더가 쓰는 주 조작. 이름은 갈 곳의 실험 이름 -->
          <div class="mt-2 flex flex-wrap items-center gap-2">
            <AppButton variant="secondary" :disabled="selected === experiments[0]?.index" :aria-label="t('results.experimentName', { index: selected - 1 })" @click="step(-1)">‹</AppButton>
            <span class="grow text-center font-bold tabular-nums">{{ t('results.experimentName', { index: selected }) }} / {{ experiments.length }}</span>
            <AppButton variant="secondary" :disabled="selected === experiments.at(-1)?.index" :aria-label="t('results.experimentName', { index: selected + 1 })" @click="step(1)">›</AppButton>
          </div>
          <!-- 목록: 한 줄짜리 행, 최신이 위, 정렬하지 않는다. 정해진 높이 안에서 스크롤, 막대는 행 안의 얇은 선 -->
          <ul ref="listEl" class="mt-2 flex max-h-96 flex-col overflow-y-auto rounded-panel border border-line">
            <li v-for="e in listed" :key="e.index" class="border-b border-line last:border-b-0">
              <button
                type="button"
                class="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2 text-left"
                :class="e.index === selected ? 'bg-brand-soft' : 'hover:bg-surface-sunken'"
                :aria-pressed="e.index === selected"
                @click="selected = e.index"
              >
                <span class="font-bold tabular-nums">{{ t('results.experimentName', { index: e.index }) }}</span>
                <span v-if="e.headline !== null" class="h-1.5 rounded-full bg-surface-sunken"><span class="block h-full rounded-full bg-brand-line" :style="{ width: `${e.headline * 100}%` }" /></span>
                <span v-else class="col-span-2 break-keep text-danger">{{ t('results.noSuccess') }}</span>
                <span v-if="e.headline !== null" class="tabular-nums text-ink-soft">{{ show(e.headline, 'percent') }}</span>
                <span class="col-span-3 text-ink-faint">{{ e.when }}</span>
              </button>
            </li>
          </ul>
        </details>

        <div v-if="current" class="flex min-w-0 flex-1 flex-col gap-5">
          <div :class="cardHead">
            <h3 :class="cardTitle">{{ t('results.experimentName', { index: current.index }) }}</h3>
          </div>

          <!-- 바뀐 것 -->
          <section data-kind="panel" :class="panel">
            <h3 :class="[cardTitle, 'text-ink-soft']">{{ t('results.changeTitle') }}</h3>
            <AppBadge v-if="current.kind === 'first'" class="self-start">{{ t('results.firstRun') }}</AppBadge>
            <AppBadge v-else-if="current.kind === 'same'" class="self-start break-keep">{{ t('results.noChange') }}</AppBadge>
            <ul v-else class="flex list-outside list-disc flex-col gap-3 pl-5 marker:text-ink-faint">
              <li><div class="flex flex-wrap items-baseline gap-x-2 gap-y-1.5">
                <AppBadge>{{ t(`algorithms.${'decision_tree'}`) }}</AppBadge>
                <AppBadge>{{ t(`runtimes.${'mljs'}`) }}</AppBadge>
                <AppBadge>{{ t('hyperparams.maxDepth') }}</AppBadge>
                <span class="font-bold tabular-nums">{{ t('results.change', { from: '5', to: '10' }) }}</span>
              </div></li>
              <li><div class="flex flex-wrap items-baseline gap-x-2 gap-y-1.5">
                <AppBadge>{{ t('preprocess.tabular.scaling') }}</AppBadge>
                <span>{{ t('results.change', { from: t('meta.none'), to: t('meta.countUnit', { count: 2 }) }) }}</span>
              </div></li>
              <li><div class="flex flex-wrap items-baseline gap-x-2 gap-y-1.5">
                <AppBadge>{{ t('preprocess.tabular.columnOverrides') }}</AppBadge>
                <span>{{ t('results.changedColumnsNamed', 1, { named: { count: 1, names: 'species' } }) }}</span>
              </div></li>
              <li><div class="flex flex-wrap items-baseline gap-x-2 gap-y-1.5">
                <AppBadge>{{ t('preprocess.tabular.missing') }}</AppBadge>
                <span>{{ t('results.changedColumns', 3, { named: { count: 3 } }) }}</span>
                <AppPopover size="wide" side="top">
                  <template #trigger="{ open }">
                    <button type="button" :class="linkBtn" :aria-expanded="open">{{ t('results.whatChanged') }} ⓘ</button>
                  </template>
                  <h4 class="font-bold">{{ t('preprocess.tabular.missing') }}</h4>
                  <ul class="mt-2 flex flex-wrap gap-1.5"><li v-for="n in ['age', 'fare', 'deck']" :key="n"><AppBadge>{{ n }}</AppBadge></li></ul>
                </AppPopover>
              </div></li>
              <li><div class="flex flex-wrap items-baseline gap-x-2 gap-y-1.5">
                <AppBadge>{{ t('preprocess.tabular.roleFeature') }}</AppBadge>
                <span>{{ t('results.change', { from: t('meta.countUnit', { count: 2 }), to: t('meta.countUnit', { count: 4 }) }) }}</span>
                <AppPopover size="wide" side="top">
                  <template #trigger="{ open }">
                    <button type="button" :class="linkBtn" :aria-expanded="open">{{ t('results.whatChanged') }} ⓘ</button>
                  </template>
                  <div class="grid gap-3 sm:grid-cols-2">
                  <h4 class="font-bold sm:col-span-2">{{ t('preprocess.tabular.roleFeature') }}</h4>
                  <div class="rounded-panel border-l-4 border-positive pl-3">
                    <p class="font-bold text-positive">+ {{ t('results.membersAdded') }}</p>
                    <ul class="mt-1 flex flex-wrap gap-1.5"><li v-for="n in ['petal_length', 'petal_width']" :key="n"><AppBadge>{{ n }}</AppBadge></li></ul>
                  </div>
                  <div class="rounded-panel border-l-4 border-danger pl-3">
                    <p class="font-bold text-danger">− {{ t('results.membersRemoved') }}</p>
                    <ul class="mt-1 flex flex-wrap gap-1.5"><li><AppBadge>{{ t('predict.modelName', { algorithm: t('algorithms.knn'), runtime: t('runtimes.mljs') }) }}</AppBadge></li></ul>
                  </div>
                  </div>
                </AppPopover>
              </div></li>
              <li><div class="flex flex-wrap items-baseline gap-x-2 gap-y-1.5">
                <AppBadge>{{ t('results.unknownChange', { path: 'settings.future.option' }) }}</AppBadge>
              </div></li>
            </ul>
          </section>

          <!-- 점수 -->
          <section v-if="runs.length > 0" data-kind="panel" :class="panel">
            <div>
              <h3 :class="[cardTitle, 'text-ink-soft']">{{ t('results.scoreTitle') }}</h3>
              <p class="text-ink-faint">{{ t('results.detailLead') }}</p>
            </div>
            <!-- 모델 = 줄(누르면 아래에 속이 열림), 지표 = 머리글 옆 (i) + 칸 안의 막대 -->
            <div class="overflow-x-auto rounded-panel border border-line">
              <table class="w-full tabular-nums text-left [&_th]:text-left">
                <thead>
                  <tr class="bg-surface-sunken text-left">
                    <th class="px-3 py-2">{{ t('results.model') }} · {{ t('results.where') }}</th>
                    <th v-for="d in displays" :key="d.name" class="px-3 py-2 whitespace-nowrap">
                      <span class="inline-flex items-center gap-1">
                        <TermPopover :title="t(`metrics.${d.name}`)" :body="t(`metricHelp.${d.name}`)" :numerator="formulaOf(d.name, 'top')" :denominator="formulaOf(d.name, 'bottom')" />
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="run in runs" :key="run.id" class="border-t border-line" :class="run.id === openedRun?.id ? 'bg-brand-soft' : ''">
                    <td class="px-3 py-2">
                      <button type="button" class="flex flex-col items-start text-left font-bold break-keep hover:underline" :aria-pressed="run.id === openedRun?.id" @click="opened = run.id">
                        {{ t(`algorithms.${run.algorithm}`) }}
                        <span class="flex items-center gap-2 font-normal text-ink-soft"><AppBadge class="whitespace-nowrap">{{ t(`runtimes.${run.runtime}`) }}</AppBadge><span v-if="run.warning" class="font-bold text-caution">⚠</span></span>
                      </button>
                    </td>
                    <td v-for="(d, i) in displays" :key="d.name" class="min-w-24 px-3 py-2">
                      <span :class="run.values[i] === best(i) ? 'font-bold text-ink' : 'text-ink-soft'">{{ show(run.values[i] ?? 0, d.format) }}</span>
                      <span class="mt-1 block h-1.5 rounded-full bg-surface-sunken"><span class="block h-full rounded-full" :class="run.values[i] === best(i) ? 'bg-brand' : 'bg-brand-line'" :style="{ width: `${barRatio(i, run.values[i] ?? 0) * 100}%` }" /></span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-if="task === 'clu'" class="text-ink-faint">{{ t('results.tabular.silhouetteSampled', { used: 2000, total: 8124 }) }}</p>
            <p v-if="task === 'img'" class="text-ink-faint">{{ t('results.image.silhouetteSampled', { used: 500, total: 1200 }) }}</p>
          </section>

          <section v-else data-kind="panel" :class="[panel, 'border-danger/40 break-keep']">
            <p class="font-bold">{{ t('results.noSuccess') }}</p>
            <p class="text-ink-soft">{{ t('results.noSuccessNext') }}</p>
          </section>

          <!-- 고른 run의 속 -->
          <div v-if="openedRun" class="overflow-hidden rounded-card border border-brand-line shadow-card">
            <div class="flex flex-wrap items-baseline gap-x-2 bg-brand-soft px-4 py-3">
              <h3 :class="cardTitle">{{ t('results.detailFor', { model: t(`algorithms.${openedRun.algorithm}`) }) }}</h3>
              <span class="text-ink-soft">{{ t(`runtimes.${openedRun.runtime}`) }}</span>
            </div>
            <div class="flex flex-col gap-5 bg-surface p-4 sm:p-5">
              <p v-if="openedRun.warning" class="font-bold text-caution break-keep">{{ t(openedRun.warning) }}</p>

              <section class="flex flex-col gap-2">
                <h4 class="font-bold">{{ t('results.paramTitle') }}</h4>
                <p v-if="openedRun.params.length === 0" class="text-ink-soft">{{ t('train.noTuning') }}</p>
                <dl v-else class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3" :class="factList">
                  <div v-for="p in openedRun.params" :key="p.name" data-kind="fact" :class="fact">
                    <dt class="text-ink-soft">{{ p.key ? t(p.key) : p.name }}</dt>
                    <dd class="text-xl font-bold tabular-nums">{{ p.text }}</dd>
                  </div>
                </dl>
              </section>

              <!-- ═══ 분류 ═══ -->
              <template v-if="task === 'cls'">
                <!-- 범주별 점수 -->
                <section class="flex flex-col gap-2">
                  <h4 class="font-bold">{{ t('results.perClass') }}</h4>
                  <div class="overflow-x-auto rounded-panel border border-line">
                    <table class="w-full tabular-nums text-left [&_th]:text-left">
                      <thead>
                        <tr class="bg-surface-sunken text-left">
                          <th class="px-3 py-2">{{ t('results.label') }}</th>
                          <th class="px-3 py-2 whitespace-nowrap"><TermPopover :title="t('metrics.precision')" :body="t('metricHelp.precision')" :numerator="t('metricFormula.precision.top')" :denominator="t('metricFormula.precision.bottom')" /></th>
                          <th class="px-3 py-2 whitespace-nowrap"><TermPopover :title="t('metrics.recall')" :body="t('metricHelp.recall')" :numerator="t('metricFormula.recall.top')" :denominator="t('metricFormula.recall.bottom')" /></th>
                          <th class="px-3 py-2 whitespace-nowrap"><TermPopover :title="t('metrics.specificity')" :body="t('metricHelp.specificity')" :numerator="t('metricFormula.specificity.top')" :denominator="t('metricFormula.specificity.bottom')" /></th>
                          <th class="px-3 py-2 whitespace-nowrap"><TermPopover :title="t('metrics.f1')" :body="t('metricHelp.f1')" :numerator="t('metricFormula.f1.top')" :denominator="t('metricFormula.f1.bottom')" /></th>
                          <th class="px-3 py-2 whitespace-nowrap"><TermPopover :title="t('results.support')" :body="t('metricHelp.support')" /></th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr v-for="(l, i) in labels" :key="l" class="border-t border-line">
                          <td class="px-3 py-2 font-bold"><span class="inline-flex items-center gap-2"><span class="size-3 rounded-full" :style="{ background: chart(i + 1) }" />{{ l }}</span></td>
                          <td v-for="j in 4" :key="j" class="min-w-20 px-3 py-2">
                            {{ [100, 90, 95][i]! - (j - 1) * 2 }}%
                            <span class="mt-1 block h-1.5 rounded-full bg-surface-sunken"><span class="block h-full rounded-full" :style="{ width: `${[100, 90, 95][i]! - (j - 1) * 2}%`, background: chart(i + 1) }" /></span>
                          </td>
                          <td class="px-3 py-2">10</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </section>

                <!-- 혼동 행렬: 열지도 -->
                <section class="flex flex-col gap-2">
                  <h4 class="font-bold">{{ t('results.confusion') }}</h4>
                  <p class="text-ink-soft break-keep">{{ t('results.confusionLead') }}</p>
                  <div class="overflow-x-auto">
                    <table class="border-separate border-spacing-1 text-left [&_th]:text-left">
                      <thead>
                        <tr><th :rowspan="2" class="align-bottom text-left text-ink-soft">{{ t('results.actual') }}</th><th :colspan="3" class="text-ink-soft">{{ t('results.cellPredicted') }}</th></tr>
                        <tr><th v-for="l in labels" :key="l" class="px-2 font-normal whitespace-nowrap">{{ l }}</th></tr>
                      </thead>
                      <tbody>
                        <tr v-for="(row, r) in matrix" :key="r">
                          <th class="pr-2 text-left font-normal whitespace-nowrap">{{ labels[r] }}</th>
                          <td v-for="(count, c) in row" :key="c" class="p-0">
                            <AppPopover side="top">
                              <template #trigger="{ open }">
                                <button
                                  type="button"
                                  :aria-expanded="open"
                                  class="grid size-16 place-items-center rounded-panel border-2 text-lg font-bold tabular-nums sm:size-20"
                                  :class="[r === c ? 'border-positive' : count > 0 ? 'border-danger' : 'border-transparent', cell?.[0] === r && cell?.[1] === c ? 'ring-2 ring-brand' : '']"
                                  :style="{ background: `color-mix(in oklch, var(--color-brand) ${count * 8}%, var(--color-surface-sunken))`, color: count > 5 ? 'var(--color-ink-invert)' : 'var(--color-ink)' }"
                                  @click="cell = [r, c]; cellRowsOpen = false"
                                >{{ count }}</button>
                              </template>
                              <template #default="{ close }">
                                <div class="flex flex-col gap-2 text-left font-normal">
                                  <h4 class="font-bold">{{ t('results.cellTitle') }}</h4>
                                  <dl class="grid grid-cols-[auto_1fr] items-center gap-2">
                                    <dt><AppBadge>{{ t('results.cellActual') }}</AppBadge></dt><dd class="font-bold">{{ labels[r] }}</dd>
                                    <dt><AppBadge>{{ t('results.cellPredicted') }}</AppBadge></dt><dd class="font-bold">{{ labels[c] }}</dd>
                                    <dt><AppBadge>{{ t('results.cellCount') }}</AppBadge></dt><dd class="font-bold tabular-nums">{{ count }}</dd>
                                  </dl>
                                  <p :class="r === c ? 'text-positive' : 'text-danger'">{{ r === c ? t('results.cellCorrect') : t('results.cellWrong') }}</p>
                                  <AppButton variant="secondary" :action="async () => { await wait(); cellRowsOpen = true; close() }">
                                    {{ t('results.cellRowsOpen', { count }) }}
                                    <template #pending>{{ t('results.replay.computing') }}</template>
                                  </AppButton>
                                </div>
                              </template>
                            </AppPopover>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <p v-if="replay === 'mismatch'" class="text-caution">{{ t('results.cellRowsMismatch') }}</p>
                  <p v-if="replay === 'failed'" class="text-ink-soft">{{ t('results.replay.failed') }}</p>
                  <div v-if="cell && cellRowsOpen && replay === 'ok'" class="flex flex-col gap-2">
                    <h4 class="font-bold">{{ t('results.cellRowsTitle') }}</h4>
                    <p class="flex flex-wrap gap-2"><AppBadge>{{ t('results.cellActual') }}</AppBadge>{{ labels[cell[0]] }} <AppBadge>{{ t('results.cellPredicted') }}</AppBadge>{{ labels[cell[1]] }}</p>
                    <div class="overflow-x-auto rounded-panel border border-line">
                      <table class="data-table w-full">
                        <thead><tr><th>{{ t('results.cellRowNumber') }}</th><th v-for="a in clusterAxes" :key="a">{{ a }}</th></tr></thead>
                        <tbody><tr v-for="n in 5" :key="n"><td class="tabular-nums">{{ n * 3 + cellPage * 10 }}</td><td>5.1</td><td>3.5</td><td>1.4</td></tr></tbody>
                      </table>
                    </div>
                    <p class="text-ink-faint">{{ t('results.cellRowsCount', { total: 9, shown: 5 }) }}</p>
                    <div class="flex items-center gap-2">
                      <AppButton variant="secondary" @click="cellPage = Math.max(1, cellPage - 1)">{{ t('common.prevPage') }}</AppButton>
                      <span class="tabular-nums">{{ cellPage }} / 2</span>
                      <AppButton variant="secondary" @click="cellPage = Math.min(2, cellPage + 1)">{{ t('common.nextPage') }}</AppButton>
                    </div>
                  </div>
                </section>

                <!-- 결정 경계 -->
                <section class="flex flex-col gap-2">
                  <h4 class="font-bold">{{ t('results.boundary.title') }}</h4>
                  <p class="text-ink-soft break-keep">{{ t('results.boundary.lead') }}</p>
                  <AppButton v-if="!boundaryDone" variant="secondary" class="self-start" :action="async () => { await wait(); boundaryDone = true }">
                    {{ t('results.replay.start') }}
                    <template #pending>{{ t('results.replay.computing') }}</template>
                  </AppButton>
                  <p v-else-if="replay === 'failed'" class="text-ink-soft">{{ t('results.replay.failed') }}</p>
                  <p v-else-if="replay === 'mismatch'" class="text-caution">{{ t('results.boundary.mismatch') }}</p>
                  <template v-else>
                    <svg viewBox="0 0 120 80" class="w-full max-w-xl rounded-panel" role="img" :aria-label="t('results.boundary.title')">
                      <rect v-for="(b, i) in boundaryCells" :key="i" :x="b.x * 10" :y="b.y * 10" width="10" height="10" :fill="chartSoft(b.c)" />
                      <circle v-for="(p, i) in boundaryPoints" :key="'p' + i" :cx="p.x" :cy="p.y" r="1.8" :fill="chart(i % 9 === 0 ? (p.c % 3) + 1 : p.c)" stroke="var(--color-surface)" stroke-width="0.4">
                        <title>{{ t('data.charts.scatter.point', { name: labels[p.c - 1], x: p.x, y: p.y }) }}</title>
                      </circle>
                    </svg>
                    <p class="sr-only">{{ t('data.charts.scatter.pointMany', { count: 3, name: 'setosa', x: 1.4, y: 0.2 }) }}</p>
                    <p class="text-ink-faint">{{ t('results.boundary.rows', { count: 30 }) }} {{ t('data.charts.scatter.merged') }}</p>
                  </template>
                </section>
              </template>

              <!-- ═══ 회귀 ═══ -->
              <section v-if="task === 'reg'" class="flex flex-col gap-2">
                <h4 class="font-bold">{{ t('results.regression.title') }}</h4>
                <p v-if="replay === 'mismatch'" class="text-caution">{{ t('results.regression.mismatch') }}</p>
                <p v-else-if="replay === 'failed'" class="text-ink-soft">{{ t('results.replay.failed') }}</p>
                <template v-else>
                  <p class="text-ink-soft break-keep">{{ t('results.regression.lead') }}</p>
                  <div class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                    <figure v-for="v in regViews" :key="v" data-kind="fact" :class="fact">
                      <figcaption class="font-bold break-keep">
                        {{ v === 'actualVsPredicted' ? t('results.regression.actualVsPredicted') : v === 'residualVsPredicted' ? t('results.regression.residualVsPredicted') : t('results.regression.line', { feature: 'rooms' }) }}
                      </figcaption>
                      <svg
                        viewBox="0 0 110 80"
                        class="mt-2 w-full"
                        role="img"
                        :aria-label="v === 'actualVsPredicted' ? t('results.regression.actualVsPredicted') : v === 'residualVsPredicted' ? t('results.regression.residualVsPredicted') : t('results.regression.line', { feature: 'rooms' })"
                      >
                        <line v-if="v === 'actualVsPredicted'" x1="5" y1="75" x2="105" y2="5" stroke="var(--color-ink-faint)" stroke-dasharray="3 2" />
                        <line v-else-if="v === 'residualVsPredicted'" x1="5" y1="40" x2="105" y2="40" stroke="var(--color-ink-faint)" stroke-dasharray="3 2" />
                        <polyline v-else points="5,70 30,55 55,38 80,25 105,12" fill="none" :stroke="chart(2)" stroke-width="2" />
                        <circle
                          v-for="(p, i) in regPoints"
                          :key="i"
                          :cx="5 + (p.predicted - 8) * 2.1"
                          :cy="v === 'residualVsPredicted' ? 40 - (p.actual - p.predicted) * 6 : 75 - (p.actual - 8) * 1.8"
                          r="1.8"
                          :fill="chart(1)"
                        />
                      </svg>
                      <p class="text-ink-faint">
                        {{ v === 'actualVsPredicted' ? t('results.regression.axisPredicted') + ' / ' + t('results.regression.axisActual') + ' · ' + t('results.regression.diagonal') : v === 'residualVsPredicted' ? t('results.regression.axisResidual') + ' · ' + t('results.regression.zero') : t('results.regression.curve') }}
                      </p>
                    </figure>
                  </div>
                  <p class="text-ink-faint">{{ t('results.regression.rows', { count: 24 }) }} {{ t('data.charts.scatter.merged') }}</p>
                </template>
              </section>

              <!-- 특성 중요도 (분류·회귀) -->
              <section v-if="task === 'cls' || task === 'reg'" class="flex flex-col gap-2">
                <h4 class="font-bold">{{ t('results.importance.title') }}</h4>
                <p class="text-ink-soft break-keep">{{ t('results.importance.lead', { count: 5 }) }}</p>
                <AppButton v-if="!importanceDone" variant="secondary" class="self-start" :action="async () => { await wait(); importanceDone = true }">
                  {{ t('results.replay.start') }}
                  <template #pending>{{ t('results.replay.measuring', { done: 2, total: 4 }) }}</template>
                </AppButton>
                <p v-else-if="replay === 'failed'" class="text-ink-soft">{{ t('results.replay.failed') }}</p>
                <p v-else-if="replay === 'mismatch'" class="text-caution">{{ t('results.importance.mismatch') }}</p>
                <template v-else>
                  <p class="text-ink-faint">{{ task === 'reg' ? t('results.importance.axisR2') : t('results.importance.axisAccuracy') }}</p>
                  <ul class="flex flex-col gap-2">
                    <li v-for="f in importance" :key="f.f" class="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_3.5rem] items-center gap-2" :title="t('results.importance.point', { mean: f.m, std: f.s, feature: f.f })">
                      <span class="truncate">{{ f.f }}</span>
                      <span class="h-3 rounded-full bg-surface-sunken"><span class="block h-full rounded-full bg-chart-2" :style="{ width: `${Math.max(0, f.m) * 200}%` }" /></span>
                      <span class="text-right tabular-nums" :class="f.m <= 0 ? 'text-ink-faint' : ''">{{ f.m.toFixed(2) }}</span>
                    </li>
                  </ul>
                  <p class="text-ink-faint break-keep">{{ t('results.importance.scoreUnchanged') }}</p>
                  <p class="text-ink-faint">{{ t('results.importance.baseline', { score: '96.7%' }) }}</p>
                </template>
              </section>

              <!-- 모델이 학습한 값 -->
              <section v-if="openedRun.algorithm === 'logistic_regression' || openedRun.algorithm === 'linear_regression' || openedRun.algorithm === 'naive_bayes'" class="flex flex-col gap-2">
                <h4 class="font-bold">{{ t('results.parametersTitle') }}</h4>
                <p class="text-muted text-ink-soft">{{ t('results.parametersLead') }}</p>
                <p class="text-caution">{{ t('results.parametersScaleCaution') }}</p>
                <h5 class="font-bold">{{ openedRun.algorithm === 'naive_bayes' ? t('results.parametersMeans') : t('results.parametersCoefficients') }}</h5>
                <p v-if="openedRun.algorithm === 'naive_bayes'" class="text-ink-faint">{{ t('results.parametersVariances') }}</p>
                <div class="overflow-x-auto rounded-panel border border-line">
                  <table class="data-table w-full">
                    <thead><tr><th>{{ t('results.parametersFeature') }}</th><th>{{ task === 'reg' ? t('results.parametersValue') : 'setosa' }}</th></tr></thead>
                    <tbody>
                      <tr v-for="(a, i) in clusterAxes" :key="a">
                        <th class="text-left">{{ a }}</th>
                        <td class="tabular-nums">
                          <span class="inline-flex items-center gap-2"><span class="inline-block h-2 rounded-full" :class="i === 1 ? 'bg-danger' : 'bg-positive'" :style="{ width: `${(i + 1) * 18}px` }" />{{ i === 1 ? '−0.84' : (0.5 + i).toFixed(2) }}</span>
                        </td>
                      </tr>
                      <tr><th class="text-left">{{ t('results.parametersIntercept') }}</th><td class="tabular-nums">1.20</td></tr>
                    </tbody>
                  </table>
                </div>
              </section>

              <!-- 손실 곡선 -->
              <section v-if="openedRun.algorithm === 'neural_network'" class="flex flex-col gap-2">
                <h4 class="font-bold">{{ t('results.lossCurve') }}</h4>
                <p class="text-ink-soft break-keep">{{ t('results.lossCurveLead') }}</p>
                <svg viewBox="-24 0 334 118" class="w-full max-w-xl" role="img" :aria-label="t('results.lossCurve')">
                  <line x1="0" y1="100" x2="300" y2="100" stroke="var(--color-line-strong)" />
                  <line x1="0" y1="0" x2="0" y2="100" stroke="var(--color-line-strong)" />
                  <polyline :points="lossPath" fill="none" :stroke="chart(1)" stroke-width="2.5" />
                  <text x="150" y="116" text-anchor="middle" fill="var(--color-ink-soft)" font-size="9">{{ t('results.lossCurveEpoch') }}</text>
                  <text x="-6" y="8" text-anchor="end" fill="var(--color-ink-soft)" font-size="9">{{ t('results.lossCurveAxis') }}</text>
                </svg>
                <p class="font-bold">{{ t('results.lossCurveDescended', { epochs: 200, loss: '0.21' }) }}</p>
                <p class="text-ink-faint">{{ t('results.lossCurveFlat', { epochs: 200 }) }}</p>
              </section>

              <!-- ═══ 군집(표) ═══ -->
              <template v-if="task === 'clu'">
                <section class="flex flex-col gap-2">
                  <h4 class="font-bold">{{ t('results.tabular.clusterScatter') }}</h4>
                  <p class="text-ink-soft">{{ t('results.tabular.clusterScatterLead') }}</p>
                  <p class="text-ink-faint">{{ t('results.tabular.clusterScatterLeadPlain') }}</p>
                  <!-- 축 고르기 — 실제 components/ClusterScatter의 X·Y <select>(특성 / 그 밖의 열 묶음) -->
                  <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <label v-for="(axis, i) in (['results.tabular.clusterAxisX', 'results.tabular.clusterAxisY'] as const)" :key="axis" class="flex items-center gap-2">
                      <span class="font-bold text-ink-soft">{{ t(axis) }}</span>
                      <select class="rounded-field border border-line-strong bg-surface px-3 py-2.5">
                        <optgroup :label="t('results.tabular.clusterAxisFeatures')">
                          <option v-for="(a, j) in clusterAxes" :key="a" :selected="i === j">{{ a }}</option>
                        </optgroup>
                        <optgroup :label="t('results.tabular.clusterAxisOthers')">
                          <option>species</option>
                        </optgroup>
                      </select>
                    </label>
                  </div>
                  <svg viewBox="0 0 300 150" class="w-full max-w-xl rounded-panel bg-surface-sunken" role="img" :aria-label="t('results.tabular.clusterScatter')">
                    <circle v-for="(p, i) in clusterPoints" :key="i" :cx="p.x + 20" :cy="p.y + 20" r="4" :fill="chart(p.c)" opacity="0.8" />
                    <text v-for="c in clusters" :key="c.id" :x="[0, 70, 170, 260][c.id]" :y="[0, 64, 124, 84][c.id]" text-anchor="middle" font-size="14" font-weight="bold" fill="var(--color-ink)">✕</text>
                  </svg>
                </section>
                <section class="flex flex-col gap-2">
                  <h4 class="font-bold">{{ t('results.tabular.clusterSummary') }}</h4>
                  <p class="text-ink-soft break-keep">{{ t('results.tabular.clusterSummaryLead') }}</p>
                  <!-- 군집 = 줄(누르면 소속 데이터), 열 머리 = 특성 이름 + (i). 크기는 비율 막대 -->
                  <div class="overflow-x-auto rounded-panel border border-line">
                    <table class="w-full tabular-nums text-left [&_th]:text-left">
                      <thead>
                        <tr class="bg-surface-sunken text-left">
                          <th class="px-3 py-2">{{ t('results.tabular.cluster') }}</th>
                          <th class="px-3 py-2">{{ t('results.tabular.clusterSize') }}</th>
                          <th v-for="a in clusterAxes" :key="a" class="px-3 py-2 whitespace-nowrap"><TermPopover :title="a" :body="t('results.tabular.clusterMeanHelp', { overall: 5.84, min: 4.3, max: 7.9 })" /></th>
                          <th class="px-3 py-2">species</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr v-for="c in clusters" :key="c.id" class="border-t border-line" :class="openedCluster === c.id ? 'bg-brand-soft' : ''">
                          <td class="px-3 py-2">
                            <button type="button" class="inline-flex items-center gap-2 py-2.5 font-bold hover:underline" :aria-pressed="openedCluster === c.id" @click="openedCluster = c.id; memberPage = 1">
                              <span class="size-3 rounded-full" :style="{ background: chart(c.color) }" />{{ t('results.clusterName', { index: c.id }) }}
                            </button>
                          </td>
                          <td class="min-w-24 px-3 py-2">{{ c.size }}<span class="mt-1 block h-1.5 rounded-full bg-surface-sunken"><span class="block h-full rounded-full" :style="{ width: `${(c.size / 150) * 100}%`, background: chart(c.color) }" /></span></td>
                          <td v-for="(m, i) in c.means" :key="i" class="px-3 py-2">{{ m }}</td>
                          <td class="px-3 py-2"><AppBadge>{{ c.mode }}</AppBadge></td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <p class="text-ink-faint">{{ t('results.tabular.clusterModeHelp', { count: 3 }) }}</p>
                </section>
                <section v-if="openedCluster" class="flex flex-col gap-2">
                  <h4 class="font-bold">{{ t('results.tabular.clusterMembers', { name: t('results.clusterName', { index: openedCluster }) }) }}</h4>
                  <p class="text-ink-soft">{{ t('results.tabular.clusterMembersLead') }}</p>
                  <div class="overflow-x-auto rounded-panel border border-line">
                    <table class="data-table w-full">
                      <thead><tr><th v-for="a in clusterAxes" :key="a">{{ a }}</th><th>species</th></tr></thead>
                      <tbody><tr v-for="n in 5" :key="n"><td class="tabular-nums">5.{{ n }}</td><td class="tabular-nums">3.{{ n }}</td><td class="tabular-nums">1.{{ n }}</td><td>{{ n === 3 ? t('meta.none') : 'setosa' }}</td></tr></tbody>
                    </table>
                  </div>
                  <p class="text-ink-faint">{{ t('results.tabular.clusterMemberCount', { total: 50, shown: 5 }) }}</p>
                  <div class="flex items-center gap-2">
                    <AppButton variant="secondary" @click="memberPage = Math.max(1, memberPage - 1)">{{ t('common.prevPage') }}</AppButton>
                    <span class="tabular-nums">{{ memberPage }} / 10</span>
                    <AppButton variant="secondary" @click="memberPage = Math.min(10, memberPage + 1)">{{ t('common.nextPage') }}</AppButton>
                  </div>
                </section>
              </template>

              <!-- ═══ 군집(사진) ═══ -->
              <div v-if="task === 'img'" class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3" :class="innerList">
                <section v-for="c in clusters" :key="c.id" data-kind="inner" :class="inner" class="bg-surface-sunken">
                  <div class="flex items-center justify-between gap-2">
                    <h4 class="flex items-center gap-2 font-bold"><span class="size-3 rounded-full" :style="{ background: chart(c.color) }" />{{ t('results.clusterName', { index: c.id }) }}</h4>
                    <AppBadge>{{ t('meta.image.count', c.id === 3 ? 0 : c.size) }}</AppBadge>
                  </div>
                  <template v-if="c.id !== 3">
                    <p class="text-ink-faint break-keep">{{ t('results.image.clusterRepresentative') }}</p>
                    <div class="grid grid-cols-4 gap-1.5">
                      <div
                        v-for="n in 8"
                        :key="n"
                        class="aspect-square rounded-control"
                        :class="n === 1 ? 'ring-2 ring-brand' : ''"
                        :style="{ background: `color-mix(in oklch, ${chart(c.color)} ${90 - n * 8}%, var(--color-surface))` }"
                        role="img"
                        :aria-label="t('results.clusterName', { index: c.id })"
                      />
                    </div>
                    <div class="flex items-center gap-2">
                      <AppButton variant="secondary" @click="imagePages[c.id] = Math.max(1, (imagePages[c.id] ?? 1) - 1)">{{ t('common.prevPage') }}</AppButton>
                      <span class="tabular-nums">{{ imagePages[c.id] }} / 4</span>
                      <AppButton variant="secondary" @click="imagePages[c.id] = Math.min(4, (imagePages[c.id] ?? 1) + 1)">{{ t('common.nextPage') }}</AppButton>
                    </div>
                  </template>
                  <p v-else class="text-ink-soft">{{ t('results.image.clusterEmpty') }}</p>
                </section>
              </div>
            </div>
          </div>

          <!-- ④ 세부: 실패한 모델 -->
          <details v-if="failedRuns.length > 0" data-kind="panel" :class="panel">
            <summary class="cursor-pointer font-bold text-danger">{{ t('results.failedTitle', failedRuns.length) }}</summary>
            <ul class="flex flex-col gap-3 border-t border-line pt-4">
              <li v-for="r in failedRuns" :key="r.algorithm" class="flex flex-col gap-1">
                <span class="font-bold">{{ t(`algorithms.${r.algorithm}`) }} <AppBadge>{{ t(`runtimes.${r.runtime}`) }}</AppBadge></span>
                <span class="text-ink-soft">{{ t('errors.TARGET_SINGLE_CLASS', { target: r.target }) }}</span>
                <details class="text-ink-faint">
                  <summary class="cursor-pointer py-2.5">{{ t('results.failureDetail') }}</summary>
                  <p class="mt-1 break-words">{{ r.detail }}</p>
                </details>
              </li>
            </ul>
          </details>
        </div>
      </div>
    </MockStepFrame>

    <!-- 지우기 대화상자 -->
    <dialog v-if="deleting" open class="fixed inset-0 z-50 m-auto w-[min(32rem,90vw)]" :class="dialogBox" data-solid>
      <h3 :class="cardTitle">{{ t('results.deleteTitle') }}</h3>
      <p class="text-ink-soft break-keep">{{ t('results.deleteLead') }}</p>
      <div class="flex justify-end gap-2">
        <AppButton variant="secondary" @click="deleting = false">{{ t('common.cancel') }}</AppButton>
        <AppButton variant="danger" @click="deleting = false">{{ t('results.deleteConfirm') }}</AppButton>
      </div>
    </dialog>
  </div>
</template>
