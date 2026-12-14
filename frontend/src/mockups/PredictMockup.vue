<script setup lang="ts">
/**
 * 목업 — 예측 화면 리디자인 (#52). 앱 코드가 아니다. 개발 서버에서만 라우트가 선다.
 *
 * 정본은 `APPROVED.md`. 구조·조작의 자리는 main(views/predict/**)대로다 — 누르는 것은 동작 바(좁은 폭은 엄지 바),
 * 입력 방식은 진짜 라디오, 범위는 문장 하나. 예측은 할 일이 없는 화면이라 할 일 카드도 숫자 칸도 없다.
 * main에 없던 목업 디자인은 `redesign-candidates/predict/`에 후보안으로 보관했다.
 * 문구는 실제 로케일 키(t)이고 값은 지어낸 것이다.
 */
import {
  panel,
  empty,
  drop,
  dashedIdle,
  choice,
  choiceList,
  on,
  off,
  showToasts,
  type ToastExample,
  cardTitle,
  thumb,
  dialogBox,
  inner,
} from './looks'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useFormat } from '@/composables/useFormat'

import './glass.css'

import AppBadge from '@/components/AppBadge.vue'
import AppButton from '@/components/AppButton.vue'
import AppEmpty from '@/components/AppEmpty.vue'
import AppPopover from '@/components/AppPopover.vue'
import AppTable from '@/components/AppTable.vue'
import { ACTION_ICONS } from '@/icons'
import { lockFor } from '@/locks'
import { rankTally } from '@/views/predict/answer-tones'
import { showsClusterNames } from '@/ml/predict'
import MockAnswerList from './MockAnswerList.vue'
import MockPredictFilters from './MockPredictFilters.vue'
import { asPredictable, type MockModel } from './predictModels'
import MockStepFrame from './MockStepFrame.vue'

const { t } = useI18n()
const format = useFormat()

type State =
  'unsupported' | 'noModel' | 'value' | 'cluster' | 'file' | 'filterEmpty' | 'image' | 'imageEmpty'
const state = ref<State>('value')
const states: { id: State; label: string }[] = [
  { id: 'unsupported', label: '① 종류 모름' },
  { id: 'noModel', label: '② 모델 없음' },
  { id: 'value', label: '③ 한 건 입력(분류)' },
  { id: 'cluster', label: '④ 한 건 입력(군집)' },
  { id: 'file', label: '⑤ 파일 일괄 예측' },
  { id: 'filterEmpty', label: '⑥ 필터가 다 거름' },
  { id: 'imageEmpty', label: '⑦ 이미지, 사진 없음' },
  { id: 'image', label: '⑧ 이미지 예측' },
]

const isImage = computed(() => state.value === 'image' || state.value === 'imageEmpty')
const isTabular = computed(
  () => !isImage.value && state.value !== 'unsupported' && state.value !== 'noModel',
)

/* ── 모델과 필터 ── */
const models: MockModel[] = [
  {
    id: 'r1',
    exp: 1,
    algorithm: 'decision_tree',
    runtime: 'runtimes.mljs',
    answer: 'versicolor',
    probs: [
      { name: 'setosa', p: 0.02 },
      { name: 'versicolor', p: 0.9 },
      { name: 'virginica', p: 0.08 },
    ],
    params: [{ label: t('hyperparams.maxDepth'), value: '10' }],
  },
  {
    id: 'r2',
    exp: 1,
    algorithm: 'knn',
    runtime: 'runtimes.mljs',
    answer: 'versicolor',
    probs: [
      { name: 'setosa', p: 0 },
      { name: 'versicolor', p: 0.6 },
      { name: 'virginica', p: 0.4 },
    ],
    params: [{ label: t('hyperparams.k'), value: '5' }],
    unseen: ['color'],
  },
  {
    id: 'r3',
    exp: 2,
    algorithm: 'random_forest',
    runtime: 'runtimes.pyodide-sklearn',
    answer: 'virginica',
    probs: [
      { name: 'setosa', p: 0.01 },
      { name: 'versicolor', p: 0.33 },
      { name: 'virginica', p: 0.66 },
    ],
    params: [],
  },
  {
    id: 'r4',
    exp: 2,
    algorithm: 'naive_bayes',
    runtime: 'runtimes.mljs',
    answer: '',
    probs: [],
    params: [],
    omitted: 'overBudget',
  },
  {
    id: 'r5',
    exp: 3,
    algorithm: 'svm',
    runtime: 'runtimes.server-sklearn',
    answer: '',
    probs: [],
    params: [],
    failed: t('client.UNEXPECTED_ERROR'),
  },
  {
    id: 'r6',
    exp: 3,
    algorithm: 'logistic_regression',
    runtime: 'execution.browser',
    answer: '',
    probs: [],
    params: [],
    pending: true,
  },
]
const clusterModels: MockModel[] = [
  {
    id: 'c1',
    exp: 1,
    algorithm: 'k_means',
    clustering: true,
    runtime: 'runtimes.mljs',
    answer: t('results.clusterName', { index: 2 }),
    probs: [],
    params: [{ label: t('hyperparams.nClusters'), value: '3' }],
  },
  {
    id: 'c2',
    exp: 2,
    algorithm: 'k_means',
    clustering: true,
    runtime: 'runtimes.pyodide-sklearn',
    answer: t('results.clusterName', { index: 0 }),
    probs: [],
    params: [{ label: t('hyperparams.nClusters'), value: '4' }],
  },
]
const shownModels = computed(() => (state.value === 'cluster' ? clusterModels : models))
const omissionDemo = ref<'overBudget' | 'tooLarge' | 'engineUnsupported'>('overBudget')

/*
 * 필터 — 실제 PredictFilters: 축은 지금 경로(표·이미지)의 모델에서 나온다. 셈도 그 모델 수 기준.
 * 켠 것만 들고 있으면 경로를 바꿀 때 축이 달라 어긋나므로 **끈 것**을 들고, 켠 것은 거기서 만든다.
 */
const pathModels = computed(() => (isImage.value ? imgModels : shownModels.value))
const filterExperiments = computed(() => [...new Set(pathModels.value.map((m) => m.exp))])
const filterAlgorithms = computed(() => [...new Set(pathModels.value.map((m) => m.algorithm))])
const offExp = ref(new Set<number>())
const offAlg = ref(new Set<string>())
const onExp = computed({
  get: () => new Set(filterExperiments.value.filter((e) => !offExp.value.has(e))),
  set: (on: Set<number>) =>
    (offExp.value = new Set(filterExperiments.value.filter((e) => !on.has(e)))),
})
const onAlg = computed({
  get: () => new Set(filterAlgorithms.value.filter((a) => !offAlg.value.has(a))),
  set: (on: Set<string>) =>
    (offAlg.value = new Set(filterAlgorithms.value.filter((a) => !on.has(a)))),
})
function flip<T>(s: Set<T>, v: T): Set<T> {
  const n = new Set(s)
  if (n.has(v)) n.delete(v)
  else n.add(v)
  return n
}
const passes = (m: MockModel) => onExp.value.has(m.exp) && onAlg.value.has(m.algorithm)
const visibleTabModels = computed(() =>
  state.value === 'filterEmpty' ? [] : shownModels.value.filter(passes),
)
const visibleImgModels = computed(() => (imageFiltered.value ? [] : imgModels.filter(passes)))
const filterCount = computed(() => {
  const shown = isImage.value ? visibleImgModels.value.length : visibleTabModels.value.length
  return t(
    'predict.filterCount',
    { shown, total: pathModels.value.length },
    pathModels.value.length,
  )
})

/* 갈림표 — 분류 답을 모아 같은 답끼리 같은 색 */
const tone: Record<string, string> = {
  versicolor: 'text-chart-1',
  virginica: 'text-chart-3',
  setosa: 'text-chart-5',
}
/** 표 갈림표 — 이미지와 같은 실제 `rankTally`·`tallyTone`(MockAnswerList). 같은 답 = 같은 등수 = 같은 색. */
const tabRanks = new Map<string, number>([
  ['versicolor', 0],
  ['virginica', 1],
])
const tabTally = rankTally(
  [
    { value: 'versicolor', count: 2 },
    { value: 'virginica', count: 1 },
  ],
  tabRanks,
)

/* ── 한 건 입력 ── */
const fields = [
  { name: 'sepal_length', min: 4.3, max: 7.9 },
  { name: 'sepal_width', min: 2.0, max: 4.4 },
  { name: 'petal_length', min: 1.0, max: 6.9 },
  { name: 'petal_width', min: 0.1, max: 2.5 },
]
const values = ref<Record<string, string>>({
  sepal_length: '6.1',
  sepal_width: '2.8',
  petal_length: '4.7',
  petal_width: '',
})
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
const photos = ref(['cat-1.jpg', 'dog-1.jpg', 'cat-2.jpg', 'fox-1.jpg'])
const cardsAll = ref(true)
const closedPhotos = ref(new Set<number>())
const clearing = ref(false)
const baking = ref(false)
/** 목업 전용: [예측하기]의 임베딩 진행(main `progress`) — 문구만 서고 [취소]는 없다 */
const embedding = ref(false)
/**
 * 이미지 모델 카드 — AnswerList 그대로: 못 쓰는 모델(`model.reason` → `unusableText`, 흐리게)과
 * 이 모델에서만 난 실패(`failure`)도 선다. **학습 때 못 본 값(unseen) 줄은 표 예측만 붙인다**
 * (AnswerList 주석) — 사진 카드에는 서지 않는다.
 */
const imgModels: MockModel[] = [
  {
    id: 'i1',
    exp: 1,
    algorithm: 'knn',
    runtime: 'runtimes.mljs',
    answer: 'cat',
    probs: [
      { name: 'cat', p: 0.8 },
      { name: 'dog', p: 0.2 },
    ],
    params: [{ label: t('hyperparams.k'), value: '5' }],
  },
  {
    id: 'i2',
    exp: 2,
    algorithm: 'logistic_regression',
    runtime: 'runtimes.pyodide-sklearn',
    answer: 'dog',
    probs: [
      { name: 'cat', p: 0.45 },
      { name: 'dog', p: 0.55 },
    ],
    params: [],
  },
  {
    id: 'i3',
    exp: 3,
    algorithm: 'k_means',
    clustering: true,
    runtime: 'runtimes.mljs',
    answer: t('results.clusterName', { index: 1 }),
    probs: [],
    params: [{ label: t('hyperparams.nClusters'), value: '3' }],
  },
  {
    id: 'i4',
    exp: 3,
    algorithm: 'random_forest',
    runtime: 'runtimes.pyodide-sklearn',
    answer: '',
    probs: [],
    params: [],
    omitted: 'tooLarge',
  },
  {
    id: 'i5',
    exp: 3,
    algorithm: 'svm',
    runtime: 'runtimes.server-sklearn',
    answer: '',
    probs: [],
    params: [],
    failed: t('client.UNEXPECTED_ERROR'),
  },
]
/** 갈림표 — 실제 AnswerList의 `rankedTally` 칩(읽히는 글자). 색은 실제 `tallyTone`. */
const imgRanks = new Map<string, number>([
  ['cat', 0],
  ['dog', 1],
])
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
function wait(): Promise<void> {
  return new Promise((r) => setTimeout(r, 800))
}
const dialogCls = `fixed inset-0 z-50 m-auto w-11/12 max-w-lg ${dialogBox}`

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
    <div
      data-mock-strip
      class="mx-4 mt-4 flex flex-wrap items-center gap-2 rounded-field border border-dashed border-line-strong px-3 py-2 sm:mx-5"
    >
      <span class="font-bold text-ink-soft">목업 상태</span>
      <button
        v-for="s in states"
        :key="s.id"
        type="button"
        :class="[seg, state === s.id ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
        @click="state = s.id"
      >
        {{ s.label }}
      </button>
      <template v-if="state === 'file'">
        <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
        <button
          v-for="f in ['none', 'reading', 'picking', 'loaded'] as const"
          :key="f"
          type="button"
          :class="[seg, fileState === f ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
          @click="fileState = f"
        >
          파일 {{ f }}
        </button>
      </template>
      <template v-if="state === 'value'">
        <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
        <button
          v-for="f in ['incomplete', 'computing', 'sampled'] as const"
          :key="f"
          type="button"
          :class="[seg, inputStatus === f ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
          @click="inputStatus = f"
        >
          상태 {{ f }}
        </button>
        <select v-model="omissionDemo" :class="input" aria-label="빠진 모델 사유">
          <option
            v-for="o in ['overBudget', 'tooLarge', 'engineUnsupported'] as const"
            :key="o"
            :value="o"
          >
            {{ o }}
          </option>
        </select>
      </template>
      <template v-if="isImage">
        <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
        <button
          type="button"
          :class="[seg, baking ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
          @click="
            () => {
              baking = !baking
              embedding = false
            }
          "
        >
          사진 준비 중
        </button>
        <button
          type="button"
          :class="[seg, embedding ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
          @click="
            () => {
              embedding = !embedding
              baking = false
            }
          "
        >
          예측 중 진행
        </button>
      </template>
      <template v-if="state === 'image'">
        <button
          type="button"
          :class="[seg, imageFiltered ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
          @click="imageFiltered = !imageFiltered"
        >
          필터가 다 거름
        </button>
      </template>
      <template v-if="isImage">
        <button
          type="button"
          :class="[seg, dragging ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
          @click="dragging = !dragging"
        >
          끌어옴
        </button>
      </template>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <button type="button" :class="[seg, 'text-ink-soft']" @click="showToasts(toastExamples)">
        알림 예시
      </button>
      <!-- 전부 켬: 이 화면에서 동시에 켤 수 있는 상태(사진 준비·필터 거름·끌어옴)를 다 켠다 -->
      <button
        type="button"
        :class="[seg, 'text-ink-soft']"
        @click="
          () => {
            baking = true
            imageFiltered = true
            dragging = true
          }
        "
      >
        전부 켬
      </button>
    </div>

    <MockStepFrame
      :title="t('steps.predict.label')"
      :purpose="t(isImage ? 'steps.predict.image.purpose' : 'steps.predict.tabular.purpose')"
      :bare="state === 'unsupported'"
      @dragover.prevent="isImage && (dragging = true)"
      @dragleave="dragging = false"
      @drop.prevent="
        () => {
          dragging = false
          isImage && (state = 'image')
        }
      "
    >
      <!-- 동작 바 — main StepActionBar가 드는 것 그대로(좁은 폭은 엄지 바). 할 일 카드는 없다(할 일 없는 화면). -->
      <!-- 사진의 진행 문구는 사진 수와 무관하게 선다(main ImagePredictPanel — 0장 첫 굽기 포함) -->
      <template v-if="isImage && (baking || embedding)" #below>
        <span class="font-bold tabular-nums" role="status">{{
          t('meta.image.preparing', { done: 12, total: 40 })
        }}</span>
      </template>
      <template v-if="state !== 'unsupported' && state !== 'noModel'" #actions>
        <template v-if="state === 'value' || state === 'cluster' || state === 'filterEmpty'">
          <AppButton
            variant="secondary"
            :label="t('predict.tabular.fromData')"
            @click="inputStatus = 'sampled'"
          >
            <span class="sm:hidden">{{ t('predict.tabular.fromDataShort') }}</span>
            <span class="hidden sm:inline">{{ t('predict.tabular.fromData') }}</span>
          </AppButton>
          <AppButton variant="secondary" @click="values = {}">{{
            t('predict.tabular.clear')
          }}</AppButton>
          <AppButton :action="wait">
            {{ t('predict.run') }}
            <template #pending>{{ t('predict.running') }}</template>
          </AppButton>
        </template>
        <template v-else-if="state === 'file'">
          <!-- 고르는 중에는 바가 그 파일을 든다 — 정하는 것과 확정하는 것이 한 자리(main 주석) -->
          <template v-if="fileState === 'picking'">
            <span class="max-w-56 truncate font-bold">new-flowers.xlsx</span>
            <label class="flex items-center gap-2"
              ><span class="font-bold text-ink-soft">{{ t('data.tabular.sheet') }}</span
              ><select v-model="sheet" :class="input">
                <option>Sheet1</option>
                <option>Sheet2</option>
              </select></label
            >
            <label class="flex items-center gap-2"
              ><input
                v-model="hasHeader"
                type="checkbox"
                class="size-4 shrink-0 accent-brand"
              /><span class="font-bold">{{ t('data.tabular.hasHeader') }}</span></label
            >
            <AppButton variant="secondary" @click="fileState = 'none'">{{
              t('common.cancel')
            }}</AppButton>
            <AppButton @click="fileState = 'loaded'">{{ t('data.tabular.use') }}</AppButton>
          </template>
          <template v-else>
            <AppButton variant="secondary" @click="fileState = 'picking'">{{
              fileState === 'loaded' ? t('predict.tabular.fileChange') : t('data.tabular.choose')
            }}</AppButton>
            <AppButton
              v-if="fileState === 'loaded'"
              variant="secondary"
              @click="fileState = 'none'"
              >{{ t('predict.tabular.fileRemove') }}</AppButton
            >
            <AppButton v-if="fileState === 'loaded'">{{ t('predict.tabular.download') }}</AppButton>
          </template>
        </template>
        <template v-else-if="isImage">
          <!-- 빈 상태에서는 [사진 추가]가 가운데 빈 상태의 것 하나뿐이다(main §8.9) -->
          <AppPopover v-if="state === 'image'">
            <template #trigger
              ><AppButton variant="secondary">{{ t('predict.image.add') }}</AppButton></template
            >
            <template #default="{ close }">
              <div class="flex flex-col gap-2">
                <AppButton
                  v-for="s in imgSources"
                  :key="s.id"
                  :variant="s.variant"
                  @click="close()"
                  >{{ s.label }}</AppButton
                >
              </div>
            </template>
          </AppPopover>
          <!-- 굽는 동안만 선다(코드 소유자 결정 11) -->
          <AppButton v-if="baking" variant="secondary" @click="baking = false">{{
            t('common.cancel')
          }}</AppButton>
          <AppButton v-if="state === 'image'" variant="secondary" @click="clearing = true">{{
            t('predict.image.clear')
          }}</AppButton>
          <AppButton>
            {{ t('predict.run') }}
            <template #pending>{{ t('predict.running') }}</template>
          </AppButton>
        </template>
      </template>

      <!-- ═══ 종류 모름 ═══ -->
      <!-- main `PredictView`: 종류를 모르면 머리(제목·목적문) 없이 빈 상태만 선다(`bare`) -->
      <AppEmpty
        v-if="state === 'unsupported'"
        data-kind="empty"
        :reason="t('data.unsupportedKind')"
        :next="t('data.unsupportedKindNext')"
      />

      <!-- ═══ 모델 없음 ═══ -->
      <AppEmpty
        v-else-if="state === 'noModel'"
        data-kind="empty"
        :reason="t('predict.tabular.emptyReason')"
        :next="t('predict.tabular.emptyNext')"
      />

      <!-- ═══ 표 데이터 ═══ -->
      <template v-else-if="isTabular">
        <!-- 입력은 양자택일 — main처럼 진짜 라디오 둘(name="predict-input-mode"), 정확히 반씩 -->
        <div
          data-kind="panel"
          class="grid gap-4 rounded-card border border-line bg-surface p-4 shadow-card ink-trim sm:p-5 md:grid-cols-2"
        >
          <label class="-my-1 flex cursor-pointer items-start gap-2">
            <input
              type="radio"
              name="predict-input-mode"
              class="mt-1 size-4 shrink-0 accent-brand"
              :checked="state !== 'file'"
              @change="state = 'value'"
            />
            <span class="flex flex-col">
              <span class="font-bold">{{ t('predict.tabular.inputChoiceValue') }}</span>
              <span class="text-ink-faint">{{ t('predict.tabular.inputChoiceValueNote') }}</span>
            </span>
          </label>
          <label class="-my-1 flex cursor-pointer items-start gap-2">
            <input
              type="radio"
              name="predict-input-mode"
              class="mt-1 size-4 shrink-0 accent-brand"
              :checked="state === 'file'"
              @change="state = 'file'"
            />
            <span class="flex flex-col">
              <span class="font-bold">{{ t('predict.tabular.inputChoiceFile') }}</span>
              <span class="text-ink-faint">{{ t('predict.tabular.inputChoiceFileNote') }}</span>
            </span>
          </label>
        </div>

        <!-- 필터: 실제 PredictFilters — 이미지 경로와 같은 부품 -->
        <MockPredictFilters
          v-model:on-exp="onExp"
          v-model:on-alg="onAlg"
          :experiments="filterExperiments"
          :algorithms="filterAlgorithms"
          :count="filterCount"
        />

        <p
          v-if="showsClusterNames(visibleTabModels.map(asPredictable), true)"
          class="font-bold text-caution break-keep"
        >
          {{ t('predict.clusterAnswerNote') }}
        </p>

        <div v-if="state === 'filterEmpty'" data-kind="empty" :class="[empty, dashedIdle]">
          <div>
            <p class="font-bold">{{ t('predict.filterEmptyReason') }}</p>
            <p class="text-ink-soft">{{ t('predict.filterEmptyNext') }}</p>
          </div>
        </div>

        <!-- 한 건 입력: 왼쪽 붙박이 입력, 오른쪽 답 카드 -->
        <div v-else-if="state !== 'file'" class="flex flex-col gap-5 md:flex-row">
          <section
            data-kind="panel"
            :class="[
              panel,
              'min-w-0 flex-1 self-start md:sticky md:top-4 stick-under-task md:max-w-lg wrap-anywhere',
            ]"
            data-solid
          >
            <div class="flex flex-col gap-1.5 break-keep">
              <h3 :class="cardTitle">{{ t('predict.tabular.inputTitle') }}</h3>
              <div>
                <p class="text-ink-soft">{{ t('predict.tabular.inputLead') }}</p>
                <p
                  role="status"
                  :class="inputStatus === 'incomplete' ? 'font-bold text-caution' : 'text-ink-soft'"
                >
                  {{ statusText }}
                </p>
              </div>
            </div>
            <div class="grid gap-4 sm:grid-cols-2">
              <label v-for="f in fields" :key="f.name" class="flex flex-col gap-1">
                <span class="font-bold">{{ f.name }}</span>
                <input
                  v-model="values[f.name]"
                  type="number"
                  step="any"
                  :class="[input, 'px-3 py-2']"
                />
                <span class="text-ink-soft tabular-nums">{{
                  t('predict.tabular.range', { min: f.min, max: f.max })
                }}</span>
              </label>
              <label class="flex flex-col gap-1">
                <span class="font-bold">color</span>
                <select v-model="color" :class="[input, 'px-3 py-2']">
                  <option value="">{{ t('predict.tabular.pickOption') }}</option>
                  <option>red</option>
                  <option>blue</option>
                </select>
              </label>
            </div>
          </section>

          <section
            class="flex min-w-0 flex-1 flex-col gap-5"
            :aria-label="t('predict.answerTitle')"
          >
            <div class="flex flex-col gap-1.5 break-keep">
              <h3 :class="cardTitle">{{ t('predict.answerTitle') }}</h3>
              <p class="text-ink-soft">{{ t('predict.tabular.answerLead') }}</p>
            </div>
            <!-- 답 목록: 실제 AnswerList — 이미지 경로와 같은 부품(MockAnswerList) -->
            <MockAnswerList
              :models="visibleTabModels"
              :ranks="state === 'value' ? tabRanks : null"
              :tally="state === 'value' ? tabTally : []"
              :waiting="t('predict.tabular.waiting')"
              :omission="omissionDemo"
            />

            <!-- 군집 답의 뜻: 이웃 -->
            <section v-if="state === 'cluster'" class="flex min-w-0 flex-col gap-4">
              <div class="flex flex-col gap-1.5 break-keep">
                <h4 class="font-bold">{{ t('predict.tabular.clusterNeighborTitle') }}</h4>
                <p class="text-ink-soft">{{ t('predict.tabular.clusterNeighborLead') }}</p>
              </div>
              <fieldset class="flex flex-col gap-2">
                <legend class="mb-1 font-bold">{{ t('predict.tabular.clusterModelPick') }}</legend>
                <div class="grid sm:grid-cols-2" :class="choiceList">
                  <button
                    v-for="m in clusterModels"
                    :key="m.id"
                    type="button"
                    data-kind="choice"
                    :class="[choice, pickedCluster === m.id ? on : off]"
                    @click="pickedCluster = m.id"
                  >
                    {{
                      t('predict.tabular.clusterModelLabel', {
                        experiment: t('results.experimentName', { index: m.exp }),
                        model: t('predict.modelName', {
                          algorithm: t(`algorithms.${m.algorithm}`),
                          runtime: t(m.runtime),
                        }),
                      })
                    }}
                  </button>
                </div>
              </fieldset>
              <div data-kind="inner" :class="inner" class="bg-surface">
                <div>
                  <p class="font-bold">
                    {{
                      t('predict.modelName', {
                        algorithm: t('algorithms.k_means'),
                        runtime: t('runtimes.mljs'),
                      })
                    }}
                  </p>
                  <p class="text-ink-soft">{{ t('results.experimentName', { index: 1 }) }}</p>
                </div>
                <!-- 이름은 배지, 값은 plaintext(main ClusterNeighbors §8.16) -->
                <dl class="flex flex-wrap gap-x-6 gap-y-1.5">
                  <div class="flex items-baseline gap-1.5">
                    <dt>
                      <AppBadge>{{ t('results.tabular.cluster') }}</AppBadge>
                    </dt>
                    <dd class="font-bold">{{ t('results.clusterName', { index: 2 }) }}</dd>
                  </div>
                  <div class="flex items-baseline gap-1.5">
                    <dt>
                      <AppBadge>{{ t('results.tabular.clusterSize') }}</AppBadge>
                    </dt>
                    <dd class="font-bold tabular-nums">48</dd>
                  </div>
                  <div class="flex items-baseline gap-1.5">
                    <dt><AppBadge>petal_length</AppBadge></dt>
                    <dd class="font-bold tabular-nums">4.3</dd>
                  </div>
                  <div class="flex items-baseline gap-1.5">
                    <dt><AppBadge>petal_width</AppBadge></dt>
                    <dd class="font-bold tabular-nums">1.3</dd>
                  </div>
                </dl>
                <figure class="relative -mt-1 flex flex-col gap-1">
                  <figcaption class="break-keep">
                    <span class="font-bold">{{ t('predict.tabular.clusterScatterTitle') }}</span
                    ><br /><span class="text-ink-soft">{{
                      t('predict.tabular.clusterScatterLead')
                    }}</span
                    ><span class="sr-only">{{ t('predict.tabular.clusterScatterLeadPlain') }}</span>
                  </figcaption>
                  <svg
                    viewBox="0 0 200 110"
                    class="h-44 w-full rounded-panel bg-surface-sunken"
                    aria-hidden="true"
                  >
                    <g class="fill-chart-1">
                      <circle
                        v-for="i in 14"
                        :key="i"
                        :cx="20 + ((i * 37) % 50)"
                        :cy="20 + ((i * 23) % 30)"
                        r="2.5"
                      />
                    </g>
                    <g class="fill-chart-3">
                      <circle
                        v-for="i in 14"
                        :key="i"
                        :cx="90 + ((i * 29) % 50)"
                        :cy="50 + ((i * 17) % 35)"
                        r="2.5"
                      />
                    </g>
                    <g class="fill-chart-5">
                      <circle
                        v-for="i in 14"
                        :key="i"
                        :cx="150 + ((i * 13) % 35)"
                        :cy="15 + ((i * 31) % 40)"
                        r="2.5"
                      />
                    </g>
                    <path
                      d="M115 62 l6 6 -6 6 -6 -6z"
                      class="fill-brand stroke-ink"
                      stroke-width="1"
                    />
                  </svg>
                </figure>
                <AppTable>
                  <thead>
                    <tr>
                      <th
                        v-for="c in ['sepal_length', 'sepal_width', 'petal_length', 'color']"
                        :key="c"
                        class="whitespace-normal"
                      >
                        {{ c }}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>6.0</td>
                      <td>2.9</td>
                      <td>4.5</td>
                      <td>red</td>
                    </tr>
                    <tr>
                      <td>6.2</td>
                      <td>2.8</td>
                      <td>4.8</td>
                      <td>{{ t('meta.none') }}</td>
                    </tr>
                  </tbody>
                </AppTable>
                <p class="text-ink-soft">
                  {{ t('results.tabular.clusterMemberCount', { shown: 2, total: 48 }, 48) }}
                </p>
              </div>
            </section>
          </section>
        </div>

        <!-- 파일 일괄 예측 -->
        <section v-else data-kind="panel" :class="panel">
          <h3 :class="cardTitle">{{ t('predict.tabular.tableTitle') }}</h3>
          <div v-if="fileState === 'loaded'" class="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span class="max-w-56 truncate font-bold">new-flowers.csv</span>
            <span class="flex items-baseline gap-1.5"
              ><AppBadge>{{ t('meta.tabular.rows') }}</AppBadge
              ><span class="font-bold tabular-nums">1,204</span></span
            >
          </div>
          <div
            v-else-if="fileState !== 'picking'"
            data-kind="drop"
            :class="[drop, 'border-line-strong']"
          >
            <AppButton variant="secondary" @click="fileState = 'reading'">{{
              fileState === 'reading' ? t('data.tabular.reading') : t('data.tabular.choose')
            }}</AppButton>
            <p class="text-ink-soft break-keep">{{ t('data.tabular.dropHint') }}</p>
          </div>
          <div
            v-if="fileState !== 'loaded'"
            data-kind="inner"
            :class="inner"
            class="bg-surface-sunken break-keep"
          >
            <div>
              <p class="font-bold text-ink-soft">{{ t('predict.tabular.fileEmptyReason') }}</p>
              <p class="text-ink-soft">{{ t('predict.tabular.fileEmptyNext') }}</p>
            </div>
          </div>
          <template v-else>
            <label class="-my-1 flex items-center gap-2"
              ><input
                v-model="showFeatures"
                type="checkbox"
                class="size-4 shrink-0 accent-brand"
              /><span class="font-bold">{{ t('predict.tabular.showFeatures') }}</span></label
            >
            <p class="text-ink-soft">{{ t('predict.tabular.computing') }}</p>
            <!-- 경고 상자(문장 줄이 아니다 — 잇단 문장 줄 간격 검사 밖) -->
            <div
              data-kind="inner"
              :class="inner"
              class="border-danger/30 bg-danger-soft font-bold break-keep"
            >
              {{ t('client.PREDICT_DATASET_COLUMN_MISSING', { columns: 'color' }) }}
            </div>
            <div class="overflow-x-auto">
              <table class="w-full tabular-nums text-left th-left">
                <thead>
                  <tr class="bg-surface-sunken">
                    <th class="min-w-20 px-3 py-2 text-left">
                      {{ t('predict.tabular.rowNumber') }}
                    </th>
                    <template v-if="showFeatures"
                      ><th v-for="f in fields" :key="f.name" class="min-w-32 px-3 py-2 text-left">
                        {{ f.name }}
                      </th></template
                    >
                    <th
                      v-for="(m, i) in models.slice(0, 3)"
                      :key="m.id"
                      class="relative min-w-40 px-3 py-2 text-left"
                    >
                      <span class="flex flex-col"
                        ><span>{{ t('results.experimentName', { index: m.exp }) }}</span
                        ><span class="font-normal text-ink-faint">{{
                          t(`algorithms.${m.algorithm}`)
                        }}</span></span
                      >
                      <span v-if="i < 2" class="sr-only">{{
                        t('predict.tabular.probabilityColumn', {
                          model: t(`algorithms.${m.algorithm}`),
                        })
                      }}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="(r, ri) in batchRows"
                    :key="ri"
                    class="odd:bg-surface even:bg-surface-sunken"
                  >
                    <td class="px-3 py-2 text-ink-faint">
                      {{ format.count((page - 1) * 4 + ri + 1) }}
                    </td>
                    <template v-if="showFeatures"
                      ><td v-for="j in 4" :key="j" class="px-3 py-2">{{ r[j - 1] }}</td></template
                    >
                    <td class="px-3 py-2 font-bold">
                      <span :class="tone[r[4]]">{{
                        t('predict.tabular.cellWithProbability', {
                          value: r[4],
                          percent: `${r[5]}%`,
                        })
                      }}</span>
                    </td>
                    <td class="px-3 py-2 font-bold">
                      <span :class="tone[r[6]]">{{
                        t('predict.tabular.cellWithProbability', {
                          value: r[6],
                          percent: `${r[7]}%`,
                        })
                      }}</span>
                      <span v-if="r[9]" class="block font-normal text-caution">{{
                        t('predict.tabular.unseenMark')
                      }}</span>
                    </td>
                    <td class="px-3 py-2 font-bold" :class="tone[r[8]]">{{ r[8] }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div class="break-keep">
              <p class="text-ink-soft">{{ t('predict.tabular.failedCellsLead') }}</p>
              <p class="font-medium text-danger">{{ t('client.UNEXPECTED_ERROR') }}</p>
              <!-- 표 아래 알림 문장은 조건부여도 한 묶음, 한 간격(소유자: 위아래 줄 간격 통일) -->
              <p class="font-medium text-caution">
                {{ t('predict.tabular.unseenNote', { columns: 'color' }) }}
              </p>
            </div>
            <div class="flex items-center justify-between gap-4">
              <AppButton
                variant="secondary"
                :lock="lockFor('pageFirst', { page: page - 1 })"
                @click="page = Math.max(1, page - 1)"
                >{{ t('common.prevPage') }}</AppButton
              >
              <p class="tabular-nums text-ink-soft">{{ page }} / 301</p>
              <AppButton
                variant="secondary"
                :lock="lockFor('pageLast', { page: page - 1, pages: 301 })"
                @click="page = Math.min(301, page + 1)"
                >{{ t('common.nextPage') }}</AppButton
              >
            </div>
          </template>
        </section>
      </template>

      <!-- ═══ 이미지 · 사진 없음 ═══ -->
      <!-- 빈 자리가 곧 드롭존(ImagePredictPanel `inviting`) — 판 전체가 받는다 -->
      <div
        v-else-if="state === 'imageEmpty'"
        data-kind="empty"
        :class="[empty, 'transition-colors', dragging ? 'border-brand bg-brand-soft' : dashedIdle]"
      >
        <div>
          <p class="font-bold">{{ t('predict.image.emptyReason') }}</p>
          <p class="text-ink-soft">{{ t('predict.image.emptyNext') }}</p>
        </div>
        <AppPopover>
          <template #trigger
            ><AppButton size="lg">{{ t('predict.image.add') }}</AppButton></template
          >
          <template #default="{ close }">
            <div class="flex flex-col gap-2">
              <AppButton
                v-for="s in imgSources"
                :key="s.id"
                :variant="s.variant"
                @click="
                  () => {
                    close()
                    state = 'image'
                  }
                "
                >{{ s.label }}</AppButton
              >
            </div>
          </template>
        </AppPopover>
      </div>

      <!-- ═══ 이미지 예측 ═══ -->
      <template v-else>
        <!-- 필터: 표 경로와 같은 부품 — 셈은 이미지 모델 기준 -->
        <MockPredictFilters
          v-model:on-exp="onExp"
          v-model:on-alg="onAlg"
          :experiments="filterExperiments"
          :algorithms="filterAlgorithms"
          :count="filterCount"
        />
        <p
          v-if="showsClusterNames(visibleImgModels.map(asPredictable), photos.length > 0)"
          class="font-bold text-caution break-keep"
        >
          {{ t('predict.clusterAnswerNote') }}
        </p>
        <label v-if="!imageFiltered" class="flex items-center gap-2"
          ><input v-model="cardsAll" type="checkbox" class="size-4 shrink-0 accent-brand" /><span
            class="font-bold"
            >{{ t('predict.image.cardsToggle') }}</span
          ></label
        >

        <!-- filteredOut — 사진 줄 대신 빈 상태, 쪽 넘김도 없다(ImagePredictPanel `showPages`) -->
        <div v-if="imageFiltered" data-kind="empty" :class="[empty, dashedIdle]">
          <div>
            <p class="font-bold">{{ t('predict.filterEmptyReason') }}</p>
            <p class="text-ink-soft">{{ t('predict.filterEmptyNext') }}</p>
          </div>
        </div>

        <ul v-else class="flex flex-col">
          <li
            v-for="(p, pi) in photos"
            :key="pi"
            class="flex flex-col gap-3 py-5 md:flex-row"
            :class="pi > 0 ? 'border-t border-line' : ''"
          >
            <!-- 실제 ImagePredictPanel: 좁으면 [사진 … 빼기] 한 줄 위에, 넓으면 [사진][답][빼기] — 빼기는 맨 오른쪽(md:contents + md:order-last) -->
            <div class="flex shrink-0 items-start justify-between gap-3 md:contents">
              <span
                data-kind="thumb"
                :class="thumb"
                class="aspect-square w-32 shrink-0 self-start bg-surface-sunken"
                role="img"
                :aria-label="t('predict.image.photo')"
                :title="p"
              />
              <AppButton
                variant="ghost"
                class="self-start md:order-last"
                @click="photos = photos.filter((_, i) => i !== pi)"
                >{{ t('predict.image.remove') }}</AppButton
              >
            </div>
            <div class="flex min-w-0 flex-1 flex-col gap-3">
              <!-- 답 목록: 실제 AnswerList — 표 경로와 같은 부품. 접는 단추는 갈림표 칩 왼쪽 한 줄 -->
              <MockAnswerList
                :models="visibleImgModels"
                :ranks="pi === 3 ? null : imgRanks"
                :tally="pi === 3 ? [] : imgTally"
                :waiting="t('predict.image.waiting')"
                :pending="pi === 3"
                :cards-shown="cardsAll && !closedPhotos.has(pi)"
                evidence
              >
                <template #fold>
                  <button
                    type="button"
                    :aria-expanded="cardsAll && !closedPhotos.has(pi)"
                    class="flex items-center gap-1 rounded-field border border-line-strong bg-surface px-3 py-1.5 font-bold text-ink-soft"
                    @click="closedPhotos = flip(closedPhotos, pi)"
                  >
                    <component
                      :is="
                        cardsAll && !closedPhotos.has(pi)
                          ? ACTION_ICONS.hideCards
                          : ACTION_ICONS.showCards
                      "
                      class="size-5 shrink-0"
                      aria-hidden="true"
                    />
                    {{ t('predict.image.cardsCount', visibleImgModels.length) }}
                  </button>
                </template>
              </MockAnswerList>
            </div>
          </li>
        </ul>
        <div v-if="!imageFiltered" class="flex items-center justify-between gap-4">
          <AppButton variant="secondary" :lock="lockFor('pageFirst', { page: 0 })">{{
            t('common.prevPage')
          }}</AppButton>
          <p class="tabular-nums text-ink-soft">1 / 3</p>
          <AppButton variant="secondary" :lock="lockFor('pageLast', { page: 0, pages: 3 })">{{
            t('common.nextPage')
          }}</AppButton>
        </div>
      </template>
    </MockStepFrame>

    <dialog v-if="clearing" open :class="dialogCls" data-solid>
      <h3 :class="cardTitle">{{ t('predict.image.clearTitle') }}</h3>
      <p class="text-ink-soft break-keep">
        {{ t('predict.image.clearDescription', photos.length) }}
      </p>
      <div class="flex justify-end gap-2">
        <AppButton variant="secondary" @click="clearing = false">{{
          t('common.cancel')
        }}</AppButton>
        <AppButton
          variant="danger"
          @click="((photos = []), (clearing = false), (state = 'imageEmpty'))"
          >{{ t('predict.image.clear') }}</AppButton
        >
      </div>
    </dialog>
  </div>
</template>
