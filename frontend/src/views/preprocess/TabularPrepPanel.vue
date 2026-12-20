<script setup lang="ts">
/**
 * 표 데이터의 전처리 작업 공간 — 열 고르기, 정리하기, 뽑기, 그리고 **테스트 데이터 받기.**
 *
 * **이 화면이 표 전용이라는 사실은 `data/kinds.ts`에 있다** (architecture.md §9.1).
 * `PreprocessView`는 종류를 모른 채 판을 하나 그리고, 이미지가 들어오면 여기가 아니라
 * 등록부에 줄이 하나 는다.
 *
 * **레이아웃도 판의 몫이다.** 표는 열이 수십 개라 넓은 칸을 갖지만(§8.9) 이미지 판은
 * 전혀 다른 모양이 된다.
 *
 * **슬롯으로 받는 것은 "얼마나 나눌 것인가"뿐이다** (§9.1.1). 비율·층화·씨앗은
 * `settings.split`이라 모든 종류에 공통이고, **"테스트 데이터를 무엇으로 어디서 받나"는
 * 종류마다 다르다** — 표는 CSV·엑셀 파일 하나이고 이미지는 폴더나 zip이 된다.
 * 그래서 파일 받기와 시트 고르기가 이 파일에 있다.
 *
 * 스토어를 직접 본다. `data/TabularPanel.vue`와 같은 방식이다 — 판마다 필요한 것이
 * 다르므로 프롭으로 받으면 등록부의 계약이 표 모양이 되어 버린다.
 */

import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { useFormat } from '@/composables/useFormat'

import TermPopover from '@/components/TermPopover.vue'
import AppButton from '@/components/AppButton.vue'
import SteadyText from '@/components/SteadyText.vue'
import AppDialog from '@/components/AppDialog.vue'
import AppInput from '@/components/AppInput.vue'
import AppPanel from '@/components/AppPanel.vue'
import StepFact from '@/components/StepFact.vue'
import StepFacts from '@/components/StepFacts.vue'
import { overrideCountOf } from '@/ml/column-override'
import { useRadioGroupGuard } from '@/composables/useRadioGroupGuard'
import { clearIfHeld, latestOnly, useWork } from '@/composables/useWork'
import { summarizeColumns } from '@/data/columns'
import { importTable, openTable, TABULAR_ACCEPT, type TableDocument } from '@/data/table'
import { MIN_SPLIT_ROWS } from '@/limits'
import { isLocked, lockFor, refusalFor } from '@/locks'
import {
  columnPlan,
  featuresInUse,
  requiredTargetKind,
  rowUsage,
  splitsData,
  stratifyBlock,
  trainableRowCountFor,
  usesTarget,
} from '@/ml/selection'
import { ClientError } from '@/errors'
import { useUiLocale } from '@/composables/useUiLocale'
import { plannedColumns } from '@/ml/plan'
import { tabularPlanOf } from '@/ml/plan-cache'
import { isMissing } from '@/ml/preprocess'
import { preprocessPreview } from '@/ml/preview'
import {
  applyTestDataset,
  readDataset,
  readTestDataset,
  removeTestDataset,
  testDatasetBlockers,
} from '@/project/dataset'
import { readFileBytes } from '@/project/download'
import {
  CATEGORICAL_ENCODINGS,
  MISSING_STRATEGIES,
  SCALING_METHODS,
  dataSettings,
  tabularDataOf,
  type Preprocessing,
  type ProjectDocument,
} from '@/project/schema'
import {
  withFeatures,
  withPreprocessing,
  withPreprocessingReplaced,
  withSampling,
  withSplit,
  withTarget,
} from '@/project/settings'
import { factLabelKey } from '@/router/steps'
import { wizardTitle } from '@/step-wizard'
import { useProjectStore } from '@/stores/project'
import { useToastStore } from '@/stores/toasts'
import ColumnCards from './ColumnCards.vue'
import ColumnEncodingDialog from './ColumnEncodingDialog.vue'
import ColumnPicker from './ColumnPicker.vue'
import TabularPrepSummary from './TabularPrepSummary.vue'
import { own } from '@/records'
import TabularPrepPreview from './TabularPrepPreview.vue'

const props = defineProps<{
  /**
   * 마법사의 지금 스텝의 키 (`open-decisions.md` 125). 없으면 카드를 전부 세운다. 키는 `data/kinds.ts`의 `wizardSteps`다 —
   * `step-wizard.spec.ts`의 *"스텝마다 그 제목의 카드가 선다"*가 문다.
   */
  step?: string | undefined
}>()

const TARGET_STEP = factLabelKey('targetChosen', 'tabular')
const FEATURE_STEP = factLabelKey('featuresChosen', 'tabular')
/** 데이터 양과 테스트 데이터가 함께 서는 스텝. 둘 다 짧은 양자택일이다. */
const ROWS_STEP = 'wizard.rowsTitle'

/** 이 스텝에 서는 카드인가. 마법사가 아니면 늘 선다. */
function inStep(...steps: readonly string[]): boolean {
  return props.step === undefined || steps.includes(props.step)
}
/** 마법사에서 지금 고르는 역할. 둘 다 아니면 undefined다. */
const asking = computed(() =>
  props.step === TARGET_STEP ? 'target' : props.step === FEATURE_STEP ? 'feature' : undefined,
)

const { t } = useI18n()
const format = useFormat()

/** CSV 인코딩을 판정할 때 쓰는 언어 (`data/encoding.ts`의 `CODE_PAGE_BY_LOCALE`). 좁히기는 `useUiLocale` 하나다. */
const uiLocale = useUiLocale()
const project = useProjectStore()
const toasts = useToastStore()

const settings = computed(() => project.file?.document.settings ?? null)
/**
 * 이 판이 다루는 것은 표의 설정이다 (`settings.data`, mlpx-spec.md §3).
 *
 * **판이 등록부에서 표에만 걸려 있으므로 여기 오는 것은 표뿐이다.** 그래도 좁히기를
 * 거치는 이유는 타입이 그걸 모르기 때문이고, 종류가 어긋난 문서가 오면 `null`이 되어
 * 화면이 조용히 빈다 — 이미지 설정을 표로 읽어 그리는 것보다 낫다.
 */
const data = computed(() => tabularDataOf(project.file?.document))
const dataset = computed(() => readDataset(project.file))
const columns = computed(() => (dataset.value ? summarizeColumns(dataset.value) : []))

const trainRowUsage = computed(() => {
  const current = data.value
  if (!current) return null
  return rowUsage(dataset.value, current.features, current.target, current.preprocessing.missing)
})

/**
 * 학습 직전까지의 계획 (`ml/plan.ts`). **여기서 한 번만 부른다** — 요약 카드와 열 표가
 * 같은 값을 쓰는데 각자 부르면 설정 하나 바꿀 때마다 `fitPreprocessor`가 두 번 돈다.
 *
 * **학습이 부르는 그 함수다.** 화면이 말하는 숫자와 모델이 쓰는 숫자가 같은 객체에서
 * 나온다 (architecture.md §9.1.3).
 *
 * **학습 화면과 같은 계획이다** (`tabularPlanOf`) — 입력이 같으면 다시 짓지 않고 나눠 쓴다.
 */
const runPlan = computed(() => tabularPlanOf(project.file))

/** 계획이 섰거나, 다 골랐는데 처리 방법 때문에 안 선다. */
const keepsFitNote = computed(() => {
  const current = runPlan.value
  return current !== null && (current.ok || current.reason.kind !== 'pending')
})

/**
 * 다듬기가 표를 어떻게 바꾸는가 (`ml/preview.ts`). **판이 지어서 내려준다** — 카드가
 * 스스로 부르면 같은 설정에서 `transform`이 두 번 돈다.
 *
 * **새로 도는 것은 다섯 행짜리 `transform` 하나다.** 전처리기는 위 `runPlan`이 이미
 * 지은 것을 그대로 받으므로, 비율 슬라이더를 끄는 동안 다시 적합하지 않는다.
 */
/**
 * 미리보기가 비었을 때 **왜 비었는지**. 요약 카드가 세 상태를 갖는 것과 같은 사정이다
 * (open-decisions.md "전처리 요약 카드") — 유형을 안 골라 계획이 `pending`인 것과
 * 타깃·특성을 안 고른 것은 **학생이 할 일이 다르다.**
 *
 * **한 문장으로 뭉쳐 두었더니 거짓말이 됐다** (R11 감사 B-1). 타깃과 특성을 다 골라도
 * 유형이 비면 "타깃과 특성을 고르면"이라고 말했고, 바로 위 요약 카드는 같은 상태에서
 * "유형을 고르면 정해집니다"라고 옳게 말하고 있었다.
 */
const previewEmptyKey = computed(() => {
  const current = runPlan.value
  if (current !== null && !current.ok && current.reason.kind === 'pending') {
    return 'preprocess.previewPending'
  }
  return 'preprocess.previewEmpty'
})

const preview = computed(() => {
  const current = runPlan.value
  const table = dataset.value
  // **종류별 설정은 `tabularDataOf`를 이미 지났다** (settings-rules.spec.ts). 이름을
  // `settings`로 두면 그 규칙을 어긴 것처럼 읽히고, 실제로 검사가 그렇게 읽었다.
  const tabular = data.value
  if (current === null || !current.ok || !table || !tabular) return null
  return preprocessPreview(table, current.preprocessor, current.split.trainIndices)
})

/** 열마다의 전처리 값. 계획이 못 섰으면 없다 — 그때 표의 그 칸은 빈다. */
const fittedColumns = computed(() => {
  const current = runPlan.value
  if (current === null || !current.ok) return undefined
  return new Map(current.preprocessor.columns.map((column) => [column.name, column]))
})

/**
 * 열 요약. **종류는 학습이 정한 것으로 덮는다** (2026-09-23 R38 A-2, architecture.md §9.1.3).
 *
 * `summarizeColumns`는 **파일 전체의 행**으로 종류를 세고 학습은 **그 실행이 쓰는 행**으로
 * 센다(결정문 53). 둘이 갈리는 흔한 입력 — 타깃이 빈 행에만 `모름`이 있다 — 에서 이 표는
 * *"문자 값이 든 열이라 학습에서 빠집니다"*라고 말했는데 **학습은 그 열을 수치로 썼다.**
 * 같은 판의 요약 카드(`runPlan`)는 옳게 말해서 **화면 둘이 반대말을 했다.**
 *
 * **덮는 규칙은 `ml/plan.ts`의 `plannedColumns` 하나다** — 학습 화면도 같은 함수를 지난다
 * (`train-prep-kind.spec.ts`).
 */
const plannedColumnList = computed(() =>
  plannedColumns(columns.value, runPlan.value, data.value?.target),
)

const plan = computed(() => {
  const current = data.value
  if (!current || !dataset.value) return null
  return columnPlan({
    columns: plannedColumnList.value,
    rowCount: dataset.value.rows.length,
    taskType: project.taskType,
    target: current.target,
    features: current.features,
    preprocessing: current.preprocessing,
  })
})

/**
 * 유형이 타깃에 요구하는 것. **아직 안 골랐으면 없다** — 그때는 타깃 칸이 통째로 잠겨 있다.
 */
const targetRule = computed(() => requiredTargetKind(project.taskType)?.code)

/**
 * 특성 상태 한 줄. **네 가지 상태를 가른다** — 아직 안 골랐다 / 골랐는데 하나도 안
 * 들어간다 / 고른 것이 전부 들어간다 / 그중 일부만 들어간다. 둘째만 빨갛다.
 *
 * **고른 수와 들어가는 수는 다르다.** 문자 열을 특성으로 골라도 인코딩을 끄면 학습에서
 * 빠지므로, 체크박스는 다섯 개가 켜져 있는데 들어가는 것은 둘일 수 있다. 그 차이가
 * 있을 때만 둘을 말한다 — 늘 "5개 중 5개"라고 하면 아무 일도 없는 화면이 매번 뺄셈을
 * 시킨다.
 */
const featureSummary = computed(() => {
  const current = data.value
  // **학습이 쓰는 특성으로 센다** — 타깃과 같은 이름은 계획이 빼므로 여기서도 뺀다. 그대로
  // 세면 타깃이 목록에 남은 파일에서 *"5개 중 4개"*가 된다(R38-D55 C-4, 결정문 55).
  const chosen = current
    ? featuresInUse(current.features, usesTarget(project.taskType) ? current.target : undefined)
        .length
    : 0
  const usable = plan.value?.usableFeatures ?? 0
  if (chosen === 0) {
    return { text: t('preprocess.tabular.noFeatureChosen'), tone: 'text-ink-soft' }
  }
  if (usable === 0) {
    return { text: t('preprocess.tabular.noUsableFeature'), tone: 'font-bold text-danger' }
  }
  return {
    text:
      chosen === usable
        ? t('preprocess.tabular.featureSummary', usable)
        : t('preprocess.tabular.featureSummaryPartial', chosen, { named: { chosen, usable } }),
    tone: 'text-ink-soft',
  }
})

/** 마법사의 바닥 줄에 설 말 — 고른 타깃의 이름이나 특성의 수다. 열이 많으면 고른 카드가 화면 밖에 있다. */
const wizardNotes = computed<{ text: string; tone: string; value?: string; ghost?: boolean }[]>(
  () => {
    const target = data.value?.target
    if (asking.value === 'target' && target !== undefined)
      return [{ text: t('preprocess.tabular.roleTarget'), tone: 'text-ink-soft', value: target }]
    if (asking.value !== 'feature') return []
    const usage = trainRowUsage.value
    const rows = dataset.value?.rows.length ?? 0
    const none = (data.value?.features.length ?? 0) === 0
    return [
      { ...featureSummary.value, ghost: none },
      // 빠지는 행이 없으면 자리만 지킨다 — 특성을 누를 때마다 바닥 줄의 높이가 달라지지 않게.
      {
        text: t(
          'preprocess.tabular.rowsUsable',
          usage ?? { total: rows, dropped: rows, usable: rows },
        ),
        tone: 'text-caution',
        ghost: none || usage === null,
      },
    ]
  },
)
defineExpose({ wizardNotes })

/** 나눈 행 수 — 데이터 양과 테스트 데이터 스텝이 비율의 결과로 말한다. 계획이 서야 있다. */
const splitRows = computed(() => {
  const current = runPlan.value
  return current?.ok === true && !current.isClustering ? current : null
})

function apply(next: ProjectDocument): void {
  const file = project.file
  if (file) project.update((live) => ({ ...live, document: next }))
}

function now(): string {
  return new Date().toISOString()
}

/** 유형을 고르기 전에는 타깃을 못 고른다 (`open-decisions.md` 126). 잠금과 거절이 한 칸에서 나온다. */
const targetLock = computed(() => lockFor('targetRole', { taskType: project.taskType }))

function pickTarget(name: string): void {
  if (refusalFor('targetRole', { taskType: project.taskType }).length > 0) return
  const file = project.file
  if (file) apply(withTarget(file.document, name, now()))
}

function toggleFeature(name: string, on: boolean): void {
  const file = project.file
  if (!file) return
  const features = dataSettings('tabular', file.document.settings).features
  const next = on ? [...features, name] : features.filter((feature) => feature !== name)
  apply(withFeatures(file.document, next, now()))
}

/**
 * 전부 고를 때도 못 쓰는 열은 뺀다 — 골라도 학습이 거부할 것을 체크해 주지 않는다.
 *
 * **타깃인 열은 새로 넣지도 빼지도 않는다** (`open-decisions.md` 55). 그 열이 목록에 있으면
 * [전체 선택]을 눌러도 그대로 남는다 — 안 그러면 다른 열을 고르는 동작이 타깃으로 옮겨 간
 * 열을 목록에서 조용히 떨군다. [전체 해제]는 학생이 전부를 비운 것이라 함께 비운다.
 */
function setAllFeatures(on: boolean): void {
  const current = plan.value
  const file = project.file
  if (!current || !file) return
  const names = on
    ? current.columns
        .filter((column) =>
          column.role === 'target' ? column.featureChosen : column.featureIssue === undefined,
        )
        .map((column) => column.summary.name)
    : []
  apply(withFeatures(file.document, names, now()))
}

function setCleaning(patch: Partial<Preprocessing>): void {
  const file = project.file
  if (file) apply(withPreprocessing(file.document, patch, now()))
}

/** 인코딩 창을 연 열. 닫혀 있으면 `null`이다 (open-decisions.md 116). */
const encodingColumn = ref<string | null>(null)

/** 그 열의 값 종류. 빈 칸은 뺀다 — 순서에 들 값이 아니다. */
const encodingValues = computed(() => {
  const table = dataset.value
  const name = encodingColumn.value
  if (!table || name === null) return []
  const index = table.columns.indexOf(name)
  return [...new Set(table.rows.map((row) => row[index] ?? '').filter((cell) => !isMissing(cell)))]
})

/** 마법사의 데이터 전처리 스텝이 말하는 수. 요약 카드의 줄과 같은 셈이다. */
const overrideCount = computed(() =>
  overrideCountOf(data.value, runPlan.value?.ok === true ? runPlan.value.preprocessor : null),
)

/** 덮어쓴 열. 표가 그 열의 [변경]을 굵게 한다. */
const overriddenColumns = computed(
  () => new Set(Object.keys(data.value?.preprocessing.columns ?? {})),
)

/** 열마다 인코딩을 바꿀 수 있는 열 — 열 표의 [변경]이 서는 열과 같다(범주형 특성). */
const encodable = computed(() =>
  (plan.value?.columns ?? [])
    .filter((column) => column.role === 'feature' && column.summary.kind === 'categorical')
    .map(({ summary: { name } }) => ({
      name,
      encoding:
        own(data.value?.preprocessing.columns ?? {}, name)?.categoricalEncoding ??
        data.value?.preprocessing.categoricalEncoding,
    })),
)

function applyEncoding(next: Preprocessing): void {
  encodingColumn.value = null
  const file = project.file
  if (file) apply(withPreprocessingReplaced(file.document, next, now()))
}

/**
 * 뽑기 전에 쓸 수 있는 행 수. **이 손잡이의 천장이다.**
 *
 * `trainableRowCountFor`에 `undefined`를 넘기는 것이 핵심이다 — 지금 뽑은 값을 반영하면
 * 학생이 3,000을 넣는 순간 천장도 3,000이 되어 다시는 못 올린다. **유형까지 본다** — 학습
 * (`ml/training-source.ts`)과 같은 함수라 군집에서도 학습과 같은 행을 센다.
 */
const usableRowCount = computed(() => {
  const current = data.value
  return current ? trainableRowCountFor(dataset.value, current, project.taskType, undefined) : 0
})

/** 지금 뽑기로 한 수. 안 뽑으면 `undefined`다. */
const nSamples = computed(() => settings.value?.nSamples)

/**
 * **타깃을 쓰는 유형에서, 타깃을 고르기 전에는 잠근다** (`open-decisions.md` #22, `@/locks`의
 * `sampling` 칸).
 *
 * 타깃이 없으면 위 천장이 **파일의 행 수**다(`trainableRowCount`가 무엇이 빠질지 아직
 * 모르므로 보수적으로 센다). 그 상태에서 켜면 `nSamples`에 파일 행 수가 박히고, 나중에
 * 타깃을 골라 쓸 수 있는 행이 줄어도 그 숫자는 안 따라간다 — **파일과 실험 스냅샷에
 * 데이터보다 큰 표본 수가 남는다.** 학습은 안 틀리지만(`sampleRows`가 그대로 돌려준다)
 * 파일만 보고 답해야 하는 교사 쪽에서 걸린다.
 *
 * **군집은 잠그지 않는다** (`open-decisions.md` 65 "덫 하나"). 군집은 타깃을 안 써서 "타깃을
 * 먼저 정해야"가 영영 안 풀리는 덫이었다. 그 유형의 천장은 특성의 빈 칸만 보고 센다
 * (`trainableRowCountFor`). 유형을 아직 안 골랐으면 타깃을 쓰는 쪽으로 본다(`usesTarget`).
 * `tabular-prep-fail.spec.ts`의 *"decision 65: sampling in a clustering project"*가 문다.
 */
const samplingInput = computed(() => ({ taskType: project.taskType, target: data.value?.target }))
const samplingLock = computed(() => lockFor('sampling', samplingInput.value))

/**
 * 타깃이 없어 잠긴 자리가 말할 것. **유형을 안 골랐으면 유형이 먼저다** (`open-decisions.md` 126) — 타깃은 그때 잠겨 있고,
 * 군집화를 하려는 학생에게 "타깃을 먼저"는 거짓이다.
 */
function firstNeeded(key: string): { key: string; params: Record<string, string> } {
  return project.taskType === undefined
    ? { key: 'tasks.lockedBy', params: { task: t('tasks.taskTypeChosen') } }
    : { key, params: {} }
}
const needs = (key: string): string => {
  const first = firstNeeded(key)
  return t(first.key, first.params)
}
const sampleNeeds = computed(() => needs('preprocess.tabular.sampleNeedsTarget'))
const testDataNeeds = computed(() => needs('preprocess.tabular.testDataNeedsTarget'))

/**
 * **잠금이 유일한 방어가 아니게 한다** (결정문 65 "구조 뒤 감사에서 더한 것"). 뽑기를 켜거나 수를
 * 고치는 자리가 **같은 칸으로 거절하고 이유를 알린다** — 잠금이 나중에 빠져도 파일 행 수가 표본
 * 수로 박히지 않는다. 거절하면 칸을 파일 값으로 되돌린다(§8.15.1).
 */
function refuseSampling(): boolean {
  if (refusalFor('sampling', samplingInput.value).length === 0) return false
  const first = firstNeeded('preprocess.tabular.sampleNeedsTarget')
  toasts.push('caution', first.key, first.params)
  return true
}

/** 뽑은 뒤 남는 행. **모델이 한 번도 보지 않는 줄이다** (open-decisions.md #30). */
const sampleSummary = computed(() => {
  const chosen = nSamples.value
  if (chosen === undefined) return null
  const usable = usableRowCount.value
  // **`trainableRowCountFor`를 다시 구현하지 않는다.** 같은 규칙이 두 벌이면 어긋난다
  // (2026-08-12 감사 C-1). 천장과 같은 함수라 군집에서도 같은 행을 센다.
  const current = data.value
  const used = current ? trainableRowCountFor(dataset.value, current, project.taskType, chosen) : 0
  return { usable, used, rest: Math.max(usable - used, 0) }
})

function setSampling(chosen: number | undefined): void {
  const file = project.file
  if (file) apply(withSampling(file.document, chosen, now()))
}

/**
 * 켤 때의 기본값. **천장의 절반이 아니라 천장 그대로다** — 켜자마자 데이터가 줄어들면
 * 학생이 고르지도 않은 표본으로 학습하게 된다. 줄이는 것은 학생이 한다.
 */
function startSampling(input: HTMLInputElement): void {
  if (!refuseSampling()) setSampling(Math.max(usableRowCount.value, MIN_SPLIT_ROWS))
  // **DOM을 스키마로 되돌린다** (architecture.md §8.15.1). `setSampling`은 열린 프로젝트가
  // 없으면 아무것도 안 하는데, 그때 라디오만 켜진 채로 남으면 화면이 거짓말한다.
  input.checked = nSamples.value !== undefined
}

/**
 * 입력값을 천장과 바닥 사이로 되돌린다. **입력 중에는 부르지 않는다**(change에 건다) —
 * keyup마다 고치면 "3000"을 치는 도중의 "3"이 바닥으로 튀어 올라 뒷자리를 못 친다.
 *
 * **끝에서 칸을 스키마 값으로 다시 쓴다** (`architecture.md` §8.15.1). 안 쓰면 화면이
 * 조용히 거짓말한다 — 클램프한 결과가 지금 값과 **같으면** computed가 안 바뀌고,
 * 그러면 Vue가 DOM 프로퍼티를 다시 안 쓴다. 칸을 비우고 나가거나(파싱 실패) 천장에서
 * 더 큰 수를 치면 학생이 친 것이 칸에 남고 바로 아래 요약 줄은 파일 값을 말한다.
 * **라디오와 달리 숫자 칸에는 "한 번 더 누르면 맞아진다"가 없다.**
 */
function setSampleRows(input: HTMLInputElement): void {
  if (refuseSampling()) {
    input.value = String(nSamples.value ?? usableRowCount.value)
    return
  }
  const parsed = Number.parseInt(input.value, 10)
  /**
   * **바닥을 마지막에 건다** (2026-09-19 R33 A-1). 천장을 나중에 걸면 **천장이 바닥보다
   * 낮을 때 바닥을 도로 깎는다** — 쓸 수 있는 행이 하나뿐인 표에서 `nSamples: 1`이 박히고,
   * 그 값은 스키마가 거부하므로 **파일은 저장되고 다시는 안 열린다.**
   *
   * 바로 위 `startSampling`이 같은 순서였고(`Math.max(…, MIN_SPLIT_ROWS)`가 마지막),
   * **두 자리가 반대였으며 안 막힌 쪽이 학생이 숫자를 치는 칸이었다.**
   */
  const next = Number.isNaN(parsed)
    ? (nSamples.value ?? usableRowCount.value)
    : Math.max(Math.min(parsed, usableRowCount.value), MIN_SPLIT_ROWS)
  setSampling(next)
  input.value = String(next)
}

// ---------------------------------------------------------------------- 층화

/**
 * 층화를 켜고 끈다. **DOM과 파일이 갈리지 않게 끝에 되돌린다** (architecture.md §8.15.1).
 *
 * `:checked`는 `v-model`이 아니라, 계산값이 안 바뀌면 Vue가 DOM 프로퍼티를 다시 안 쓴다.
 * 그런데 브라우저는 클릭한 순간 이미 `checked`를 뒤집어 둔 뒤다. 그래서 여기서 파일을
 * 못 고치면(파일이 없다) **화면은 꺼진 것처럼 보이는데 파일은 켜져 있는** 상태로 남고,
 * 잠금 판정은 파일을 보므로 **입력이 회색이 된 뒤에는 학생이 고칠 문이 없다.**
 *
 * 그래서 둘을 지킨다 - **의도는 파일에서 뒤집고**(브라우저가 바꿔 둔 `checked`는 우리가
 * 만든 결과가 아니다), **끝에 DOM을 파일 값으로 다시 쓴다**(정상 경로에서는 이미 같아서
 * 아무 일도 아니다).
 */
function onStratify(event: Event): void {
  const input = event.target as HTMLInputElement
  const file = project.file
  if (file) {
    apply(withSplit(file.document, { stratify: !file.document.settings.split.stratify }, now()))
  }
  input.checked = project.file?.document.settings.split.stratify ?? false
}

/**
 * 층화를 걸 수 없는 이유. **판정은 화면 밖에 있다** (`ml/selection.ts`의 `stratifyBlock`).
 *
 * 학습이 보는 것과 같은 함수라 "화면은 멀쩡한데 [학습하기]가 거부한다"가 생기지 않는다.
 */
const stratifyInput = computed(() => {
  const current = data.value
  const all = settings.value
  if (!current || !all) return null
  return {
    dataset: dataset.value,
    taskType: project.taskType,
    target: current.target,
    features: current.features,
    preprocessing: current.preprocessing,
    nSamples: nSamples.value,
    split: all.split,
  }
})

const stratifyBlockNow = computed(() => {
  const input = stratifyInput.value
  return input === null ? null : stratifyBlock(input)
})

const stratifyReason = computed(() => {
  const block = stratifyBlockNow.value
  return block === null ? null : t(`client.${block.code}`, block.params ?? {})
})

/**
 * 체크박스의 잠금. **등록부의 `stratifyTabular` 칸이 같은 재료로 `stratifyBlock`을 부른다**
 * (`@/locks`, 결정문 55·65). 뽑기만 층화하는 경우는 잠그지 않는다(`ml/selection.ts`의
 * `stratifyLocked` — 왜 그런지도 거기 있다).
 */
const stratifyLock = computed(() => {
  const input = stratifyInput.value
  return input === null ? undefined : lockFor('stratifyTabular', input)
})

// ------------------------------------------------------------ 테스트 데이터 받기

/** 테스트 데이터를 파싱한 표. `split.method`가 `provided`가 아니면 없다. */
const testDataset = computed(() => readTestDataset(project.file))

/**
 * 나누는 일이 이 프로젝트에서 **실제로 일어나는가.** 안 일어나면 이 카드의 갈래와
 * 손잡이가 통째로 뜻을 잃는다.
 *
 * **판정은 화면 밖이다** (`ml/selection.ts`의 `splitsData`) — 화면에서 과제 유형을 직접
 * 비교하지 않는다 (`architecture.md` §8.10). 이미지 판이 같은 함수를 본다.
 */
const splitsHere = computed(() => splitsData(project.taskType))

/**
 * 층화 체크박스를 뽑기 카드에 세우는가 (R38-D55 B-6). **따로 받은 테스트 데이터를 고른 채
 * 뽑기가 켜져 있을 때다** — 그때 층화는 뽑기에만 걸린다. 뽑기가 없으면 층화가 아무 일도
 * 안 하므로 안 그린다(`architecture.md` §8.9). 뽑기 카드의 요약 줄 안에 두므로 뽑기가 꺼지면
 * 함께 사라진다.
 */
const stratifyOnSampleCard = computed(() => splitsHere.value && testChoice.value === 'provided')

/** 순수 함수는 ml/selection.ts에 있다 - 컴포넌트 밖에서 테스트한다. */
const testRowUsage = computed(() => {
  const current = data.value
  if (!current) return null
  return rowUsage(
    testDataset.value,
    current.features,
    current.target,
    current.preprocessing.missing,
  )
})

const experimentCount = computed(() => project.file?.document.runs.experiments.length ?? 0)

/**
 * 타깃이 정해졌는가. 테스트용 파일은 타깃이 있어야 붙는다 (mlpx-spec.md §1.1).
 *
 * **라디오를 잠그지 않는다** (`open-decisions.md` 65 ①) — 고르는 자리는 잠그지 않는다
 * (architecture.md §10.5). 이 값은 라디오 아래의 안내 줄만 켜고, 확정은 `applyTestDataset`이
 * `TARGET_NOT_SELECTED`로 거절해 알림이 뜬다. `tabular-prep-fail.spec.ts`의 *"decision 65 ①"*이 문다.
 */
const targetChosen = computed(() => data.value?.target !== undefined)

/**
 * 화면이 지금 보여주는 선택. **커밋 전 임시 선택이 실제 값을 덮는다.**
 *
 * 파일을 아직 안 올린 채 "②"를 누른 상태는 `settings.split.method`에 없다 - 그건
 * `applyTestDataset`이 성공해야 생기는 값이다. 그 사이를 이 값이 메운다.
 */
const manualTestChoice = ref<'holdout' | 'provided' | null>(null)
const testChoice = computed(
  () =>
    manualTestChoice.value ??
    (settings.value?.split.method === 'provided' ? 'provided' : 'holdout'),
)

const testFileInput = ref<HTMLInputElement | null>(null)
/** "①"/"②" 라디오 그룹의 되돌리기 (`architecture.md` §8.15). */
const testChoiceRadios = useRadioGroupGuard<'holdout' | 'provided'>()
const testDragging = ref(false)
/**
 * 테스트 파일을 읽거나 붙이거나 떼는 중인가. **작업 상태에서 온다** (`useWork`, 결정문 65 ③) —
 * 전에는 손으로 켜고 끄는 `ref(false)`였고, 그러면 무엇이든 그 칸에 넣어 "진행 중"으로 잠글 수 있었다.
 */
const { busy: testBusy, lock: testLock, start: startTestWork, retire } = useWork()
onBeforeUnmount(retire)
/** 아직 확정하지 않은 테스트용 파일. 확정하면 비운다. */
const openedTest = ref<{ document: TableDocument; fileName: string } | null>(null)
const testSheetName = ref<string | undefined>(undefined)
const testHasHeader = ref(true)
const testAttaching = ref(false)
const testRemoving = ref(false)
/** 테스트 파일 읽기마다 표를 낸다 — 겹치면 마지막 것만 판에 선다 (`readTestFile`). */
const nextTestRead = latestOnly()

/**
 * "①"을 고른다. 이미 붙어 있던 테스트 데이터가 있으면 뗀다(경고를 거친다).
 *
 * **취소하면 그룹을 직접 되돌린다** (`architecture.md` §8.15) - 확인을 거치는 동안
 * `testChoice`는 그대로 `'provided'`라 Vue가 다시 렌더링해도 라디오의 `checked`를
 * 다시 안 써 준다. `useRadioGroupGuard`로 지금 실제 값에 맞춰 되돌려 둔다 - 취소하면
 * 그대로 남고, 확정되면 `manualTestChoice`가 `'holdout'`으로 바뀌어 다음 렌더링이
 * 알아서 맞춰 준다.
 */
function chooseHoldout(): void {
  // **읽어 둔 파일 초안은 버리지 않는다** — ②로 돌아오면 그대로 있다(결정문 55, R38-D55 C-9).
  if (settings.value?.split.method === 'provided') {
    testChoiceRadios.resync('provided')
    requestRemoveTest()
  } else {
    manualTestChoice.value = 'holdout'
  }
}

/** "②"를 고른다. **아직 아무 일도 하지 않는다** - 올리는 자리를 펼칠 뿐이다. */
function chooseProvided(): void {
  manualTestChoice.value = 'provided'
}

async function readTestFile(file: File): Promise<void> {
  const job = startTestWork()
  // **읽기가 겹치면 나중에 놓은 파일이 선다** (`latestOnly`) — 데이터 화면의 `readFile`과 같다.
  const current = nextTestRead()
  try {
    const bytes = await readFileBytes(file)
    const document = await openTable(bytes, file.name, { locale: uiLocale.value })
    if (!current()) return
    openedTest.value = { document, fileName: file.name }
    testSheetName.value = document.sheetNames[0]
    testHasHeader.value = true
  } catch (error) {
    if (current()) toasts.pushError(error)
  } finally {
    job.done()
  }
}

function onTestPick(event: Event): void {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  // 같은 파일을 다시 고를 수 있어야 한다. 값을 비우지 않으면 change가 다시 안 뜬다.
  input.value = ''
  if (file) void readTestFile(file)
}

function onTestDrop(event: DragEvent): void {
  testDragging.value = false
  const file = event.dataTransfer?.files[0]
  if (file) void readTestFile(file)
}

/** 붙이기 요청. 지울 실험이 있으면 먼저 물어본다 (mlpx-spec.md §1.1 "따라오는 것 넷"). */
/**
 * 확인이 필요하면 물어보고 끝난다. 아닐 때는 **기다린다** - `AppButton`의 `action`이
 * 그동안 버튼을 꺼 둘 수 있어야 두 번 눌리지 않는다 (CLAUDE.md §4).
 */
async function requestApplyTest(): Promise<void> {
  // **확인 창보다 거절이 먼저다** (결정문 65 ⑤, 사진 쪽 `refusedTest`와 같은 순서). 전에는 실험이
  // 있으면 "실험이 지워진다"를 묻고 나서야 `applyTestDataset`이 거절했다 — 지울지 물어 놓고 아무것도
  // 안 한다. `tabular-prep-fail.spec.ts`의 *"decision 65 ①"*이 실험이 있을 때도 문다.
  const file = project.file
  const blocked = file === null ? undefined : testDatasetBlockers(file)[0]
  if (blocked !== undefined) {
    toasts.pushError(new ClientError(blocked))
    return
  }
  if (experimentCount.value > 0) {
    testAttaching.value = true
    return
  }
  await applyTest()
}

async function applyTest(): Promise<void> {
  const source = openedTest.value
  const file = project.file
  if (!source || !file || testBusy.value) return

  const job = startTestWork()
  try {
    const imported = importTable(source.document, testSheetName.value)
    // 읽는 동안 파일이 달라졌을 수 있다 — 지금 파일에 얹는다 (architecture.md §8.10.3).
    await project.save(
      (live) =>
        applyTestDataset(live, imported, {
          fileName: source.fileName,
          hasHeader: testHasHeader.value,
          now: new Date().toISOString(),
        }).project,
    )

    // 이 셋은 성공했을 때만이다 — 실패하면 고른 파일이 그대로 남아 있어야 다시 누른다.
    // **내가 든 것만 치운다** (`clearIfHeld`) — 적용하는 동안에도 과녁이 열려 있어, 그 사이에
    // 놓은 새 파일을 통째로 비우면 그 파일이 말없이 사라지고 "적용했다"는 알림만 남는다.
    // 무는 검사: `table-read-race.spec.ts`의 *"적용하는 동안 놓은 테스트 파일"*.
    clearIfHeld(openedTest, source)
    manualTestChoice.value = null
    toasts.push('success', 'preprocess.tabular.testDataApplied')
  } catch (error) {
    toasts.pushError(error)
  } finally {
    job.done()
    /**
     * **창은 성공하든 실패하든 닫는다.** 닫는 줄이 `try` 안에 있으면, 실패했을 때
     * "실험 N개가 사라집니다"라고 적힌 경고창이 열린 채로 남고 그 아래에 실패 토스트가
     * 뜬다 — 학생은 방금 무슨 일이 났는지 못 읽는다 (2026-08-29 전 경로 감사).
     */
    testAttaching.value = false
  }
}

/** 떼기 요청. 지울 실험이 있으면 먼저 물어본다. */
/**
 * 확인이 필요하면 물어보고 끝난다. 아닐 때는 **기다린다** - `AppButton`의 `action`이
 * 그동안 버튼을 꺼 둘 수 있어야 두 번 눌리지 않는다 (CLAUDE.md §4).
 */
async function requestRemoveTest(): Promise<void> {
  if (experimentCount.value > 0) {
    testRemoving.value = true
    return
  }
  await removeTest()
}

async function removeTest(): Promise<void> {
  const file = project.file
  if (!file || testBusy.value) return

  const job = startTestWork()
  try {
    await project.save((live) => removeTestDataset(live, new Date().toISOString()).project)
    manualTestChoice.value = 'holdout'
  } catch (error) {
    toasts.pushError(error)
  } finally {
    job.done()
    // 창을 닫는 이유는 `applyTest`와 같다.
    testRemoving.value = false
  }
}
/**
 * 팝오버가 그릴 선택지 목록. **어휘 배열을 그대로 돈다** — 선택지가 하나 늘면 이 목록도
 * 늘고, 그때 설명 문구가 없으면 `locales.spec.ts`가 운다
 * (`architecture.md` §8.13 "목록과 설명은 1:1이고 검사가 문다").
 *
 * **손으로 적은 배열을 두지 않는다.** 그러면 어휘가 늘어도 목록은 그대로라 화면이
 * 조용히 낡는다 — 검사가 무는 것도 로케일뿐이라 아무도 못 본다.
 */
const missingHelp = computed(() =>
  MISSING_STRATEGIES.map((strategy) => ({
    term: t(`missingStrategy.${strategy}`),
    body: t(`missingHelp.${strategy}`),
  })),
)

const scalingHelp = computed(() =>
  SCALING_METHODS.map((method) => ({
    term: t(`scalingMethod.${method}`),
    body: t(`scalingHelp.${method}`),
  })),
)

const encodingHelp = computed(() =>
  CATEGORICAL_ENCODINGS.map((encoding) => ({
    term: t(`categoricalEncoding.${encoding}`),
    body: t(`encodingHelp.${encoding}`),
  })),
)
</script>

<template>
  <!--
    **표가 넓은 쪽을 갖는다** (architecture.md §8.9). 열이 수십 개인 표를 반쪽 칸에
    가두면 그 안에서만 옆으로 스크롤하게 된다. 다만 2 대 1은 표에 과했다 - 오른쪽
    설정들이 라디오 줄이라 좁으면 글자마다 접힌다. **6 대 4**로 다섯 칸을 나눈다.

    **`lg`에서 갈린다.** `md`(768px)에서 나누면 표가 460px 남짓을 갖는데, 거기에 체크·
    라디오·이름·자료형·결측·값 종류·전처리까지 일곱 칸이 들어가 이름이 글자마다 접힌다.
    나뉜 두 열이 둘 다 좁은 것보다, 한 열로 쌓아 각자 온 폭을 갖는 편이 낫다.
  -->
  <!--
    **세 줄이다** (architecture.md §8.9). 1행이 타깃·특성 표, 2행이 설정 셋, 3행이 요약이고,
    **2행의 왼쪽에서 오른쪽이 곧 실행 순서다** (`ml/plan.ts`: sampleRows → splitRows →
    fitPreprocessor).

    원래는 `표(3) | 설정 셋(2)`이었는데 **열이 적은 데이터에서 표 아래가 통째로 비었다** —
    교실 데이터는 열이 네댓인 경우가 흔하다.

    **데이터 전처리 카드는 `lg`에서 두 칸을 다 쓴다** (#52 목업). 그 안의 세 묶음(결측치·스케일링·인코딩)이
    세로 선으로 갈려 나란히 서는데 328px 카드에는 안 들어간다. 위 둘은 `lg`에서 반씩이다.

    **`lg`에서 갈린다.** 1024px에서 세 열이 각 328px인데, 그보다 좁은 데서 셋으로 쪼개면
    라디오의 설명 줄이 글자마다 접힌다. 한 열로 쌓여도 위에서 아래가 곧 실행 순서다.
  -->
  <div v-if="settings && data && plan" class="flex flex-col gap-5">
    <AppPanel v-if="asking" class="min-w-0">
      <ColumnCards
        :key="asking"
        :plan="plan"
        :asking="asking"
        :target-rule="targetRule"
        :target-lock="targetLock"
        @pick-target="pickTarget"
        @toggle-feature="toggleFeature"
        @set-all-features="setAllFeatures"
      />
    </AppPanel>

    <AppPanel v-if="props.step === undefined" flow class="min-w-0">
      <h2 class="text-xl leading-tight font-bold">
        {{ t('preprocess.tabular.columnsTitle') }}
      </h2>
      <p class="mt-1 text-ink-soft">{{ t('preprocess.tabular.columnsLead') }}</p>

      <div class="mt-3">
        <ColumnPicker
          :plan="plan"
          :target-rule="targetRule"
          :target-lock="targetLock"
          :fitted="fittedColumns"
          :scaling="data.preprocessing.scaling"
          :overridden="overriddenColumns"
          @pick-target="pickTarget"
          @toggle-feature="toggleFeature"
          @set-all-features="setAllFeatures"
          @edit-encoding="encodingColumn = $event"
        />
      </div>

      <!--
        **아직 안 고른 것과 골랐는데 못 쓰는 것은 다르다.** 처음 들어온 학생에게
        빨간 글씨를 보여주면 자기가 뭘 잘못한 줄 안다.
      -->
      <p class="mt-3" :class="featureSummary.tone">{{ featureSummary.text }}</p>
      <!-- 빠진 행이 0이면 아무 말도 안 한다 (trainRowUsage가 그때 null이다).
         학생이 반드시 알고 있어야 하는 서술은 다른 컬러를 사용하여 주의를 끌어야 한다. -->
      <p v-if="trainRowUsage" class="mt-1 text-caution">
        {{ t('preprocess.tabular.rowsUsable', trainRowUsage) }}
      </p>
    </AppPanel>
    <!-- 원래 화면의 열 표와 마법사의 데이터 전처리 스텝이 같은 창을 연다. -->
    <ColumnEncodingDialog
      :open="encodingColumn !== null"
      :column="encodingColumn ?? ''"
      :values="encodingValues"
      :preprocessing="data.preprocessing"
      @close="encodingColumn = null"
      @apply="applyEncoding"
    />

    <div
      v-if="asking === undefined"
      class="grid gap-5"
      :class="props.step === undefined ? 'lg:grid-cols-2' : ''"
    >
      <!-- 나눈 결과다. 다른 스텝의 숫자 칸처럼 위에 서고, 못 나눈 동안에도 자리를 지킨다. -->
      <StepFacts v-if="props.step === ROWS_STEP && splitsHere">
        <StepFact :label="t('preprocess.tabular.summaryTrain')">
          {{
            splitRows
              ? t('preprocess.tabular.summaryRowUnit', splitRows.split.trainIndices.length)
              : t('meta.none')
          }}
        </StepFact>
        <StepFact
          :label="
            splitRows?.testFromProvided
              ? t('preprocess.tabular.summaryTestFile')
              : t('preprocess.tabular.summaryTest')
          "
        >
          {{
            splitRows
              ? t('preprocess.tabular.summaryRowUnit', splitRows.split.testIndices.length)
              : t('meta.none')
          }}
        </StepFact>
      </StepFacts>
      <AppPanel v-if="inStep(ROWS_STEP)" flow>
        <component
          :is="wizardTitle === undefined ? 'h2' : 'h3'"
          class="text-xl leading-tight font-bold"
        >
          {{ t('preprocess.tabular.sampleTitle') }}
        </component>
        <p class="mt-1 text-ink-soft">{{ t('preprocess.tabular.sampleLead') }}</p>

        <!-- 양자택일이다. 세 번째 상태가 없어야 "일부만 뽑는데 몇 행인지 모르는" 칸이
             생기지 않는다 (아래 나누기 카드와 같은 규칙).
             마법사에서는 둘이 나란히 서고 고른 것의 설정이 그 아래 온 폭을 쓴다 — 좁아도 선택지 사이에 끼지
             않아 다른 것을 눌러도 누른 칸이 안 움직인다. -->
        <div
          class="mt-3 flex flex-col gap-4"
          :class="wizardTitle === undefined ? '' : 'lg:grid lg:grid-cols-2 lg:gap-x-4'"
        >
          <div :class="wizardTitle === undefined ? 'flex flex-col gap-4' : 'contents'">
            <label class="flex cursor-pointer items-start gap-2">
              <input
                type="radio"
                name="sampling"
                class="mt-1 size-4 shrink-0 accent-brand"
                :checked="nSamples === undefined"
                @change="setSampling(undefined)"
              />
              <span class="flex flex-col">
                <span class="font-bold">{{ t('preprocess.tabular.sampleAll') }}</span>
                <span class="text-ink-faint">{{ t('preprocess.tabular.sampleAllNote') }}</span>
              </span>
            </label>

            <div :class="wizardTitle === undefined ? '' : 'contents'">
              <label class="flex cursor-pointer items-start gap-2">
                <AppInput
                  type="radio"
                  name="sampling"
                  class="mt-1 size-4 shrink-0 accent-brand"
                  :checked="nSamples !== undefined"
                  :lock="samplingLock"
                  @change="startSampling($event.target as HTMLInputElement)"
                />
                <span class="flex flex-col">
                  <span class="font-bold">{{ t('preprocess.tabular.samplePart') }}</span>
                  <span class="text-ink-faint">{{ t('preprocess.tabular.samplePartNote') }}</span>
                </span>
              </label>

              <!-- **이유 없이 회색이면 고장으로 본다** (architecture.md §8.2). -->
              <p
                v-if="isLocked(samplingLock)"
                class="mt-1 text-caution"
                :class="wizardTitle === undefined ? 'ml-6' : 'order-1 lg:col-span-2'"
              >
                {{ sampleNeeds }}
              </p>

              <div
                v-if="sampleSummary"
                class="mt-3"
                :class="wizardTitle === undefined ? 'ml-6' : 'order-1 lg:col-span-2'"
              >
                <label class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span class="font-bold text-ink-soft">{{
                    t('preprocess.tabular.sampleRows')
                  }}</span>
                  <input
                    type="number"
                    class="w-28 rounded border border-line bg-surface px-2 py-1 text-right tabular-nums"
                    :min="MIN_SPLIT_ROWS"
                    :max="usableRowCount"
                    :value="sampleSummary.used"
                    @change="setSampleRows($event.target as HTMLInputElement)"
                  />
                </label>
                <!-- **조용히 일부만 쓰지 않는다** - 안 쓰는 행이 몇 행인지 말한다
                   (architecture.md §8.9, §8.13.2의 산점도 상한과 같은 규칙). -->
                <p class="mt-1.5 text-caution">
                  {{ t('preprocess.tabular.sampleSummary', sampleSummary) }}
                </p>

                <!--
                **따로 받은 테스트 데이터면 층화는 뽑기의 손잡이다** (`open-decisions.md` 55,
                R38-D55 B-6). 나누지 않으므로 옆 카드의 ①이 접혀 그 체크박스가 안 보이는데,
                뽑기에는 여전히 걸린다 — 안 그리면 켜져 있는지도 왜 잠겼는지도 학생이 모른다.
                ①이면 옆 카드에 서므로 여기서는 안 그린다(한 값에 칸이 둘이면 안 된다).
              -->
                <div v-if="stratifyOnSampleCard" class="mt-3">
                  <label class="flex cursor-pointer items-center gap-2">
                    <AppInput
                      type="checkbox"
                      class="size-4 shrink-0 accent-brand"
                      :checked="settings.split.stratify"
                      :lock="stratifyLock"
                      @change="onStratify"
                    />
                    <span class="font-bold">{{ t('preprocess.stratify') }}</span>
                  </label>
                  <p v-if="stratifyReason" class="mt-1 ml-6 text-caution">{{ stratifyReason }}</p>
                </div>
              </div>
            </div>
          </div>

          <!--
            **난수 씨앗이 여기 선다** (architecture.md §9.1.1 "씨앗이 서는 자리는 판이
            정한다"). 실행 순서가 `sampleRows → splitRows`라 **씨앗이 처음 쓰이는 곳이
            이 카드다.** 나누기 카드에 있었던 것은 이 카드가 나중에 생겼기 때문이지
            순서가 그래서가 아니었다.
          -->
          <slot />
        </div>
      </AppPanel>

      <!--
      **테스트 데이터를 어디서 받나는 종류별이다** (architecture.md 9.1.1). 표는 파일
      하나이고 이미지는 폴더나 zip이 된다. 얼마나 나눌 것인가만 공통이라 슬롯으로 온다.
    -->
      <AppPanel v-if="inStep(ROWS_STEP)" flow second>
        <component
          :is="wizardTitle === undefined ? 'h2' : 'h3'"
          class="text-xl leading-tight font-bold"
        >
          {{ t('preprocess.testDataTitle') }}
        </component>
        <!--
          **머리말이 상태를 따라간다.** 군집화는 나누지 않으므로(architecture.md §3.6)
          "점수는 이 데이터로 매깁니다"가 그 자리에서 거짓이 된다. 이미지 판이 같은 것을
          같은 키로 한다.
        -->
        <p class="mt-1 text-ink-soft">
          {{ t(splitsHere ? 'preprocess.testDataLead' : 'preprocess.testDataClustering') }}
        </p>

        <!-- 양자택일이다 - 세 번째 상태가 없어야 훈련 데이터로 채점하는 길이 막힌다
             (open-decisions.md "`분할 안 함`을 없앱니다 — 그 자리가 양자택일이 된다").

             **군집화면 갈래 자체가 없다** — 나누지 않으므로 비율도 층화도 별도 파일도
             아무 일을 안 한다. 요약 카드가 같은 사실을 한 번 더 말하지만, 그건 두 칸
             아래라 여기서 켜진 손잡이가 먼저 거짓말을 하고 있었다. -->
        <div
          v-if="splitsHere"
          class="mt-3 flex flex-col gap-4"
          :class="wizardTitle === undefined ? '' : 'lg:grid lg:grid-cols-2 lg:gap-x-4'"
        >
          <div :class="wizardTitle === undefined ? '' : 'contents'">
            <label class="flex cursor-pointer items-start gap-2">
              <input
                :ref="testChoiceRadios.register('holdout')"
                type="radio"
                name="test-data-choice"
                class="mt-1 size-4 shrink-0 accent-brand"
                :checked="testChoice === 'holdout'"
                @change="chooseHoldout"
              />
              <span class="flex flex-col">
                <span class="font-bold">{{ t('preprocess.testDataHoldout') }}</span>
                <span class="text-ink-faint">{{
                  t('preprocess.tabular.testDataHoldoutNote')
                }}</span>
              </span>
            </label>

            <div
              v-if="testChoice === 'holdout'"
              class="mt-3 flex flex-col gap-4"
              :class="wizardTitle === undefined ? 'ml-6' : 'order-1 lg:col-span-2'"
            >
              <!--
              **비율은 공통이라 슬롯으로 온다** (architecture.md 9.1.2). 층화만 여기 있는
              이유는 잠기는지와 왜 잠기는지가 이 종류의 라벨 분포에 달려 있어서다 -
              슬롯은 그것을 알 방법이 없다. 씨앗은 뽑기 카드로 갔다(§9.1.1).
            -->
              <slot name="split-ratio" />

              <div>
                <label class="flex cursor-pointer items-center gap-2">
                  <AppInput
                    type="checkbox"
                    class="size-4 shrink-0 accent-brand"
                    :checked="settings.split.stratify"
                    :lock="stratifyLock"
                    @change="onStratify"
                  />
                  <span class="font-bold">{{ t('preprocess.stratify') }}</span>
                </label>
                <!-- 이유 없이 회색이면 고장으로 보인다. 켜진 채 잠겨도 학습은 무시한다 (결정문 55). -->
                <p v-if="stratifyReason" class="mt-1 ml-6 text-caution">{{ stratifyReason }}</p>
              </div>
            </div>
          </div>

          <div :class="wizardTitle === undefined ? '' : 'contents'">
            <label class="flex cursor-pointer items-start gap-2">
              <input
                :ref="testChoiceRadios.register('provided')"
                type="radio"
                name="test-data-choice"
                class="mt-1 size-4 shrink-0 accent-brand"
                :checked="testChoice === 'provided'"
                @change="chooseProvided"
              />
              <span class="flex flex-col">
                <span class="font-bold">{{ t('preprocess.tabular.testDataProvided') }}</span>
                <span class="text-ink-faint">{{
                  t('preprocess.tabular.testDataProvidedNote')
                }}</span>
              </span>
            </label>
            <p
              v-if="!targetChosen"
              class="mt-1 text-caution"
              :class="wizardTitle === undefined ? 'ml-6' : 'order-1 lg:col-span-2'"
            >
              {{ testDataNeeds }}
            </p>

            <div
              v-if="testChoice === 'provided'"
              class="mt-3 flex flex-col gap-3"
              :class="wizardTitle === undefined ? 'ml-6' : 'order-1 lg:col-span-2'"
              @dragover.prevent="testDragging = true"
              @dragleave="testDragging = false"
              @drop.prevent="onTestDrop"
            >
              <!-- 이미 붙어 있고, 새로 고르는 중이 아니다. -->
              <div
                v-if="data.testDataset && !openedTest"
                class="flex flex-wrap items-center gap-x-4 gap-y-2"
              >
                <span
                  class="max-w-56 truncate font-bold text-ink"
                  :title="data.testDataset.originalFileName"
                >
                  {{ data.testDataset.originalFileName }}
                </span>
                <span class="flex items-center gap-1.5 text-ink-soft">
                  <span>{{ t('meta.tabular.rows') }}</span>
                  <span class="font-bold tabular-nums text-ink">
                    {{ format.count(testDataset?.rows.length ?? 0) }}
                  </span>
                </span>
                <AppButton variant="secondary" :lock="testLock" @click="testFileInput?.click()">
                  {{ t('data.tabular.change') }}
                </AppButton>
                <AppButton variant="secondary" :lock="testLock" :action="requestRemoveTest">
                  {{ t('preprocess.tabular.testDataRemove') }}
                </AppButton>
              </div>

              <!-- 아직 안 붙었거나, 다른 파일로 바꾸는 중이다. -->
              <template v-if="!data.testDataset || openedTest">
                <div
                  v-if="!openedTest"
                  class="rounded-panel border-2 border-dashed p-4 text-center transition-colors"
                  :class="testDragging ? 'border-brand bg-brand-soft' : 'border-line-strong'"
                >
                  <AppButton variant="secondary" :lock="testLock" @click="testFileInput?.click()">
                    {{ testBusy ? t('data.tabular.reading') : t('data.tabular.choose') }}
                  </AppButton>
                  <p class="mt-1.5 text-ink-faint">{{ t('data.tabular.dropHint') }}</p>
                </div>

                <div v-else class="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <span class="max-w-56 truncate font-bold" :title="openedTest.fileName">{{
                    openedTest.fileName
                  }}</span>

                  <label
                    v-if="openedTest.document.sheetNames.length > 1"
                    class="flex items-center gap-2"
                  >
                    <span class="font-bold text-ink-soft">{{ t('data.tabular.sheet') }}</span>
                    <select
                      v-model="testSheetName"
                      class="rounded-field border border-line-strong bg-surface px-2 py-1"
                    >
                      <option
                        v-for="name in openedTest.document.sheetNames"
                        :key="name"
                        :value="name"
                      >
                        {{ name }}
                      </option>
                    </select>
                  </label>

                  <label class="flex cursor-pointer items-center gap-2">
                    <input
                      v-model="testHasHeader"
                      type="checkbox"
                      class="size-4 shrink-0 accent-brand"
                    />
                    <span class="font-bold">{{ t('data.tabular.hasHeader') }}</span>
                  </label>

                  <div class="ml-auto flex gap-2">
                    <AppButton variant="secondary" @click="openedTest = null">
                      {{ t('common.cancel') }}
                    </AppButton>
                    <AppButton :lock="testLock" :action="requestApplyTest">
                      {{ t('data.tabular.use') }}
                    </AppButton>
                  </div>
                </div>
              </template>

              <!-- 빠진 행이 0이면 아무 말도 안 한다 (testRowUsage가 그때 null이다). -->
              <p v-if="testRowUsage" class="text-ink-faint">
                {{ t('preprocess.tabular.rowsUsable', testRowUsage) }}
              </p>
            </div>
          </div>

          <input
            ref="testFileInput"
            type="file"
            :accept="TABULAR_ACCEPT"
            class="hidden"
            @change="onTestPick"
          />
        </div>
      </AppPanel>
      <AppPanel
        v-if="inStep('preprocess.tabular.cleaningTitle')"
        flow
        :class="props.step === undefined ? 'lg:col-span-2' : ''"
      >
        <!-- 마법사에서도 선다 — 아래 미리보기에 제목이 있어, 없으면 이 묶음만 이름이 없다. -->
        <component
          :is="wizardTitle === undefined ? 'h2' : 'h3'"
          class="text-xl leading-tight font-bold"
        >
          {{ t('preprocess.tabular.cleaningTitle') }}
        </component>
        <!-- 데이터 누수를 말하는 자리다 — 계획이 섰을 때만, 카드 제목 바로 아래에 선다(요약 카드에서 옮겨 왔다). -->
        <!-- 고를 것을 다 고른 뒤에는 자리를 지킨다 — 처리 방법에 따라 계획이 안 서기도 하는데, 줄이 빠지면 누르던 칸이 올라간다. -->
        <p
          v-if="props.step !== undefined || keepsFitNote"
          class="mt-1 text-ink-faint"
          :class="runPlan?.ok === true ? '' : 'invisible'"
        >
          {{ t('preprocess.tabular.summaryFitNote') }}
        </p>

        <!-- 결측치·스케일링·범주형 인코딩 묶음 사이는 옅은 구분선으로 가른다. -->
        <div class="mt-3 prep-groups">
          <div>
            <h3 class="font-bold text-ink-soft">
              <TermPopover
                :title="t('preprocess.tabular.missing')"
                :body="t('preprocess.tabular.missingSummary')"
                :items="missingHelp"
                side="bottom"
              />
            </h3>
            <!-- 설명은 제목 바로 아래 — 선택지를 고르기 전에 읽힌다 (redesign-candidates/APPROVED.md 2026-12-17). -->
            <p class="mt-1 text-ink-faint">{{ t('preprocess.tabular.missingNote') }}</p>
            <div
              class="mt-1.5"
              :class="wizardTitle === undefined ? 'flex flex-wrap gap-x-5 gap-y-2' : 'pick-tiles'"
            >
              <label
                v-for="strategy in MISSING_STRATEGIES"
                :key="strategy"
                class="flex cursor-pointer items-center gap-2"
              >
                <input
                  type="radio"
                  name="missing"
                  class="size-4 shrink-0 accent-brand"
                  :checked="data.preprocessing.missing === strategy"
                  @change="setCleaning({ missing: strategy })"
                />
                {{ t(`missingStrategy.${strategy}`) }}
              </label>
            </div>
            <!-- 마법사에서는 고른 방법이 무엇을 하는지 바로 아래에 편다. 원래 화면은 물음표가 연다. -->
            <SteadyText
              v-if="props.step !== undefined"
              class="mt-3 text-ink-soft"
              :texts="
                Object.fromEntries(MISSING_STRATEGIES.map((one) => [one, t(`missingHelp.${one}`)]))
              "
              :selected="data.preprocessing.missing"
            />
          </div>

          <div>
            <h3 class="font-bold text-ink-soft">
              <TermPopover
                :title="t('preprocess.tabular.scaling')"
                :body="t('preprocess.tabular.scalingSummary')"
                :items="scalingHelp"
                side="bottom"
              />
            </h3>
            <div
              class="mt-1.5"
              :class="wizardTitle === undefined ? 'flex flex-wrap gap-x-5 gap-y-2' : 'pick-tiles'"
            >
              <label
                v-for="method in SCALING_METHODS"
                :key="method"
                class="flex cursor-pointer items-center gap-2"
              >
                <input
                  type="radio"
                  name="scaling"
                  class="size-4 shrink-0 accent-brand"
                  :checked="data.preprocessing.scaling === method"
                  @change="setCleaning({ scaling: method })"
                />
                {{ t(`scalingMethod.${method}`) }}
              </label>
            </div>
            <SteadyText
              v-if="props.step !== undefined"
              class="mt-3 text-ink-soft"
              :texts="
                Object.fromEntries(SCALING_METHODS.map((one) => [one, t(`scalingHelp.${one}`)]))
              "
              :selected="data.preprocessing.scaling"
            />
          </div>

          <div>
            <h3 class="font-bold text-ink-soft">
              <TermPopover
                :title="t('preprocess.tabular.encoding')"
                :body="t('preprocess.tabular.encodingSummary')"
                :items="encodingHelp"
                side="bottom"
              />
            </h3>
            <div
              class="mt-1.5"
              :class="wizardTitle === undefined ? 'flex flex-wrap gap-x-5 gap-y-2' : 'pick-tiles'"
            >
              <label
                v-for="encoding in CATEGORICAL_ENCODINGS"
                :key="encoding"
                class="flex cursor-pointer items-center gap-2"
              >
                <input
                  type="radio"
                  name="encoding"
                  class="size-4 shrink-0 accent-brand"
                  :checked="data.preprocessing.categoricalEncoding === encoding"
                  @change="setCleaning({ categoricalEncoding: encoding })"
                />
                {{ t(`categoricalEncoding.${encoding}`) }}
              </label>
            </div>
            <SteadyText
              v-if="props.step !== undefined"
              class="mt-3 text-ink-soft"
              :texts="
                Object.fromEntries(
                  CATEGORICAL_ENCODINGS.map((one) => [one, t(`encodingHelp.${one}`)]),
                )
              "
              :selected="data.preprocessing.categoricalEncoding"
            />
            <!-- 열마다 바꾸는 것은 접어 둔다 — 모두가 할 일은 아니지만, 켜고 끄는 것으로 할 수 있는 설정이 갈리면 안 된다. -->
            <details v-if="props.step !== undefined && encodable.length > 0" class="mt-3">
              <summary class="cursor-pointer font-bold">
                {{ t('preprocess.tabular.columnOverrides') }}
                <span v-if="overrideCount > 0" class="ml-2 font-normal text-caution">
                  {{ t('preprocess.tabular.columnOverridesCount', overrideCount) }}
                </span>
              </summary>
              <ul class="mt-2 flex flex-col gap-2">
                <li v-for="one in encodable" :key="one.name" class="flex items-center gap-3">
                  <span class="flex min-w-0 grow flex-col">
                    <span class="font-bold wrap-anywhere">{{ one.name }}</span>
                    <span class="text-ink-soft">{{
                      one.encoding === 'none'
                        ? t('encodingBasis.none')
                        : t(`categoricalEncoding.${one.encoding}`)
                    }}</span>
                  </span>
                  <AppButton
                    class="shrink-0"
                    variant="secondary"
                    @click="encodingColumn = one.name"
                  >
                    {{ t('preprocess.tabular.changeEncoding') }}
                  </AppButton>
                </li>
              </ul>
            </details>
          </div>
        </div>
      </AppPanel>
      <!--
        **뽑기는 나누기 앞에 선다** (architecture.md §8.9). 실행 순서가 그렇고,
        화면을 위에서 아래로 읽으면 그 순서가 그대로 보여야 한다.

        **표에만 있는 개념이라 이 판이 갖는다.** 아래 나누기는 모든 종류에 공통이라
        슬롯으로 온다 - 둘이 붙어 있지만 소유자가 다르다 (open-decisions.md #22).
      -->
    </div>

    <!--
      **전처리 요약은 두 열 아래에 통째로 깔린다** (open-decisions.md "전처리 요약 카드").
      어느 한쪽에 붙이면 카드의 자리가 데이터에 따라 움직인다 — 열이 40개면 왼쪽이 길고
      8개면 오른쪽이 길다. 카드 안에서 다시 두 열로 갈라 넓은 화면을 쓴다.
    -->
    <TabularPrepSummary v-if="props.step === undefined" :plan="runPlan" />

    <!--
      **미리보기는 요약 아래에 온다** (open-decisions.md "전처리 미리보기"). 요약이
      숫자로 말한 것을 표로 확인하는 순서다 — 반대로 두면 학생이 표를 먼저 읽고 나서
      "그래서 몇 행이 남았지"를 다시 찾는다.
    -->
    <TabularPrepPreview
      v-if="inStep('preprocess.tabular.cleaningTitle')"
      :preview="preview"
      :empty-key="previewEmptyKey"
    />
  </div>

  <!--
    **붙이거나 떼면 지금까지의 실험이 지워진다** - 테스트 데이터가 바뀌면 그 위의 점수가
    전부 다른 것을 잰 값이 된다 (open-decisions.md "훈련용과 테스트용 파일이 따로일
    수 있다"). data.replaceTitle과 같은 사유·같은 경고다.
  -->
  <AppDialog
    :open="testAttaching"
    :title="t('preprocess.tabular.testDataAttachTitle')"
    :description="t('preprocess.testDataAttachDescription', experimentCount)"
    @close="testAttaching = false"
  >
    <template #actions>
      <AppButton variant="secondary" @click="testAttaching = false">
        {{ t('common.cancel') }}
      </AppButton>
      <AppButton variant="danger" :lock="testLock" :action="applyTest">
        {{ t('preprocess.tabular.testDataAttachConfirm') }}
      </AppButton>
    </template>
  </AppDialog>

  <AppDialog
    :open="testRemoving"
    :title="t('preprocess.tabular.testDataRemoveTitle')"
    :description="t('preprocess.testDataRemoveDescription', experimentCount)"
    @close="testRemoving = false"
  >
    <template #actions>
      <AppButton variant="secondary" @click="testRemoving = false">
        {{ t('common.cancel') }}
      </AppButton>
      <AppButton variant="danger" :lock="testLock" :action="removeTest">
        {{ t('preprocess.tabular.testDataRemoveConfirm') }}
      </AppButton>
    </template>
  </AppDialog>
</template>
