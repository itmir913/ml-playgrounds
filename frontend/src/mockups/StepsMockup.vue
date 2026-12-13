<script setup lang="ts">
/**
 * 목업 — 새 디자인 컨셉의 예시안 (#52). 앱 코드가 아니다. 개발 서버에서만 라우트가 선다.
 *
 * **기존 화면의 항목을 하나도 빼지 않는다.** 소스(views/data·preprocess·train)에서 조작 요소와
 * 용어 설명 팝오버(TermPopover, (i))를 목록으로 뽑아 전부 옮겼다. 문구는 가능한 한 실제
 * 로케일 키(t)를 그대로 쓰고, (i)도 실제 `TermPopover`다. 값은 지어낸 것이다.
 * 목록 대조표는 화면 맨 아래 "목업 대조표"에 있다.
 *
 * Fable 감사에서 반영한 것: 4 불투명 층 · 5 상태색 · 7 숫자 칸과 고르는 카드 구분 · 8 열 카드는 요약 자리에만
 */
import { fact, panel, empty, dashedIdle, choice, on, off, showToasts, type ToastExample, cardTitle, cardHead, dialogBox, inner, innerList } from './looks'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import './glass.css'

import AppBadge from '@/components/AppBadge.vue'
import AppButton from '@/components/AppButton.vue'
import AppInput from '@/components/AppInput.vue'
import AppPopover from '@/components/AppPopover.vue'
import TermPopover from '@/components/TermPopover.vue'
import { isLocked, lockFor, lockReasons, turnPage } from '@/locks'
import { splitsData, stratifyBlockFor, usesTarget } from '@/ml/selection'
import { CATEGORICAL_ENCODINGS, MISSING_STRATEGIES, SCALING_METHODS, type TaskType } from '@/project/schema'
import { NO_FACTS, stepTasks, type ProjectFacts } from '@/router/steps'
import MockStepFrame from './MockStepFrame.vue'

const { t } = useI18n()

/** 목업의 가짜 사실 → 실제 등록부의 할 일 목록 (`stepTasks`). 할 일 문장을 지어내지 않는다. */
const facts = computed<ProjectFacts>(() => ({
  ...NO_FACTS,
  datasetReady: dataState.value === 'loaded',
  targetChosen: target.value !== undefined,
  featuresChosen: featureCount.value > 0,
  taskTypeChosen: taskType.value !== '',
  algorithmsChosen: added.value.length > 0,
  trainingDone: trainState.value === 'done' || trainState.value === 'failed',
  modelReady: trainState.value === 'done' || trainState.value === 'failed',
}))
const taskTypeOrNone = computed(() => (taskType.value || undefined) as TaskType | undefined)
function tasksOf(s: Step) {
  return stepTasks(s, facts.value, taskTypeOrNone.value, 'tabular')
}

type Step = 'data' | 'preprocess' | 'train'
const step = ref<Step>('data')
const steps: { id: Step; label: string }[] = [
  { id: 'data', label: '데이터' },
  { id: 'preprocess', label: '전처리' },
  { id: 'train', label: '학습' },
]

/* ── 데이터 ── */
type DataState = 'empty' | 'open' | 'loaded'
const dataState = ref<DataState>('loaded')
const dataStates: { id: DataState; label: string }[] = [
  { id: 'empty', label: '① 없음' },
  { id: 'open', label: '② 파일 확인' },
  { id: 'loaded', label: '③ 불러옴' },
]
const sheet = ref('Sheet1')
const hasHeader = ref(true)
const replaceOpen = ref(false)
/**
 * 실제 TabularPanel의 교체 순서: [교체] → 파일 선택 → 초안 확인(②) → [사용] → 잃는 것이 있을 때만 확인창.
 * 초안에서 [취소]하면 원래 데이터(③)로 돌아간다(`opened = null`).
 */
const replacing = ref(false)
function startReplace(): void {
  chooseFile(() => {
    replacing.value = true
    dataState.value = 'open'
  })
}
function cancelDraft(): void {
  dataState.value = replacing.value ? 'loaded' : 'empty'
  replacing.value = false
}
/** 실제 `needsReplaceConfirm(replaceLosses(...))` — 목업은 "실험 있음" 토글이 잃는 것을 대신한다. */
function requestApply(): void {
  if (replacing.value && hasExperiments.value) {
    replaceOpen.value = true
    return
  }
  applyDraft()
}
function applyDraft(): void {
  replaceOpen.value = false
  replacing.value = false
  dataState.value = 'loaded'
}
/** 0부터 센다(실제 `savedPage.page`). 끝에서는 `pageFirst`·`pageLast` 잠금이 단추를 잠근다. */
const page = ref(0)
const PAGES = 3
/** 목업 단계 줄의 "열 많음" — 초안 확인의 열 검사표가 높이 제한 안에서 구르고 머리가 붙는지 본다. */
const manyColumns = ref(false)

const reading = ref(false)
function chooseFile(next: () => void): void {
  reading.value = true
  setTimeout(() => {
    reading.value = false
    next()
  }, 600)
}

const columns = [
  { name: 'sepal_length', kind: 'numeric', missing: 2, unique: 35, sample: '5.1, 4.9, 4.7', bars: [3, 6, 9, 10, 8, 5, 2] },
  { name: 'sepal_width', kind: 'numeric', missing: 0, unique: 23, sample: '3.5, 3.0, 3.2', bars: [2, 5, 8, 10, 7, 3, 1] },
  { name: 'petal_length', kind: 'numeric', missing: 0, unique: 43, sample: '1.4, 1.3, 1.5', bars: [10, 3, 1, 5, 8, 7, 3] },
  { name: 'petal_width', kind: 'numeric', missing: 0, unique: 22, sample: '0.2, 0.4, 0.3', bars: [10, 2, 3, 6, 7, 5, 4] },
  { name: 'species', kind: 'categorical', missing: 0, unique: 3, sample: 'setosa, versicolor, virginica', bars: [10, 10, 10] },
] as const
/** 초안 확인의 열 검사표(실제 ColumnInspector: 이름·자료형·결측치·값 종류·값 예시). "열 많음"이면 6배로 늘린다. */
const draftColumns = computed(() =>
  manyColumns.value
    ? Array.from({ length: 6 }, (_, i) => columns.map((c) => ({ ...c, name: i ? `${c.name}_${i + 1}` : c.name }))).flat()
    : [...columns],
)
const rows = [
  ['5.1', '3.5', '1.4', '0.2', 'setosa'],
  ['4.9', '3.0', '1.4', '0.2', 'setosa'],
  ['4.7', '3.2', '1.3', '0.2', 'setosa'],
  ['7.0', '3.2', '4.7', '1.4', 'versicolor'],
  ['6.4', '3.2', '4.5', '1.5', 'versicolor'],
  ['6.3', '3.3', '6.0', '2.5', 'virginica'],
]

/* ── 전처리 ── */
type Role = 'target' | 'feature' | 'none'
const roles = ref<Record<string, Role>>({
  sepal_length: 'feature', sepal_width: 'feature', petal_length: 'feature', petal_width: 'feature', species: 'target',
})
/** 실제 `usesTarget`·`splitsData`(ml/selection.ts) — 군집화면 타깃 칸·분할 갈래·타깃 줄이 통째로 없다. */
const usesTargetNow = computed(() => usesTarget(taskTypeOrNone.value))
const splitsNow = computed(() => splitsData(taskTypeOrNone.value))
const target = computed(() => (usesTargetNow.value ? Object.keys(roles.value).find((k) => roles.value[k] === 'target') : undefined))
const featureCount = computed(() => Object.values(roles.value).filter((r) => r === 'feature').length)
function setRole(name: string, role: Role): void {
  if (role === 'target') for (const k of Object.keys(roles.value)) if (roles.value[k] === 'target') roles.value[k] = 'feature'
  roles.value[name] = role
}
function allFeatures(on: boolean): void {
  for (const k of Object.keys(roles.value)) if (roles.value[k] !== 'target') roles.value[k] = on ? 'feature' : 'none'
}
const encodingDialog = ref<string | null>(null)

const amount = ref<'all' | 'sample'>('all')
const sampleRows = ref(100)
const seed = ref(2938743733)
const testMode = ref<'split' | 'file'>('split')
const testFile = ref<'none' | 'open' | 'loaded'>('none')
const testRatio = ref(20)
/** 층화는 값 하나(`settings.split.stratify`)다 — 칸도 한 번에 한 곳에만 선다(`stratifyOnSampleCard`). */
const stratify = ref(true)
const usedRows = computed(() => (amount.value === 'all' ? 150 : sampleRows.value))
const testRows = computed(() =>
  splitsNow.value && testMode.value === 'split' ? Math.round((usedRows.value * testRatio.value) / 100) : 0,
)
/** 실제 `samplingLock` = `lockFor('sampling')`: 타깃을 쓰는 유형에서 타깃을 고르기 전뿐. */
const samplingLock = computed(() => lockFor('sampling', { taskType: taskTypeOrNone.value, target: target.value }))
/** 타깃 열의 값 150개(가짜). species는 50·50·50, 수치 열은 값이 흩어져 있다. */
const targetLabels = computed(() =>
  Array.from({ length: 150 }, (_, i) =>
    target.value === 'species' ? ['setosa', 'versicolor', 'virginica'][Math.floor(i / 50)]! : String(4.3 + (i % 37) / 10),
  ),
)
/**
 * 실제 `stratifyBlock` → `stratifyBlockFor`(ml/selection.ts)를 그대로 부른다. 잠금은 같은 판정 함수를 쓰는
 * 등록부 칸(`stratifyImage` — 표의 `stratifyTabular`는 Dataset 전체를 재료로 받아 목업이 못 만든다).
 */
const stratifyInput = computed(() => ({
  taskType: taskTypeOrNone.value,
  labels: targetLabels.value,
  nSamples: amount.value === 'sample' ? sampleRows.value : undefined,
  split: { method: testMode.value === 'split' ? ('holdout' as const) : ('provided' as const), testSize: testRatio.value / 100 },
}))
const stratifyBlockNow = computed(() => {
  const i = stratifyInput.value
  return stratifyBlockFor(i.taskType, i.labels, i.nSamples, i.split)
})
const stratifyReason = computed(() => {
  const b = stratifyBlockNow.value
  return b === null ? null : t(`client.${b.code}`, b.params ?? {})
})
const stratifyLock = computed(() => lockFor('stratifyImage', stratifyInput.value))
/** 실제 `stratifyOnSampleCard`: 따로 받은 테스트 데이터일 때만 뽑기 카드에 선다. 아니면 나누기 갈래 안. */
const stratifyOnSampleCard = computed(() => splitsNow.value && testMode.value === 'file')
/** 실제 `chooseHoldout`: 붙은 테스트 파일이 있으면 떼기(→ 실험이 있으면 확인창)를 거친다. 초안은 버리지 않는다. */
function chooseHoldout(): void {
  if (testMode.value === 'file' && testFile.value === 'loaded') requestRemoveTest()
  else testMode.value = 'split'
}
/** 실제 `requestRemoveTest` → `removeTest`: 떼면 ①로 돌아간다. */
function requestRemoveTest(): void {
  if (hasExperiments.value) testRemoveOpen.value = true
  else removeTest()
}
function removeTest(): void {
  testRemoveOpen.value = false
  testFile.value = 'none'
  testMode.value = 'split'
}
/** 붙은 파일을 [교체]로 다시 고르는 중 — 초안에서 [취소]하면 붙은 파일로 돌아간다. */
const testReplacing = ref(false)

const missing = ref<string>(MISSING_STRATEGIES[0])
const scaling = ref<string>(SCALING_METHODS[0])
const encoding = ref<string>(CATEGORICAL_ENCODINGS[1])
/** 지금 표의 "전처리" 칸 — 이 열에 실제로 일어나는 일 */
function effectLines(c: (typeof columns)[number]): string[] {
  const out: string[] = []
  if (c.kind === 'categorical') {
    out.push(t(`encodingBasis.${encoding.value}`, { count: c.unique, last: c.unique - 1 }))
    return out
  }
  if (c.missing && missing.value !== 'none' && missing.value !== 'drop') out.push(t('preprocess.tabular.fillWith', { value: '5.84' }))
  if (scaling.value !== 'none') out.push(t(`scalingBasis.${scaling.value}`, { center: '5.84', spread: '0.83' }))
  return out
}
/** 열별 안내 한 줄 (실제 `columnNote` → ColumnPicker의 `noteOf`·`toneOf`). 빨강 = 학습이 거부한다. */
function noteOf(c: (typeof columns)[number]): { text: string; tone: string } | null {
  const role = roles.value[c.name]
  if (role === 'feature' && c.missing && missing.value === 'none') {
    return { text: t('errors.FEATURE_HAS_MISSING', { feature: c.name }), tone: 'text-danger' }
  }
  if (role === 'feature' && c.kind === 'categorical' && encoding.value === 'none') {
    return { text: t('preprocess.tabular.notEncodable'), tone: 'text-caution' }
  }
  return null
}
/** 특성 칸 잠금 (실제 `lockFor('featureRole')` → `TARGET_ROLE`): 타깃 열은 특성이 될 수 없다. */
function featureLock(c: (typeof columns)[number]): string | null {
  return usesTargetNow.value && roles.value[c.name] === 'target' ? t('preprocess.tabular.roleTarget') : null
}
/** 이 열이 지금 특성인가. 군집화면 타깃이 없으므로 타깃 역할로 남은 열도 특성 칸이 열린다(실제 `featuresInUse`). */
function isFeature(name: string): boolean {
  return roles.value[name] === 'feature'
}
/** 실제 TabularPrepSummary의 `blocked` — 계획이 서지 못한 사유. 막혀 있으면 미리보기도 없다. */
const planBlocked = computed(() =>
  taskType.value === 'regression' && target.value === 'species' ? t('errors.TARGET_NOT_NUMERIC', { target: target.value }) : null,
)
/** 실제 TabularPrepPanel `previewEmptyKey` */
const previewEmptyKey = computed(() => {
  if (!taskType.value) return 'preprocess.previewPending'
  if ((usesTargetNow.value && !target.value) || !featureCount.value || planBlocked.value) return 'preprocess.previewEmpty'
  return null
})
/**
 * 실제 `ml/preview.ts`가 내려주는 모양: 원본 열마다 `원래 값` + 바뀐 값 칸(들) + `외 N개`. 빠진 열은 원래 값만.
 * 원-핫은 `PREP_PREVIEW_FEATURE_COUNT`처럼 앞의 몇 칸만 그리고 나머지는 센다(목업은 2칸).
 */
const PREVIEW_ROWS = [0, 1, 2, 3, 5]
const previewColumns = computed(() =>
  columns
    .map((c, j) => ({ c, j }))
    .filter(({ c }) => isFeature(c.name))
    .map(({ c, j }) => {
      const before = PREVIEW_ROWS.map((r) => rows[r]![j]!)
      if (c.kind === 'categorical') {
        if (encoding.value === 'none') return { name: c.name, excluded: true, before, features: [], hidden: 0 }
        if (encoding.value === 'ordinal') {
          const codes = ['setosa', 'versicolor', 'virginica']
          return { name: c.name, excluded: false, before, hidden: 0, features: [{ name: c.name, head: t('preprocess.previewValueCode'), values: before.map((v) => String(codes.indexOf(v))) }] }
        }
        const cats = ['setosa', 'versicolor', 'virginica']
        return {
          name: c.name, excluded: false, before, hidden: cats.length - 2,
          features: cats.slice(0, 2).map((k) => ({ name: `${c.name}=${k}`, head: `${c.name}=${k}`, values: before.map((v) => (v === k ? '1' : '0')) })),
        }
      }
      const scaled = scaling.value !== 'none'
      return {
        name: c.name, excluded: false, before, hidden: 0,
        features: [{
          name: c.name,
          head: t(scaled ? 'preprocess.previewValueScaled' : 'preprocess.previewValueRaw'),
          values: before.map((v) => (scaled ? ((Number(v) - 5.84) / 0.83).toFixed(3) : v)),
        }],
      }
    }),
)
const overridden = ref(new Set<string>())
const reseedOpen = ref(false)
/** 지울 실험이 있는가 — 있으면 테스트 파일 붙이기·떼기가 먼저 확인창을 연다(목업 단계 줄에서 바꾼다). */
const hasExperiments = ref(true)
const testAttachOpen = ref(false)
const testRemoveOpen = ref(false)
/** 실제 ColumnEncodingDialog: 'inherit' + 인코딩 셋. 순서 칸은 실제로 적용될 인코딩이 순서 인코딩일 때만 선다. */
const encChoice = ref<string>('inherit')
const encEffective = computed(() => (encChoice.value === 'inherit' ? encoding.value : encChoice.value))
/** 지정한 순서. 없으면(undefined) 정렬 순서 — [순서 지우기]는 지정했을 때만 선다. */
const encOrder = ref<string[] | undefined>(undefined)
const encShown = computed(() => encOrder.value ?? ['setosa', 'versicolor', 'virginica'])
function fillOrder(dir: 'ascending' | 'descending'): void {
  const sorted = ['setosa', 'versicolor', 'virginica']
  encOrder.value = dir === 'ascending' ? sorted : [...sorted].reverse()
}
function moveOrder(i: number, d: -1 | 1): void {
  const next = [...encShown.value]
  const [v] = next.splice(i, 1)
  next.splice(i + d, 0, v!)
  encOrder.value = next
}
function openEncoding(name: string): void {
  encChoice.value = overridden.value.has(name) ? 'ordinal' : 'inherit'
  encodingDialog.value = name
}
function applyEncoding(): void {
  const name = encodingDialog.value
  if (name) {
    if (encChoice.value === 'inherit') overridden.value.delete(name)
    else overridden.value.add(name)
  }
  encodingDialog.value = null
}
const missingHelp = computed(() => MISSING_STRATEGIES.map((s) => ({ term: t(`missingStrategy.${s}`), body: t(`missingHelp.${s}`) })))
const scalingHelp = computed(() => SCALING_METHODS.map((s) => ({ term: t(`scalingMethod.${s}`), body: t(`scalingHelp.${s}`) })))
const encodingHelp = computed(() => CATEGORICAL_ENCODINGS.map((s) => ({ term: t(`categoricalEncoding.${s}`), body: t(`encodingHelp.${s}`) })))

/* ── 학습 ── */
type TrainState = 'noproject' | 'idle' | 'preparing' | 'running' | 'done' | 'failed'
const trainState = ref<TrainState>('idle')
const trainStates: { id: TrainState; label: string }[] = [
  { id: 'noproject', label: '⓪ 프로젝트 없음' },
  { id: 'idle', label: '① 학습 전' },
  { id: 'preparing', label: '①-② 엔진 준비 중' },
  { id: 'running', label: '② 학습 중' },
  { id: 'done', label: '③ 마침' },
  { id: 'failed', label: '④ 일부 실패' },
]
const stopOpen = ref(false)
const leaveOpen = ref(false)
const taskTypes = [
  {
    id: 'classification',
  },
  {
    id: 'regression',
  },
  {
    id: 'clustering',
  },
]
/**
 * 지금 타깃으로는 이 유형을 쓸 수 없는가 — 회귀 + 범주형 타깃. 예시 대신 이유를 말한다.
 * **카드는 잠그지 않는다** — 실제 TrainView `targetIssue`: 유형과 타깃 둘 다 고칠 수 있으므로 어느 쪽도 막지 않는다.
 */
function taskIssue(id: string): string | null {
  return id === 'regression' && target.value === 'species' ? t('preprocess.tabular.targetRule.TARGET_NOT_NUMERIC') : null
}
/** 실제 TrainView `targetIssue` — 모델 카드 맨 위 danger 줄. */
const targetIssue = computed(() => planBlocked.value)
/** '' = 아직 고르지 않음 */
const taskType = ref('classification')
/** 모델 고르는 카드의 잠김 이유 — 실제 등록부 `chosenModel`(→ `chosenModelBlocks`)로 유형마다 다시 판정한다. */
function rowReasons(algorithm: string): readonly string[] {
  return lockReasons(lockFor('chosenModel', { row: { algorithm }, taskType: taskTypeOrNone.value }))
}
const modelChoices = computed(() =>
  ['decision_tree', 'knn', 'logistic_regression', 'random_forest', 'naive_bayes', 'svm', 'neural_network', 'linear_regression', 'k_means'].map(
    (id) => ({ id, reason: rowReasons(id)[0] }),
  ),
)
const pickedModel = ref('decision_tree')
const engines: { id: string; reason?: string }[] = [
  { id: 'mljs' }, { id: 'pyodide-sklearn' }, { id: 'server-sklearn', reason: 'SERVER_UNAVAILABLE' },
]
const engine = ref('mljs')
const added = ref([
  {
    algorithm: 'decision_tree', runtime: 'mljs', time: 'sec', open: true,
    params: [
      { name: 'maxDepth', min: 1, max: 100, value: 10 },
      { name: 'minNumSamples', min: 1, max: 100, value: 300 },
    ],
  },
  {
    algorithm: 'random_forest', runtime: 'pyodide-sklearn', time: '', open: false,
    params: [
      { name: 'n_estimators', min: 1, max: 500, value: 100 },
      { name: 'max_depth', min: 1, max: 100, value: 10 },
    ],
  },
])
/** 학습이 도는 동안(준비 포함) 모델 목록·유형·추가를 잠근다 — 실제 `AppLockZone`(workingLock). */
const working = computed(() => trainState.value === 'running' || trainState.value === 'preparing')
/** 모델 카드별 상태 — 실제 ChosenModels의 `STATUS_TONE`. 안 도는 목록에는 상태를 지어내지 않는다(null). */
type ModelStatus = 'waiting' | 'downloading' | 'starting' | 'running' | 'done' | 'failed'
const STATUS_TONE: Record<ModelStatus, { accent: string; badge: string; key: string }> = {
  waiting: { accent: 'border-l-line-strong', badge: 'bg-surface-sunken text-ink-soft', key: 'train.modelWaiting' },
  downloading: { accent: 'border-l-brand', badge: 'bg-brand text-ink-invert', key: 'train.modelDownloading' },
  starting: { accent: 'border-l-brand', badge: 'bg-brand text-ink-invert', key: 'train.modelStarting' },
  running: { accent: 'border-l-brand', badge: 'bg-brand text-ink-invert', key: 'train.modelRunning' },
  done: { accent: 'border-l-positive', badge: 'bg-positive text-ink-invert', key: 'train.modelDone' },
  failed: { accent: 'border-l-danger', badge: 'bg-danger text-ink-invert', key: 'train.modelFailed' },
}
const STATUS_BY_STATE: Partial<Record<TrainState, { status: ModelStatus; clock?: { minutes: number; seconds: string }; failure?: string }[]>> = {
  preparing: [{ status: 'downloading' }, { status: 'waiting' }],
  running: [{ status: 'done', clock: { minutes: 0, seconds: '01' } }, { status: 'starting' }],
  done: [{ status: 'done', clock: { minutes: 0, seconds: '01' } }, { status: 'done', clock: { minutes: 0, seconds: '12' } }],
  failed: [
    { status: 'done', clock: { minutes: 0, seconds: '01' } },
    { status: 'failed', failure: 'DATASET_TOO_LARGE_FOR_BROWSER' },
  ],
}
function statusOf(i: number) {
  return STATUS_BY_STATE[trainState.value]?.[i] ?? null
}
/** 실제 TrainView `failureLineKey`: 일부 실패는 따로 부른다. */
const failureLineKey = computed(() => (trainState.value === 'failed' ? 'train.partlyFailedHere' : 'train.failedHere'))
/** 실제 TrainView `TRAIN_BLOCK_KEYS`(바의 사유) · `TRAIN_REFUSAL_KEYS`(거절 알림). 정적 키. */
const TRAIN_BLOCK_KEYS: Record<string, string> = {
  NO_MODEL: 'train.nothingToTrain',
  NO_TRAINABLE_MODEL: 'train.nothingTrainable',
}
/** 실제 `trainLock` = `lockFor('train', …)`. 이유는 [학습하기] 바로 곁(#below)에 선다. */
const trainLock = computed(() => lockFor('train', { taskType: taskTypeOrNone.value, chosen: added.value }))
const trainBlockKey = computed(() => {
  const first = lockReasons(trainLock.value)[0]
  return first === undefined ? null : TRAIN_BLOCK_KEYS[first] ?? null
})
/** 게이지(실제 `donePercent`) — 모델 단위. 목업은 2개 중 1개 끝남. */
const progressDone = computed(() => (trainState.value === 'running' ? 1 : 0))

/* ── 알림 예시 — 실제 화면이 `toasts.push`로 띄우는 인자 그대로, 셸의 진짜 AppToast가 그린다 ── */
const toastExamples = computed<ToastExample[]>(() => {
  if (step.value === 'data') {
    return [
      ['success', 'data.tabular.applied'],
      ['caution', 'data.tabular.droppedColumns', { names: 'petal_width' }],
      ['caution', 'data.tabular.droppedTest', { fileName: 'iris-test.xlsx' }],
      ['caution', 'data.tabular.droppedPredict', { fileName: 'iris-new.csv' }],
    ]
  }
  if (step.value === 'preprocess') return [['success', 'preprocess.tabular.testDataApplied']]
  return [
    ['success', 'train.finished'],
    ['success', 'train.stopped'],
    ['caution', 'train.partlyFailed', { count: 1 }],
    ['danger', 'train.nothingToTrainRefused'],
    ['danger', 'train.nothingTrainableRefused'],
  ]
})
const duplicate = computed(() => added.value.some((m) => m.algorithm === pickedModel.value && m.runtime === engine.value))

/* 공통 모양 — 숫자 칸(읽기)과 고르는 카드(누르기)를 다르게 */
/** 잠김 한 문법: 흐리게 하지 않는다. 🔒 + 이유 문장(text-ink-soft 이상)이 뜻을 진다. */
const locked = 'cursor-not-allowed border-dashed border-line-strong bg-surface-sunken'
const input = 'rounded-field border border-line-strong bg-surface px-2 py-1 tabular-nums'
const seg = 'rounded-field px-3 py-1 font-bold'
</script>

<template>
  <div class="flex min-h-full flex-col">
    <!-- 목업 전용 -->
    <div data-mock-strip class="mx-4 mt-4 flex flex-wrap items-center gap-2 rounded-field border border-dashed border-line-strong px-3 py-2 sm:mx-5">
      <span class="font-bold text-ink-soft">목업 단계</span>
      <AppButton v-for="s in steps" :key="s.id" :variant="step === s.id ? 'primary' : 'subtle'" @click="step = s.id">{{ s.label }}</AppButton>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <template v-if="step === 'data'">
        <button v-for="s in dataStates" :key="s.id" type="button" :class="[seg, dataState === s.id ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="replacing = false; dataState = s.id">{{ s.label }}</button>
        <button type="button" :class="[seg, manyColumns ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="manyColumns = !manyColumns">열 많음</button>
      </template>
      <button v-if="step !== 'train'" type="button" :class="[seg, hasExperiments ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="hasExperiments = !hasExperiments">실험 {{ hasExperiments ? '있음' : '없음' }}</button>
      <template v-if="step !== 'data'">
        <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
        <button type="button" :class="[seg, taskType === '' ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="taskType = ''">유형 미선택</button>
        <button v-for="x in taskTypes" :key="x.id" type="button" :class="[seg, taskType === x.id ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="taskType = x.id">{{ t(`flow.task.${x.id}`) }}</button>
      </template>
      <template v-if="step === 'train'">
        <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
        <button v-if="working" type="button" :class="[seg, 'text-ink-soft']" @click="leaveOpen = true">다른 단계로 이동해 보기</button>
        <button v-for="s in trainStates" :key="s.id" type="button" :class="[seg, trainState === s.id ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="trainState = s.id">{{ s.label }}</button>
      </template>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <button type="button" :class="[seg, 'text-ink-soft']" @click="showToasts(toastExamples)">알림 예시</button>
      <!-- 전부 켬: 이 화면에서 동시에 켤 수 있는 조건부(문구·경고·잠김 이유·배지·진행 막대 등)를 다 켠다. 배타적인 분기는 가장 긴 쪽 -->
      <button type="button" :class="[seg, 'text-ink-soft']" @click="manyColumns = true; hasExperiments = true">전부 켬</button>
    </div>

    <!-- ═══════════ 데이터 ═══════════ -->
    <MockStepFrame
      thumb-below
      v-if="step === 'data'"
      :title="t('steps.data.label')"
      purpose="데이터 파일을 불러오고 어떤 열이 있는지 확인합니다."
      :tasks="tasksOf('data')"
    >
      <template #actions>
        <AppButton v-if="dataState === 'empty'" @click="chooseFile(() => (dataState = 'open'))">{{ reading ? t('data.tabular.reading') : t('data.tabular.choose') }}</AppButton>
        <template v-else-if="dataState === 'open'">
          <AppButton variant="secondary" @click="cancelDraft">{{ t('common.cancel') }}</AppButton>
          <AppButton @click="requestApply">{{ t('data.tabular.use') }}</AppButton>
        </template>
        <template v-else>
          <AppButton variant="secondary" @click="startReplace">{{ reading ? t('data.tabular.reading') : t('data.tabular.change') }}</AppButton>
          <AppButton @click="step = 'preprocess'">{{ t('steps.preprocess.label') }} →</AppButton>
        </template>
      </template>
      <template v-if="dataState === 'loaded'" #facts>
        <div v-for="f in [[t('data.tabular.fileName'), 'iris.csv'], [t('meta.tabular.rows'), '150'], [t('meta.tabular.columns'), t('meta.countUnit', 5)], [t('data.tabular.encoding'), 'utf-8']]" :key="f[0]" data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ f[0] }}</dt>
          <dd class="truncate text-2xl font-bold tabular-nums">{{ f[1] }}</dd>
        </div>
      </template>

      <!-- ① 없음 -->
      <div v-if="dataState === 'empty'" data-kind="empty" :class="[empty, dashedIdle]">
        <p class="font-bold">{{ t('data.tabular.emptyReason') }}</p>
        <p class="text-ink-soft">{{ t('data.tabular.dropHint') }}</p>
      </div>

      <!-- ② 파일 확인 -->
      <section v-else-if="dataState === 'open'" data-kind="panel" :class="panel">
        <div class="flex flex-wrap items-center gap-x-6 gap-y-3">
          <span class="font-bold">iris.xlsx</span>
          <label class="flex items-center gap-2">
            <span class="font-bold text-ink-soft">{{ t('data.tabular.sheet') }}</span>
            <select v-model="sheet" :class="input"><option>Sheet1</option><option>Sheet2</option></select>
          </label>
          <label class="flex items-center gap-2">
            <input v-model="hasHeader" type="checkbox" class="size-4 accent-brand" />
            <span class="font-bold">{{ t('data.tabular.hasHeader') }}</span>
          </label>
          <span v-if="!hasHeader" class="text-ink-soft">{{ t('data.tabular.noHeaderNote') }}</span>
        </div>
        <!--
          실제 TabularPanel의 초안: 열 검사표(ColumnInspector, 시각화는 확정 뒤에만 — `visualizable=!draft`)와
          미리보기 표. 열이 많으면 검사표는 높이 제한 안에서 구르고 머리가 붙는다(sticky, 불투명).
        -->
        <h3 :class="[cardTitle, 'text-ink-soft']">{{ t('data.tabular.inspector') }}</h3>
        <div class="max-h-96 overflow-auto rounded-panel border border-line">
          <table class="w-full tabular-nums text-left [&_th]:text-left">
            <thead class="sticky top-0 z-10 bg-surface-sunken" data-solid>
              <tr class="text-left">
                <th class="px-3 py-2">{{ t('data.tabular.columnName') }}</th>
                <th class="px-3 py-2">{{ t('data.tabular.kind') }}</th>
                <th class="px-3 py-2 whitespace-normal">{{ t('data.tabular.missing') }}</th>
                <th class="px-3 py-2 whitespace-normal">{{ t('data.tabular.unique') }}</th>
                <th class="px-3 py-2">{{ t('data.tabular.samples') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in draftColumns" :key="c.name" class="border-t border-line">
                <td class="px-3 py-2 font-bold">{{ c.name }}</td>
                <td class="px-3 py-2">{{ t(`columnKind.${c.kind}`) }}</td>
                <td class="px-3 py-2">{{ c.missing }}</td>
                <td class="px-3 py-2">{{ c.unique }}</td>
                <td class="px-3 py-2 text-ink-soft">{{ c.sample }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <h3 :class="[cardTitle, 'text-ink-soft']">{{ t('data.tabular.previewTitle') }}</h3>
        <div class="overflow-x-auto">
          <table class="w-full tabular-nums text-left [&_th]:text-left">
            <thead><tr class="bg-surface-sunken"><th v-for="c in draftColumns" :key="c.name" class="px-3 py-2 text-left align-bottom whitespace-normal"><span class="block">{{ c.name }}</span><span class="block font-normal text-ink-soft">{{ t(`columnKind.${c.kind}`) }}</span></th></tr></thead>
            <tbody><tr v-for="(r, i) in rows.slice(0, 3)" :key="i" class="border-t border-line"><td v-for="(c, j) in draftColumns" :key="c.name" class="px-3 py-2">{{ r[j % 5] }}</td></tr></tbody>
          </table>
        </div>
        <p class="text-caution">{{ t('data.tabular.previewProbeNote', { count: 3 }, 3) }}</p>
      </section>

      <!-- ③ 불러옴 — 데이터 요약: 표의 열 하나 = 카드 하나 -->
      <section v-else data-kind="panel" :class="panel">
        <h3 :class="cardTitle">{{ t('data.tabular.inspector') }}</h3>
        <div class="grid sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5" :class="innerList">
          <article v-for="c in columns" :key="c.name" data-kind="inner" :class="inner" class="bg-surface">
            <div class="flex items-center justify-between gap-2">
              <span class="truncate font-bold">{{ c.name }}</span>
              <AppBadge>{{ t(`columnKind.${c.kind}`) }}</AppBadge>
            </div>
            <div class="flex h-10 items-end gap-1" aria-hidden="true">
              <span v-for="(b, i) in c.bars" :key="i" class="flex-1 rounded-t-sm" :class="c.kind === 'numeric' ? 'bg-chart-2' : 'bg-chart-1'" :style="{ height: `${b * 10}%` }" />
            </div>
            <dl class="grid grid-cols-[1fr_auto] gap-x-3 tabular-nums">
              <dt class="text-ink-soft">{{ t('data.tabular.missing') }}</dt>
              <dd class="font-bold" :class="c.missing ? 'text-caution' : 'text-positive'">{{ c.missing }}</dd>
              <dt class="text-ink-soft">{{ t('data.tabular.unique') }}</dt>
              <dd class="font-bold">{{ c.unique }}</dd>
            </dl>
            <p class="truncate text-ink-soft" :title="c.sample">{{ t('data.tabular.samples') }}: {{ c.sample }}</p>
            <AppButton variant="subtle">{{ t('data.charts.open') }}</AppButton>
          </article>
        </div>
      </section>

      <template v-if="dataState === 'loaded'" #details>
        <section data-kind="panel" :class="panel">
          <div :class="cardHead">
            <h3 :class="cardTitle">{{ t('data.tabular.previewTitle') }}</h3>
            <div class="flex items-center gap-2">
              <AppButton variant="secondary" :lock="lockFor('pageFirst', { page })" @click="page = turnPage(page, -1, PAGES)">{{ t('common.prevPage') }}</AppButton>
              <span class="tabular-nums text-ink-soft">{{ page + 1 }} / {{ PAGES }}</span>
              <AppButton variant="secondary" :lock="lockFor('pageLast', { page, pages: PAGES })" @click="page = turnPage(page, 1, PAGES)">{{ t('common.nextPage') }}</AppButton>
            </div>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full tabular-nums text-left [&_th]:text-left">
              <thead><tr class="bg-surface-sunken"><th v-for="c in columns" :key="c.name" class="px-3 py-2 text-left align-bottom"><span class="block">{{ c.name }}</span><span class="block font-normal text-ink-soft">{{ t(`columnKind.${c.kind}`) }}</span></th></tr></thead>
              <tbody><tr v-for="(r, i) in rows" :key="i" class="border-t border-line"><td v-for="(v, j) in r" :key="j" class="px-3 py-2">{{ v }}</td></tr></tbody>
            </table>
          </div>
          <p class="text-ink-soft">{{ t('data.tabular.pageNote', { total: 150, from: page * 6 + 1, to: (page + 1) * 6 }) }}</p>
        </section>
      </template>
    </MockStepFrame>

    <!-- ═══════════ 전처리 ═══════════ -->
    <MockStepFrame
      thumb-below
      v-else-if="step === 'preprocess'"
      :title="t('steps.preprocess.label')"
      purpose="학습에 사용할 수 있도록 데이터를 정제합니다."
      :tasks="tasksOf('preprocess')"
    >
      <template #actions>
        <AppButton @click="step = 'train'">{{ t('steps.train.label') }} →</AppButton>
      </template>
      <template #facts>
        <div v-if="usesTargetNow" data-kind="fact" :class="fact"><dt class="text-ink-soft">{{ t('preprocess.tabular.roleTarget') }}</dt><dd class="truncate text-2xl font-bold">{{ target ?? '—' }}</dd></div>
        <div data-kind="fact" :class="fact"><dt class="text-ink-soft">{{ t('preprocess.tabular.roleFeature') }}</dt><dd class="text-2xl font-bold tabular-nums">{{ featureCount }}개</dd></div>
        <div data-kind="fact" :class="fact"><dt class="text-ink-soft">{{ t('preprocess.tabular.summaryTrain') }}</dt><dd class="text-2xl font-bold tabular-nums">{{ usedRows - testRows }}행</dd></div>
        <div v-if="splitsNow" data-kind="fact" :class="fact"><dt class="text-ink-soft">{{ t('preprocess.tabular.summaryTest') }}</dt><dd class="text-2xl font-bold tabular-nums">{{ testMode === 'split' ? t('preprocess.tabular.summaryRowUnit', testRows) : t('preprocess.tabular.summaryTestFile') }}</dd></div>
      </template>

      <!-- ① 타깃과 특성 — 표 머리의 (i)는 카드 위 범례 줄로 모은다 -->
      <section data-kind="panel" :class="panel">
        <div :class="cardHead">
          <div class="min-w-0 grow basis-64">
            <h3 :class="cardTitle">{{ t('preprocess.tabular.columnsTitle') }}</h3>
            <p class="text-ink-soft">{{ t('preprocess.tabular.columnsLead') }}</p>
          </div>
          <div class="flex gap-2">
            <AppButton variant="secondary" @click="allFeatures(true)">{{ t('preprocess.tabular.selectAll') }}</AppButton>
            <AppButton variant="secondary" @click="allFeatures(false)">{{ t('preprocess.tabular.clearAll') }}</AppButton>
          </div>
        </div>
        <!--
          md 이상: 실제 ColumnPicker처럼 표(열 하나 = 행 하나). 머리글 이름표마다 (i).
          열이 많아도 표 안에서 스크롤하고 머리글은 붙어 있다(불투명 — data-solid).
        -->
        <div class="hidden max-h-150 overflow-auto rounded-panel border border-line md:block">
          <table class="w-full tabular-nums text-left [&_th]:text-left">
            <thead class="sticky top-0 z-10 bg-surface-sunken" data-solid>
              <tr class="text-left">
                <!-- 실제 ColumnPicker `plan.usesTarget`: 타깃을 안 쓰는 유형(군집화)에서는 이 칸이 통째로 없다 -->
                <th v-if="usesTargetNow" class="px-3 py-2"><TermPopover :title="t('preprocess.tabular.roleTarget')" :body="t('columnHelp.target')" /></th>
                <th class="px-3 py-2"><TermPopover :title="t('preprocess.tabular.roleFeature')" :body="t('columnHelp.feature')" /></th>
                <th class="w-full px-3 py-2">{{ t('data.tabular.columnName') }}</th>
                <th class="px-3 py-2 whitespace-nowrap"><TermPopover :title="t('data.tabular.kind')" :body="t('columnHelp.kind')" /></th>
                <th class="px-3 py-2 whitespace-nowrap"><TermPopover :title="t('data.tabular.missing')" :body="t('columnHelp.missing')" /></th>
                <th class="px-3 py-2 whitespace-nowrap"><TermPopover :title="t('data.tabular.unique')" :body="t('columnHelp.unique')" /></th>
                <th class="px-3 py-2 whitespace-nowrap"><TermPopover :title="t('preprocess.tabular.effect')" :body="t('columnHelp.effect')" /></th>
              </tr>
            </thead>
            <tbody>
              <template v-for="c in columns" :key="c.name">
              <tr class="border-t border-line align-top" :class="target === c.name ? 'bg-brand-soft' : ''">
                <td v-if="usesTargetNow" class="px-3 py-2">
                  <label class="-m-2.5 flex size-11 cursor-pointer items-center justify-center">
                    <input type="radio" name="mock-target" class="size-4 accent-brand" :checked="roles[c.name] === 'target'" :aria-label="c.name" @change="setRole(c.name, 'target')" />
                  </label>
                </td>
                <td class="px-3 py-2">
                  <span v-if="featureLock(c)" class="flex items-center gap-1 whitespace-nowrap text-ink-soft" :title="featureLock(c)!">🔒 {{ featureLock(c) }}</span>
                  <label v-else class="-m-2.5 flex size-11 cursor-pointer items-center justify-center">
                    <input type="checkbox" class="size-4 accent-brand" :checked="roles[c.name] === 'feature'" :aria-label="c.name" @change="setRole(c.name, ($event.target as HTMLInputElement).checked ? 'feature' : 'none')" />
                  </label>
                </td>
                <td class="w-full min-w-60 px-3 py-2">
                  <span class="block font-bold">{{ c.name }}</span>
                </td>
                <td class="px-3 py-2 whitespace-nowrap">{{ t(`columnKind.${c.kind}`) }}</td>
                <td class="px-3 py-2 whitespace-nowrap" :class="c.missing ? 'font-bold text-caution' : ''">{{ c.missing }}</td>
                <td class="px-3 py-2 whitespace-nowrap">{{ c.unique }}</td>
                <td class="px-3 py-2 whitespace-nowrap text-ink-soft">
                  <span v-for="line in effectLines(c)" :key="line" class="block">{{ line }}</span>
                  <span v-if="overridden.has(c.name)" class="block font-bold text-brand">{{ t('preprocess.tabular.columnOverrides') }}</span>
                  <AppButton v-if="roles[c.name] === 'feature' && c.kind === 'categorical'" class="mt-1" variant="secondary" @click="openEncoding(c.name)">{{ t('preprocess.tabular.changeEncoding') }}</AppButton>
                </td>
              </tr>
              <!-- 행에 붙는 경고는 그 행 바로 아래 한 줄, 표 전체 폭(소유자). 위 행과 한 묶음: 사이 선 없음, 같은 배경, 칸 안쪽 여백에서 시작 -->
              <tr v-if="noteOf(c)" :class="target === c.name ? 'bg-brand-soft' : ''">
                <td :colspan="usesTargetNow ? 7 : 6" class="px-3 pb-2" :class="noteOf(c)!.tone">{{ noteOf(c)!.text }}</td>
              </tr>
              </template>
            </tbody>
          </table>
        </div>

        <!-- 좁은 폭: 열 하나 = 카드 하나. 이름표의 (i)는 카드 안 같은 이름표 옆에 -->
        <div class="flex flex-col gap-3 md:hidden">
          <article
            v-for="c in columns"
            :key="c.name"
            data-kind="choice" :class="[choice, target === c.name ? on : 'border-line']"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="truncate font-bold">{{ c.name }}</span>
              <span class="flex items-center gap-1"><AppBadge>{{ t(`columnKind.${c.kind}`) }}</AppBadge><TermPopover :title="t('data.tabular.kind')" :body="t('columnHelp.kind')" /></span>
            </div>
            <p v-if="noteOf(c)" :class="noteOf(c)!.tone">{{ noteOf(c)!.text }}</p>
            <div class="flex flex-wrap items-center gap-x-5 gap-y-1">
              <label v-if="usesTargetNow" class="flex min-h-11 items-center gap-2">
                <input type="radio" name="mock-target-card" class="size-4 accent-brand" :checked="roles[c.name] === 'target'" @change="setRole(c.name, 'target')" />
                <TermPopover :title="t('preprocess.tabular.roleTarget')" :body="t('columnHelp.target')" />
              </label>
              <span v-if="featureLock(c)" class="flex min-h-11 items-center gap-1 text-ink-soft">🔒 {{ t('preprocess.tabular.roleFeature') }} ({{ featureLock(c) }})</span>
              <label v-else class="flex min-h-11 items-center gap-2">
                <input type="checkbox" class="size-4 accent-brand" :checked="roles[c.name] === 'feature'" @change="setRole(c.name, ($event.target as HTMLInputElement).checked ? 'feature' : 'none')" />
                <TermPopover :title="t('preprocess.tabular.roleFeature')" :body="t('columnHelp.feature')" />
              </label>
            </div>
            <dl class="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 tabular-nums">
              <dt><TermPopover :title="t('data.tabular.missing')" :body="t('columnHelp.missing')" /></dt><dd class="text-right font-bold" :class="c.missing ? 'text-caution' : ''">{{ c.missing }}</dd>
              <dt><TermPopover :title="t('data.tabular.unique')" :body="t('columnHelp.unique')" /></dt><dd class="text-right font-bold">{{ c.unique }}</dd>
              <dt class="col-span-2"><TermPopover :title="t('preprocess.tabular.effect')" :body="t('columnHelp.effect')" /></dt><dd class="col-span-2 font-bold"><span v-for="line in effectLines(c)" :key="line" class="block">{{ line }}</span><span v-if="!effectLines(c).length" class="text-ink-soft">—</span></dd>
            </dl>
            <div v-if="roles[c.name] === 'feature' && c.kind === 'categorical'" class="flex items-center justify-between gap-2 rounded-field bg-surface-sunken px-2 py-1">
              <span v-if="overridden.has(c.name)" class="font-bold text-brand">{{ t('preprocess.tabular.columnOverrides') }}</span>
              <AppButton variant="secondary" class="ml-auto" @click="openEncoding(c.name)">{{ t('preprocess.tabular.changeEncoding') }}</AppButton>
            </div>
          </article>
        </div>
        <p class="font-bold" :class="featureCount ? 'text-positive' : 'text-caution'">
          {{ featureCount ? t('preprocess.tabular.featureSummary', { count: featureCount }) : t('preprocess.tabular.noFeatureChosen') }}
        </p>
        <p v-if="planBlocked" class="font-bold text-danger">⚠ {{ t('preprocess.tabular.targetRule.TARGET_NOT_NUMERIC') }}</p>
        <p class="text-ink-faint">(다른 경우) {{ t('preprocess.tabular.featureSummaryPartial', 4, { named: { chosen: 4, usable: 3 } }) }} · {{ t('preprocess.tabular.noUsableFeature') }}</p>
        <p class="text-ink-soft">{{ t('preprocess.tabular.rowsUsable', { total: 150, dropped: 0, usable: 150 }) }}</p>
      </section>

      <!-- ② 데이터 나누기 — 사용할 양·난수 씨앗·테스트 데이터를 한 그림(막대) 아래 -->
      <section data-kind="panel" :class="panel">
        <h3 :class="cardTitle">데이터 분할</h3>
        <div class="flex flex-col gap-1" aria-hidden="true">
          <div class="flex h-9 overflow-hidden rounded-field border border-line font-bold">
            <div class="grid place-items-center bg-brand text-ink-invert" :style="{ flexGrow: usedRows - testRows }">훈련</div>
            <div v-if="testRows" class="grid place-items-center bg-chart-1 text-ink" :style="{ flexGrow: testRows }">테스트</div>
            <div v-if="usedRows < 150" class="grid place-items-center bg-surface-sunken text-ink-soft" :style="{ flexGrow: 150 - usedRows }">사용하지 않음</div>
          </div>
          <div class="flex justify-between text-ink-soft tabular-nums">
            <span v-if="splitsNow">{{ t('preprocess.tabular.summaryTrain') }} {{ t('preprocess.tabular.summaryRowUnit', usedRows - testRows) }} · {{ testMode === 'split' ? t('preprocess.tabular.summaryTest') : t('preprocess.tabular.summaryTestFile') }}{{ testMode === 'split' ? ' ' + t('preprocess.tabular.summaryRowUnit', testRows) : '' }}</span>
            <span v-else>{{ t('preprocess.tabular.summaryTrain') }} {{ t('preprocess.tabular.summaryRowUnit', usedRows) }}</span>
          </div>
        </div>

        <div class="grid gap-4 lg:grid-cols-2">
          <fieldset class="flex flex-col gap-2">
            <legend class="mb-2 font-bold">{{ t('preprocess.tabular.sampleTitle') }}</legend>
            <p class="text-ink-soft">{{ t('preprocess.tabular.sampleLead') }}</p>
            <button type="button" data-kind="choice" :class="[choice, amount === 'all' ? on : off]" @click="amount = 'all'">
              <span class="font-bold">{{ t('preprocess.tabular.sampleAll') }}</span>
              <span class="text-ink-soft">{{ t('preprocess.tabular.sampleAllNote') }}</span>
            </button>
            <!-- 실제 `samplingLock`(lockFor('sampling')): 타깃을 쓰는 유형에서 타깃을 고르기 전에만 잠긴다. 이유는 잠겼을 때만 -->
            <button
              type="button"
              :disabled="isLocked(samplingLock)"
              data-kind="choice" :class="[choice, isLocked(samplingLock) ? locked : amount === 'sample' ? on : off]"
              @click="amount = 'sample'"
            >
              <span class="font-bold">{{ isLocked(samplingLock) ? '🔒 ' : '' }}{{ t('preprocess.tabular.samplePart') }}</span>
              <span class="text-ink-soft">{{ t('preprocess.tabular.samplePartNote') }}</span>
            </button>
            <p v-if="isLocked(samplingLock)" class="text-caution">{{ t('preprocess.tabular.sampleNeedsTarget') }}</p>
            <div v-if="amount === 'sample'" data-kind="inner" :class="inner" class="bg-surface-sunken">
              <label class="flex items-center gap-2">
                <span class="font-bold">{{ t('preprocess.tabular.sampleRows') }}</span>
                <input v-model.number="sampleRows" type="number" min="10" max="150" :class="[input, 'w-28']" />
              </label>
              <span class="text-caution">{{ t('preprocess.tabular.sampleSummary', { usable: 150, used: sampleRows, rest: 150 - sampleRows }) }}</span>
              <!-- 실제 `stratifyOnSampleCard`: 따로 받은 테스트 데이터일 때만 여기 선다 — 한 값에 칸이 둘이면 안 된다 -->
              <div v-if="stratifyOnSampleCard">
                <label class="flex items-center gap-2">
                  <AppInput type="checkbox" class="size-4 accent-brand" :checked="stratify" :lock="stratifyLock" @change="stratify = ($event.target as HTMLInputElement).checked" />
                  <span class="font-bold">{{ t('preprocess.stratify') }}</span>
                </label>
                <p v-if="stratifyReason" class="mt-1 ml-6 text-caution">{{ stratifyReason }}</p>
              </div>
            </div>
            <div class="mt-2 flex flex-col gap-1">
              <!-- 실제 PreprocessView: 값은 읽기 전용, 바꾸는 길은 [새로 만들기] → danger 확인창뿐 -->
              <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span class="font-bold">{{ t('preprocess.randomState') }}</span>
                <span class="font-bold tabular-nums">{{ seed }}</span>
                <AppButton variant="secondary" @click="reseedOpen = true">{{ t('preprocess.reseed') }}</AppButton>
              </div>
              <p class="text-ink-soft">{{ t('preprocess.randomStateNote') }}</p>
            </div>
          </fieldset>

          <fieldset class="flex flex-col gap-2">
            <legend class="mb-2 font-bold">{{ t('preprocess.testDataTitle') }}</legend>
            <!-- 실제 TabularPrepPanel: 머리말이 `splitsHere`를 따라간다. 군집화면 갈래 자체가 없다 -->
            <p class="text-ink-soft">{{ t(splitsNow ? 'preprocess.testDataLead' : 'preprocess.testDataClustering') }}</p>
            <template v-if="splitsNow">
              <button type="button" data-kind="choice" :class="[choice, testMode === 'split' ? on : off]" @click="chooseHoldout">
                <span class="font-bold">{{ t('preprocess.testDataHoldout') }}</span>
                <span class="text-ink-soft">{{ t('preprocess.tabular.testDataHoldoutNote') }}</span>
              </button>
              <div v-if="testMode === 'split'" data-kind="inner" :class="inner" class="bg-surface-sunken">
                <label class="flex items-center justify-between gap-3"><span class="font-bold">{{ t('preprocess.testSize') }}</span><span class="font-bold tabular-nums">{{ testRatio }}%</span></label>
                <input v-model.number="testRatio" type="range" min="5" max="50" step="5" class="accent-brand" />
                <span class="text-ink-soft">{{ t('preprocess.testSizeNote') }}</span>
                <div>
                  <label class="flex items-center gap-2">
                    <AppInput type="checkbox" class="size-4 accent-brand" :checked="stratify" :lock="stratifyLock" @change="stratify = ($event.target as HTMLInputElement).checked" />
                    <span class="font-bold">{{ t('preprocess.stratify') }}</span>
                  </label>
                  <!-- 이유 없이 회색이면 고장으로 보인다. 켜진 채 잠겨도 학습은 무시한다 (결정문 55) -->
                  <p v-if="stratifyReason" class="mt-1 ml-6 text-caution">{{ stratifyReason }}</p>
                </div>
              </div>
              <button type="button" data-kind="choice" :class="[choice, testMode === 'file' ? on : off]" @click="testMode = 'file'">
                <span class="font-bold">{{ t('preprocess.tabular.testDataProvided') }}</span>
                <span class="text-ink-soft">{{ t('preprocess.tabular.testDataProvidedNote') }}</span>
              </button>
              <p v-if="!target" class="text-caution">{{ t('preprocess.tabular.testDataNeedsTarget') }}</p>
              <div v-if="testMode === 'file'" data-kind="inner" :class="inner" class="bg-surface-sunken">
                <template v-if="testFile === 'none'">
                  <AppButton variant="secondary" @click="chooseFile(() => (testFile = 'open'))">{{ reading ? t('data.tabular.reading') : t('data.tabular.choose') }}</AppButton>
                  <p class="text-ink-soft">{{ t('data.tabular.dropHint') }}</p>
                </template>
                <template v-else-if="testFile === 'open'">
                  <span class="font-bold">iris-test.xlsx</span>
                  <label class="flex items-center gap-2"><span class="font-bold text-ink-soft">{{ t('data.tabular.sheet') }}</span><select :class="input"><option>Sheet1</option><option>Sheet2</option></select></label>
                  <label class="flex items-center gap-2"><input type="checkbox" checked class="size-4 accent-brand" /><span class="font-bold">{{ t('data.tabular.hasHeader') }}</span></label>
                  <div class="flex justify-end gap-2">
                    <!-- 교체 중이던 초안을 버리면 붙어 있던 파일로 돌아간다 -->
                    <AppButton variant="secondary" @click="testFile = testReplacing ? 'loaded' : 'none'; testReplacing = false">{{ t('common.cancel') }}</AppButton>
                    <!-- 실험이 있으면 지울지 먼저 묻는다(실제 TabularPrepPanel의 testAttaching) -->
                    <AppButton @click="hasExperiments ? (testAttachOpen = true) : ((testFile = 'loaded'), (testReplacing = false))">{{ t('data.tabular.use') }}</AppButton>
                  </div>
                </template>
                <template v-else>
                  <span class="font-bold">iris-test.xlsx · {{ t('meta.tabular.rows') }} 30</span>
                  <div class="flex flex-wrap gap-2">
                    <AppButton variant="secondary" @click="chooseFile(() => { testReplacing = true; testFile = 'open' })">{{ t('data.tabular.change') }}</AppButton>
                    <AppButton variant="secondary" @click="requestRemoveTest">{{ t('preprocess.tabular.testDataRemove') }}</AppButton>
                  </div>
                </template>
              </div>
            </template>
          </fieldset>
        </div>
      </section>
      <!-- ③ 데이터 전처리 — 머리글 (i)가 선택지 설명까지 담는다(실제 TermPopover + items) -->
      <section data-kind="panel" :class="panel">
        <h3 :class="cardTitle">{{ t('preprocess.tabular.cleaningTitle') }}</h3>
        <div class="grid gap-4 lg:grid-cols-3">
          <fieldset class="flex flex-col gap-1">
            <legend class="mb-2 font-bold">
              <TermPopover :title="t('preprocess.tabular.missing')" :body="t('preprocess.tabular.missingSummary')" :items="missingHelp" side="bottom" />
            </legend>
            <label v-for="o in MISSING_STRATEGIES" :key="o" class="flex items-center gap-2 rounded-field px-2 py-1.5" :class="missing === o ? 'bg-brand-soft font-bold' : ''">
              <input v-model="missing" type="radio" :value="o" class="size-4 accent-brand" />{{ t(`missingStrategy.${o}`) }}
            </label>
            <p class="text-ink-soft">{{ t('preprocess.tabular.missingNote') }}</p>
          </fieldset>
          <fieldset class="flex flex-col gap-1">
            <legend class="mb-2 font-bold">
              <TermPopover :title="t('preprocess.tabular.scaling')" :body="t('preprocess.tabular.scalingSummary')" :items="scalingHelp" side="bottom" />
            </legend>
            <label v-for="o in SCALING_METHODS" :key="o" class="flex items-center gap-2 rounded-field px-2 py-1.5" :class="scaling === o ? 'bg-brand-soft font-bold' : ''">
              <input v-model="scaling" type="radio" :value="o" class="size-4 accent-brand" />{{ t(`scalingMethod.${o}`) }}
            </label>
          </fieldset>
          <fieldset class="flex flex-col gap-1">
            <legend class="mb-2 font-bold">
              <TermPopover :title="t('preprocess.tabular.encoding')" :body="t('preprocess.tabular.encodingSummary')" :items="encodingHelp" side="bottom" />
            </legend>
            <label v-for="o in CATEGORICAL_ENCODINGS" :key="o" class="flex items-center gap-2 rounded-field px-2 py-1.5" :class="encoding === o ? 'bg-brand-soft font-bold' : ''">
              <input v-model="encoding" type="radio" :value="o" class="size-4 accent-brand" />{{ t(`categoricalEncoding.${o}`) }}
            </label>
          </fieldset>
        </div>
      </section>

      <template #details>
        <div class="grid gap-5 xl:grid-cols-2">
          <!-- 실제 TabularPrepSummary: `blocked` 사유는 맨 위 전체 폭, 타깃 줄은 `showsTarget`(=usesTarget), 군집화면 분할 줄 대신 안내 -->
          <section data-kind="panel" :class="panel">
            <h3 :class="cardTitle">{{ t('preprocess.summaryTitle') }}</h3>
            <p v-if="planBlocked" class="font-bold text-danger">{{ planBlocked }}</p>
            <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
              <template v-if="usesTargetNow"><dt class="text-ink-soft">{{ t('preprocess.tabular.roleTarget') }}</dt><dd class="font-bold">{{ target ?? t('meta.none') }}</dd></template>
              <dt class="text-ink-soft">{{ t('preprocess.tabular.summaryFeatures') }}</dt><dd class="font-bold">{{ t('preprocess.tabular.summaryFeatureUnit', { count: featureCount }) }}</dd>
              <dt class="text-ink-soft">{{ t('preprocess.tabular.summaryEncoded') }}</dt><dd class="font-bold">{{ t('preprocess.tabular.summaryFeatureUnit', { count: previewColumns.reduce((n, c) => n + c.features.length + c.hidden, 0) }) }}</dd>
              <template v-if="previewColumns.some((c) => c.excluded)"><dt class="text-ink-soft">{{ t('preprocess.tabular.summaryExcluded') }}</dt><dd class="font-bold">{{ previewColumns.filter((c) => c.excluded).map((c) => c.name).join(', ') }}</dd></template>
              <dt class="text-ink-soft">{{ t('preprocess.tabular.summaryMissing') }}</dt><dd class="font-bold">{{ t(`missingStrategy.${missing}`) }}</dd>
              <dt class="text-ink-soft">{{ t('preprocess.tabular.summaryScaling') }}</dt><dd class="font-bold">{{ t(`scalingMethod.${scaling}`) }}</dd>
              <dt class="text-ink-soft">{{ t('preprocess.tabular.summaryEncoding') }}</dt><dd class="font-bold">{{ t(`categoricalEncoding.${encoding}`) }}</dd>
              <template v-if="overridden.size > 0"><dt class="text-ink-soft">{{ t('preprocess.tabular.columnOverrides') }}</dt><dd class="font-bold">{{ t('preprocess.tabular.columnOverridesCount', overridden.size) }}</dd></template>
              <dt class="text-ink-soft">{{ t('preprocess.tabular.summaryTotal') }}</dt><dd class="font-bold tabular-nums">{{ t('preprocess.tabular.summaryRowUnit', { count: 150 }) }}</dd>
              <dt class="text-ink-soft">{{ t('preprocess.tabular.summaryUsable') }}</dt><dd class="font-bold tabular-nums">{{ t('preprocess.tabular.summaryRowUnit', 150) }}</dd>
              <template v-if="amount === 'sample'"><dt class="text-ink-soft">{{ t('preprocess.tabular.summarySampled') }}</dt><dd class="font-bold tabular-nums">{{ sampleRows }}행</dd></template>
              <template v-if="splitsNow">
                <dt class="text-ink-soft">{{ t('preprocess.tabular.summaryTrain') }}</dt><dd class="font-bold tabular-nums">{{ usedRows - testRows }}행</dd>
                <dt class="text-ink-soft">{{ testMode === 'split' ? t('preprocess.tabular.summaryTest') : t('preprocess.tabular.summaryTestFile') }}</dt><dd class="font-bold tabular-nums">{{ t('preprocess.tabular.summaryRowUnit', testMode === 'split' ? testRows : 30) }}</dd>
              </template>
            </dl>
            <p v-if="!splitsNow" class="text-ink-soft">{{ t('preprocess.tabular.summaryClustering') }}</p>
            <p class="text-ink-faint">{{ t('preprocess.tabular.summaryFitNote') }}</p>
            <p v-if="!taskType" class="text-ink-soft">{{ t('preprocess.tabular.summaryPending') }}</p>
          </section>
          <!-- 실제 TabularPrepPreview: 2단 머리(원본 열 colspan → 원래 값·바뀐 값), 옆으로 굴려도 붙는 행 번호, 열 단위 "빠짐" -->
          <section data-kind="panel" :class="panel">
            <div :class="cardHead">
              <h3 :class="cardTitle">{{ t('preprocess.previewTitle') }}</h3>
              <TermPopover :title="t('preprocess.previewBasis')" :body="t('preprocess.previewBasisNote')" />
            </div>
            <p class="text-ink-soft">{{ t('preprocess.previewLead') }}</p>
            <p v-if="previewEmptyKey" class="text-ink-soft">{{ t(previewEmptyKey) }}</p>
            <div v-else class="overflow-x-auto rounded-panel border border-line">
              <table class="w-full tabular-nums text-left [&_th]:text-left">
                <thead class="bg-surface-sunken">
                  <tr>
                    <th rowspan="2" class="sticky left-0 z-10 min-w-16 bg-surface-sunken px-3 py-2 text-left" data-solid>{{ t('preprocess.previewRowNumber') }}</th>
                    <th v-for="c in previewColumns" :key="c.name" :colspan="1 + c.features.length + (c.hidden > 0 ? 1 : 0)" class="border-l border-line px-3 py-2 text-left whitespace-normal">
                      <span class="flex flex-wrap items-baseline gap-x-2">{{ c.name }}<span v-if="c.excluded" class="font-normal text-caution">{{ t('preprocess.previewExcluded') }}</span></span>
                    </th>
                  </tr>
                  <tr>
                    <template v-for="c in previewColumns" :key="c.name">
                      <th class="border-l border-line px-3 py-2 text-left font-normal text-ink-soft">{{ t('preprocess.previewOriginal') }}</th>
                      <th v-for="f in c.features" :key="f.name" class="px-3 py-2 text-left font-normal whitespace-normal text-ink-soft">{{ f.head }}</th>
                      <th v-if="c.hidden > 0" class="px-3 py-2 text-left font-normal whitespace-nowrap text-ink-faint">{{ t('preprocess.previewMoreFeatures', { count: c.hidden }) }}</th>
                    </template>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(n, r) in PREVIEW_ROWS" :key="n" class="odd:bg-surface even:bg-surface-sunken">
                    <td class="sticky left-0 z-10 bg-inherit px-3 py-2 text-ink-faint" data-solid>{{ n + 1 }}</td>
                    <template v-for="c in previewColumns" :key="c.name">
                      <td class="border-l border-line px-3 py-2" :class="c.excluded ? 'text-ink-faint' : ''">{{ c.before[r] }}</td>
                      <td v-for="f in c.features" :key="f.name" class="px-3 py-2">{{ f.values[r] }}</td>
                      <td v-if="c.hidden > 0" class="px-3 py-2 text-ink-faint">…</td>
                    </template>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </template>
    </MockStepFrame>

    <!-- ═══════════ 학습 ═══════════ -->
    <div v-else-if="trainState === 'noproject'" class="flex flex-col gap-5 p-4 sm:p-5">
      <div data-kind="empty" :class="[empty, dashedIdle]">
      <p class="font-bold">{{ t('train.emptyReason') }}</p>
      <p class="text-ink-soft">{{ t('train.emptyNext') }}</p>
    </div>
    </div>
    <MockStepFrame
      holds-below
      v-else
      :title="t('steps.train.label')"
      :purpose="t('steps.train.purpose')"
      :tasks="tasksOf('train')"
      :task="working ? t('train.progress', { completed: trainState === 'running' ? 1 : 0, total: added.length }, added.length) : undefined"
    >
      <!-- 실제 TrainView: 준비 중 [취소](묻지 않음), 학습 중 [멈추기](secondary → danger 확인창) -->
      <template #actions>
        <AppButton v-if="trainState === 'preparing'" variant="secondary" @click="trainState = 'idle'">{{ t('common.cancel') }}</AppButton>
        <AppButton v-else-if="trainState === 'running'" variant="secondary" @click="stopOpen = true">{{ t('train.stop') }}</AppButton>
        <template v-else>
          <AppButton v-if="trainState !== 'idle'" variant="secondary">{{ t('train.seeResults') }}</AppButton>
          <!-- 실제 `:lock="trainLock"` — 잠기면 눌리지 않고, 이유는 바로 아래(#below)에 선다 -->
          <AppButton :lock="trainLock" @click="trainState = 'preparing'">{{ t('train.start') }}</AppButton>
        </template>
      </template>
      <!--
        실제 StepActionBar #below — 결론 단추와 함께 따라온다. 조건은 슬롯에 건다(빈 줄이 생기지 않게).
        학습 중: 모델 단위 게이지(role=progressbar). 엔진 준비 중에는 그리지 않는다(실제 `v-if="training.running"`).
        학습 전: [학습하기]를 막는 이유(`trainBlockKey`) — 이유 없이 꺼진 단추는 고장으로 보인다.
      -->
      <template v-if="trainState === 'running' || (!working && trainBlockKey)" #below>
        <div
          v-if="trainState === 'running'"
          class="h-2 w-full overflow-hidden rounded-pill bg-surface-sunken"
          role="progressbar"
          :aria-valuenow="progressDone"
          aria-valuemin="0"
          :aria-valuemax="added.length"
          :aria-label="t('train.progress', { completed: progressDone, total: added.length }, added.length)"
        >
          <div class="h-full rounded-pill bg-brand transition-all" :style="{ width: `${(progressDone / Math.max(added.length, 1)) * 100}%` }" />
        </div>
        <p v-else-if="trainBlockKey" class="flex items-center gap-2 text-ink-soft">🔒 {{ t(trainBlockKey) }}</p>
      </template>
      <template #facts>
        <div v-if="usesTargetNow" data-kind="fact" :class="fact"><dt class="text-ink-soft">{{ t('meta.tabular.target') }}</dt><dd class="truncate text-2xl font-bold">{{ target ?? t('meta.none') }}</dd></div>
        <div data-kind="fact" :class="fact"><dt class="text-ink-soft">{{ t('meta.tabular.usableFeatures') }}</dt><dd class="text-2xl font-bold tabular-nums">{{ t('meta.countUnit', featureCount) }}</dd></div>
        <div data-kind="fact" :class="fact"><dt class="text-ink-soft">{{ t('train.taskTitle') }}</dt><dd class="text-2xl font-bold">{{ taskType ? t(`flow.task.${taskType}`) : t('meta.none') }}</dd></div>
        <div data-kind="fact" :class="fact"><dt class="text-ink-soft">{{ t('train.chosenTitle') }}</dt><dd class="text-2xl font-bold tabular-nums">{{ t('meta.countUnit', added.length) }}</dd></div>
      </template>

      <!-- 학습 중: 경과 시간(게이지는 #below) / 마지막 학습 -->
      <div v-if="working" class="flex flex-wrap items-center gap-3">
        <span v-if="trainState === 'running'" class="text-ink-soft tabular-nums">{{ t('train.elapsed', { minutes: 0, seconds: '04' }) }}</span>
      </div>
      <div v-else-if="trainState !== 'idle'" class="flex flex-wrap items-center gap-3">
        <span class="text-ink-soft">{{ t('train.lastRun', { at: '오후 1:42' }) }}</span>
        <span v-if="trainState === 'failed'" class="font-bold text-danger">⚠ {{ t('train.lastRunFailed', { count: 1 }) }}</span>
        <!-- 실제 TrainView의 실패 줄: 실제 AppPopover. 사유는 우리 문장, 원문은 따로 -->
        <AppPopover v-if="trainState === 'failed'" align="right" side="top">
          <template #trigger>
            <button type="button" class="min-w-0 rounded-field px-2 py-1 font-bold text-danger underline decoration-dotted underline-offset-4">
              {{ t(failureLineKey) }}
            </button>
          </template>
          <div class="flex flex-col gap-2">
            <p class="font-bold">{{ t('client.DATASET_TOO_LARGE_FOR_BROWSER', { limitRows: 5000 }) }}</p>
            <p class="break-words text-ink-soft">MemoryError: Unable to allocate 1.2 GiB</p>
          </div>
        </AppPopover>
      </div>

      <section data-kind="panel" :class="panel">
        <div>
          <h3 :class="cardTitle">{{ t('train.modelsTitle') }}</h3>
          <p class="text-ink-soft">{{ t('train.modelsLead') }}</p>
        </div>
        <!-- 실제 TrainView `targetIssue`: 유형과 타깃이 안 맞는다. 둘 다 고칠 수 있으므로 어느 쪽도 잠그지 않는다 -->
        <p v-if="targetIssue" class="font-bold text-danger">{{ targetIssue }}</p>
        <!-- 실제 AppLockZone(workingLock)의 자리. 흐리게 하지 않고 🔒 + 이유로 말한다 -->
        <p v-if="working" data-kind="lock-line" class="flex items-center gap-2 rounded-panel border border-dashed border-line-strong bg-surface-sunken px-3 py-2 font-bold text-ink-soft">🔒 {{ t('stages.TRAINING') }} — {{ t('train.progress', { completed: trainState === 'running' ? 1 : 0, total: added.length }, added.length) }}</p>
        <div class="flex flex-col gap-4" :inert="working">
        <fieldset class="flex flex-col gap-2">
          <legend class="mb-2 font-bold">{{ t('train.taskTitle') }}</legend>
          <div class="grid gap-3 sm:grid-cols-3">
            <button v-for="x in taskTypes" :key="x.id" type="button" data-kind="choice" :class="[choice, taskType === x.id ? on : off]" :aria-pressed="taskType === x.id" @click="taskType = x.id">
              <span class="text-lg font-bold break-keep">{{ t(`taskTypes.${x.id}`) }}</span>
              <!-- 지금 타깃으로 쓸 수 없는 유형은 이유를 말한다(위 targetIssue와 엇갈리지 않게). 고정 예시는 두지 않는다 — 데이터와 무관한 상수라 오해를 부른다(소유자) -->
              <span v-if="taskIssue(x.id)" class="font-bold text-caution break-keep">{{ taskIssue(x.id) }}</span>
            </button>
          </div>
        </fieldset>

        <div v-if="!taskType" data-kind="empty" :class="[empty, 'border-line-strong']">
          <p class="font-bold">{{ t('train.noTaskTypeReason') }}</p>
          <p class="text-ink-soft">{{ t('train.noTaskTypeNext') }}</p>
        </div>
        <template v-else>
          <fieldset class="flex flex-col gap-2">
            <legend class="mb-2 font-bold">{{ t('train.pickModel') }}</legend>
            <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <button
                v-for="m in modelChoices"
                :key="m.id"
                type="button"
                :disabled="!!m.reason"
                data-kind="choice" :class="[choice, 'py-2.5', m.reason ? locked : pickedModel === m.id ? on : off]"
                :aria-pressed="pickedModel === m.id"
                @click="pickedModel = m.id"
              >
                <span class="font-bold break-keep">{{ t(`algorithms.${m.id}`) }}</span>
                <span v-if="m.reason" class="text-ink-soft">🔒 {{ t(`client.${m.reason}`) }}</span>
              </button>
            </div>
          </fieldset>
          <fieldset class="flex flex-col gap-2">
            <legend class="mb-2 font-bold">{{ t('train.pickRuntime') }}</legend>
            <p class="text-ink-soft">{{ t('train.pickRuntimeHint') }}</p>
            <div class="grid gap-2 sm:grid-cols-3">
              <button
                v-for="e in engines"
                :key="e.id"
                type="button"
                :disabled="!!e.reason"
                data-kind="choice" :class="[choice, 'py-2.5', e.reason ? locked : engine === e.id ? on : off]"
                @click="engine = e.id"
              >
                <span class="font-bold">{{ t(`runtimes.${e.id}`) }}</span>
                <span v-if="e.reason" class="text-ink-soft">🔒 {{ t(`client.${e.reason}`) }}</span>
              </button>
            </div>
            <p v-if="engine === 'pyodide-sklearn'" class="text-caution">{{ t('train.engineCost', { size: '30MB', seconds: 3 }) }}</p>
          </fieldset>
          <div class="flex flex-wrap items-center justify-end gap-3 border-t border-line pt-4">
            <p v-if="duplicate" class="grow basis-64 text-caution">⚠ {{ t('train.alreadyAdded') }}</p>
            <AppButton :variant="duplicate ? 'subtle' : 'primary'" :label="t('train.addModel')">{{ t('add') }}</AppButton>
          </div>
        </template>
        </div>
      </section>

      <section data-kind="panel" :class="panel">
        <div :class="cardHead">
          <h3 :class="cardTitle">{{ t('train.chosenTitle') }}</h3>
          <span class="text-ink-soft">{{ t('train.modelSummary', { count: added.length }) }}</span>
        </div>
        <p v-if="!added.length" class="text-ink-soft">{{ t('train.noModelChosen') }}</p>
        <!-- 카드마다 상태·경과 시간·실패 사유 (실제 ChosenModels). 상태 색은 왼쪽 띠와 배지 -->
        <article
          v-for="(m, i) in added"
          :key="m.algorithm + m.runtime"
          data-kind="inner" :class="inner" class="border-l-4 bg-surface"
          :class="statusOf(i) ? STATUS_TONE[statusOf(i)!.status].accent : 'border-l-line'"
        >
          <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span class="text-lg font-bold">{{ t(`algorithms.${m.algorithm}`) }}</span>
            <span v-if="statusOf(i)" class="rounded-field px-2 py-0.5 font-bold" :class="STATUS_TONE[statusOf(i)!.status].badge">{{ t(STATUS_TONE[statusOf(i)!.status].key) }}</span>
            <AppBadge>{{ t(`runtimes.${m.runtime}`) }}</AppBadge>
            <span class="ml-auto flex items-baseline gap-x-3 text-ink-soft tabular-nums">
              <span v-if="statusOf(i)?.clock">⏲ {{ t('train.elapsed', statusOf(i)!.clock!) }}</span>
              <span v-if="!rowReasons(m.algorithm).length && !['done', 'failed'].includes(statusOf(i)?.status ?? '')">⏱ {{ m.time === 'min' ? t('train.estimate.minutes', { value: 3 }) : m.time === 'sec' ? t('train.estimate.seconds', { value: 1 }) : t('train.estimateUnknown') }}</span>
            </span>
            <!-- 실제 ChosenModels: 도는 동안(준비 포함, `working`)에는 [빼기]도 손잡이도 감춘다 — 목록은 상태판이다 -->
            <AppButton v-if="!working" variant="ghost" :label="t('train.removeModel', { name: t(`algorithms.${m.algorithm}`) })" @click="added.splice(i, 1)">{{ t('remove') }}</AppButton>
          </div>
          <!-- 줄 안의 잠긴 이유(실제 `lockFor('chosenModel')`) — 유형을 바꿔도 줄은 남고, 왜 이번 학습에 안 드는지 말한다 -->
          <p v-for="r in rowReasons(m.algorithm)" :key="r" class="text-caution">{{ t(`client.${r}`) }}</p>
          <p v-if="statusOf(i)?.failure" class="font-bold text-danger">⚠ {{ t(`client.${statusOf(i)!.failure}`, { limitRows: 5000 }) }}</p>
          <details v-if="!working" :open="m.open" data-kind="inner" :class="inner" class="bg-surface-sunken" @toggle="m.open = ($event.target as HTMLDetailsElement).open">
            <summary class="cursor-pointer font-bold">{{ t('train.tuning') }}</summary>
            <div class="grid gap-3 md:grid-cols-2">
              <label v-for="p in m.params" :key="p.name" class="flex flex-col gap-1">
                <span class="font-bold">{{ t(`hyperparams.${p.name}`) }}</span>
                <span class="flex items-center gap-2">
                  <!-- 잠긴 줄의 손잡이는 값을 보이되 고칠 수 없다(실제 AppInput `readable` + 줄의 잠금) -->
                  <AppInput type="number" readable :lock="lockFor('chosenModel', { row: m, taskType: taskTypeOrNone })" :value="p.value" :class="[input, 'w-28', p.value < p.min || p.value > p.max ? 'border-danger' : '']" @change="p.value = Number(($event.target as HTMLInputElement).value)" />
                  <span class="text-ink-soft tabular-nums">{{ t('train.range', { min: p.min, max: p.max }) }}</span>
                </span>
                <span v-if="p.value < p.min || p.value > p.max" class="text-danger">{{ t('train.outOfRange') }}</span>
              </label>
            </div>
          </details>
        </article>
      </section>
    </MockStepFrame>
    <!-- 대화상자들 — 실제 AppDialog 대신 같은 자리의 그림. 유리 질감에서도 불투명이다 -->
    <dialog v-if="replaceOpen" open class="fixed inset-0 z-50 m-auto w-[min(32rem,90vw)]" :class="dialogBox" data-solid>
      <h3 :class="cardTitle">{{ t('data.tabular.replaceTitle') }}</h3>
      <!-- 실제 TabularPanel: 잃는 것마다 한 문장, 있는 것만. 취소하면 초안(②)에 그대로 남는다 -->
      <ul class="flex list-disc flex-col gap-1.5 pl-5 text-ink-soft">
        <li>{{ t('data.tabular.replaceDescription', 4) }}</li>
        <li v-if="testFile === 'loaded'">{{ t('data.tabular.replaceDropsTest', { fileName: 'iris-test.xlsx' }) }}</li>
        <li>{{ t('data.tabular.replaceDropsPredict', { fileName: 'iris-new.csv' }) }}</li>
      </ul>
      <div class="flex justify-end gap-2"><AppButton variant="secondary" @click="replaceOpen = false">{{ t('common.cancel') }}</AppButton><AppButton variant="danger" @click="applyDraft">{{ t('data.tabular.replaceConfirm') }}</AppButton></div>
    </dialog>
    <dialog v-if="stopOpen" open class="fixed inset-0 z-50 m-auto w-[min(32rem,90vw)]" :class="dialogBox" data-solid>
      <h3 :class="cardTitle">{{ t('train.stopTitle') }}</h3>
      <p class="text-ink-soft">{{ t('train.stopKeeps', { count: 1 }) }}</p>
      <p class="text-ink-faint">(완료된 모델이 없을 때) {{ t('train.stopNothing') }}</p>
      <div class="flex justify-end gap-2"><AppButton variant="secondary" @click="stopOpen = false">{{ t('train.stopStay') }}</AppButton><AppButton variant="danger" @click="stopOpen = false; trainState = 'idle'">{{ t('train.stopGo') }}</AppButton></div>
    </dialog>
    <dialog v-if="leaveOpen" open class="fixed inset-0 z-50 m-auto w-[min(32rem,90vw)]" :class="dialogBox" data-solid>
      <h3 :class="cardTitle">{{ t('train.leaveTitle') }}</h3>
      <p class="text-ink-soft">{{ t('train.leaveBody') }}</p>
      <div class="flex justify-end gap-2"><AppButton variant="secondary" @click="leaveOpen = false">{{ t('train.leaveStay') }}</AppButton><AppButton variant="danger" @click="leaveOpen = false">{{ t('train.leaveGo') }}</AppButton></div>
    </dialog>
    <dialog v-if="reseedOpen" open class="fixed inset-0 z-50 m-auto w-[min(32rem,90vw)]" :class="dialogBox" data-solid>
      <h3 :class="cardTitle">{{ t('preprocess.reseedTitle') }}</h3>
      <p class="text-ink-soft">{{ t('preprocess.reseedDescription') }}</p>
      <div class="flex justify-end gap-2"><AppButton variant="secondary" @click="reseedOpen = false">{{ t('common.cancel') }}</AppButton><AppButton variant="danger" @click="reseedOpen = false; seed = Math.floor(Math.random() * 4e9)">{{ t('preprocess.reseedConfirm') }}</AppButton></div>
    </dialog>
    <dialog v-if="testAttachOpen" open class="fixed inset-0 z-50 m-auto w-[min(32rem,90vw)]" :class="dialogBox" data-solid>
      <h3 :class="cardTitle">{{ t('preprocess.tabular.testDataAttachTitle') }}</h3>
      <p class="text-ink-soft">{{ t('preprocess.testDataAttachDescription', { count: 4 }) }}</p>
      <div class="flex justify-end gap-2"><AppButton variant="secondary" @click="testAttachOpen = false">{{ t('common.cancel') }}</AppButton><AppButton variant="danger" @click="testAttachOpen = false; testFile = 'loaded'; testReplacing = false">{{ t('preprocess.tabular.testDataAttachConfirm') }}</AppButton></div>
    </dialog>
    <dialog v-if="testRemoveOpen" open class="fixed inset-0 z-50 m-auto w-[min(32rem,90vw)]" :class="dialogBox" data-solid>
      <h3 :class="cardTitle">{{ t('preprocess.tabular.testDataRemoveTitle') }}</h3>
      <p class="text-ink-soft">{{ t('preprocess.testDataRemoveDescription', { count: 4 }) }}</p>
      <div class="flex justify-end gap-2"><AppButton variant="secondary" @click="testRemoveOpen = false">{{ t('common.cancel') }}</AppButton><AppButton variant="danger" @click="removeTest">{{ t('preprocess.tabular.testDataRemoveConfirm') }}</AppButton></div>
    </dialog>
    <!-- 실제 ColumnEncodingDialog: 왼쪽 인코딩(선택지마다 설명), 오른쪽 범주 순서(순서 인코딩일 때만). 창 전체가 너무 길면 안에서 구른다 -->
    <dialog v-if="encodingDialog" open class="fixed inset-0 z-50 m-auto max-h-[90vh] w-[min(56rem,94vw)] overflow-y-auto" :class="dialogBox" data-solid>
      <h3 :class="cardTitle">{{ t('preprocess.columnEncoding.title', { column: encodingDialog }) }}</h3>
      <p class="text-ink-soft">{{ t('preprocess.columnEncoding.lead') }}</p>
      <div class="grid gap-6 lg:grid-cols-2 lg:gap-8">
        <fieldset class="min-w-0">
          <legend class="font-bold">{{ t('preprocess.tabular.encoding') }}</legend>
          <div class="mt-2 flex flex-col gap-3">
            <label v-for="o in ['inherit', ...CATEGORICAL_ENCODINGS]" :key="o" class="flex cursor-pointer items-start gap-2">
              <input v-model="encChoice" type="radio" :value="o" class="mt-1 size-4 shrink-0 accent-brand" />
              <span class="min-w-0">
                <span v-if="o === 'inherit'" class="block">{{ t('preprocess.columnEncoding.inherit', { shared: t(`categoricalEncoding.${encoding}`) }) }}</span>
                <template v-else>
                  <span class="block">{{ t(`categoricalEncoding.${o}`) }}</span>
                  <span class="block text-ink-soft">{{ t(`encodingHelp.${o}`) }}</span>
                </template>
              </span>
            </label>
          </div>
        </fieldset>
        <p v-if="encEffective !== 'ordinal'" class="min-w-0 text-ink-soft">{{ t('preprocess.columnEncoding.orderOnlyOrdinal') }}</p>
        <section v-else class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <h4 class="font-bold">{{ t('preprocess.columnEncoding.orderTitle') }}</h4>
            <span class="text-ink-soft">{{ encOrder === undefined ? t('preprocess.columnEncoding.orderSorted') : t('preprocess.columnEncoding.orderSpecified') }}</span>
          </div>
          <p class="mt-1 text-ink-soft">{{ t('preprocess.columnEncoding.orderLead') }}</p>
          <div class="mt-2 flex flex-wrap gap-2">
            <AppButton variant="secondary" @click="fillOrder('ascending')">{{ t('preprocess.columnEncoding.fillAscending') }}</AppButton>
            <AppButton variant="secondary" @click="fillOrder('descending')">{{ t('preprocess.columnEncoding.fillDescending') }}</AppButton>
            <AppButton v-if="encOrder !== undefined" variant="secondary" @click="encOrder = undefined">{{ t('preprocess.columnEncoding.clearOrder') }}</AppButton>
          </div>
          <p class="mt-1 text-danger">{{ t('preprocess.columnEncoding.strays', 3, { named: { count: 3, values: 'unknown' } }) }} {{ t('preprocess.columnEncoding.strayValuesMore', { values: 'a, b', rest: 2 }) }}</p>
          <!-- 목록은 높이 제한(max-h-96) 안에서 구르고, 머리(원래 값 → 숫자로 바꾼 값)는 상자 맨 위에 붙는다 -->
          <div class="mt-3 max-h-96 overflow-y-auto rounded-card border border-line">
            <div class="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-surface px-3 py-2 font-bold text-ink-soft sm:gap-3" data-solid>
              <span class="min-w-0 flex-1">{{ t('preprocess.previewValueRaw') }}</span>
              <span class="w-4 shrink-0 sm:w-6" aria-hidden="true" />
              <span class="w-16 shrink-0 text-center sm:w-24">{{ t('preprocess.previewValueCode') }}</span>
              <span class="w-24 shrink-0" aria-hidden="true" />
            </div>
            <ol class="flex flex-col divide-y divide-line">
              <li v-for="(v, i) in encShown" :key="v" class="flex h-12 items-center gap-2 px-3 sm:gap-3">
                <span class="min-w-0 flex-1 truncate font-bold" :title="v">{{ v }}</span>
                <span class="flex w-4 shrink-0 justify-center text-ink-faint sm:w-6" aria-hidden="true">→</span>
                <span class="w-16 shrink-0 text-center font-bold tabular-nums sm:w-24">{{ i }}</span>
                <span class="flex w-24 shrink-0 justify-end">
                  <AppButton variant="ghost" :label="t('common.moveUp')" :lock="lockFor('listTop', { index: i })" @click="moveOrder(i, -1)">↑</AppButton>
                  <AppButton variant="ghost" :label="t('common.moveDown')" :lock="lockFor('listBottom', { index: i, count: encShown.length })" @click="moveOrder(i, 1)">↓</AppButton>
                </span>
              </li>
            </ol>
          </div>
        </section>
      </div>
      <div class="flex justify-end gap-2"><AppButton variant="secondary" @click="encodingDialog = null">{{ t('common.cancel') }}</AppButton><AppButton @click="applyEncoding">{{ t('preprocess.columnEncoding.apply') }}</AppButton></div>
    </dialog>


    <!-- 목업 대조표: 기존 화면의 항목 → 목업의 자리 -->
    <details data-mock-strip class="mx-4 mb-4 rounded-panel border border-dashed border-line-strong bg-surface px-4 py-3 sm:mx-5">
      <summary class="cursor-pointer font-bold">목업 대조표 — 기존 화면의 항목이 목업 어디에 있나</summary>
      <ul class="mt-2 list-disc pl-5 text-ink-soft">
        <li>데이터: 파일 선택·끌어 놓기 안내(① 없음) / 시트·첫 줄 열 이름·안내·취소·사용(② 파일 확인) / 파일명·행·열·인코딩(숫자 칸) / 데이터 교체 + 확인 대화상자 / 데이터 요약 = 열 카드(자료형·결측치·값 종류·값 예시·시각화) / 미리보기 + 이전·다음 쪽</li>
        <li>전처리: 타깃·특성·특성 전체 선택·해제 / (i) 타깃·특성·자료형·결측치·값 종류·전처리(각 이름표 옆 — md 이상 표 머리, 좁은 폭 카드) / 열별 안내·특성 잠금(🔒 타깃) / 열별 효과(전처리 칸) / 열별 인코딩 + 변경 대화상자(상속·인코딩·순서·오름·내림·지우기·위·아래·적용) / 사용 가능 행 / 사용할 데이터 양·추출 행 수·추출 요약·범주 비율 유지 / 난수 씨앗·새로 만들기 / 테스트 데이터 분할·비율·범주 비율 유지 / 별도 파일: 선택·시트·첫 줄·취소·사용·교체·제거 / 결측치·스케일링·인코딩 + 각 (i)(선택지별 설명) / 결측치 안내 / 전처리 요약 전 항목 / 전처리 미리보기 + (i) 기준</li>
        <li>학습: 타깃·특성 수 / 학습하기·멈추기 + 확인 대화상자·결과 보기 / 마지막 학습·실패 이유 / 학습 중 게이지 / 모델 선택 안내 / 유형 3 / 모델 9 + 잠김 이유 / 학습 환경 3 + 안내 + 잠김 이유 / 추가·중복 경고 / 추가한 모델: 예상 시간·환경·제거·하이퍼파라미터(접기)·범위·범위 밖 경고</li>
        <li>아직 그림만: 열 시각화 대화상자(ChartDialog), 학습 실패 팝오버, 화면 떠날 때 확인 대화상자(학습 중 이동)</li>
      </ul>
    </details>
  </div>
</template>
