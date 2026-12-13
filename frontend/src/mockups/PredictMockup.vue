<script setup lang="ts">
/**
 * 목업 — 예측 화면 리디자인 (#52). 앱 코드가 아니다. 개발 서버에서만 라우트가 선다.
 *
 * **기존 화면의 항목을 하나도 빼지 않는다.** views/PredictView.vue와 views/predict/**
 * (표: TabularPredictPanel·InputRow·PredictFilters·AnswerList·ClusterNeighbors·BatchPredict,
 * 이미지: ImagePredictPanel·ImageClusterEvidence)의 조작 요소·안내 문구를 전부 옮겼다.
 * 문구는 실제 로케일 키(t)이고 값은 지어낸 것이다. 문법은 StepsMockup.vue를 따른다.
 */
import { fact, panel, empty, drop, dashedIdle, choice, choiceList, on, off, showToasts, type ToastExample, cardTitle, cardHead, thumb, dialogBox, inner } from './looks'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import './glass.css'

import AppBadge from '@/components/AppBadge.vue'
import AppButton from '@/components/AppButton.vue'
import AppPopover from '@/components/AppPopover.vue'
import { NO_FACTS, stepTasks } from '@/router/steps'
import { lockFor } from '@/locks'
import { rankTally, tallyTone } from '@/views/predict/answer-tones'
import MockStepFrame from './MockStepFrame.vue'

const { t } = useI18n()

/** 예측 단계의 할 일은 등록부(stepTasks)에서 온다. 들어올 수 있는 사실: 모델까지 준비됨. */
const predictTasks = stepTasks('predict', { ...NO_FACTS, datasetReady: true, targetChosen: true, featuresChosen: true, taskTypeChosen: true, algorithmsChosen: true, trainingDone: true, modelReady: true })

type State = 'unsupported' | 'noModel' | 'value' | 'cluster' | 'file' | 'filterEmpty' | 'image' | 'imageEmpty'
const state = ref<State>('value')
const states: { id: State; label: string }[] = [
  { id: 'unsupported', label: '① 종류 모름' },
  { id: 'noModel', label: '② 모델 없음' },
  { id: 'value', label: '③ 한 건 입력(분류)' },
  { id: 'cluster', label: '④ 한 건 입력(군집)' },
  { id: 'file', label: '⑤ 파일 일괄 예측' },
  { id: 'filterEmpty', label: '⑥ 필터가 다 거름' },
  { id: 'imageEmpty', label: '⑦ 이미지 · 사진 없음' },
  { id: 'image', label: '⑧ 이미지 예측' },
]

const isImage = computed(() => state.value === 'image' || state.value === 'imageEmpty')
const isTabular = computed(() => !isImage.value && state.value !== 'unsupported' && state.value !== 'noModel')

/* ── 모델과 필터 ── */
type Model = {
  id: string
  exp: number
  algorithm: string
  runtime: string
  answer: string
  probs: { name: string; p: number }[]
  params: { label: string; value: string }[]
  omitted?: 'overBudget' | 'tooLarge' | 'engineUnsupported'
  failed?: string
  unseen?: string[]
  pending?: boolean
}
const models: Model[] = [
  { id: 'r1', exp: 1, algorithm: 'decision_tree', runtime: 'runtimes.mljs', answer: 'versicolor', probs: [{ name: 'setosa', p: 0.02 }, { name: 'versicolor', p: 0.9 }, { name: 'virginica', p: 0.08 }], params: [{ label: t('hyperparams.maxDepth'), value: '10' }] },
  { id: 'r2', exp: 1, algorithm: 'knn', runtime: 'runtimes.mljs', answer: 'versicolor', probs: [{ name: 'setosa', p: 0 }, { name: 'versicolor', p: 0.6 }, { name: 'virginica', p: 0.4 }], params: [{ label: t('hyperparams.k'), value: '5' }], unseen: ['color'] },
  { id: 'r3', exp: 2, algorithm: 'random_forest', runtime: 'runtimes.pyodide-sklearn', answer: 'virginica', probs: [{ name: 'setosa', p: 0.01 }, { name: 'versicolor', p: 0.33 }, { name: 'virginica', p: 0.66 }], params: [] },
  { id: 'r4', exp: 2, algorithm: 'naive_bayes', runtime: 'runtimes.mljs', answer: '', probs: [], params: [], omitted: 'overBudget' },
  { id: 'r5', exp: 3, algorithm: 'svm', runtime: 'runtimes.server-sklearn', answer: '', probs: [], params: [], failed: t('client.UNEXPECTED_ERROR') },
  { id: 'r6', exp: 3, algorithm: 'logistic_regression', runtime: 'execution.browser', answer: '', probs: [], params: [], pending: true },
]
const clusterModels: Model[] = [
  { id: 'c1', exp: 1, algorithm: 'k_means', runtime: 'runtimes.mljs', answer: t('results.clusterName', { index: 2 }), probs: [], params: [{ label: t('hyperparams.nClusters'), value: '3' }] },
  { id: 'c2', exp: 2, algorithm: 'k_means', runtime: 'runtimes.pyodide-sklearn', answer: t('results.clusterName', { index: 0 }), probs: [], params: [{ label: t('hyperparams.nClusters'), value: '4' }] },
]
const shownModels = computed(() => (state.value === 'cluster' ? clusterModels : models))
const omissionDemo = ref<'overBudget' | 'tooLarge' | 'engineUnsupported'>('overBudget')

const experiments = [1, 2, 3]
const algorithms = ['decision_tree', 'knn', 'random_forest', 'naive_bayes', 'svm', 'logistic_regression']
const onExp = ref(new Set(experiments))
const onAlg = ref(new Set(algorithms))
function flip<T>(s: Set<T>, v: T): Set<T> {
  const n = new Set(s)
  if (n.has(v)) n.delete(v)
  else n.add(v)
  return n
}
const filterCount = computed(() => t('predict.filterCount', { shown: state.value === 'filterEmpty' ? 0 : shownModels.value.length, total: 6 }, 6))

/* 갈림표 — 분류 답을 모아 같은 답끼리 같은 색 */
const tone: Record<string, string> = { versicolor: 'bg-chart-1', virginica: 'bg-chart-3', setosa: 'bg-chart-5' }
const tally = [
  { value: 'versicolor', count: 2 },
  { value: 'virginica', count: 1 },
]

/* ── 한 건 입력 ── */
const fields = [
  { name: 'sepal_length', min: 4.3, max: 7.9 },
  { name: 'sepal_width', min: 2.0, max: 4.4 },
  { name: 'petal_length', min: 1.0, max: 6.9 },
  { name: 'petal_width', min: 0.1, max: 2.5 },
]
const values = ref<Record<string, string>>({ sepal_length: '6.1', sepal_width: '2.8', petal_length: '4.7', petal_width: '' })
const color = ref('')
type InputStatus = 'computing' | 'incomplete' | 'sampled'
const inputStatus = ref<InputStatus>('incomplete')
const statusText = computed(() =>
  inputStatus.value === 'computing'
    ? t('predict.tabular.computing')
    : inputStatus.value === 'incomplete'
      ? t('client.PREDICTION_INPUT_INCOMPLETE', { feature: 'petal_width' })
      : t('predict.tabular.fromDataDone', { index: 37 }),
)
const pickedCluster = ref('c1')

/* ── 파일 ── */
type FileState = 'none' | 'reading' | 'picking' | 'loaded'
const fileState = ref<FileState>('loaded')
const showFeatures = ref(false)
const page = ref(1)
const sheet = ref('Sheet1')
const hasHeader = ref(true)
const batchRows = [
  ['5.1', '3.5', '1.4', '0.2', 'setosa', 98, 'setosa', 100, 'setosa', false],
  ['6.4', '3.2', '4.5', '1.5', 'versicolor', 90, 'versicolor', 60, 'virginica', true],
  ['6.3', '3.3', '6.0', '2.5', 'virginica', 95, 'virginica', 80, '—', false],
  ['5.8', '2.7', '5.1', '1.9', 'virginica', 71, 'versicolor', 55, 'virginica', false],
] as const

/* ── 이미지 ── */
const photos = ref(['🐱', '🐶', '🐱', '🦊'])
const cardsAll = ref(true)
const closedPhotos = ref(new Set<number>())
const clearing = ref(false)
const baking = ref(false)
/**
 * 이미지 모델 카드 — AnswerList 그대로: 못 쓰는 모델(`model.reason` → `unusableText`, 흐리게)과
 * 이 모델에서만 난 실패(`failure`)도 선다. **학습 때 못 본 값(unseen) 줄은 표 예측만 붙인다**
 * (AnswerList 주석) — 사진 카드에는 서지 않는다.
 */
const imgModels: Model[] = [
  { id: 'i1', exp: 1, algorithm: 'knn', runtime: 'runtimes.mljs', answer: 'cat', probs: [{ name: 'cat', p: 0.8 }, { name: 'dog', p: 0.2 }], params: [{ label: t('hyperparams.k'), value: '5' }] },
  { id: 'i2', exp: 2, algorithm: 'logistic_regression', runtime: 'runtimes.pyodide-sklearn', answer: 'dog', probs: [{ name: 'cat', p: 0.45 }, { name: 'dog', p: 0.55 }], params: [] },
  { id: 'i3', exp: 3, algorithm: 'k_means', runtime: 'runtimes.mljs', answer: t('results.clusterName', { index: 1 }), probs: [], params: [{ label: t('hyperparams.nClusters'), value: '3' }] },
  { id: 'i4', exp: 3, algorithm: 'random_forest', runtime: 'runtimes.pyodide-sklearn', answer: '', probs: [], params: [], omitted: 'tooLarge' },
  { id: 'i5', exp: 3, algorithm: 'svm', runtime: 'runtimes.server-sklearn', answer: '', probs: [], params: [], failed: t('client.UNEXPECTED_ERROR') },
]
const imgTone: Record<string, string> = { cat: 'bg-chart-1', dog: 'bg-chart-3' }
/** 갈림표 — 실제 AnswerList의 `rankedTally` 칩(읽히는 글자). 색은 실제 `tallyTone`. */
const imgRanks = new Map<string, number>([['cat', 0], ['dog', 1]])
const imgTally = rankTally(
  [
    { value: 'dog', count: 1 },
    { value: 'cat', count: 1 },
  ],
  imgRanks,
)
/** 목업 전용: 필터가 모델을 다 걸렀을 때(ImagePredictPanel `filteredOut`) */
const imageFiltered = ref(false)
const dragging = ref(false)
const imgSources = computed(() => [
  { id: 'files', label: t('data.image.source.files'), variant: 'primary' as const },
  { id: 'folder', label: t('data.image.source.folder'), variant: 'secondary' as const },
  { id: 'sketch', label: t('data.image.source.sketch'), variant: 'secondary' as const },
])


/* 공통 모양 — StepsMockup과 같다 */
const input = 'rounded-field border border-line-strong bg-surface px-2 py-1 tabular-nums'
const seg = 'rounded-field px-3 py-1 font-bold'
const chip = 'rounded-field border px-3 py-1.5 font-medium'
function wait(): Promise<void> {
  return new Promise((r) => setTimeout(r, 800))
}
const dialogCls = `fixed inset-0 z-50 m-auto w-[min(32rem,90vw)] ${dialogBox}`

/* ── 알림 예시 — 실제 화면이 `toasts.push`로 띄우는 인자 그대로, 셸의 진짜 AppToast가 그린다 ── */
const toastExamples = computed<ToastExample[]>(() => [
  ['success', 'predict.tabular.fileApplied'],
  ['caution', 'predict.image.addWhileBusy'],
  ['caution', 'data.image.notImages', { count: 2 }],
  ['caution', 'data.image.skipped', { count: 1 }],
  // [예측하기]를 눌렀는데 거절될 때 — 실제는 거절 이유 하나만 토스트로 뜬다
  ['caution', 'predict.image.emptyRefused'],
  ['caution', 'predict.tabular.noModel'],
  ['caution', 'predict.image.noModel'],
  ['caution', 'predict.filterEmptyRefused'],
  ['caution', 'predict.tabular.noUsableModel'],
  ['caution', 'predict.image.noUsableModel'],
])
</script>

<template>
  <div class="flex min-h-full flex-col">
    <!-- 목업 전용 -->
    <div data-mock-strip class="mx-4 mt-4 flex flex-wrap items-center gap-2 rounded-field border border-dashed border-line-strong px-3 py-2 sm:mx-5">
      <span class="font-bold text-ink-soft">목업 상태</span>
      <button v-for="s in states" :key="s.id" type="button" :class="[seg, state === s.id ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="state = s.id">{{ s.label }}</button>
      <template v-if="state === 'file'">
        <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
        <button v-for="f in (['none', 'reading', 'picking', 'loaded'] as const)" :key="f" type="button" :class="[seg, fileState === f ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="fileState = f">파일 {{ f }}</button>
      </template>
      <template v-if="state === 'value'">
        <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
        <button v-for="f in (['incomplete', 'computing', 'sampled'] as const)" :key="f" type="button" :class="[seg, inputStatus === f ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="inputStatus = f">상태 {{ f }}</button>
        <select v-model="omissionDemo" :class="input" aria-label="빠진 모델 사유">
          <option v-for="o in (['overBudget', 'tooLarge', 'engineUnsupported'] as const)" :key="o" :value="o">{{ o }}</option>
        </select>
      </template>
      <template v-if="state === 'image'">
        <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
        <button type="button" :class="[seg, baking ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="baking = !baking">사진 준비 중</button>
        <button type="button" :class="[seg, imageFiltered ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="imageFiltered = !imageFiltered">필터가 다 거름</button>
      </template>
      <template v-if="isImage">
        <button type="button" :class="[seg, dragging ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="dragging = !dragging">끌어옴</button>
      </template>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <button type="button" :class="[seg, 'text-ink-soft']" @click="showToasts(toastExamples)">알림 예시</button>
      <!-- 전부 켬: 이 화면에서 동시에 켤 수 있는 조건부(문구·경고·잠김 이유·배지·진행 막대 등)를 다 켠다. 배타적인 분기는 가장 긴 쪽 -->
      <button type="button" :class="[seg, 'text-ink-soft']" @click="baking = true; imageFiltered = true; dragging = true">전부 켬</button>
    </div>

    <MockStepFrame
      :title="t('steps.predict.label')"
      :purpose="t(isImage ? 'steps.predict.image.purpose' : 'steps.predict.tabular.purpose')"
      :tasks="predictTasks"
      @dragover.prevent="isImage && (dragging = true)"
      @dragleave="dragging = false"
      @drop.prevent="dragging = false; isImage && (state = 'image')"
    >
      <!-- ① 결론 단추 — 실제 화면의 StepActionBar가 드는 것 전부 -->
      <template #actions>
        <!-- 엄지 바 규칙: 보조 1개 + 결론 1개. 지우기·빼기·준비 취소는 본문으로 내렸다. -->
        <template v-if="state === 'value' || state === 'cluster' || state === 'filterEmpty'">
          <AppButton variant="secondary" :label="t('predict.tabular.fromData')" @click="inputStatus = 'sampled'">
            <span class="sm:hidden">{{ t('predict.tabular.fromDataShort') }}</span>
            <span class="hidden sm:inline">{{ t('predict.tabular.fromData') }}</span>
          </AppButton>
          <AppButton :action="wait">
            {{ t('predict.run') }}
            <template #pending>{{ t('predict.running') }}</template>
          </AppButton>
        </template>
        <template v-else-if="state === 'file'">
          <template v-if="fileState === 'picking'">
            <AppButton variant="secondary" @click="fileState = 'none'">{{ t('common.cancel') }}</AppButton>
            <AppButton @click="fileState = 'loaded'">{{ t('data.tabular.use') }}</AppButton>
          </template>
          <template v-else>
            <AppButton variant="secondary" @click="fileState = 'picking'">{{ fileState === 'loaded' ? t('predict.tabular.fileChange') : t('data.tabular.choose') }}</AppButton>
            <AppButton v-if="fileState === 'loaded'">{{ t('predict.tabular.download') }}</AppButton>
          </template>
        </template>
        <template v-else-if="isImage">
          <!-- ImageSourceMenu(사진·폴더·그리기). 빈 상태에서는 가운데 것이 유일한 출처라 여기 없다(ImagePredictPanel). -->
          <AppPopover v-if="state === 'image'">
            <template #trigger><AppButton variant="secondary">{{ t('predict.image.add') }}</AppButton></template>
            <template #default="{ close }">
              <div class="flex flex-col gap-2">
                <AppButton v-for="s in imgSources" :key="s.id" :variant="s.variant" @click="close()">{{ s.label }}</AppButton>
              </div>
            </template>
          </AppPopover>
          <AppButton>
            {{ t('predict.run') }}
            <template #pending>{{ t('predict.running') }}</template>
          </AppButton>
        </template>
      </template>

      <!-- ② 한눈 요약 -->
      <template v-if="isTabular || state === 'image'" #facts>
        <div data-kind="fact" :class="fact"><dt class="text-ink-soft">{{ t('predict.filterAlgorithms') }}</dt><dd class="text-2xl font-bold tabular-nums">{{ filterCount }}</dd></div>
        <div data-kind="fact" :class="fact"><dt class="text-ink-soft">{{ t('predict.filterExperiments') }}</dt><dd class="text-2xl font-bold tabular-nums">{{ onExp.size }}</dd></div>
        <div v-if="state === 'file'" data-kind="fact" :class="fact"><dt class="text-ink-soft">{{ t('meta.tabular.rows') }}</dt><dd class="text-2xl font-bold tabular-nums">{{ fileState === 'loaded' ? '1,204' : '—' }}</dd></div>
        <div v-else-if="isImage" data-kind="fact" :class="fact"><dt class="text-ink-soft">{{ t('predict.image.photo') }}</dt><dd class="text-2xl font-bold tabular-nums">{{ t('meta.image.countUnit', photos.length) }}</dd></div>
        <div v-else data-kind="fact" :class="fact"><dt class="text-ink-soft">{{ t('predict.tabular.inputTitle') }}</dt><dd class="text-2xl font-bold tabular-nums">{{ fields.length }}칸</dd></div>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('predict.tallyTitle') }}</dt>
          <!-- 색 막대가 아니라 읽히는 칩(AnswerList `rankedTally`) -->
          <dd class="flex flex-wrap gap-1.5">
            <span v-for="e in (isImage ? imgTally : tally)" :key="String(e.value)" class="flex items-baseline gap-1.5 rounded-field border px-2 py-0.5" :class="tallyTone(e.value, isImage ? imgRanks : new Map([['versicolor', 0], ['virginica', 1]]))">
              <span class="font-bold">{{ e.value }}</span><span class="text-ink-soft">{{ t('meta.countUnit', { count: e.count }) }}</span>
            </span>
          </dd>
        </div>
      </template>

      <!-- ═══ 종류 모름 ═══ -->
      <div v-if="state === 'unsupported'" data-kind="empty" :class="[empty, dashedIdle]">
        <p class="font-bold">{{ t('data.unsupportedKind') }}</p>
        <p class="text-ink-soft">{{ t('data.unsupportedKindNext') }}</p>
      </div>

      <!-- ═══ 모델 없음 ═══ -->
      <div v-else-if="state === 'noModel'" data-kind="empty" :class="[empty, dashedIdle]">
        <p class="font-bold">{{ t('predict.tabular.emptyReason') }}</p>
        <p class="text-ink-soft">{{ t('predict.tabular.emptyNext') }}</p>
      </div>

      <!-- ═══ 표 데이터 ═══ -->
      <template v-else-if="isTabular">
        <!-- 입력은 양자택일 — 고르는 카드 둘 -->
        <div class="grid gap-3 md:grid-cols-2" role="radiogroup">
          <button type="button" role="radio" :aria-checked="state !== 'file'" data-kind="choice" :class="[choice, state !== 'file' ? on : off]" @click="state = 'value'">
            <span class="flex items-center gap-2 font-bold"><span class="text-2xl" aria-hidden="true">✎</span>{{ t('predict.tabular.inputChoiceValue') }}</span>
            <span class="text-ink-soft break-keep">{{ t('predict.tabular.inputChoiceValueNote') }}</span>
          </button>
          <button type="button" role="radio" :aria-checked="state === 'file'" data-kind="choice" :class="[choice, state === 'file' ? on : off]" @click="state = 'file'">
            <span class="flex items-center gap-2 font-bold"><span class="text-2xl" aria-hidden="true">▤</span>{{ t('predict.tabular.inputChoiceFile') }}</span>
            <span class="text-ink-soft break-keep">{{ t('predict.tabular.inputChoiceFileNote') }}</span>
          </button>
        </div>

        <!-- 필터 -->
        <section data-kind="panel" :class="panel">
          <div class="flex flex-wrap items-start gap-x-3 gap-y-2">
            <h3 :class="[cardTitle, 'text-ink-soft']">{{ t('predict.filterExperiments') }}</h3>
            <p class="tabular-nums text-ink-soft">{{ filterCount }}</p>
            <AppButton variant="ghost" @click="onExp = onExp.size === experiments.length ? new Set() : new Set(experiments)">{{ onExp.size === experiments.length ? t('common.clearAll') : t('common.selectAll') }}</AppButton>
            <div class="flex flex-wrap gap-1.5">
              <button v-for="e in experiments" :key="e" type="button" :aria-pressed="onExp.has(e)" :class="[chip, onExp.has(e) ? 'border-brand bg-brand-soft text-brand' : 'border-line text-ink-soft']" @click="onExp = flip(onExp, e)">{{ t('results.experimentName', { index: e }) }}</button>
            </div>
          </div>
          <div class="flex flex-wrap items-start gap-x-3 gap-y-2 border-t border-dashed border-line-strong pt-3">
            <h3 :class="[cardTitle, 'text-ink-soft']">{{ t('predict.filterAlgorithms') }}</h3>
            <AppButton variant="ghost" @click="onAlg = onAlg.size === algorithms.length ? new Set() : new Set(algorithms)">{{ onAlg.size === algorithms.length ? t('common.clearAll') : t('common.selectAll') }}</AppButton>
            <div class="flex flex-wrap gap-1.5">
              <button v-for="a in algorithms" :key="a" type="button" :aria-pressed="onAlg.has(a)" :class="[chip, onAlg.has(a) ? 'border-brand bg-brand-soft text-brand' : 'border-line text-ink-soft']" @click="onAlg = flip(onAlg, a)">{{ t(`algorithms.${a}`) }}</button>
            </div>
          </div>
        </section>

        <p v-if="state === 'cluster'" class="font-bold text-caution break-keep">{{ t('predict.clusterAnswerNote') }}</p>

        <div v-if="state === 'filterEmpty'" data-kind="empty" :class="[empty, dashedIdle]">
          <p class="font-bold">{{ t('predict.filterEmptyReason') }}</p>
          <p class="text-ink-soft">{{ t('predict.filterEmptyNext') }}</p>
        </div>

        <!-- 한 건 입력: 왼쪽 붙박이 입력, 오른쪽 답 카드 -->
        <div v-else-if="state !== 'file'" class="flex flex-col gap-5 md:flex-row">
          <section data-kind="panel" :class="[panel, 'min-w-0 flex-1 self-start md:sticky md:top-4 md:max-w-lg wrap-anywhere']" data-solid>
            <div class="flex flex-col gap-1.5 break-keep">
              <div :class="cardHead">
                <h3 :class="cardTitle">{{ t('predict.tabular.inputTitle') }}</h3>
                <AppButton variant="ghost" @click="values = {}">{{ t('predict.tabular.clear') }}</AppButton>
              </div>
              <p class="text-ink-soft">{{ t('predict.tabular.inputLead') }}</p>
              <p role="status" :class="inputStatus === 'incomplete' ? 'font-bold text-caution' : 'text-ink-soft'">{{ statusText }}</p>
            </div>
            <div class="grid gap-4 sm:grid-cols-2">
              <label v-for="f in fields" :key="f.name" class="flex flex-col gap-1">
                <span class="font-bold">{{ f.name }}</span>
                <input v-model="values[f.name]" type="number" step="any" :class="[input, 'px-3 py-2']" />
                <!-- 범위는 글 대신 작은 눈금: 입력값이 범위 어디쯤인가 -->
                <span class="relative h-1.5 rounded-pill bg-surface-sunken" aria-hidden="true">
                  <span v-if="values[f.name]" class="absolute top-1/2 size-3 -translate-y-1/2 rounded-full bg-brand" :style="{ left: `${Math.min(100, Math.max(0, ((Number(values[f.name]) - f.min) / (f.max - f.min)) * 100))}%` }" />
                </span>
                <span class="text-ink-soft tabular-nums">{{ t('predict.tabular.range', { min: f.min, max: f.max }) }}</span>
              </label>
              <label class="flex flex-col gap-1">
                <span class="font-bold">color</span>
                <select v-model="color" :class="[input, 'px-3 py-2']">
                  <option value="">{{ t('predict.tabular.pickOption') }}</option>
                  <option>red</option><option>blue</option>
                </select>
              </label>
            </div>
          </section>

          <section class="flex min-w-0 flex-1 flex-col gap-5" :aria-label="t('predict.answerTitle')">
            <div class="flex flex-col gap-1.5 break-keep">
              <h3 :class="cardTitle">{{ t('predict.answerTitle') }}</h3>
              <p class="text-ink-soft">{{ t('predict.tabular.answerLead') }}</p>
            </div>
            <!-- 갈림표: 같은 답 = 같은 색 -->
            <section v-if="state === 'value'" class="flex flex-col gap-1.5 break-keep">
              <h4 class="font-bold">{{ t('predict.tallyTitle') }}</h4>
              <p class="text-ink-soft">{{ t('predict.tallyLead') }}</p>
              <ul class="flex flex-wrap gap-2">
                <li v-for="e in tally" :key="e.value" class="flex items-baseline gap-2 rounded-field border border-line px-3 py-1.5">
                  <span class="size-3 self-center rounded-full" :class="tone[e.value]" aria-hidden="true" />
                  <span class="font-bold tabular-nums">{{ e.value }}</span>
                  <span class="text-ink-soft">{{ t('meta.countUnit', { count: e.count }) }}</span>
                </li>
              </ul>
            </section>
            <ul class="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3" :class="choiceList">
              <li v-for="m in shownModels" :key="m.id" data-kind="choice" :class="[choice, m.answer && tone[m.answer] ? 'border-brand-line' : 'border-line', m.omitted ? 'border-dashed' : '']">
                <span v-if="m.answer && tone[m.answer]" class="h-1.5 rounded-pill" :class="tone[m.answer]" aria-hidden="true" />
                <p class="font-bold">{{ t(`algorithms.${m.algorithm}`) }}</p>
                <p class="text-ink-soft">{{ t(m.runtime) }}</p>
                <AppPopover side="top" class="self-start">
                  <template #trigger="{ open }">
                    <button type="button" :aria-expanded="open" class="text-ink-soft underline decoration-dotted underline-offset-4">{{ t('results.experimentName', { index: m.exp }) }} ⓘ</button>
                  </template>
                  <h5 class="font-bold">{{ t('results.paramTitle') }}</h5>
                  <p v-if="m.params.length === 0" class="mt-2 text-ink-soft">{{ t('train.noTuning') }}</p>
                  <dl v-else class="mt-2 flex flex-col gap-1.5">
                    <div v-for="p in m.params" :key="p.label" class="flex items-baseline justify-between gap-4"><dt class="text-ink-soft">{{ p.label }}</dt><dd class="font-bold tabular-nums">{{ p.value }}</dd></div>
                  </dl>
                </AppPopover>
                <p v-if="m.answer && state !== 'cluster'" class="text-xl font-bold tabular-nums text-brand-strong">{{ m.answer }}</p>
                <p v-else-if="m.answer" class="text-xl font-bold tabular-nums text-brand-strong">{{ m.answer }}</p>
                <section v-if="m.probs.length" class="mt-2 flex flex-col gap-2">
                  <h5 class="text-ink-soft">{{ t('predict.probability') }}</h5>
                  <ul class="flex flex-col gap-1.5">
                    <li v-for="b in m.probs" :key="b.name" class="flex flex-col gap-0.5">
                      <div class="flex justify-between gap-2"><span class="truncate" :class="b.name === m.answer ? 'font-bold' : 'text-ink-soft'">{{ b.name }}</span><span class="tabular-nums" :class="b.name === m.answer ? 'font-bold' : 'text-ink-soft'">{{ Math.round(b.p * 100) }}%</span></div>
                      <div class="h-2 overflow-hidden rounded-pill border border-line-strong bg-surface-sunken"><div class="h-full rounded-pill" :class="b.name === m.answer ? 'bg-brand' : 'bg-brand-line'" :style="{ width: `${b.p * 100}%` }" /></div>
                    </li>
                  </ul>
                </section>
                <p v-if="m.unseen" class="mt-1 font-medium text-caution break-keep">{{ t('predict.tabular.unseenNote', { columns: m.unseen.join(', ') }) }}</p>
                <p v-if="m.omitted" class="mt-1 font-bold text-ink-soft break-keep"><span aria-hidden="true">🔒 </span>{{ t(`modelOmission.${omissionDemo}`) }}</p>
                <p v-else-if="m.failed" class="mt-1 font-medium text-danger break-keep">{{ m.failed }}</p>
                <p v-else-if="m.pending" class="mt-1 text-ink-faint break-keep">{{ t('predict.tabular.waiting') }}</p>
              </li>
            </ul>

            <!-- 군집 답의 뜻: 이웃 -->
            <section v-if="state === 'cluster'" class="flex min-w-0 flex-col gap-4">
              <div class="flex flex-col gap-1.5 break-keep">
                <h4 class="font-bold">{{ t('predict.tabular.clusterNeighborTitle') }}</h4>
                <p class="text-ink-soft">{{ t('predict.tabular.clusterNeighborLead') }}</p>
              </div>
              <fieldset class="flex flex-col gap-2">
                <legend class="mb-1 font-bold">{{ t('predict.tabular.clusterModelPick') }}</legend>
                <div class="grid sm:grid-cols-2" :class="choiceList">
                  <button v-for="m in clusterModels" :key="m.id" type="button" data-kind="choice" :class="[choice, pickedCluster === m.id ? on : off]" @click="pickedCluster = m.id">
                    {{ t('predict.tabular.clusterModelLabel', { experiment: t('results.experimentName', { index: m.exp }), model: t('predict.modelName', { algorithm: t(`algorithms.${m.algorithm}`), runtime: t(m.runtime) }) }) }}
                  </button>
                </div>
              </fieldset>
              <div data-kind="inner" :class="inner" class="bg-surface">
                <div>
                  <p class="font-bold">{{ t('predict.modelName', { algorithm: t('algorithms.k_means'), runtime: t('runtimes.mljs') }) }}</p>
                  <p class="text-ink-soft">{{ t('results.experimentName', { index: 1 }) }}</p>
                </div>
                <dl class="grid gap-3 sm:grid-cols-2 md:grid-cols-1 xl:grid-cols-4">
                  <div data-kind="fact" :class="fact"><dt class="text-ink-soft">{{ t('results.tabular.cluster') }}</dt><dd class="text-xl font-bold">{{ t('results.clusterName', { index: 2 }) }}</dd></div>
                  <div data-kind="fact" :class="fact"><dt class="text-ink-soft">{{ t('results.tabular.clusterSize') }}</dt><dd class="text-xl font-bold tabular-nums">48</dd></div>
                  <div data-kind="fact" :class="fact"><dt class="text-ink-soft">petal_length</dt><dd class="text-xl font-bold tabular-nums">4.3</dd></div>
                  <div data-kind="fact" :class="fact"><dt class="text-ink-soft">petal_width</dt><dd class="text-xl font-bold tabular-nums">1.3</dd></div>
                </dl>
                <figure class="flex flex-col gap-1">
                  <figcaption class="break-keep"><span class="font-bold">{{ t('predict.tabular.clusterScatterTitle') }}</span><br /><span class="text-ink-soft">{{ t('predict.tabular.clusterScatterLead') }}</span><span class="sr-only">{{ t('predict.tabular.clusterScatterLeadPlain') }}</span></figcaption>
                  <svg viewBox="0 0 200 110" class="h-44 w-full rounded-panel bg-surface-sunken" aria-hidden="true">
                    <g class="fill-chart-1"><circle v-for="i in 14" :key="i" :cx="20 + (i * 37) % 50" :cy="20 + (i * 23) % 30" r="2.5" /></g>
                    <g class="fill-chart-3"><circle v-for="i in 14" :key="i" :cx="90 + (i * 29) % 50" :cy="50 + (i * 17) % 35" r="2.5" /></g>
                    <g class="fill-chart-5"><circle v-for="i in 14" :key="i" :cx="150 + (i * 13) % 35" :cy="15 + (i * 31) % 40" r="2.5" /></g>
                    <path d="M115 62 l6 6 -6 6 -6 -6z" class="fill-brand stroke-ink" stroke-width="1" />
                  </svg>
                </figure>
                <div class="overflow-x-auto">
                  <table class="w-full tabular-nums text-left [&_th]:text-left">
                    <thead><tr class="bg-surface-sunken"><th v-for="c in ['sepal_length', 'sepal_width', 'petal_length', 'color']" :key="c" class="px-3 py-2 text-left">{{ c }}</th></tr></thead>
                    <tbody>
                      <tr class="border-t border-line"><td class="px-3 py-2">6.0</td><td class="px-3 py-2">2.9</td><td class="px-3 py-2">4.5</td><td class="px-3 py-2">red</td></tr>
                      <tr class="border-t border-line"><td class="px-3 py-2">6.2</td><td class="px-3 py-2">2.8</td><td class="px-3 py-2">4.8</td><td class="px-3 py-2">{{ t('meta.none') }}</td></tr>
                    </tbody>
                  </table>
                </div>
                <p class="text-ink-faint">{{ t('results.tabular.clusterMemberCount', { shown: 2, total: 48 }, 48) }}</p>
              </div>
            </section>
          </section>
        </div>

        <!-- 파일 일괄 예측 -->
        <section v-else data-kind="panel" :class="panel">
          <h3 :class="cardTitle">{{ t('predict.tabular.tableTitle') }}</h3>
          <div v-if="fileState === 'picking'" data-kind="inner" :class="inner" class="bg-surface-sunken">
            <div class="flex flex-wrap items-center gap-x-6 gap-y-3">
            <span class="font-bold">new-flowers.xlsx</span>
            <label class="flex items-center gap-2"><span class="font-bold text-ink-soft">{{ t('data.tabular.sheet') }}</span><select v-model="sheet" :class="input"><option>Sheet1</option><option>Sheet2</option></select></label>
            <label class="flex items-center gap-2"><input v-model="hasHeader" type="checkbox" class="size-4 accent-brand" /><span class="font-bold">{{ t('data.tabular.hasHeader') }}</span></label>
            </div>
          </div>
          <div v-if="fileState === 'loaded'" class="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span class="max-w-56 truncate font-bold">new-flowers.csv</span>
            <span class="flex items-baseline gap-1.5"><AppBadge>{{ t('meta.tabular.rows') }}</AppBadge><span class="font-bold tabular-nums">1,204</span></span>
            <AppButton variant="ghost" class="ml-auto" @click="fileState = 'none'">{{ t('predict.tabular.fileRemove') }}</AppButton>
          </div>
          <div v-else-if="fileState !== 'picking'" data-kind="drop" :class="[drop, 'border-line-strong']">
            <span class="text-3xl" aria-hidden="true">⇪</span>
            <AppButton variant="secondary" @click="fileState = 'reading'">{{ fileState === 'reading' ? t('data.tabular.reading') : t('data.tabular.choose') }}</AppButton>
            <p class="text-ink-faint break-keep">{{ t('data.tabular.dropHint') }}</p>
          </div>
          <div v-if="fileState !== 'loaded'" data-kind="inner" :class="inner" class="bg-surface-sunken break-keep">
            <p class="font-bold text-ink-soft">{{ t('predict.tabular.fileEmptyReason') }}</p>
            <p class="text-ink-faint">{{ t('predict.tabular.fileEmptyNext') }}</p>
          </div>
          <template v-else>
            <label class="flex items-center gap-2"><input v-model="showFeatures" type="checkbox" class="size-4 accent-brand" /><span class="font-bold">{{ t('predict.tabular.showFeatures') }}</span></label>
            <p class="text-ink-soft">{{ t('predict.tabular.computing') }}</p>
            <p data-kind="inner" :class="inner" class="border-danger/30 bg-danger-soft font-bold break-keep">{{ t('client.PREDICT_DATASET_COLUMN_MISSING', { columns: 'color' }) }}</p>
            <div class="overflow-x-auto">
              <table class="w-full tabular-nums text-left [&_th]:text-left">
                <thead>
                  <tr class="bg-surface-sunken">
                    <th class="min-w-20 px-3 py-2 text-left">{{ t('predict.tabular.rowNumber') }}</th>
                    <template v-if="showFeatures"><th v-for="f in fields" :key="f.name" class="min-w-32 px-3 py-2 text-left">{{ f.name }}</th></template>
                    <th v-for="(m, i) in models.slice(0, 3)" :key="m.id" class="min-w-40 px-3 py-2 text-left">
                      <span class="flex flex-col"><span>{{ t('results.experimentName', { index: m.exp }) }}</span><span class="font-normal text-ink-faint">{{ t(`algorithms.${m.algorithm}`) }}</span></span>
                      <span v-if="i < 2" class="sr-only">{{ t('predict.tabular.probabilityColumn', { model: t(`algorithms.${m.algorithm}`) }) }}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(r, ri) in batchRows" :key="ri" class="odd:bg-surface even:bg-surface-sunken">
                    <td class="px-3 py-2 text-ink-faint">{{ (page - 1) * 4 + ri + 1 }}</td>
                    <template v-if="showFeatures"><td v-for="j in 4" :key="j" class="px-3 py-2">{{ r[j - 1] }}</td></template>
                    <td class="px-3 py-2 font-bold">
                      <span class="flex items-center gap-2"><span class="size-3 rounded-full" :class="tone[r[4]]" aria-hidden="true" />{{ t('predict.tabular.cellWithProbability', { value: r[4], percent: `${r[5]}%` }) }}</span>
                    </td>
                    <td class="px-3 py-2 font-bold">
                      <span class="flex items-center gap-2"><span class="size-3 rounded-full" :class="tone[r[6]]" aria-hidden="true" />{{ t('predict.tabular.cellWithProbability', { value: r[6], percent: `${r[7]}%` }) }}</span>
                      <span v-if="r[9]" class="block font-normal text-caution">{{ t('predict.tabular.unseenMark') }}</span>
                    </td>
                    <td class="px-3 py-2 font-bold" :class="r[8] === '—' ? 'text-danger' : ''">{{ r[8] }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div class="grid gap-1 break-keep">
              <p class="text-ink-soft">{{ t('predict.tabular.failedCellsLead') }}</p>
              <p class="font-medium text-danger">{{ t('client.UNEXPECTED_ERROR') }}</p>
            </div>
            <p class="font-medium text-caution break-keep">{{ t('predict.tabular.unseenNote', { columns: 'color' }) }}</p>
            <div class="flex items-center justify-between gap-4">
              <AppButton variant="secondary" @click="page = Math.max(1, page - 1)">{{ t('common.prevPage') }}</AppButton>
              <p class="tabular-nums text-ink-soft">{{ page }} / 301</p>
              <AppButton variant="secondary" @click="page = Math.min(301, page + 1)">{{ t('common.nextPage') }}</AppButton>
            </div>
          </template>
        </section>
      </template>

      <!-- ═══ 이미지 · 사진 없음 ═══ -->
      <!-- 빈 자리가 곧 드롭존(ImagePredictPanel `inviting`) — 판 전체가 받는다 -->
      <div v-else-if="state === 'imageEmpty'" data-kind="empty" :class="[empty, 'transition-colors', dragging ? 'border-brand bg-brand-soft' : dashedIdle]">
        <span class="text-4xl" aria-hidden="true">🖼</span>
        <p class="font-bold">{{ t('predict.image.emptyReason') }}</p>
        <p class="text-ink-soft">{{ t('predict.image.emptyNext') }}</p>
        <AppPopover>
          <template #trigger><AppButton size="lg">{{ t('predict.image.add') }}</AppButton></template>
          <template #default="{ close }">
            <div class="flex flex-col gap-2">
              <AppButton v-for="s in imgSources" :key="s.id" :variant="s.variant" @click="close(); state = 'image'">{{ s.label }}</AppButton>
            </div>
          </template>
        </AppPopover>
      </div>

      <!-- ═══ 이미지 예측 ═══ -->
      <template v-else>
        <!-- 사진 묶음 조작 — 엄지 바에서 내린 것: 전체 삭제(누르면 danger 확인창) · 준비 취소.
             늘 있는 [전체 삭제]가 줄 첫 자리 — 준비 문구가 끼어들어도 작업판 첫 요소가 움직이지 않는다(측정기 shift) -->
        <div class="flex flex-wrap items-center gap-3">
          <AppButton variant="secondary" @click="clearing = true">{{ t('predict.image.clear') }}</AppButton>
          <span v-if="baking" class="font-bold tabular-nums" role="status">{{ t('meta.image.preparing', { done: 12, total: 40 }) }}</span>
          <AppButton v-if="baking" variant="secondary" @click="baking = false">{{ t('common.cancel') }}</AppButton>
        </div>
        <section data-kind="panel" :class="panel">
          <div class="flex flex-wrap items-start gap-x-3 gap-y-2">
            <h3 :class="[cardTitle, 'text-ink-soft']">{{ t('predict.filterExperiments') }}</h3>
            <p class="tabular-nums text-ink-soft">{{ t('predict.filterCount', { shown: 3, total: 3 }, 3) }}</p>
            <AppButton variant="ghost">{{ t('common.clearAll') }}</AppButton>
            <div class="flex flex-wrap gap-1.5">
              <button v-for="e in experiments" :key="e" type="button" aria-pressed="true" :class="[chip, 'border-brand bg-brand-soft text-brand']">{{ t('results.experimentName', { index: e }) }}</button>
            </div>
          </div>
        </section>
        <p v-if="!imageFiltered" class="font-bold text-caution break-keep">{{ t('predict.clusterAnswerNote') }}</p>
        <label v-if="!imageFiltered" class="flex items-center gap-2"><input v-model="cardsAll" type="checkbox" class="size-4 accent-brand" /><span class="font-bold">{{ t('predict.image.cardsToggle') }}</span></label>

        <!-- filteredOut — 사진 줄 대신 빈 상태, 쪽 넘김도 없다(ImagePredictPanel `showPages`) -->
        <div v-if="imageFiltered" data-kind="empty" :class="[empty, dashedIdle]">
          <p class="font-bold">{{ t('predict.filterEmptyReason') }}</p>
          <p class="text-ink-soft">{{ t('predict.filterEmptyNext') }}</p>
        </div>

        <ul v-else class="flex flex-col">
          <li v-for="(p, pi) in photos" :key="pi" class="flex flex-col gap-3 py-5 md:flex-row" :class="pi > 0 ? 'border-t border-line' : ''">
            <div class="flex items-start justify-between gap-3 md:contents">
              <span data-kind="thumb" :class="thumb" class="aspect-square w-32 shrink-0 self-start bg-surface-sunken text-6xl" role="img" :aria-label="t('predict.image.photo')">{{ p }}</span>
              <AppButton variant="ghost" class="self-start md:order-last" @click="photos = photos.filter((_, i) => i !== pi)">{{ t('predict.image.remove') }}</AppButton>
            </div>
            <section class="flex min-w-0 flex-1 flex-col gap-3" :aria-label="t('predict.answerTitle')">
              <div class="flex flex-wrap items-center gap-2">
                <button type="button" :aria-expanded="cardsAll && !closedPhotos.has(pi)" class="rounded-field border border-line-strong bg-surface px-3 py-1.5 font-bold text-ink-soft" @click="closedPhotos = flip(closedPhotos, pi)">
                  {{ cardsAll && !closedPhotos.has(pi) ? '▾' : '▸' }} {{ t('predict.image.cardsCount', imgModels.length) }}
                </button>
                <!-- 갈림표: AnswerList의 rankedTally 칩 — 답 글자와 수가 읽힌다 -->
                <ul v-if="pi !== 3" class="flex flex-wrap gap-2" :aria-label="t('predict.tallyTitle')">
                  <li v-for="e in imgTally" :key="String(e.value)" class="flex items-baseline gap-2 rounded-field border px-3 py-1.5" :class="tallyTone(e.value, imgRanks)">
                    <span class="font-bold tabular-nums">{{ e.value }}</span>
                    <span class="text-ink-soft">{{ t('meta.countUnit', { count: e.count }) }}</span>
                  </li>
                </ul>
              </div>
              <ul v-show="cardsAll && !closedPhotos.has(pi)" class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3" :class="choiceList">
                <li v-for="m in imgModels" :key="m.id" data-kind="choice" :class="[choice, 'border-line', m.omitted ? 'opacity-60' : '']">
                  <span v-if="imgTone[m.answer]" class="h-1.5 rounded-pill" :class="imgTone[m.answer]" aria-hidden="true" />
                  <p class="font-bold">{{ t(`algorithms.${m.algorithm}`) }}</p>
                  <p class="text-ink-soft">{{ t(m.runtime) }}</p>
                  <AppPopover side="top" class="self-start">
                    <template #trigger="{ open }">
                      <button type="button" :aria-expanded="open" class="text-ink-soft underline decoration-dotted underline-offset-4">{{ t('results.experimentName', { index: m.exp }) }} ⓘ</button>
                    </template>
                    <h5 class="font-bold">{{ t('results.paramTitle') }}</h5>
                    <p v-if="m.params.length === 0" class="mt-2 text-ink-soft">{{ t('train.noTuning') }}</p>
                    <dl v-else class="mt-2 flex flex-col gap-1.5">
                      <div v-for="p in m.params" :key="p.label" class="flex items-baseline justify-between gap-4"><dt class="text-ink-soft">{{ p.label }}</dt><dd class="font-bold tabular-nums">{{ p.value }}</dd></div>
                    </dl>
                  </AppPopover>
                  <!-- 못 쓰는 사유(unusableText) → 이 모델만의 실패 → 기다림 — AnswerList 순서 -->
                  <p v-if="m.omitted" class="mt-1 text-ink-soft break-keep">{{ t(`modelOmission.${m.omitted}`) }}</p>
                  <p v-else-if="m.failed" class="mt-1 font-medium text-danger break-keep">{{ m.failed }}</p>
                  <template v-else-if="pi === 3"><p class="text-ink-faint break-keep">{{ t('predict.image.waiting') }}</p></template>
                  <template v-else>
                    <AppPopover v-if="m.algorithm === 'k_means'" side="top" size="photos" class="self-start">
                      <template #trigger="{ open }">
                        <button type="button" :aria-expanded="open" :aria-label="t('predict.clusterEvidenceOpen', { answer: m.answer })" class="text-xl font-bold text-brand-strong underline decoration-dotted underline-offset-4">{{ m.answer }}</button>
                      </template>
                      <div class="flex flex-col gap-2">
                        <h5 class="font-bold">{{ t('predict.clusterEvidenceTitle', { name: m.answer }) }}</h5>
                        <p class="text-ink-soft break-keep">{{ t('predict.clusterEvidenceNote') }}</p>
                        <p class="text-ink-faint">{{ t('predict.clusterEvidenceLoading') }}</p>
                        <ul class="grid grid-cols-3 gap-1.5">
                          <li v-for="i in 9" :key="i" data-kind="thumb" :class="thumb" class="aspect-square bg-surface-sunken text-2xl" role="img" :aria-label="t('results.image.trainingPhoto')">🐱</li>
                        </ul>
                      </div>
                    </AppPopover>
                    <p v-else class="text-xl font-bold text-brand-strong">{{ m.answer }}</p>
                    <!-- 범주별 확률 — AnswerList처럼 이름과 값을 한 줄에, 막대는 아래(학생의 범주 이름은 길이를 정할 수 없다) -->
                    <section v-if="m.probs.length" class="mt-3 flex flex-col gap-2">
                      <h5 class="text-ink-soft">{{ t('predict.probability') }}</h5>
                      <ul class="flex flex-col gap-2">
                        <li v-for="b in m.probs" :key="b.name" class="flex flex-col gap-1">
                          <div class="flex items-baseline justify-between gap-2">
                            <span class="truncate" :class="b.name === m.answer ? 'font-bold' : 'text-ink-soft'">{{ b.name }}</span>
                            <span class="shrink-0 tabular-nums" :class="b.name === m.answer ? 'font-bold' : 'text-ink-soft'">{{ Math.round(b.p * 100) }}%</span>
                          </div>
                          <div class="h-2 w-full overflow-hidden rounded-pill border border-line-strong bg-surface-sunken"><div class="h-full rounded-pill" :class="b.name === m.answer ? 'bg-brand' : 'bg-brand-line'" :style="{ width: `${b.p * 100}%` }" /></div>
                        </li>
                      </ul>
                    </section>
                  </template>
                </li>
              </ul>
            </section>
          </li>
        </ul>
        <div v-if="!imageFiltered" class="flex items-center justify-between gap-4">
          <AppButton variant="secondary" :lock="lockFor('pageFirst', { page: 0 })">{{ t('common.prevPage') }}</AppButton>
          <p class="tabular-nums text-ink-soft">1 / 3</p>
          <AppButton variant="secondary">{{ t('common.nextPage') }}</AppButton>
        </div>
      </template>
    </MockStepFrame>

    <dialog v-if="clearing" open :class="dialogCls" data-solid>
      <h3 :class="cardTitle">{{ t('predict.image.clearTitle') }}</h3>
      <p class="text-ink-soft break-keep">{{ t('predict.image.clearDescription', photos.length) }}</p>
      <div class="flex justify-end gap-2">
        <AppButton variant="secondary" @click="clearing = false">{{ t('common.cancel') }}</AppButton>
        <AppButton variant="danger" @click="(photos = [], clearing = false, state = 'imageEmpty')">{{ t('predict.image.clear') }}</AppButton>
      </div>
    </dialog>
  </div>
</template>
