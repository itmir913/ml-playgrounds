<script setup lang="ts">
/**
 * 목업 — 결과 화면 리디자인 (#52). 앱 코드가 아니다. 개발 서버에서만 라우트가 선다. 정본은 `APPROVED.md`.
 *
 * 구조·지표·패널 순서·잠금·표는 main(views/ResultsView.vue, views/results/**)을 따른다. 표(점수·혼동 행렬·범주별 점수·
 * 학습한 값·군집)는 main과 같은 `AppTable`이고, 숫자 칸·색 막대 같은 표시를 더하지 않는다. main과 다른 것은 아래 둘뿐이다 —
 * 그림(차트) 자리가 SVG 대역이라는 것, 과제별 분기가 그림용 상태 단추로 선다는 것.
 * 문구는 실제 로케일 키, (i)는 실제 `TermPopover`다. 값은 지어낸 것이다.
 *  - 점수 표 열은 `METRIC_DISPLAY`(분류는 정확도·F1), 줄을 누르면 그 모델의 속이 열린다(main처럼).
 *  - 패널 순서는 `ml/metric-panels.ts` 등록부 순서다. 실제 화면은 등록부를 그대로 돈다 — 여기의 과제별 분기는 그림용이다.
 *  - 차트는 실제 화면에서 지금의 Chart.js 부품을 그대로 쓴다. 여기 그림은 자리만 보이는 대역이다(축·범례·툴팁·점 묶기·나머지 안내문은 부품의 몫).
 *    표인 것(혼동 행렬·범주별 점수·학습한 값·군집 요약)은 대역이 아니라 main의 표 그대로다.
 *  - 실험 기록은 변경 이력(최신이 위) 목록이다. 꺾은선 차트는 두지 않는다.
 * main에 없던 개선안(4열 점수 표, 패널 재배열, ‹ › 넘기기 등)은 `redesign-candidates/results/`에 보관했다.
 */
import { fact, panel, cardTitle, cardHead, dialogBox, inner, innerList, factValue } from './looks'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useFormat } from '@/composables/useFormat'
import { isWeakestPerClass, weakestPerClass } from '@/ml/results'

import './glass.css'

import MockChangeList from './MockChangeList.vue'
import AppBadge from '@/components/AppBadge.vue'
import AppEmpty from '@/components/AppEmpty.vue'
import AppButton from '@/components/AppButton.vue'
import AppPopover from '@/components/AppPopover.vue'
import AppTable from '@/components/AppTable.vue'
import TermPopover from '@/components/TermPopover.vue'
import MockStepFrame from './MockStepFrame.vue'

const { t, te } = useI18n()
const format = useFormat()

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
type Run = {
  id: string
  algorithm: string
  runtime: string
  values: number[]
  warning?: string
  params: { key: string | null; name: string; text: string }[]
}
const runs = computed<Run[]>(() => {
  if (view.value === 'failed') return []
  if (task.value === 'cls')
    return [
      {
        id: 'a',
        algorithm: 'decision_tree',
        runtime: 'mljs',
        values: [0.933, 0.933],
        params: [
          { key: 'hyperparams.maxDepth', name: 'maxDepth', text: '10' },
          { key: 'hyperparams.minNumSamples', name: 'minNumSamples', text: '3' },
        ],
      },
      {
        id: 'b',
        algorithm: 'logistic_regression',
        runtime: 'pyodide-sklearn',
        values: [0.967, 0.966],
        warning: 'client.LOGISTIC_NOT_CONVERGED',
        params: [
          { key: 'hyperparams.C', name: 'C', text: '1' },
          { key: 'hyperparams.maxIter', name: 'maxIter', text: '100' },
          { key: null, name: 'solver', text: 'lbfgs' },
        ],
      },
      { id: 'c', algorithm: 'naive_bayes', runtime: 'mljs', values: [0.9, 0.899], params: [] },
      {
        id: 'd',
        algorithm: 'neural_network',
        runtime: 'mljs',
        values: [0.867, 0.864],
        warning: 'client.NEURAL_NOT_CONVERGED',
        params: [{ key: 'hyperparams.maxIter', name: 'maxIter', text: '200' }],
      },
    ]
  if (task.value === 'reg')
    return [
      {
        id: 'a',
        algorithm: 'linear_regression',
        runtime: 'mljs',
        values: [0.82, 4.12, 3.05],
        params: [],
      },
      {
        id: 'b',
        algorithm: 'random_forest',
        runtime: 'pyodide-sklearn',
        values: [0.88, 3.4, 2.51],
        params: [{ key: 'hyperparams.nEstimators', name: 'nEstimators', text: '100' }],
      },
      {
        id: 'd',
        algorithm: 'neural_network',
        runtime: 'mljs',
        values: [0.79, 4.5, 3.3],
        params: [{ key: 'hyperparams.maxIter', name: 'maxIter', text: '200' }],
      },
    ]
  return [
    {
      id: 'a',
      algorithm: 'k_means',
      runtime: task.value === 'img' ? 'pyodide-sklearn' : 'mljs',
      values: [0.553, 78.94],
      params: [{ key: 'hyperparams.nClusters', name: 'nClusters', text: '3' }],
    },
  ]
})
const failedRuns = computed(() =>
  view.value === 'failed' || task.value === 'cls'
    ? [
        {
          algorithm: 'svm',
          runtime: 'server-sklearn',
          target: 'species',
          detail: 'ValueError: The number of classes has to be greater than one; got 1 class',
        },
      ]
    : [],
)
/** main `bestByMetric`처럼: 모델이 둘 이상이고 값이 갈릴 때만 가장 좋은 값. 아니면 null. */
function best(i: number): number | null {
  const d = displays.value[i]
  const vs = runs.value.map((r) => r.values[i]).filter((v): v is number => v !== undefined)
  if (vs.length < 2 || vs.every((v) => v === vs[0])) return null
  return d?.lowerBetter ? Math.min(...vs) : Math.max(...vs)
}
const opened = ref('a')
const openedRun = computed(() => runs.value.find((r) => r.id === opened.value) ?? runs.value[0])

/* ── 실험 ── */
type Exp = {
  index: number
  when: string
  headline: number | null
  kind: 'first' | 'same' | 'changed'
}
const experiments = computed<Exp[]>(() => {
  if (view.value === 'empty') return []
  if (view.value === 'one')
    return [{ index: 1, when: '2026. 12. 13. 오전 10:02', headline: 0.9, kind: 'first' }]
  const list: Exp[] = [
    { index: 1, when: '2026. 12. 13. 오전 10:02', headline: 0.9, kind: 'first' },
    { index: 2, when: '2026. 12. 13. 오전 10:09', headline: 0.9, kind: 'same' },
    { index: 3, when: '2026. 12. 13. 오전 10:21', headline: 0.933, kind: 'changed' },
    {
      index: 4,
      when: '2026. 12. 13. 오전 10:34',
      headline: view.value === 'failed' ? null : 0.967,
      kind: 'changed',
    },
  ]
  if (!many.value) return list
  // 실험 100개: 점수가 오르내리며 대체로 오르는 흐름. 가끔 실패(null).
  return Array.from({ length: 100 }, (_, i): Exp => ({
    index: i + 1,
    when: `2026. 12. ${1 + Math.floor(i / 9)}. 오후 ${1 + (i % 9)}:${String((i * 7) % 60).padStart(2, '0')}`,
    headline:
      i % 23 === 17 ? null : Math.min(0.99, 0.62 + 0.3 * (i / 99) + 0.06 * Math.sin(i * 1.7)),
    kind: i === 0 ? 'first' : i % 11 === 5 ? 'same' : 'changed',
  }))
})
const many = ref(false)
const selected = ref(4)
watch(many, (m) => (selected.value = m ? 100 : 4))
/** 기록 목록: 최신이 위. */
const listed = computed(() => [...experiments.value].reverse())
const current = computed(
  () => experiments.value.find((e) => e.index === selected.value) ?? experiments.value.at(-1),
)
const historyOpen = ref(true)
const deleting = ref(false)
const headlineName = computed(() => displays.value[0]?.name ?? 'accuracy')
/** 숫자 칸 '학습한 모델' — main `meta.runs`의 뜻(실패 포함 전체 run), 모든 실험의 합계. 목업 값은 실험마다 성공·실패 수를 같다고 친다. */
const totalRuns = computed(
  () => experiments.value.length * (runs.value.length + failedRuns.value.length),
)

/* ── 혼동 행렬 ── */
const labels = ['setosa', 'versicolor', 'virginica']
const matrix = [
  [10, 0, 0],
  [0, 9, 1],
  [0, 0, 10],
]
/** 범주별 점수 — 위 혼동 행렬에서 나온 값. 가장 약한 범주는 main의 `weakestPerClass`가 짚는다. */
const perClass = [
  { label: 'setosa', precision: 1, recall: 1, specificity: 1, f1: 1, support: 10 },
  { label: 'versicolor', precision: 1, recall: 0.9, specificity: 1, f1: 0.947, support: 10 },
  { label: 'virginica', precision: 0.909, recall: 1, specificity: 0.95, f1: 0.952, support: 10 },
]
const weakest = weakestPerClass(perClass)
const cell = ref<[number, number] | null>(null)
const cellRowsOpen = ref(false)
const cellPage = ref(1)

/* ── 모델이 학습한 값: main `ParameterPanel`처럼 표는 특성이 세로, 범주(회귀는 '값' 하나)가 가로 ── */
const paramFeatures = ['sepal_length', 'sepal_width', 'petal_length']
const paramSections = computed(() => {
  const ofClass = (): { label: string | null; values: number[]; intercept: number | null }[] =>
    task.value === 'reg'
      ? [{ label: null, values: [0.5, -0.84, 2.1], intercept: 1.2 }]
      : labels.map((label, k) => ({
          label,
          values: [1 + k, 3 - k * 0.2, 1.4 + k * 2.1],
          intercept: k - 0.8,
        }))
  if (openedRun.value?.algorithm === 'naive_bayes')
    return [
      { kind: 'means' as const, rows: ofClass().map((r) => ({ ...r, intercept: null })) },
      {
        kind: 'variances' as const,
        rows: ofClass().map((r) => ({
          ...r,
          values: r.values.map((v) => v / 12),
          intercept: null,
        })),
      },
    ]
  return [{ kind: 'coefficients' as const, rows: ofClass() }]
})
const paramTitleKeys = {
  coefficients: 'results.parametersCoefficients',
  means: 'results.parametersMeans',
  variances: 'results.parametersVariances',
} as const

/* ── 재생(다시 예측) 패널 ── */
const boundaryDone = ref(false)
const importanceDone = ref(false)
async function wait(): Promise<void> {
  await new Promise((r) => setTimeout(r, 900))
}
const importance = computed(() =>
  task.value === 'reg'
    ? [
        { f: 'rooms', m: 0.41, s: 0.04 },
        { f: 'age', m: 0.12, s: 0.02 },
        { f: 'tax', m: 0.05, s: 0.01 },
        { f: 'zone', m: -0.01, s: 0.01 },
      ]
    : [
        { f: 'petal_length', m: 0.32, s: 0.03 },
        { f: 'petal_width', m: 0.21, s: 0.02 },
        { f: 'sepal_length', m: 0.02, s: 0.01 },
        { f: 'sepal_width', m: 0, s: 0 },
      ],
)

const importanceMax = computed(() =>
  Math.max(...importance.value.map((f) => Math.abs(f.m)), Number.EPSILON),
)

/* ── 손실 곡선 ── */
const loss = [1.1, 0.82, 0.61, 0.47, 0.38, 0.31, 0.27, 0.24, 0.22, 0.21]
/** main `LossCurvePanel`처럼 둘 중 하나만 말한다: 내려갔으면 끝 값, 아니면 평평하다는 문장. */
const lossDescended = loss[loss.length - 1]! < loss[0]! * 0.5
const lossPath = computed(() =>
  loss.map((v, i) => `${(i / (loss.length - 1)) * 300},${100 - (v / 1.1) * 90}`).join(' '),
)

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
/** 산점도 축 고르기(X·Y). main `ClusterScatter`처럼 ✕(중심점)는 두 축이 모두 학습에 쓴 수치 열일 때만 그려지고, 안내문도 그에 따라 둘 중 하나다. */
const axisPick = ref<string[]>(['sepal_length', 'sepal_width'])
const drawsCentroid = computed(() => axisPick.value.every((a) => clusterAxes.includes(a)))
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
const chart = (n: number): string => `var(--color-chart-${n})`
const chartSoft = (n: number): string => `var(--color-chart-${n}-soft)`
</script>

<template>
  <div class="flex min-h-full flex-col">
    <!-- 목업 전용 -->
    <div
      data-mock-strip
      class="mx-4 mt-4 flex flex-wrap items-center gap-2 rounded-field border border-dashed border-line-strong px-3 py-2 sm:mx-5"
    >
      <span class="font-bold text-ink-soft">목업 상태</span>
      <button
        v-for="s in views"
        :key="s.id"
        type="button"
        :class="[seg, view === s.id ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
        @click="
          () => {
            view = s.id
            selected = 4
          }
        "
      >
        {{ s.label }}
      </button>
      <button
        v-if="view === 'many'"
        type="button"
        :class="[seg, many ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
        @click="many = !many"
      >
        실험 100개
      </button>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <button
        v-for="s in tasks"
        :key="s.id"
        type="button"
        :class="[seg, task === s.id ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
        @click="
          () => {
            task = s.id
            opened = 'a'
          }
        "
      >
        {{ s.label }}
      </button>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <button
        v-for="s in replays"
        :key="s.id"
        type="button"
        :class="[seg, replay === s.id ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
        @click="replay = s.id"
      >
        {{ s.label }}
      </button>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <!-- 전부 켬: 실험 100개 + 마지막 실험을 고른다(이 화면에는 잠김 이유·진행 막대가 없다) -->
      <button
        type="button"
        :class="[seg, 'text-ink-soft']"
        @click="
          () => {
            view = 'many'
            many = true
            selected = 4
          }
        "
      >
        전부 켬
      </button>
    </div>

    <MockStepFrame :title="t('steps.results.label')" :purpose="t('steps.results.purpose')">
      <!-- 다음 단계 새 단추([예측 →])는 두지 않는다 — main에 없다(APPROVED.md, redesign-candidates/results/README.md) -->

      <!-- ② 한눈 요약 -->
      <template v-if="experiments.length > 0" #facts>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('results.experiment') }}</dt>
          <dd :class="factValue">{{ t('results.experimentCount', experiments.length) }}</dd>
        </div>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('meta.runs') }}</dt>
          <dd :class="factValue">{{ t('meta.countUnit', { count: totalRuns }) }}</dd>
        </div>
      </template>

      <!-- 빈 상태: main처럼 실제 AppEmpty(테두리 없음) -->
      <AppEmpty
        v-if="experiments.length === 0"
        data-kind="empty"
        :reason="t('results.emptyReason')"
        :next="t('results.emptyNext')"
      />

      <!-- ③ 작업판: 왼쪽 실험 기록, 오른쪽 고른 실험 -->
      <!-- 소유자 결정: 실험 기록을 펼치면 넓은 화면에서 2열(왼쪽 기록, 오른쪽 고른 실험), 접으면 기록은 위 한 줄로 접히고
           고른 실험이 전체 폭 1열로 넓게 선다. 좁은 화면은 늘 1열. 이 전환을 지우지 마라(되풀이된 회귀). -->
      <div
        v-else
        class="flex flex-col gap-5"
        :class="historyOpen ? 'lg:grid lg:grid-cols-3 lg:items-start' : ''"
      >
        <details
          :open="historyOpen"
          data-kind="panel"
          :class="[panel, historyOpen ? 'lg:col-span-1' : '']"
          class="not-open:gap-0"
          @toggle="historyOpen = ($event.target as HTMLDetailsElement).open"
        >
          <!-- 손잡이 글줄의 반행간 상쇄: 위는 늘, 아래는 접혀 카드 끝일 때만(보이는 여백 = 왼쪽, 소유자 결정) -->
          <summary
            class="cursor-pointer font-bold text-ink-soft"
            :class="historyOpen ? '-mt-1' : '-my-1'"
          >
            {{ t('results.experimentTitle') }}
            <span v-if="!historyOpen && current" class="ml-1 text-ink">{{
              t('results.experimentName', { index: current.index })
            }}</span>
          </summary>
          <!-- 목록: 한 줄짜리 행, 최신이 위, 정렬하지 않는다. 정해진 높이 안에서 스크롤 -->
          <ul class="mt-3 flex max-h-96 flex-col overflow-y-auto rounded-panel border border-line">
            <li v-for="e in listed" :key="e.index" class="border-b border-line last:border-b-0">
              <button
                type="button"
                class="grid w-full grid-label-value items-center gap-x-3 px-3 py-2 text-left"
                :class="e.index === selected ? 'bg-brand-soft' : 'hover:bg-surface-sunken'"
                :aria-pressed="e.index === selected"
                @click="selected = e.index"
              >
                <span class="font-bold tabular-nums">{{
                  t('results.experimentName', { index: e.index })
                }}</span>
                <span class="text-ink-faint">{{ e.when }}</span>
                <span v-if="e.headline !== null" class="col-span-2 text-ink-soft"
                  ><span>{{ t(`metrics.${headlineName}`) }}</span>
                  <span class="tabular-nums">{{
                    show(e.headline, displays[0]?.format ?? 'percent')
                  }}</span></span
                >
                <span v-else class="col-span-2 break-keep text-ink-soft">{{
                  t('results.noSuccess')
                }}</span>
              </button>
            </li>
          </ul>
        </details>

        <div
          v-if="current"
          class="flex min-w-0 flex-1 flex-col gap-5"
          :class="historyOpen ? 'lg:col-span-2' : ''"
        >
          <div :class="cardHead">
            <h3 :class="cardTitle">{{ t('results.experimentName', { index: current.index }) }}</h3>
            <AppButton variant="secondary" @click="deleting = true">{{
              t('results.deleteExperiment')
            }}</AppButton>
          </div>

          <!-- 바뀐 것 -->
          <section data-kind="panel" :class="panel">
            <h3 :class="[cardTitle, 'text-ink-soft']">{{ t('results.changeTitle') }}</h3>
            <AppBadge v-if="current.kind === 'first'" class="self-start">{{
              t('results.firstRun')
            }}</AppBadge>
            <AppBadge v-else-if="current.kind === 'same'" class="self-start break-keep">{{
              t('results.noChange')
            }}</AppBadge>
            <MockChangeList v-else />
          </section>

          <!-- 점수 -->
          <section v-if="runs.length > 0" data-kind="panel" :class="panel">
            <div>
              <h3 :class="[cardTitle, 'text-ink-soft']">{{ t('results.scoreTitle') }}</h3>
              <p class="text-ink-soft">{{ t('results.detailLead') }}</p>
            </div>
            <!-- 모델 = 줄(줄을 누르면 아래에 속이 열림, main처럼), 지표 = 머리글 (i) -->
            <AppTable>
              <thead>
                <tr>
                  <th>{{ t('results.model') }}</th>
                  <th>{{ t('results.where') }}</th>
                  <th v-for="d in displays" :key="d.name" class="whitespace-normal">
                    <TermPopover
                      :title="t(`metrics.${d.name}`)"
                      :body="t(`metricHelp.${d.name}`)"
                      :numerator="formulaOf(d.name, 'top')"
                      :denominator="formulaOf(d.name, 'bottom')"
                    />
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="run in runs"
                  :key="run.id"
                  class="cursor-pointer"
                  :class="run.id === openedRun?.id ? 'bg-brand-soft font-bold' : ''"
                  @click="opened = run.id"
                >
                  <th class="text-left">{{ t(`algorithms.${run.algorithm}`) }}</th>
                  <td class="whitespace-nowrap">{{ t(`runtimes.${run.runtime}`) }}</td>
                  <td
                    v-for="(d, i) in displays"
                    :key="d.name"
                    :class="run.values[i] === best(i) ? 'font-bold' : ''"
                  >
                    {{
                      run.values[i] === undefined ? t('meta.none') : show(run.values[i]!, d.format)
                    }}
                  </td>
                </tr>
              </tbody>
            </AppTable>
            <p v-if="task === 'clu'" class="text-ink-faint">
              {{ t('results.tabular.silhouetteSampled', { used: 2000, total: 8124 }) }}
            </p>
            <p v-if="task === 'img'" class="text-ink-faint">
              {{ t('results.image.silhouetteSampled', { used: 500, total: 1200 }) }}
            </p>
          </section>

          <section v-else data-kind="panel" :class="[panel, 'break-keep']">
            <div>
              <p class="font-bold">{{ t('results.noSuccess') }}</p>
              <p class="text-ink-soft">{{ t('results.noSuccessNext') }}</p>
            </div>
          </section>

          <!-- 고른 run의 속 -->
          <div
            v-if="openedRun"
            class="overflow-hidden rounded-card border border-brand-line shadow-card"
          >
            <div class="flex flex-wrap items-baseline gap-x-2 bg-brand-soft px-4 py-3">
              <h3 :class="cardTitle">
                {{ t('results.detailFor', { model: t(`algorithms.${openedRun.algorithm}`) }) }}
              </h3>
              <span class="text-ink-soft">{{ t(`runtimes.${openedRun.runtime}`) }}</span>
            </div>
            <div class="flex flex-col gap-5 bg-surface p-4 sm:p-5">
              <p v-if="openedRun.warning" class="font-bold text-caution break-keep">
                {{ t(openedRun.warning) }}
              </p>

              <section class="flex flex-col gap-2">
                <h4 class="font-bold">{{ t('results.paramTitle') }}</h4>
                <p v-if="openedRun.params.length === 0" class="text-ink-soft">
                  {{ t('train.noTuning') }}
                </p>
                <dl v-else class="flex flex-wrap gap-x-6 gap-y-2">
                  <div
                    v-for="p in openedRun.params"
                    :key="p.name"
                    class="flex items-baseline gap-2"
                  >
                    <dt class="text-ink-soft">{{ p.key ? t(p.key) : p.name }}</dt>
                    <dd class="font-bold tabular-nums">{{ p.text }}</dd>
                  </div>
                </dl>
              </section>

              <!-- 패널 순서는 등록부(ml/metric-panels.ts) 순서: 혼동 행렬 → 범주별 → 학습한 값 → 손실 → 중요도 → 결정 경계 → 회귀 -->
              <template v-if="task === 'cls'">
                <!-- 혼동 행렬: main처럼 표 — 맞힌 칸(대각선)은 초록 면, 0이면 굵기만 뺀다 -->
                <section class="flex flex-col gap-2">
                  <h4 class="font-bold">{{ t('results.confusion') }}</h4>
                  <p class="text-ink-soft">{{ t('results.confusionLead') }}</p>
                  <AppTable>
                    <thead>
                      <tr>
                        <th :rowspan="2" class="align-bottom">{{ t('results.actual') }}</th>
                        <th :colspan="labels.length" class="text-center">
                          {{ t('results.cellPredicted') }}
                        </th>
                      </tr>
                      <tr>
                        <th v-for="l in labels" :key="l" class="whitespace-normal">{{ l }}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="(row, r) in matrix" :key="r">
                        <th class="text-left">{{ labels[r] }}</th>
                        <td
                          v-for="(count, c) in row"
                          :key="c"
                          :class="[
                            r === c ? 'bg-positive-soft' : '',
                            r === c && count > 0 ? 'font-bold' : '',
                          ]"
                        >
                          <AppPopover size="wide">
                            <template #trigger="{ open }">
                              <button
                                type="button"
                                :aria-expanded="open"
                                class="w-full rounded-control text-left transition-colors hover:text-ink"
                                @click="
                                  () => {
                                    cell = [r, c]
                                    cellRowsOpen = false
                                  }
                                "
                              >
                                {{ format.count(count) }}
                              </button>
                            </template>
                            <template #default="{ close }">
                              <h4 class="font-bold text-ink">{{ t('results.cellTitle') }}</h4>
                              <dl class="mt-1.5 flex flex-wrap gap-x-6 gap-y-1.5">
                                <div class="flex items-baseline gap-1.5">
                                  <dt>
                                    <AppBadge>{{ t('results.cellActual') }}</AppBadge>
                                  </dt>
                                  <dd class="font-bold text-ink">{{ labels[r] }}</dd>
                                </div>
                                <div class="flex items-baseline gap-1.5">
                                  <dt>
                                    <AppBadge>{{ t('results.cellPredicted') }}</AppBadge>
                                  </dt>
                                  <dd class="font-bold text-ink">{{ labels[c] }}</dd>
                                </div>
                                <div class="flex items-baseline gap-1.5">
                                  <dt>
                                    <AppBadge>{{ t('results.cellCount') }}</AppBadge>
                                  </dt>
                                  <dd class="font-bold tabular-nums text-ink">
                                    {{ format.count(count) }}
                                  </dd>
                                </div>
                              </dl>
                              <p class="mt-1.5 text-ink-soft">
                                {{ r === c ? t('results.cellCorrect') : t('results.cellWrong') }}
                              </p>
                              <!-- 행이 0인 칸에는 단추가 없다(main `canOpen && count > 0`) -->
                              <AppButton
                                v-if="count > 0"
                                variant="secondary"
                                class="mt-2"
                                :action="
                                  async () => {
                                    await wait()
                                    cellRowsOpen = true
                                    close()
                                  }
                                "
                              >
                                {{ t('results.cellRowsOpen', { count }) }}
                                <template #pending>{{ t('results.replay.computing') }}</template>
                              </AppButton>
                            </template>
                          </AppPopover>
                        </td>
                      </tr>
                    </tbody>
                  </AppTable>
                  <template v-if="cell && cellRowsOpen">
                    <p v-if="replay === 'mismatch'" class="text-ink-soft">
                      {{ t('results.cellRowsMismatch') }}
                    </p>
                    <p v-else-if="replay === 'failed'" class="text-ink-soft">
                      {{ t('results.replay.failed') }}
                    </p>
                    <div v-else class="mt-2 flex min-w-0 flex-col gap-1.5">
                      <h4 class="font-bold">{{ t('results.cellRowsTitle') }}</h4>
                      <dl class="flex flex-wrap gap-x-6 gap-y-1.5">
                        <div class="flex items-baseline gap-1.5">
                          <dt>
                            <AppBadge>{{ t('results.cellActual') }}</AppBadge>
                          </dt>
                          <dd class="font-bold text-ink">{{ labels[cell[0]] }}</dd>
                        </div>
                        <div class="flex items-baseline gap-1.5">
                          <dt>
                            <AppBadge>{{ t('results.cellPredicted') }}</AppBadge>
                          </dt>
                          <dd class="font-bold text-ink">{{ labels[cell[1]] }}</dd>
                        </div>
                      </dl>
                      <AppTable>
                        <thead>
                          <tr>
                            <th>{{ t('results.cellRowNumber') }}</th>
                            <th v-for="a in paramFeatures" :key="a" class="whitespace-normal">
                              {{ a }}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr v-for="n in 5" :key="n">
                            <td class="tabular-nums">{{ n * 3 + cellPage * 10 }}</td>
                            <td>5.1</td>
                            <td>3.5</td>
                            <td>1.4</td>
                          </tr>
                        </tbody>
                      </AppTable>
                      <p class="text-ink-faint">
                        {{ t('results.cellRowsCount', { total: 9, shown: 5 }, 9) }}
                      </p>
                      <div class="flex items-center justify-between gap-4">
                        <AppButton
                          variant="secondary"
                          @click="cellPage = Math.max(1, cellPage - 1)"
                          >{{ t('common.prevPage') }}</AppButton
                        >
                        <p class="tabular-nums text-ink-soft">{{ cellPage }} / 2</p>
                        <AppButton
                          variant="secondary"
                          @click="cellPage = Math.min(2, cellPage + 1)"
                          >{{ t('common.nextPage') }}</AppButton
                        >
                      </div>
                    </div>
                  </template>
                </section>

                <!-- 범주별 점수: main처럼 표 — 가장 약한 범주를 지표마다 주의색 면으로 짚는다 -->
                <section class="flex flex-col gap-2">
                  <h4 class="font-bold">{{ t('results.perClass') }}</h4>
                  <AppTable>
                    <thead>
                      <tr>
                        <th>{{ t('results.label') }}</th>
                        <th class="whitespace-normal">
                          <TermPopover
                            :title="t('metrics.precision')"
                            :body="t('metricHelp.precision')"
                            :numerator="t('metricFormula.precision.top')"
                            :denominator="t('metricFormula.precision.bottom')"
                          />
                        </th>
                        <th class="whitespace-normal">
                          <TermPopover
                            :title="t('metrics.recall')"
                            :body="t('metricHelp.recall')"
                            :numerator="t('metricFormula.recall.top')"
                            :denominator="t('metricFormula.recall.bottom')"
                          />
                        </th>
                        <th class="whitespace-normal">
                          <TermPopover
                            :title="t('metrics.specificity')"
                            :body="t('metricHelp.specificity')"
                            :numerator="t('metricFormula.specificity.top')"
                            :denominator="t('metricFormula.specificity.bottom')"
                          />
                        </th>
                        <th class="whitespace-normal">
                          <TermPopover
                            :title="t('metrics.f1')"
                            :body="t('metricHelp.f1')"
                            :numerator="t('metricFormula.f1.top')"
                            :denominator="t('metricFormula.f1.bottom')"
                          />
                        </th>
                        <th class="whitespace-normal">
                          <TermPopover
                            :title="t('results.support')"
                            :body="t('metricHelp.support')"
                          />
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="entry in perClass" :key="entry.label">
                        <th class="text-left">{{ entry.label }}</th>
                        <td
                          :class="
                            isWeakestPerClass(weakest, entry.label, 'precision')
                              ? 'bg-caution-soft font-bold'
                              : ''
                          "
                        >
                          {{ format.percent(entry.precision) }}
                        </td>
                        <td
                          :class="
                            isWeakestPerClass(weakest, entry.label, 'recall')
                              ? 'bg-caution-soft font-bold'
                              : ''
                          "
                        >
                          {{ format.percent(entry.recall) }}
                        </td>
                        <td
                          :class="
                            isWeakestPerClass(weakest, entry.label, 'specificity')
                              ? 'bg-caution-soft font-bold'
                              : ''
                          "
                        >
                          {{ format.percent(entry.specificity) }}
                        </td>
                        <td
                          :class="
                            isWeakestPerClass(weakest, entry.label, 'f1')
                              ? 'bg-caution-soft font-bold'
                              : ''
                          "
                        >
                          {{ format.percent(entry.f1) }}
                        </td>
                        <td>{{ format.count(entry.support) }}</td>
                      </tr>
                    </tbody>
                  </AppTable>
                </section>
              </template>

              <!-- 모델이 학습한 값: main ParameterPanel — 머리와 표는 다른 덩어리(gap-5), 표마다 제목, 절편은 계수 표에만 -->
              <section
                v-if="
                  openedRun.algorithm === 'logistic_regression' ||
                  openedRun.algorithm === 'linear_regression' ||
                  openedRun.algorithm === 'naive_bayes'
                "
                class="flex min-w-0 flex-col gap-5"
              >
                <div class="flex flex-col gap-1.5">
                  <h4 class="font-bold">{{ t('results.parametersTitle') }}</h4>
                  <p>{{ t('results.parametersLead') }}</p>
                  <p class="text-caution">{{ t('results.parametersScaleCaution') }}</p>
                </div>
                <div
                  v-for="sec in paramSections"
                  :key="sec.kind"
                  class="flex min-w-0 flex-col gap-1.5"
                >
                  <h5 class="font-bold">{{ t(paramTitleKeys[sec.kind]) }}</h5>
                  <AppTable>
                    <thead>
                      <tr>
                        <th>{{ t('results.parametersFeature') }}</th>
                        <th v-for="(row, k) in sec.rows" :key="k">
                          {{ row.label ?? t('results.parametersValue') }}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="(name, col) in paramFeatures" :key="name">
                        <th class="text-left">{{ name }}</th>
                        <td v-for="(row, k) in sec.rows" :key="k">
                          {{ format.stat(row.values[col] ?? 0) }}
                        </td>
                      </tr>
                      <tr v-if="sec.rows.some((row) => row.intercept !== null)">
                        <th class="text-left">{{ t('results.parametersIntercept') }}</th>
                        <td v-for="(row, k) in sec.rows" :key="k">
                          {{ row.intercept === null ? '' : format.stat(row.intercept) }}
                        </td>
                      </tr>
                    </tbody>
                  </AppTable>
                </div>
              </section>

              <!-- 손실 곡선 -->
              <section v-if="openedRun.algorithm === 'neural_network'" class="flex flex-col gap-2">
                <h4 class="font-bold">{{ t('results.lossCurve') }}</h4>
                <p class="text-ink-soft break-keep">{{ t('results.lossCurveLead') }}</p>
                <svg
                  viewBox="-24 0 334 118"
                  class="w-full max-w-xl"
                  role="img"
                  :aria-label="t('results.lossCurve')"
                >
                  <line x1="0" y1="100" x2="300" y2="100" stroke="var(--color-line-strong)" />
                  <line x1="0" y1="0" x2="0" y2="100" stroke="var(--color-line-strong)" />
                  <polyline :points="lossPath" fill="none" :stroke="chart(1)" stroke-width="2.5" />
                  <text
                    x="150"
                    y="116"
                    text-anchor="middle"
                    fill="var(--color-ink-soft)"
                    font-size="9"
                  >
                    {{ t('results.lossCurveEpoch') }}
                  </text>
                  <text x="-6" y="8" text-anchor="end" fill="var(--color-ink-soft)" font-size="9">
                    {{ t('results.lossCurveAxis') }}
                  </text>
                </svg>
                <p class="text-ink-soft">
                  {{
                    lossDescended
                      ? t('results.lossCurveDescended', { epochs: 200, loss: '0.21' })
                      : t('results.lossCurveFlat', { epochs: 200 })
                  }}
                </p>
              </section>

              <!-- 특성 중요도 (분류·회귀) -->
              <section v-if="task === 'cls' || task === 'reg'" class="flex flex-col gap-2">
                <h4 class="font-bold">{{ t('results.importance.title') }}</h4>
                <p class="text-ink-soft break-keep">
                  {{ t('results.importance.lead', { count: 5 }) }}
                </p>
                <AppButton
                  v-if="!importanceDone"
                  variant="secondary"
                  class="self-start"
                  :action="
                    async () => {
                      await wait()
                      importanceDone = true
                    }
                  "
                >
                  {{ t('results.replay.start') }}
                  <template #pending>{{
                    t('results.replay.measuring', { done: 2, total: 4 })
                  }}</template>
                </AppButton>
                <p v-else-if="replay === 'failed'" class="text-ink-soft">
                  {{ t('results.replay.failed') }}
                </p>
                <p v-else-if="replay === 'mismatch'" class="text-ink-soft">
                  {{ t('results.importance.mismatch') }}
                </p>
                <template v-else>
                  <p class="text-ink-faint">
                    {{
                      task === 'reg'
                        ? t('results.importance.axisR2')
                        : t('results.importance.axisAccuracy')
                    }}
                  </p>
                  <p v-if="importance.every((f) => f.m <= 0)" class="text-ink-soft break-keep">
                    {{ t('results.importance.scoreUnchanged') }}
                  </p>
                  <!-- 음수 감소도 그린다(main PermutationImportancePanel) — 0이 가운데, 왼쪽이 음수 -->
                  <ul class="flex flex-col gap-2">
                    <li
                      v-for="f in importance"
                      :key="f.f"
                      class="grid grid-importance items-center gap-2"
                      :title="t('results.importance.point', { mean: f.m, std: f.s, feature: f.f })"
                    >
                      <span class="truncate">{{ f.f }}</span>
                      <span class="grid h-3 grid-cols-2 rounded-full bg-surface-sunken">
                        <span class="flex justify-end"
                          ><span
                            v-if="f.m < 0"
                            class="block h-full rounded-l-full bg-chart-2"
                            :style="{ width: `${(-f.m / importanceMax) * 100}%` }"
                        /></span>
                        <span class="flex"
                          ><span
                            v-if="f.m > 0"
                            class="block h-full rounded-r-full bg-chart-2"
                            :style="{ width: `${(f.m / importanceMax) * 100}%` }"
                        /></span>
                      </span>
                      <span class="tabular-nums" :class="f.m <= 0 ? 'text-ink-faint' : ''">{{
                        f.m.toFixed(2)
                      }}</span>
                    </li>
                  </ul>
                  <p class="text-ink-soft">
                    {{ t('results.importance.baseline', { score: '96.7%' }) }}
                  </p>
                </template>
              </section>

              <template v-if="task === 'cls'">
                <!-- 결정 경계 -->
                <section class="flex flex-col gap-2">
                  <h4 class="font-bold">{{ t('results.boundary.title') }}</h4>
                  <p class="text-ink-soft break-keep">{{ t('results.boundary.lead') }}</p>
                  <AppButton
                    v-if="!boundaryDone"
                    variant="secondary"
                    class="self-start"
                    :action="
                      async () => {
                        await wait()
                        boundaryDone = true
                      }
                    "
                  >
                    {{ t('results.replay.start') }}
                    <template #pending>{{ t('results.replay.computing') }}</template>
                  </AppButton>
                  <p v-else-if="replay === 'failed'" class="text-ink-soft">
                    {{ t('results.replay.failed') }}
                  </p>
                  <p v-else-if="replay === 'mismatch'" class="text-ink-soft">
                    {{ t('results.boundary.mismatch') }}
                  </p>
                  <div v-else class="relative flex flex-col gap-4">
                    <svg
                      viewBox="0 0 120 80"
                      class="w-full max-w-xl rounded-panel"
                      role="img"
                      :aria-label="t('results.boundary.title')"
                    >
                      <rect
                        v-for="(b, i) in boundaryCells"
                        :key="i"
                        :x="b.x * 10"
                        :y="b.y * 10"
                        width="10"
                        height="10"
                        :fill="chartSoft(b.c)"
                      />
                      <circle
                        v-for="(p, i) in boundaryPoints"
                        :key="'p' + i"
                        :cx="p.x"
                        :cy="p.y"
                        r="1.8"
                        :fill="chart(i % 9 === 0 ? (p.c % 3) + 1 : p.c)"
                        stroke="var(--color-surface)"
                        stroke-width="0.4"
                      >
                        <title>
                          {{
                            t('data.charts.scatter.point', {
                              name: labels[p.c - 1],
                              x: p.x,
                              y: p.y,
                            })
                          }}
                        </title>
                      </circle>
                    </svg>
                    <p class="sr-only">
                      {{
                        t('data.charts.scatter.pointMany', {
                          count: 3,
                          name: 'setosa',
                          x: 1.4,
                          y: 0.2,
                        })
                      }}
                    </p>
                    <p class="text-ink-soft">
                      {{ t('results.boundary.rows', { count: 30 }) }}
                      {{ t('data.charts.scatter.merged') }}
                    </p>
                  </div>
                </section>
              </template>

              <!-- ═══ 회귀 ═══ -->
              <section v-if="task === 'reg'" class="flex flex-col gap-2">
                <h4 class="font-bold">{{ t('results.regression.title') }}</h4>
                <p v-if="replay === 'mismatch'" class="text-ink-soft">
                  {{ t('results.regression.mismatch') }}
                </p>
                <template v-else>
                  <p class="text-ink-soft break-keep">{{ t('results.regression.lead') }}</p>
                  <div class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                    <figure v-for="v in regViews" :key="v" data-kind="inner" :class="inner">
                      <figcaption class="font-bold break-keep">
                        {{
                          v === 'actualVsPredicted'
                            ? t('results.regression.actualVsPredicted')
                            : v === 'residualVsPredicted'
                              ? t('results.regression.residualVsPredicted')
                              : t('results.regression.line', { feature: 'rooms' })
                        }}
                      </figcaption>
                      <svg
                        viewBox="0 0 110 80"
                        class="mt-2 w-full"
                        role="img"
                        :aria-label="
                          v === 'actualVsPredicted'
                            ? t('results.regression.actualVsPredicted')
                            : v === 'residualVsPredicted'
                              ? t('results.regression.residualVsPredicted')
                              : t('results.regression.line', { feature: 'rooms' })
                        "
                      >
                        <line
                          v-if="v === 'actualVsPredicted'"
                          x1="5"
                          y1="75"
                          x2="105"
                          y2="5"
                          stroke="var(--color-ink-faint)"
                          stroke-dasharray="3 2"
                        />
                        <line
                          v-else-if="v === 'residualVsPredicted'"
                          x1="5"
                          y1="40"
                          x2="105"
                          y2="40"
                          stroke="var(--color-ink-faint)"
                          stroke-dasharray="3 2"
                        />
                        <polyline
                          v-else
                          points="5,70 30,55 55,38 80,25 105,12"
                          fill="none"
                          :stroke="chart(2)"
                          stroke-width="2"
                        />
                        <circle
                          v-for="(p, i) in regPoints"
                          :key="i"
                          :cx="5 + (p.predicted - 8) * 2.1"
                          :cy="
                            v === 'residualVsPredicted'
                              ? 40 - (p.actual - p.predicted) * 6
                              : 75 - (p.actual - 8) * 1.8
                          "
                          r="1.8"
                          :fill="chart(1)"
                        />
                      </svg>
                      <p class="text-ink-soft">
                        <template v-if="v === 'actualVsPredicted'"
                          ><span class="block">{{ t('results.regression.axisPredicted') }}</span
                          ><span class="block">{{ t('results.regression.axisActual') }}</span
                          ><span class="block">{{
                            t('results.regression.diagonal')
                          }}</span></template
                        >
                        <template v-else-if="v === 'residualVsPredicted'"
                          ><span class="block">{{ t('results.regression.axisResidual') }}</span
                          ><span class="block">{{ t('results.regression.zero') }}</span></template
                        >
                        <span v-else class="block">{{ t('results.regression.curve') }}</span>
                      </p>
                    </figure>
                  </div>
                  <p class="text-ink-soft">
                    {{ t('results.regression.rows', { count: 24 }) }}
                    {{ t('data.charts.scatter.merged') }}
                  </p>
                </template>
              </section>

              <!-- ═══ 군집(표) ═══ -->
              <template v-if="task === 'clu'">
                <section class="flex flex-col gap-2">
                  <h4 class="font-bold">{{ t('results.tabular.clusterScatter') }}</h4>
                  <p class="text-ink-soft">
                    {{
                      drawsCentroid
                        ? t('results.tabular.clusterScatterLead')
                        : t('results.tabular.clusterScatterLeadPlain')
                    }}
                  </p>
                  <!-- 축 고르기 — 실제 components/ClusterScatter의 X·Y <select>(특성 / 그 밖의 열 묶음) -->
                  <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <label
                      v-for="(axis, i) in [
                        'results.tabular.clusterAxisX',
                        'results.tabular.clusterAxisY',
                      ] as const"
                      :key="axis"
                      class="flex items-center gap-2"
                    >
                      <span class="font-bold text-ink-soft">{{ t(axis) }}</span>
                      <select
                        v-model="axisPick[i]"
                        class="rounded-field border border-line-strong bg-surface px-3 py-2.5"
                      >
                        <optgroup :label="t('results.tabular.clusterAxisFeatures')">
                          <option v-for="a in [...clusterAxes, 'species']" :key="a" :value="a">
                            {{ a }}
                          </option>
                        </optgroup>
                        <optgroup :label="t('results.tabular.clusterAxisOthers')">
                          <option value="id">id</option>
                        </optgroup>
                      </select>
                    </label>
                  </div>
                  <svg
                    viewBox="0 0 300 150"
                    class="w-full max-w-xl rounded-panel bg-surface-sunken"
                    role="img"
                    :aria-label="t('results.tabular.clusterScatter')"
                  >
                    <circle
                      v-for="(p, i) in clusterPoints"
                      :key="i"
                      :cx="p.x + 20"
                      :cy="p.y + 20"
                      r="4"
                      :fill="chart(p.c)"
                      opacity="0.8"
                    />
                    <path
                      v-for="c in drawsCentroid ? clusters : []"
                      :key="c.id"
                      :d="`M${([0, 70, 170, 260][c.id] ?? 0) - 5},${([0, 59, 119, 79][c.id] ?? 0) - 5} l10,10 m0,-10 l-10,10`"
                      stroke="var(--color-ink)"
                      stroke-width="2.5"
                    />
                  </svg>
                </section>
                <section class="flex flex-col gap-2">
                  <h4 class="font-bold">{{ t('results.tabular.clusterSummary') }}</h4>
                  <p class="text-ink-soft">{{ t('results.tabular.clusterSummaryLeadMixed') }}</p>
                  <!-- main ClusterResultPanel: 줄 전체가 눌림(구성원이 아래에 펼쳐진다). 범주 축(species)은 평균 대신 최빈 범주 이름을 평문으로 -->
                  <AppTable>
                    <thead>
                      <tr>
                        <th>{{ t('results.tabular.cluster') }}</th>
                        <th>{{ t('results.tabular.clusterSize') }}</th>
                        <th v-for="a in clusterAxes" :key="a" class="whitespace-normal">
                          <TermPopover
                            :title="a"
                            :body="
                              t('results.tabular.clusterMeanHelp', {
                                overall: 5.84,
                                min: 4.3,
                                max: 7.9,
                              })
                            "
                          />
                        </th>
                        <th class="whitespace-normal">
                          <TermPopover
                            title="species"
                            :body="t('results.tabular.clusterModeHelp', { count: 3 })"
                          />
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr
                        v-for="c in clusters"
                        :key="c.id"
                        class="cursor-pointer"
                        :class="openedCluster === c.id ? 'bg-brand-soft font-bold' : ''"
                        @click="
                          () => {
                            openedCluster = c.id
                            memberPage = 1
                          }
                        "
                      >
                        <th class="text-left whitespace-nowrap">
                          {{ t('results.clusterName', { index: c.id }) }}
                        </th>
                        <td class="tabular-nums">{{ format.count(c.size) }}</td>
                        <td v-for="(m, i) in c.means" :key="i" class="tabular-nums">{{ m }}</td>
                        <td>{{ c.mode }}</td>
                      </tr>
                    </tbody>
                  </AppTable>
                </section>
                <section v-if="openedCluster" class="flex flex-col gap-2">
                  <h4 class="font-bold">
                    {{
                      t('results.tabular.clusterMembers', {
                        name: t('results.clusterName', { index: openedCluster }),
                      })
                    }}
                  </h4>
                  <p class="text-ink-soft">{{ t('results.tabular.clusterMembersLead') }}</p>
                  <AppTable>
                    <thead>
                      <tr>
                        <th>id</th>
                        <th
                          v-for="a in [...clusterAxes, 'species']"
                          :key="a"
                          class="whitespace-normal"
                        >
                          {{ a }}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="n in 5" :key="n">
                        <td>{{ n }}</td>
                        <td>5.{{ n }}</td>
                        <td>3.{{ n }}</td>
                        <td>1.{{ n }}</td>
                        <td>{{ n === 3 ? t('meta.none') : 'setosa' }}</td>
                      </tr>
                    </tbody>
                  </AppTable>
                  <p class="text-ink-faint">
                    {{ t('results.tabular.clusterMemberCount', { total: 50, shown: 5 }, 50) }}
                  </p>
                  <div class="flex items-center justify-between gap-4">
                    <AppButton
                      variant="secondary"
                      @click="memberPage = Math.max(1, memberPage - 1)"
                      >{{ t('common.prevPage') }}</AppButton
                    >
                    <p class="tabular-nums text-ink-soft">{{ memberPage }} / 10</p>
                    <AppButton
                      variant="secondary"
                      @click="memberPage = Math.min(10, memberPage + 1)"
                      >{{ t('common.nextPage') }}</AppButton
                    >
                  </div>
                </section>
              </template>

              <!-- ═══ 군집(사진) ═══ -->
              <div
                v-if="task === 'img'"
                class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3"
                :class="innerList"
              >
                <section
                  v-for="c in clusters"
                  :key="c.id"
                  data-kind="inner"
                  :class="inner"
                  class="bg-surface-sunken"
                >
                  <div class="flex items-center justify-between gap-2">
                    <h4 class="flex items-center gap-2 font-bold">
                      <span class="size-3 rounded-full" :style="{ background: chart(c.color) }" />{{
                        t('results.clusterName', { index: c.id })
                      }}
                    </h4>
                    <AppBadge>{{ t('meta.image.count', c.id === 3 ? 0 : c.size) }}</AppBadge>
                  </div>
                  <template v-if="c.id !== 3">
                    <p class="text-ink-soft break-keep">
                      {{ t('results.image.clusterRepresentative') }}
                    </p>
                    <div class="grid grid-cols-4 gap-1.5">
                      <div
                        v-for="n in 8"
                        :key="n"
                        class="aspect-square rounded-control"
                        :class="n === 1 ? 'ring-2 ring-brand' : ''"
                        :style="{
                          background: `color-mix(in oklch, ${chart(c.color)} ${90 - n * 8}%, var(--color-surface))`,
                        }"
                        role="img"
                        :aria-label="t('results.clusterName', { index: c.id })"
                      />
                    </div>
                    <div class="flex items-center gap-2">
                      <AppButton
                        variant="secondary"
                        @click="imagePages[c.id] = Math.max(1, (imagePages[c.id] ?? 1) - 1)"
                        >{{ t('common.prevPage') }}</AppButton
                      >
                      <span class="tabular-nums">{{ imagePages[c.id] }} / 4</span>
                      <AppButton
                        variant="secondary"
                        @click="imagePages[c.id] = Math.min(4, (imagePages[c.id] ?? 1) + 1)"
                        >{{ t('common.nextPage') }}</AppButton
                      >
                    </div>
                  </template>
                  <p v-else class="text-ink-soft">{{ t('results.image.clusterEmpty') }}</p>
                </section>
              </div>
            </div>
          </div>

          <!-- ④ 세부: 실패한 모델. main처럼 접어 둔 무색 상자 — 배지·위험색 없음 -->
          <details v-if="failedRuns.length > 0" class="rounded-panel border border-line bg-surface">
            <summary class="cursor-pointer px-4 py-2.5 font-bold text-ink-soft">
              {{ t('results.failedTitle', failedRuns.length) }}
            </summary>
            <ul class="flex flex-col gap-3 border-t border-line p-3">
              <li v-for="r in failedRuns" :key="r.algorithm" class="flex flex-col gap-1">
                <span class="font-bold">{{ t(`algorithms.${r.algorithm}`) }}</span>
                <span class="text-ink-soft">{{
                  t('errors.TARGET_SINGLE_CLASS', { target: r.target })
                }}</span>
                <details class="text-ink-faint">
                  <summary class="cursor-pointer">{{ t('results.failureDetail') }}</summary>
                  <p class="mt-1 break-words">{{ r.detail }}</p>
                </details>
              </li>
            </ul>
          </details>
        </div>
      </div>
    </MockStepFrame>

    <!-- 지우기 대화상자 -->
    <dialog
      v-if="deleting"
      open
      class="fixed inset-0 z-50 m-auto w-11/12 max-w-lg"
      :class="dialogBox"
      data-solid
    >
      <h3 :class="cardTitle">{{ t('results.deleteTitle') }}</h3>
      <p class="text-ink-soft break-keep">{{ t('results.deleteLead') }}</p>
      <div class="flex justify-end gap-2">
        <AppButton variant="secondary" @click="deleting = false">{{
          t('common.cancel')
        }}</AppButton>
        <AppButton variant="danger" @click="deleting = false">{{
          t('results.deleteConfirm')
        }}</AppButton>
      </div>
    </dialog>
  </div>
</template>
