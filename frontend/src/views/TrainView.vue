<script setup lang="ts">
/**
 * train 단계 — **모델 얘기만 한다.**
 *
 * 세 축(기계학습 유형 → 모델 → 실행 방법)이 **한 카드 안에** 있다. 서로를 좁히는 것들을
 * 카드로 갈라 놓으면 이어져 있다는 것이 안 보인다 (architecture.md §8.12).
 * **기본값이 없으므로 아무것도 안 골라진 채로 시작한다** — 학생이 고른 분류와 아무도 안
 * 고른 분류는 다르다 (open-decisions.md "기계학습 유형은 모델을 고르는 자리에서 고른다").
 *
 * 타깃과 특성은 여기 없다. 그건 데이터의 성질이라 전처리에서 이미 정해졌다.
 *
 * **[학습하기]가 끝나도 결과 화면으로 옮기지 않는다.** 설정을 바꿔가며 반복 학습하는 것이
 * 이 도구의 핵심 활동이라(CLAUDE.md §1.1) 매번 화면이 튀면 돌아오는 클릭이 계속 붙는다.
 * 끝났다는 것과 [결과 보기]가 버튼 자리에 남는다.
 */

import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { onBeforeRouteLeave, useRouter, type RouteLocationNormalized } from 'vue-router'

import AppButton from '@/components/AppButton.vue'
import AppDialog from '@/components/AppDialog.vue'
import AppEmpty from '@/components/AppEmpty.vue'
import AppLockZone from '@/components/AppLockZone.vue'
import AppPanel from '@/components/AppPanel.vue'
import AppPopover from '@/components/AppPopover.vue'
import StepActionBar from '@/components/StepActionBar.vue'
import StepFacts from '@/components/StepFacts.vue'
import StepHeader from '@/components/StepHeader.vue'
import { useFormat } from '@/composables/useFormat'
import { useTraining } from '@/composables/useTraining'
import { useWork, type Job } from '@/composables/useWork'
import { isClientError, toMessage } from '@/errors'
import { algorithmOptions, supportedTaskTypes } from '@/ml/algorithms'
import { calibrateDevice } from '@/ml/worker/client'
import {
  factorFrom,
  factorFromRun,
  modelFactorKey,
  readFactor,
  readModelFactors,
  writeFactor,
  writeModelFactors,
} from '@/ml/calibration'
import {
  baselineMs,
  browserEstimateMs,
  describe as describeEstimate,
  type Estimate,
} from '@/ml/estimate'
import { plannedColumnsOf } from '@/ml/plan-cache'
import { trainingEstimateInput, trainingEstimateShape } from '@/ml/training-source'
import {
  isBrowserRuntimeId,
  reasonParams,
  type EngineState,
  type RuntimeContext,
} from '@/ml/backend'
import { anyLock, lockFor, lockReasons, refusalFor, useGate } from '@/locks'
import {
  byChosenRow,
  modelAxes,
  requiredTargetKind,
  trainableSelections,
  type ChosenModel,
  type TrainBlock,
} from '@/ml/selection'
import { algorithmSelectionFor, runtimeContextFor, trainingSourceOf } from '@/ml/training-source'
import { failedRuns } from '@/ml/results'
import { addEmbeddings } from '@/project/embeddings'
import { spawnTrainingWorker } from '@/ml/worker/spawn'
import { applyExperiment } from '@/project/attach'
import { requireRoomForTraining } from '@/project/format'
import { dataKindFor, DEFAULT_DATA_TYPE } from '@/data/kinds'
import type { ProjectDocument, TaskType } from '@/project/schema'
import {
  withHyperparameter,
  withRuntime,
  withSelectedAlgorithms,
  withTaskType,
} from '@/project/settings'
import { factLabelKey } from '@/router/steps'
import { useStepWizard } from '@/step-wizard'
import { useProjectStore } from '@/stores/project'
import { useToastStore } from '@/stores/toasts'
import ChosenModels from './train/ChosenModels.vue'
import ModelAxes from './train/ModelAxes.vue'

const { t } = useI18n()
const format = useFormat()
const router = useRouter()
const project = useProjectStore()
const toasts = useToastStore()
/**
 * **학습이 끝날 때마다 그 알고리즘의 배수를 다듬는다** (`open-decisions.md`의 "그다음
 * 학습이 배수를 다듬는다"). 교정 일감이 낸 기기 배수는 **첫 학습 전까지의 어림**이고,
 * 진짜 값은 학생의 데이터로 실제로 돌아 본 이 시간이다.
 *
 * **알고리즘마다, 그리고 실행 방법마다 따로 둔다.** 하나로 두면 기준표가 크게 틀린
 * 알고리즘(K-평균이 그랬다)의 오차가 다른 알고리즘의 예상으로 옮는다. **실행 방법을 안
 * 가르면 같은 일이 엔진 사이에서 난다** — 두 엔진은 기준표가 아예 다르고, 실제로 ml.js에서
 * 잰 배수가 sklearn 줄에 실려 *"약 2분"*을 *"약 40초"*라고 말했다 (2026-09-19 R32 B-1).
 */
const training = useTraining(spawnTrainingWorker, {
  onModelTimed: ({ algorithm, runtime, elapsedMs }) => {
    const shape = estimateShape.value
    /**
     * **브라우저에서 돈 것만 안다.** 서버는 우리가 모르는 기기다.
     *
     * **sklearn도 브라우저다.** 한때 `runtime !== 'mljs'`로 걸러 그쪽은 영영 안 배웠는데,
     * 시동은 이미 시계 밖이라(`useTraining`이 준비가 끝나는 순간 시계를 다시 시작한다)
     * 이 값은 두 엔진 모두에서 **학습에 걸린 시간**이다.
     */
    if (!isBrowserRuntimeId(runtime) || shape === null) return
    // **예상과 같은 입력이다** (`trainingEstimateInput`) — 실행 방법이 없으면 sklearn 실행을
    // 순수 JS 기준표로 나누고(R32 B-1), 클래스 수가 없으면 배운 배수가 클래스 배수를 담는다.
    const expected = baselineMs(
      trainingEstimateInput(shape, { algorithm, runtime }, settings.value?.hyperparameters ?? {}),
    )
    const factor = expected === null ? null : factorFromRun(elapsedMs, expected)
    if (factor === null) return
    modelFactors.value = { ...modelFactors.value, [modelFactorKey(algorithm, runtime)]: factor }
    writeModelFactors(modelFactors.value)
  },
})

const settings = computed(() => project.file?.document.settings ?? null)
/**
 * 표 프로젝트일 때의 종류별 설정. **이미지면 `null`이다.**
 *
 * 이 화면은 종류를 가리지 않고 뜨는데 아래 셋(행 수 세기 · 쓸 수 있는 특성 · 층화 판정)은
 * 열을 보는 표의 계산이다. **이미지의 같은 자리는 사진 수와 범주가 답한다** — 이미지 판이
 * 서는 커밋이 그것을 넣는다 (roadmap.md V4 2단계).
 */
/**
 * 이 프로젝트의 종류를 다루는 판 (`data/kinds.ts`). **머리의 문맥과 학습 입력이
 * 여기서 나온다** — 이 화면은 종류를 모른다.
 */
const kind = computed(() => dataKindFor(project.file?.document.manifest.dataType ?? ''))

/**
 * 준비 진행 문구. **이 화면은 무엇을 준비하는지 모른다** — 문구 키는 종류가 갖는다
 * (`data/kinds.ts`의 `preparingKey`, architecture.md §8.10). 전에는 여기에
 * 사진 준비 문구가 박혀 있었고, 음성이 들어오는 날 `v-if`가 될 자리였다.
 *
 * 세는 것이 아직 없으면(백본을 받는 중) **무엇을 준비하는 중인지**를 말한다. 그 문장도
 * 종류가 갖는다 — `engineState.*`는 상태의 이름일 뿐이라 혼자 서면 "준비되지 않음"이
 * 무엇을 가리키는지 학생이 알 수 없다.
 */
const preparingText = computed(() => {
  const now = preparing.value
  if (!now) return ''
  const key = kind.value?.preparingKey
  if (now.total > 0 && key !== undefined) {
    return t(key, { done: now.completed, total: now.total })
  }
  // **비율을 아는 동안에는 그것도 말한다** (2026-08-29 화면 실측 C-7). 문구 키는
  // 종류가 갖는다 — 이 화면은 무엇을 받는 중인지 모른다.
  const percentKey = kind.value?.engineDownloadingWithPercent
  if (now.fraction !== undefined && percentKey !== undefined) {
    return t(percentKey, { percent: format.percent(now.fraction) })
  }
  return t(kind.value?.engineStateKeys?.[now.state] ?? `engineState.${now.state}`)
})

/**
 * 학습 진행 문구. **인자는 새 객체여야 한다.**
 *
 * vue-i18n은 복수 판정에 쓰는 `count`·`n`을 **넘겨받은 인자 객체에 써 넣는다.** 스토어의
 * 진행 상태를 그대로 넘기면 그 객체가 읽기 전용이라 쓰기가 막히고, dev 서버 콘솔에
 * *"Set operation on key 'count' failed: target is readonly"*가 학습이 도는 내내 쌓인다.
 * 복수형이 있는 언어에서는 그 값이 안 들어가 문장이 어긋난다 — 한국어는 복수형이 없어
 * 여태 안 드러났다 (2026-09-02에 dev 서버로 직접 밟다 봤다. **사람 확인이다**).
 */
const progressText = computed(() => {
  const at = training.progress.value
  const total = at?.total ?? 0
  return t('train.progress', { completed: at?.completed ?? 0, total }, total)
})

/**
 * 열 요약. **종류는 계획이 본 것이다** (`plannedColumnsOf`) — 전처리 판과 같은 덮기다. 타깃
 * 경고가 이 값을 쓰고, 예상 폭(`trainingEstimateShape`)도 같은 함수를 부른다.
 * `train-prep-kind.spec.ts`가 두 화면을 나란히 문다.
 */
const columns = computed(() => plannedColumnsOf(project.file))

/**
 * 실행 방법 판정에 필요한 것들.
 *
 * **서버 상태를 아는 곳이 아직 없다.** 같은 오리진 헬스 엔드포인트를 찌르는 상태 점검
 * 패널이 생기면 거기서 온다(architecture.md §7.3). 그때까지 `unknown`이고, 서버 항목은
 * 이유와 함께 꺼진 채로 보인다 — 지금 그것이 사실이다.
 *
 * **행 수는 전처리에서 빠질 행과 뽑기에서 빠질 행을 뺀 것이다** (`trainableRowCount`).
 * 파일의 행 수를 넘기면 학습이 실제로 받아들일 데이터를 이 화면이 거부한다 — 전처리 화면은
 * "최종 2011행을 학습에 사용합니다"라고 말하는데 여기서는 3276행으로 상한을 재는 식이다.
 * **`nSamples`를 빠뜨리면 같은 거짓말이 다시 생긴다** — 학생이 3,000행만 쓰기로 했는데
 * 카드는 1만 행으로 재서 잠긴 채로 있고, 그러면 그 손잡이가 아무 일도 안 한다.
 */
const context = computed<RuntimeContext>(() => runtimeContextFor(project.file, DEFAULT_DATA_TYPE))

/**
 * 고를 수 있는 유형. **데이터 종류가 좁힌다** - 이미지에 회귀는 성립하지 않는다.
 * 표를 안 올렸으면 종류를 모르므로 좁히지 않는다 (ml/algorithms.ts).
 */
const taskTypes = computed(() => supportedTaskTypes(project.file?.document.manifest.dataType))

/**
 * 지금 고를 수 있는 모델들. **유형을 안 골랐으면 빈 목록이다.**
 *
 * `algorithmOptions`에 유형을 선택 인자로 열지 않는다 - 유형 없이 판정하면 모든 모델이
 * 고를 수 있는 것처럼 보이고, 그건 이 등록부가 하는 말이 아니다. 화면은 그때 목록 대신
 * "먼저 유형을 고르세요"를 보여준다.
 */
const options = computed(() => {
  const taskType = project.taskType
  if (taskType === undefined) return []
  return algorithmOptions(
    algorithmSelectionFor(project.file, taskType, DEFAULT_DATA_TYPE),
    context.value,
  )
})

/**
 * 쌓인 줄들. **실행 방법을 여기서 채운다.**
 *
 * 파일에서는 선택 항목이라(`{algorithm}`만 있는 줄이 정상이다) 옛 파일이나 남의 파일에
 * 그런 줄이 있다. 화면은 쌍으로 다루므로 실험 기본을 끌어와 채운다 - 실제 학습도 같은
 * 규칙으로 정한다(`ml/experiment.ts`).
 */
const chosen = computed<ChosenModel[]>(() => {
  const current = settings.value
  if (!current) return []
  return current.selectedAlgorithms.map((one) => ({
    algorithm: one.algorithm,
    runtime: one.runtime ?? current.runtime,
  }))
})

/**
 * 줄마다의 잠금. **자리가 `chosen`과 같다** (`@/locks`의 `chosenModel` → `ml/selection.ts`의
 * `chosenModelBlocks`). 유형을 바꿔도 줄을 지우지 않고 여기서 잠근다 (`open-decisions.md` 55).
 */
const chosenLocks = computed(() =>
  chosen.value.map((row) => lockFor('chosenModel', { row, taskType: project.taskType })),
)

/** 줄마다 지금 학습에 못 들어가는 이유. **잠금이 든 이유다** — 따로 판정하지 않는다. */
const chosenBlocks = computed(() => chosenLocks.value.map((lock) => lockReasons(lock)))

/**
 * 학습이 보내는 상태를 **줄 자리로** 옮긴다 (`ml/selection.ts`의 `byChosenRow`). 도는
 * 동안에는 목록과 유형이 잠기므로(`working`) 짝이 흔들리지 않는다.
 */
const rowStatuses = computed(() => {
  const sent = training.statuses.value
  return sent.length === 0 ? [] : byChosenRow(chosenBlocks.value, sent)
})
const rowStartedAt = computed(() => byChosenRow(chosenBlocks.value, training.startedAt.value))

/**
 * **이 기기가 개발 PC보다 몇 배 느린가** (open-decisions.md "언제 재는가").
 *
 * 화면이 뜨자마자 워커에서 잰다. **[추가]를 누르기까지 몇 초가 있으므로** 예상이 필요한
 * 순간에는 이미 값이 있고, 워커에서 돌아 메인 스레드는 안 멈춘다.
 *
 * **브라우저당 한 번이다** — `localStorage`에 남는다. 컴퓨터실 PC는 리셋을 전제라
 * 차시마다 다시 재는데, 그게 70ms다.
 */
const deviceFactor = ref<number | null>(readFactor())

/**
 * 알고리즘마다 실제로 돌아 본 배수. **있으면 기기 배수보다 이쪽을 쓴다** — 합성 일감이
 * 아니라 학생의 데이터로 잰 값이고, 기준표의 오차까지 함께 담고 있다.
 */
const modelFactors = ref<Record<string, number>>(readModelFactors())

onMounted(() => {
  if (deviceFactor.value !== null) return
  void calibrateDevice(spawnTrainingWorker).then((elapsed) => {
    const factor = elapsed === null ? null : factorFrom(elapsed)
    if (factor === null) return
    deviceFactor.value = factor
    writeFactor(factor)
  })
})

/**
 * 예상 시간의 입력 가운데 모델마다 같은 몫 — 훈련 행 수·특성 폭·클래스 수
 * (`ml/training-source.ts`의 `trainingEstimateShape`). **한 번 세어 줄마다 나눠 쓴다.**
 * 프로젝트가 없으면 `null`이다. `train-prep-kind.spec.ts`가 전처리 판과 나란히 문다.
 */
const estimateShape = computed(() => (project.file ? trainingEstimateShape(project.file) : null))

/**
 * 줄마다의 예상 시간. **자리가 `chosen`과 같다.**
 *
 * **`알 수 없음`인 자리가 셋이다** — 아직 못 잰 기기, 등록부의 기준표가 빈 조합
 * (`UNMEASURED_BASELINE`; 사진은 임베딩 차원에서 잰 사진 표가 따로 있어 그 표로 낸다),
 * 그리고 브라우저 밖에서 도는 줄(우리가 모르는 기기다). **지어내지 않는다.**
 */
const estimates = computed<Estimate[]>(() => {
  const factor = deviceFactor.value
  const shape = estimateShape.value
  const values = settings.value?.hyperparameters ?? {}
  return chosen.value.map((row) => {
    if (factor === null || shape === null) return { kind: 'unknown' }
    // 그 알고리즘을 **그 실행 방법으로** 한 번이라도 돌려 봤으면 그때 잰 값이 이긴다.
    const measured = modelFactors.value[modelFactorKey(row.algorithm, row.runtime)] ?? factor
    /**
     * **`browserEstimateMs`는 실행 방법을 필수로 받는다** (R31 C-1). 서버 줄을 거르는 일도
     * 그쪽이 한다 — 여기서 종류를 손으로 세면 등록부가 아는 것을 화면이 다시 아는 셈이다
     * (`architecture.md` §9.1).
     */
    return describeEstimate(browserEstimateMs(trainingEstimateInput(shape, row, values), measured))
  })
})

/**
 * 지금 고른 유형에서 타깃이 성립하지 않으면 그 사유.
 *
 * **전처리에서 고른 타깃을 여기서 되돌리지 않는다** (mlpx-spec.md §0.1). 유형이 나중에
 * 정해지므로 학생이 방금 한 선택의 옆이 여기이고, 할 말은 "이 조합으로는 답이 나오지
 * 않는다"뿐이다. 고칠 방법은 둘 다 열려 있다 — 유형을 바꾸거나 타깃을 바꾸거나.
 */
const targetIssue = computed(() => {
  const target = settings.value?.data.target
  const required = requiredTargetKind(project.taskType)
  if (!required || target === undefined) return null

  const summary = columns.value.find((column) => column.name === target)
  if (!summary || summary.kind === required.kind) return null
  return t(`errors.${required.code}`, { target })
})

function apply(next: ProjectDocument): void {
  const file = project.file
  if (file) project.update((live) => ({ ...live, document: next }))
}

function now(): string {
  return new Date().toISOString()
}

/**
 * 기계학습 유형을 바꾼다.
 *
 * **다른 것은 아무것도 안 건드린다** (`open-decisions.md` 55 *"끄지 않고 잠근다"*). 전에는
 * 뜻을 잃은 모델 선택을 지우고 알렸는데, **유형을 되돌려도 안 돌아와** 학생이 다시 담아야
 * 했다. 이제 그 줄은 목록에 남아 이유와 함께 잠기고(`chosenBlocks`), 학습에는
 * `trainingSourceOf`가 거른 것만 간다. 층화도 같은 규칙이다 — 학습이 무시하고 전처리
 * 화면이 잠근다.
 */
function pickTaskType(taskType: TaskType): void {
  const file = project.file
  if (!file || file.document.manifest.taskType === taskType) return
  apply(withTaskType(file.document, taskType, now()))
}

/**
 * 줄을 하나 담는다. **실행 방법을 줄에 박아 둔다.**
 *
 * 학생이 콕 집어 고른 것이므로 학습이 자동으로 옮기지 않는다 - 못 돌면 사유를 준다
 * (open-decisions.md "실행 방법은 (위치 × 엔진)이 아니라 하나의 목록이다"). 화면이 못 담는 조합을 애초에
 * 막으므로 그 경로로 실패할 일은 없다.
 *
 * **마지막에 고른 실행 방법을 실험 기본으로도 적어 둔다.** 스냅샷의 `runtime`이 늘
 * 뜻 있는 값이어야 하고, 다음에 이 화면에 들어왔을 때 드롭다운이 거기서 시작한다.
 */
function addModel(algorithm: string, runtime: string): void {
  const file = project.file
  if (!file) return
  // **[담기]를 잠그는 그 칸으로 거절하고 알린다** (결정문 65 "조용히 끝나던 동작에 알리는 가드").
  // 전에는 가드가 아예 없어 잠금이 빠지면 학습할 수 없는 줄이나 같은 쌍의 둘째 줄이 조용히
  // 담겼다. 문장은 [담기] 옆의 줄과 같은 키다. `option-cascade.spec.ts`의
  // *"decision 65: [Add] past the lock"*이 문다.
  const input = { options: options.value, algorithm, runtime, chosen: chosen.value }
  const refused = refusalFor('addModel', input)[0]
  if (refused !== undefined) {
    // 숫자는 [담기] 옆의 줄(`ModelAxes`의 `blocked`)과 같은 칸에서 온다 — 모델 축의 그 카드다.
    const card = modelAxes(input).algorithms.find((one) => one.id === algorithm)
    if (refused === 'alreadyAdded') toasts.push('caution', 'train.alreadyAdded')
    else toasts.push('caution', `client.${refused}`, reasonParams(refused, card?.maxRows))
    return
  }
  const next = withSelectedAlgorithms(
    file.document,
    [...file.document.settings.selectedAlgorithms, { algorithm, runtime }],
    now(),
  )
  apply(withRuntime(next, runtime, now()))
}

/** 번호로 뺀다 - 같은 모델이 실행 방법만 다르게 여러 줄 있을 수 있다. */
function removeModel(index: number): void {
  const file = project.file
  if (!file) return
  apply(
    withSelectedAlgorithms(
      file.document,
      file.document.settings.selectedAlgorithms.filter((_, at) => at !== index),
      now(),
    ),
  )
}

function setParam(
  algorithm: string,
  runtime: string,
  name: string,
  value: number | undefined,
): void {
  const file = project.file
  if (!file) return
  apply(withHyperparameter(file.document, { algorithm, runtime, name }, value, now()))
}

/** 지난 실험이 하나라도 있으면 결과 화면에 볼 것이 있다. */
const hasResults = computed(() => (project.file?.document.runs.experiments.length ?? 0) > 0)

/**
 * 마지막 학습의 요약. **파일에서 나온다.**
 *
 * 끝났다는 사실을 알림으로만 알리면 **몇 초 뒤에 사라진다.** 그 뒤에 화면을 보는
 * 학생에게는 방금 학습이 돌았는지 아닌지가 남지 않는다. 그래서 [학습하기] 옆에 상시로 둔다.
 *
 * 컴포넌트 상태가 아니라 파일에서 읽는 이유는 **화면을 떠났다 와도 사실이 그대로여야
 * 하기 때문**이다. 결과를 보러 갔다 돌아온 학생에게 "학습한 적 없음"이 보이면 안 된다.
 */
const lastRun = computed(() => {
  const experiments = project.file?.document.runs.experiments ?? []
  const last = experiments[experiments.length - 1]
  if (!last) return null
  return { at: last.startedAt, failed: failedRuns(last).length }
})

/**
 * 실험 자체가 성립하지 않은 실패. **파일에 남지 않으므로 여기서 들고 있는다.**
 *
 * 모델 하나가 죽는 것은 failed run으로 파일에 남지만(mlpx-spec.md §4.1), 분할이나
 * 전처리가 죽으면 실험이 통째로 안 만들어져서 **어디에도 기록이 없다.** 알림은 사라지고
 * 나면 학생에게 남는 것이 아무것도 없다.
 */
const failure = ref<{
  key: string
  params: Record<string, unknown>
  /** 워커가 도중에 죽어 끝난 모델만 남은 "일부 실패"인가. 동작 바의 줄 글자만 가른다. */
  partly?: true
} | null>(null)

/**
 * 동작 바에 서는 실패 줄의 글자. **일부 실패는 따로 부른다** (open-decisions.md "멈추기가 끝난 것을
 * 남긴다" §7의 코드 소유자 후속) — 끝난 모델이 결과에 남았는데 "학습에 실패했습니다"라고만 하면
 * 전부 잃은 것처럼 읽힌다. `train-worker-death.spec.ts`가 문다.
 */
const failureLineKey = computed(() =>
  failure.value?.partly ? 'train.partlyFailedHere' : 'train.failedHere',
)

/** 실패의 기술 원문. 우리 어휘가 아니라 번역하지 않고 따로 붙인다 (copy.md §5). */
const failureDetailText = computed(() => {
  const detail = failure.value?.params['detail']
  return typeof detail === 'string' && detail !== '' ? detail : null
})

/**
 * 학습 전 준비 상태. **표에서는 한 번도 안 뜬다** — 준비할 것이 없어서다.
 *
 * 이미지는 백본을 받고(12.4MB) 사진을 한 장씩 통과시키는 동안 아무 일도 안 일어나는
 * 것처럼 보인다. 그 시간을 진행률 0%로 두면 학생은 멈춘 줄 알고 새로고침을 누른다.
 */
const preparing = ref<{
  state: EngineState
  completed: number
  total: number
  /** 내려받은 비율(0~1). TF.js가 알려 줄 때만 있다. */
  fraction?: number
} | null>(null)

/**
 * [학습하기]를 누른 뒤 끝날 때까지 — **작업 하나로 든다** (`useWork`, 결정문 65 ③).
 *
 * **`preparing`은 워커의 첫 마디에서야 값을 받는다.** 그전까지는 워커 스크립트를 받아
 * 실행하는 시간이고(`embed.worker`가 1.98MB, wasm이 0.31/0.42MB — 리셋되는 교실 PC에서는
 * 초 단위다), 표 경로는 정본을 파싱하는 내내 아예 아무 보고도 없다. 그 창에서 축이 안
 * 잠기고 나가기도 안 막혔다 (2026-09-02 R21 B-1).
 *
 * **누른 순간부터 도는 것으로 친다.** 학생이 누른 것은 "학습을 시작하라"이고, 그 뒤로
 * 화면이 잠기는 것이 기대한 결과다. 전에는 손으로 켜고 끄는 `starting` 깃발이었는데, 축을
 * 잠그는 값은 이제 작업 상태에서만 나온다 — 그 깃발에는 무엇이든 넣을 수 있었다.
 */
const { busy: starting, lock: startingLock, start: startWork, retire } = useWork()
onBeforeUnmount(retire)

/**
 * 도는 준비 일감의 손잡이. **떠날 때 끊는다** — 아무도 안 듣는 12.4MB 내려받기가 뒤에
 * 남으면 안 된다 (이미지 판들이 굽기를 다루는 것과 같은 규칙이다).
 */
let preparingHandle: { cancel: () => void } | null = null

/**
 * 학습 전 준비를 도는 일. **[취소]가 이것을 끊는다** (architecture.md §8.10.4, 코드 소유자 결정 11).
 * [학습하기]를 누른 순간부터 학습 워커를 띄우기 직전까지만 있다 — 그 뒤로는 [멈추기]의 몫이다.
 *
 * **끊는 것은 워커 terminate다** (`ml/embed/client.ts`). 백본은 임베딩 워커 안에서
 * `loadGraphModel`이 받으므로 워커를 끊으면 그 내려받기도 함께 끊긴다 — HTML 명세의 워커
 * 종료이고 브라우저의 네트워크 탭으로는 재지 않았다(사람 확인). 우리가 따로 둔 캐시는 없고
 * (브라우저 HTTP 캐시뿐이다), 다시 누르면 새 워커가 처음부터 받는다. 끊고 다시 받는 것은
 * `train-prepare-cancel.spec.ts`가 문다.
 */
const preparingJob = shallowRef<Job | null>(null)

/** [취소]. 준비를 끊는다 — 끊긴 준비는 조용히 돌아가고 아무것도 안 앉는다. */
function cancelPreparing(): void {
  preparingJob.value?.cancel()
}

/**
 * 이 화면이 아직 살아 있는가. **긴 계산 뒤에 스토어를 만지기 전에 본다** — 떠난 뒤에
 * 앉히면 닫힌 스토어가 되살아나거나 **다른 프로젝트 위에 옛 조각이 앉는다.**
 */
let alive = true

onBeforeUnmount(() => {
  alive = false
  preparingHandle?.cancel()
  preparingHandle = null
})

/**
 * **이 화면이 지금 무엇을 돌리고 있는가.** 학습만이 아니라 **준비도 포함이다.**
 *
 * `training.running`만 보던 때는 준비 단계(이미지 백본 12.4MB를 받는 동안)에 축이 열려
 * 있었고, 나가기도 안 막혔다. 학생이 그 사이에 모델을 빼면 준비가 끝나며 되돌아갔고,
 * 나가면 닫힌 스토어에 옛 프로젝트가 되살아났다 (2026-09-02 R20 A-3).
 * 대화상자의 문장(`train.leaveBody`)은 **준비 중에도 참이다** — 그때는
 * 끝난 모델이 없다.
 *
 * `train-preparing.spec.ts`가 축·가드·잠금이 셋 다 이 신호를 보는지 지킨다.
 */
const working = computed(() => training.running.value || preparing.value !== null || starting.value)

/**
 * 마법사 (`open-decisions.md` 125). **학습이 시작되면 마지막 스텝으로 간다** — 도는 동안 그 목록이 상태판이다(§8.17).
 * 카드는 감추기만 한다(`v-show`): 내리면 고르던 모델과 펼쳐 둔 하이퍼파라미터가 처음으로 돌아간다.
 */
const TYPE_STEP = factLabelKey('taskTypeChosen')
const MODEL_STEP = factLabelKey('algorithmsChosen')
const RUN_STEP = factLabelKey('trainingDone')
const wizard = useStepWizard('train')
/** 고르는 카드에서 보일 축. 마법사가 아니면 전부다. */
const axesPart = computed(() =>
  wizard.at === undefined ? undefined : wizard.at === TYPE_STEP ? 'taskType' : 'models',
)
// 끝날 때도 간다 — 완료 알림이 부르는 [결과 보기]가 거기 있다.
watch(working, () => wizard.go(RUN_STEP))
/** [학습하기]·[멈추기]가 서는가. 도는 동안에는 어느 스텝에서든 멈출 수 있어야 한다. */
const endShown = computed(() => wizard.shows(RUN_STEP) || working.value)
/** 지금 유형으로 학습할 수 있는 줄의 수. 유형을 바꾸면 추가해 둔 모델이 남은 채로 뜻을 잃는다. */
const trainable = computed(() =>
  project.taskType === undefined ? 0 : trainableSelections(chosen.value, project.taskType).length,
)
/** 학습할 모델이 없는가. 모델을 고르는 스텝에서 바로 말한다 — 추가하면 같은 줄이 수로 바뀌어 바닥 줄의 높이가 그대로다. */
const noneTrainable = computed(
  () => wizard.at === MODEL_STEP && project.taskType !== undefined && trainable.value === 0,
)
/** 못 누르는 이유. [학습하기]가 없는 스텝에서는 이유가 아니라 남은 할 일이 선다(`WizardTask`). */
const blockLine = computed(() =>
  endShown.value || noneTrainable.value ? trainBlockKey.value : null,
)
/** 마지막 학습의 요약이 서는가. 마법사에서는 [학습하기]가 선 스텝의 말이다 — 고르는 스텝에서는 남은 할 일을 가린다. */
const lastLine = computed(() => lastRun.value !== null && endShown.value)
/** 모델을 고르는 스텝에서 담긴 수를 말하는가. */
const addedLine = computed(() => wizard.at === MODEL_STEP && !endShown.value && trainable.value > 0)
/** 학습을 마쳤는가. 마친 뒤에 칠하는 것은 [학습하기]가 아니라 결과로 가는 [다음]이다. */
const trained = computed(() => project.facts.trainingDone && !working.value)

/**
 * 모델 축을 멈추는 잠금. **`working`과 같은 창이다** — 학습과 준비는 둘 다 [학습하기]의 작업
 * (`startingLock`) 안에서만 돈다(`startTraining`이 잡고 `finally`가 놓는다). 축이 받는 값은 작업
 * 상태에서 온 잠금뿐이다(결정문 65 ③).
 */
const workingLock = startingLock

/**
 * [학습하기]를 막는 이유들 (`ml/selection.ts`의 `trainGate`, architecture.md §10.2).
 * **버튼 잠금과 `startTraining`의 거절이 한 칸에서 나온다** (`@/locks`의 `train`, 결정문 65) —
 * `option-cascade.spec.ts`의 *"담은 모델이 전부 잠기면 …"*이 둘 다 문다. 나머지 실패는 학습이
 * 사유와 함께 돌려준다.
 */
const {
  lock: trainLock,
  reasons: trainBlocks,
  refuse: refuseTraining,
} = useGate('train', () => ({ taskType: project.taskType, chosen: chosen.value }))

/** [학습하기]의 잠금. **도는 중도 넣는다** — 단추가 다시 마운트되면(학습 도중 마법사를 켬) 제 진행 중 상태를 잃고 열린다. */
const startLock = computed(() => anyLock<string>(trainLock.value, workingLock.value))

/** 이유 코드 → 문구 키. **키를 조립하지 않는다** — 정적 키라야 로케일 검사가 짝을 센다. */
const TRAIN_BLOCK_KEYS = {
  NO_MODEL: 'train.nothingToTrain',
  NO_TRAINABLE_MODEL: 'train.nothingTrainable',
} as const satisfies Record<TrainBlock, string>

/**
 * 거절 알림의 문구. **바의 사유와 다른 키다** (결정문 65 "거절 알림은 다음에 할 일까지 말한다") —
 * 바는 [추가] 곁에 서서 사유만 말해도 할 일이 보이지만, 알림은 떨어져 떠서 할 일까지 한 문장으로
 * 말한다.
 */
const TRAIN_REFUSAL_KEYS = {
  NO_MODEL: 'train.nothingToTrainRefused',
  NO_TRAINABLE_MODEL: 'train.nothingTrainableRefused',
} as const satisfies Record<TrainBlock, string>

/** 바에 적는 것은 **첫 이유** 하나다 — 근본적인 것이 먼저 온다 (§10.2). */
const trainBlockKey = computed(() => {
  const first = trainBlocks.value[0]
  return first === undefined ? null : TRAIN_BLOCK_KEYS[first]
})

/**
 * 학습을 한 번 돌린다. **`AppButton`의 `action`으로 준다** — 도는 동안 버튼이 스스로
 * 꺼진다. 학생은 느리다고 생각하면 한 번 더 누르고, 그러면 실험이 둘 생긴다.
 *
 * 결과는 그 자리에서 파일에 앉히고 자동 저장이 받는다. 취소면 아무 일도 없었던 것이라
 * 알릴 것이 없다 — 학생이 스스로 누른 것이다.
 */
async function startTraining(): Promise<void> {
  const file = project.file
  const taskType = project.taskType
  if (!file) return
  // **버튼을 잠그는 그 칸으로 거절하고, 이유를 알린다** (결정문 65 "조용히 끝나던 동작에 알리는
  // 가드"). 전에는 말없이 `return`했다 — 잠금이 나중에 빠지면 켜진 버튼이 아무 일도 안 하는
  // 모양이 된다. 동작 바는 이미 같은 이유를 적고 있다(`trainBlockKey`) — 실패 줄로 덮지 않는다.
  // `option-cascade.spec.ts`의 *"담은 모델이 전부 잠기면 …"*이 잠금을 건너 직접 불러 문다.
  const refused = refuseTraining()[0]
  if (refused !== undefined) {
    toasts.push('danger', TRAIN_REFUSAL_KEYS[refused])
    return
  }
  // **유형이 빠진 파일은 잠그지 않고 누를 때 알린다** (open-decisions.md 60, §10.6). 조용히
  // 돌아가면 켜진 버튼이 아무 일도 안 한다. 알림과 동작 바의 실패 줄은
  // `option-cascade.spec.ts`의 *"유형이 빠진 파일에서 …"*가 문다.
  if (taskType === undefined) {
    failure.value = { key: 'train.noTaskTypeReason', params: {} }
    toasts.push('danger', 'train.noTaskTypeReason')
    return
  }
  /**
   * **시작한 프로젝트를 붙든다** (`stores/project.ts`의 `claim`). 프로젝트를 옮기면
   * `App.vue`의 화면 키가 이 화면을 새로 띄워 `onBeforeRouteLeave` 없이도 언마운트된다
   * (키는 화면을 가리지 않는다 — `project-switch-remount.spec.ts`는 다른 판으로 잰다). `ours()`는 키가 못 덮는 틈(파일이 바뀐 뒤 화면이
   * 내려가기 전)과 키 없이 띄운 자리의 겹 방어다 — `await` 뒤마다 `alive`와 함께 본다.
   * `train-project-switch.spec.ts`가 문다.
   */
  const claimed = project.claim()
  const ours = (): boolean => alive && claimed()

  // 지난 실패는 지운다. 새로 돌리는 순간 그건 더 이상 지금의 사실이 아니다.
  failure.value = null
  // 지난번에 멈춘 것도 마찬가지다. 안 되돌리면 두 번째 학습이 멈춘 적 없이 끝나도
  // "멈췄습니다"라고 말한다.
  stopped = false
  // **누른 순간부터다.** `await`보다 먼저 잡아야 창이 안 생긴다 (R21 B-1).
  const job = startWork({ warnsOnUnload: true })
  preparingJob.value = job

  try {
    /**
     * **이대로 학습해도 파일 하나에 들어가는가 — 백본을 받기 전에 한 번 센다** (open-decisions.md
     * ".mlpx 한 파일의 엔트리 수는 ZIP64 없이 쓸 수 있는 만큼이다"의 코드 소유자 후속). 넘으면 던지고
     * 아래 `catch`가 다른 실패처럼 알림과 동작 바의 실패 줄로 말한다. 모델 수는 학습에 실제로 넘어가는
     * 줄이다(`training-source.ts`가 같은 `trainableSelections`로 거른다). 입구 자체는
     * `train-entry-limit.spec.ts`가 문다. **거르기 자체는 사람 확인이다** — 안 걸러도 더 세는 쪽이라
     * 그 검사가 울지 않는다.
     */
    requireRoomForTraining(
      file,
      trainableSelections(file.document.settings.selectedAlgorithms, taskType).length,
    )
    /**
     * **무엇을 넘길지 종류가 준비한다** (`ml/training-source.ts`). 표는 정본을 파싱해
     * 그대로 오지만 이미지는 여기서 임베딩을 뽑는다 — 백본 12.4MB를 받는 동안 화면이
     * 할 말이 `preparing`에서 나온다.
     */
    const source = await trainingSourceOf({
      project: file,
      taskType,
      onPrepare: (state, fraction) => {
        preparing.value = {
          state,
          completed: 0,
          total: 0,
          ...(fraction === undefined ? {} : { fraction }),
        }
      },
      onProgress: (completed, total) => {
        preparing.value = { state: 'ready', completed, total }
      },
      onHandle: (handle) => {
        preparingHandle = handle
        // [취소]가 끊을 수 있게 일에도 맡긴다 — 이미 눌렸으면 `hold()`가 그 자리에서 끊는다.
        job.hold(handle)
      },
    })
    preparingHandle = null
    // **떠났으면 아무것도 앉히지 않는다.** 여기까지 오는 데 12.4MB를 받는 시간이 걸리고,
    // 그 사이 학생은 목록으로 나갔거나 다른 프로젝트를 열었을 수 있다 (R20 A-3).
    // `job.cancelled()`는 **지금은 닿지 않는 그물이다** — 표 준비는 동기라 [취소]를 누를 틈이
    // 없고, 이미지는 [취소]가 임베딩을 끊어 위 `await`가 `JOB_CANCELLED`로 던진다. 준비에 손잡이
    // 없는 `await`가 생기는 날 이 줄이 막는다(사람 확인 — 무는 검사 없음).
    if (!ours() || job.cancelled()) return

    // **뽑은 임베딩을 먼저 앉힌다.** 학습이 실패해도 그건 이미 유효한 계산이고,
    // 버리면 다음 시도에서 백본을 다시 받는다 (mlpx-spec.md §1.3).
    //
    // **조각으로 얹는다** (architecture.md §8.10.3). `source.project`를 통째로 앉히면
    // 그건 [학습하기]를 누른 순간의 파일이라, 백본 12.4MB를 받는 동안 학생이 모델을
    // 빼거나 설정을 고친 것이 되살아난다 (2026-09-02 R20 A-3).
    const prepared = source.embeddings
    if (prepared) {
      project.update((live) => addEmbeddings(live, prepared.backboneId, prepared.vectors))
    }
    preparing.value = null
    // 준비가 끝났다 — 여기서부터 끊는 것은 [멈추기]다.
    preparingJob.value = null

    const result = await training.run({
      type: 'train',
      input: {
        dataset: source.dataset,
        // **테스트 데이터가 파일로 온 실험은 이것 없이는 채점할 것이 없다**
        // (mlpx-spec.md §1.1). holdout이면 null이고 splitRows가 아예 보지 않는다.
        testDataset: source.testDataset,
        taskType,
        dataType: file.document.manifest.dataType,
        settings: source.settings,
        context: context.value,
        // **파일에 남는 것은 계산에 쓴 설정이 아니라 기록이다.** 이미지는 둘이 갈린다
        // (open-decisions.md "이미지 학습은 표 문제로 바꿔서 푼다").
        snapshot: source.snapshot,
      },
      history: file.document.runs,
    })
    // 다른 프로젝트로 옮겼으면 이 결과는 앉을 데가 없다 — 지금 파일은 남의 것이다.
    if (result === null || !ours()) return

    // 학습하는 동안 학생이 다른 것을 고쳤을 수 있다. 그때의 파일이 아니라 지금 것에 앉힌다.
    project.update((live) => applyExperiment(live, result, now()))
    /**
     * **워커가 도중에 죽었으면 "일부 실패"다** (open-decisions.md "멈추기가 끝난 것을 남긴다" §7).
     * 끝난 것은 방금 앉았고 나머지는 결과가 없다. 죽은 사유(`detail`)는 알림과 실패 줄의 기술 정보로만
     * 간다 — 파일에는 안 들어간다.
     *
     * **실패 줄에도 남긴다** (같은 절의 코드 소유자 후속). 전체 실패와 같은 모양이다 — 알림은 눈에 띄고
     * 사라지며, 동작 바에는 짧은 줄만 서고 같은 문장과 원문은 눌러서 편다. 줄의 글자는 일부 실패의
     * 것(`train.partlyFailedHere`, 위 `failureLineKey`)이다 — `train-worker-death.spec.ts`가 문다.
     * 다음 [학습하기]가 지운다(위 `failure.value = null` — 무는 검사 없음, 사람 확인).
     */
    if (result.failure) {
      const partly = {
        key: 'train.partlyFailed',
        params: { ...result.failure.params, count: result.experiment.runs.length },
        partly: true as const,
      }
      failure.value = partly
      toasts.push('caution', partly.key, partly.params)
      return
    }
    // **멈춘 것을 "끝났습니다"라고 부르지 않는다.** 학생이 스스로 누른 것이고, 모달이
    // 약속한 것("끝난 것은 남습니다")을 여기서 확인해 주는 자리다.
    toasts.push('success', stopped ? 'train.stopped' : 'train.finished')
  } catch (error) {
    // **끊은 것은 실패가 아니다.** 준비 중에 학생이 [취소]를 누르거나 화면을 떠나면 우리가
    // 워커를 끊고, 그 거절이 여기로 온다 — 학생이 스스로 한 일이라 알릴 것이 없다. 데이터 화면이
    // 굽기 취소를 다루는 것과 같은 규칙이다 (`views/data/ImagePanel.vue`).
    if (isClientError(error) && error.code === 'JOB_CANCELLED') return
    // 남의 프로젝트의 실패를 이 프로젝트의 상태 줄에 세우지 않는다 (사람 확인 — 무는 검사 없음).
    if (!ours()) return
    // 같은 실패를 알림과 상태 줄 둘 다에 보인다. 알림은 눈에 띄고 상태 줄은 남는다.
    failure.value = toMessage(error)
    toasts.pushError(error)
  } finally {
    preparing.value = null
    preparingHandle = null
    if (preparingJob.value === job) preparingJob.value = null
    /**
     * **끝났으면 멈출 것도 없다** (2026-09-29 감사 F C-2). 학생이 묻는 대화상자를 연 채로
     * 학습이 끝나면 *"학습을 멈출까요?"*가 끝난 학습 위에 남아 있었다.
     * `train-stop-dialog.spec.ts`가 문다.
     */
    stopping.value = null
    job.done()
  }
}

/**
 * [멈추기]를 눌렀는가. **바로 멈추지 않고 한 번 묻는다**
 * (open-decisions.md "멈추기가 끝난 것을 남긴다" §5).
 *
 * **묻는 순간의 개수를 붙든다.** 학생이 답하는 사이에 하나가 더 끝날 수 있는데, 그때
 * 남는 것은 말한 것보다 **더** 많다 — 학생이 손해를 보는 방향이 아니다. 반대는
 * 일어나지 않는다(끝난 것이 줄지 않는다).
 */
const stopping = ref<number | null>(null)

/**
 * 이번 학습이 학생의 [멈추기]로 끝났는가. **알림 문구만 가른다.**
 *
 * `ref`가 아니다 - 화면이 읽지 않고 `startTraining` 안에서만 산다. 반응형으로 두면
 * 읽는 곳이 없는 상태가 하나 더 생긴다.
 */
let stopped = false

function askStop(): void {
  stopping.value = training.progress.value?.completed ?? 0
}

function keepTraining(): void {
  stopping.value = null
}

function confirmStop(): void {
  stopping.value = null
  stopped = true
  training.cancel()
}

/**
 * **다른 프로젝트로 옮기면 이 프로젝트의 일을 끊는다.** 프로젝트를 옮기면 `App.vue`의 화면
 * 키가 이 화면을 새로 띄워 `onBeforeRouteLeave` 없이도 언마운트된다
 * (키는 화면을 가리지 않는다 — `project-switch-remount.spec.ts`는 다른 판으로 잰다). 이 감시와 `ours()`는 키가 못 덮는 틈(파일이 바뀐 뒤
 * 화면이 내려가기 전)과 키 없이 띄운 자리의 겹 방어다. 결과를 버리는 일은 `startTraining`의
 * `ours()`가 하고, 여기서는 도는 일을 끊고 앞 프로젝트의 상태(멈추기 대화상자·실패 줄)를 걷는다.
 * 끊는 것은 `train-project-switch.spec.ts`가 문다. 상태를 걷는 두 줄은 사람 확인이다.
 */
watch(
  () => project.projectId,
  () => {
    stopping.value = null
    failure.value = null
    preparingHandle?.cancel()
    preparingHandle = null
    training.cancel()
  },
)

function goResults(): void {
  void router.push({ name: 'results', params: { projectId: project.projectId } })
}

/** 게이지 너비. 아직 아무것도 안 끝났으면 0%다 — 도는 척하는 막대를 만들지 않는다. */
const donePercent = computed(() => {
  const at = training.progress.value
  if (!at || at.total === 0) return '0%'
  return `${Math.round((at.completed / at.total) * 100)}%`
})

/**
 * 학습 중에 나가려 한 곳. 확인을 기다리는 동안만 값이 있다.
 *
 * **화면 생명주기가 아니라 라우터 가드가 쥔다.** 컴포넌트가 사라진 뒤에 정리하려 들면
 * 이미 늦고, 워커는 아무도 안 듣는 채로 계속 돈다.
 */
const leavingTo = ref<RouteLocationNormalized | null>(null)

/** 확인을 받고 나가는 중인가. **불리언 하나로 가드를 통과시킨다** — 취소가 상태에 반영되는
 * 것은 마이크로태스크 뒤라, `running`이 내려가길 기다렸다 밀면 가드가 한 번 더 걸린다. */
let leaving = false

onBeforeRouteLeave((to) => {
  if (leaving || !working.value) return true
  leavingTo.value = to
  return false
})

function stay(): void {
  leavingTo.value = null
}

function leave(): void {
  const to = leavingTo.value
  leavingTo.value = null
  leaving = true
  stopped = true
  /**
   * **끝난 모델은 남는다** (결정문 39 §7). 취소는 조립한 실험을 **동기로** 풀고, 그 결과는 이동이
   * 가드를 지나기 전에 `startTraining`에서 앉는다 — 목록으로 나가면 가드의 `flush()`가 그것을 쓴
   * 뒤에 `close()`가 돈다. **끊는 것이 이동보다 먼저다** — 이동이 끝난 뒤에 끊으면(예: 언마운트에
   * 맡기면) 화면이 먼저 내려가 결과가 버려진다(`alive`). `train-leave-keeps.spec.ts`가 문다.
   */
  training.cancel()
  if (to) {
    // **중단·리다이렉트는 거부가 아니라 `NavigationFailure`로 이행한다.** `catch`만
    // 두면 그 경로에서 `leaving`이 참으로 남는다 (V11 R4 C-5). 지금은 그 시점에
    // 학습이 이미 취소된 뒤라 아무 일도 안 나지만, 남겨 두면 다음 가드가 그것을 믿는다.
    void router
      .push(to.fullPath)
      .then((failure) => {
        if (failure) leaving = false
      })
      .catch(() => {
        leaving = false
      })
  }
}
</script>

<template>
  <div
    v-if="settings"
    class="flex flex-col gap-5 p-4 sm:p-5"
    :class="wizard.step === undefined ? '' : 'min-h-full max-md:fill-shell'"
  >
    <StepHeader :title="t('steps.train.label')" :purpose="t('steps.train.purpose')" />

    <!--
      **할 일 카드이자 이 단계의 동작 자리다** (§8.13.1). 넓은 폭에서는 카드가 붙고, 좁은 폭에서는 단추가
      엄지 바에 선다(`open-decisions.md` 59). 상태와 진행은 `below` 한 자리다 — 잠김 이유, 진행 문장, 게이지.
    -->
    <!-- 마치면 [다음]의 이름이 [결과 보기]다 — 완료 알림이 부르는 이름이다. -->
    <StepActionBar
      step="train"
      :keeps-note="wizard.at === TYPE_STEP"
      :wizard="wizard"
      :end-is-next="endShown && !trained"
      :next-label="endShown && trained ? t('train.seeResults') : undefined"
    >
      <!-- [결과 보기]는 본문의 몫이다 — 좁은 폭의 엄지 바에는 [학습하기]·[취소]·[멈추기]만 선다. -->
      <template v-if="hasResults && !training.running.value && wizard.step === undefined" #more>
        <AppButton variant="secondary" @click="goResults">
          {{ t('train.seeResults') }}
        </AppButton>
      </template>
      <!-- 마법사에서 [학습하기]는 마지막 스텝의 결론이다. 고르는 스텝에서 할 일은 [다음]이다. -->
      <template v-if="endShown" #end>
        <!--
          **준비 중에는 [취소]다** (architecture.md §8.10.4, 코드 소유자 결정 11). 백본을 받는 동안
          멈출 길이 떠나기뿐이었다. 끊으면 아무것도 안 남으므로 묻지 않는다 — [멈추기]가 묻는 것은
          끝난 모델이 남기 때문이다.
        -->
        <AppButton v-if="training.running.value" variant="secondary" @click="askStop">
          {{ t('train.stop') }}
        </AppButton>
        <AppButton v-else-if="preparingJob" variant="secondary" @click="cancelPreparing">
          {{ t('common.cancel') }}
        </AppButton>
        <!-- 마법사에서는 도는 동안에도 제자리에 남는다 — 연달아 누르던 자리에 [멈추기]가 들어서지 않는다. -->
        <AppButton
          v-if="!training.running.value || wizard.step !== undefined"
          :variant="wizard.step !== undefined && trained ? 'secondary' : 'primary'"
          :lock="startLock"
          :busy="working"
          :action="startTraining"
        >
          {{ t('train.start') }}
        </AppButton>
      </template>

      <!-- 말할 것이 있을 때만 선다 — 늘 서면 빈 칸이 자리를 잡는다(`empty:hidden`이 안 먹는다). -->
      <template
        v-if="preparing || training.running.value || addedLine || blockLine || failure || lastLine"
        #below
      >
        <div class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
          <!--
            **학습보다 먼저 뜬다.** 이미지는 백본을 받고 사진을 통과시키는 시간이 앞에
            붙는데, 그동안 아무 말도 없으면 학생은 멈춘 줄 알고 새로고침을 누른다.
            표에서는 준비할 것이 없어 한 번도 안 뜬다.
          -->
          <p v-if="preparing" class="min-w-0 font-bold" role="status">{{ preparingText }}</p>
          <p v-else-if="training.running.value" class="min-w-0 font-bold" role="status">
            {{ progressText }}
          </p>
          <!-- 추가한 모델의 목록은 다음 스텝에 있다. 카드를 누른 자리에서 몇 개인지 보여야 한다. -->
          <p v-else-if="addedLine" class="min-w-0 font-bold text-positive" role="status">
            {{ t('train.modelSummary', trainable) }}
          </p>
          <!-- 이유 없이 꺼진 버튼은 학생에게 고장으로 보인다. -->
          <p v-else-if="blockLine" class="min-w-0 text-ink-soft">
            {{ t(blockLine) }}
          </p>

          <!--
            **실패는 알림으로 끝내지 않는다.** 알림은 몇 초 뒤에 사라지고, 그러면 학생에게
            남는 것이 없다. 사유는 여기 남고 원문은 눌러서 편다
            (open-decisions.md "학습 실패는 교사가 읽을 수 있게 전달한다").
          -->
          <AppPopover v-else-if="failure" align="right" side="top">
            <template #trigger>
              <button
                type="button"
                class="min-w-0 rounded-field px-2 py-1 font-bold text-danger underline decoration-dotted underline-offset-4"
              >
                {{ t(failureLineKey) }}
              </button>
            </template>

            <div class="flex flex-col gap-2">
              <p class="font-bold">{{ t(failure.key, failure.params) }}</p>
              <!-- 남의 라이브러리가 던진 영어 문장이다. 우리 문장과 섞지 않는다. -->
              <p v-if="failureDetailText" class="break-words text-ink-soft">
                {{ failureDetailText }}
              </p>
            </div>
          </AppPopover>

          <!--
            끝났다는 사실은 파일에서 나오므로 화면을 떠났다 와도 남는다.

            **모델 하나가 죽은 것은 실험의 실패가 아니다** (mlpx-spec.md §4.1). 그건 위의
            팝오버가 아니라 여기 한 줄로 알리고, 사유는 결과 화면이 모델마다 들고 있다 —
            [결과 보기]가 바로 옆에 있다.
          -->
          <div
            v-else-if="lastRun && lastLine"
            class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"
            role="status"
          >
            <span class="text-ink-soft">
              {{ t('train.lastRun', { at: format.dateTime(lastRun.at) }) }}
            </span>
            <span v-if="lastRun.failed > 0" class="font-bold text-caution">
              {{ t('train.lastRunFailed', lastRun.failed) }}
            </span>
          </div>

          <!--
            **게이지는 모델 단위다** (mlpx-spec.md §0.3). 모델 하나가 안에서 몇 퍼센트인지는
            엔진이 알려주지 않으므로 만들어 낼 수 없다 — 지어내면 멈춘 막대가 도는 척한다.
            너비는 값이라 class가 아니라 style이다.
          -->
          <div
            v-if="training.running.value"
            class="h-2 w-full basis-full overflow-hidden rounded-pill bg-surface-sunken"
            role="progressbar"
            :aria-valuenow="training.progress.value?.completed ?? 0"
            aria-valuemin="0"
            :aria-valuemax="training.progress.value?.total ?? 0"
          >
            <div
              class="h-full rounded-pill bg-brand transition-all"
              :style="{ width: donePercent }"
            />
          </div>
        </div>
      </template>
    </StepActionBar>

    <!--
      **무엇을 셀지 이 화면이 모른다** (architecture.md §9.3.2). 여기 "타깃"과 "특성 n개"가
      박혀 있었는데 이미지에는 타깃 열이 없다 — 종류별 문맥은 등록부가 갖는다. 칸은 `StepFact`다.
    -->
    <!-- 마법사에서는 학습 직전에 선다 — 유형 스텝에 두면 유형마다 칸의 수가 달라 누르던 카드가 밀린다. -->
    <StepFacts v-if="wizard.shows(RUN_STEP)">
      <component :is="kind.trainContext" v-if="kind" />
    </StepFacts>

    <!--
      **세 축이 한 카드 안에 있다** (§8.12) — 서로를 좁히는 것들이라 카드로 갈라 놓으면 이어져 있다는 것이
      안 보인다. **담은 목록은 그 아래 카드다** (#52 목업): 학습이 도는 동안 상태판이 되는 것이라
      자기 카드와 자기 격자를 갖는다 (§8.10.1, §8.17).
    -->
    <!--
      **학습이 도는 동안에는 못 건드린다.** 실험은 [학습하기]를 누른 순간의 스냅샷으로 돌므로
      지금 모델을 빼도 도는 것은 안 바뀐다 — 고칠 수 있게 두면 화면이 지금 무엇이 도는지에
      대해 거짓말을 하게 된다. `inert`는 하위 전체를 못 누르게 하고 접근성 트리에서도 뺀다.

      **다만 담은 목록은 예외다** (§8.17, 2026-08-07). 도는 동안 그 목록이 상태판이 되므로
      흐리게 하거나 접근성 트리에서 빼면 **정작 읽어야 할 때 못 읽는다.** 그래서 잠금은
      고르는 쪽(축)에만 걸고, 목록은 자기 안에서 손잡이와 [빼기]만 감춘다.

      **감추는 신호는 축을 잠그는 신호와 같아야 한다.** `training.running`만 보던 때는
      준비 단계(백본 12.4MB를 받는 십수 초)에 [제거]와 하이퍼파라미터가 **열려 있었다** —
      실험은 [학습하기]를 누른 순간의 스냅샷으로 도는데 학생이 그 사이에 모델을 빼면
      **학습은 옛 값으로 돌고 파일은 새 값을 보인다.** 재현 가능성이 생명인 도구에서
      조용히 갈리는 자리다 (2026-09-02 R22 A-1). `train-preparing.spec.ts`가 축·가드·이
      목록이 **셋 다 `working`을 보는지** 지킨다.
    -->
    <!--
      **넓으면 고르는 카드와 담은 카드가 나란히 선다** (코드 소유자 결정, redesign-candidates/APPROVED.md
      2026-12-17). 위아래로만 쌓으면 넓은 화면의 옆자리가 빈다. 담은 카드 안의 두 열은 그대로다.
    -->
    <div
      class="grid grid-cols-1 items-start gap-5"
      :class="wizard.step === undefined ? 'xl:grid-cols-2' : ''"
    >
      <AppPanel v-show="wizard.shows(TYPE_STEP, MODEL_STEP)" class="min-w-0">
        <div v-if="wizard.shows(MODEL_STEP)">
          <h3 v-if="wizard.step === undefined" class="text-xl leading-tight font-bold">
            {{ t('train.modelsTitle') }}
          </h3>
          <p class="text-ink-soft">{{ t('train.modelsLead') }}</p>
        </div>

        <!-- 유형과 타깃이 안 맞는다. 둘 다 고칠 수 있으므로 어느 쪽도 되돌리지 않는다. -->
        <!-- 마법사에서는 카드 아래다 — 위에서 펴지면 누르던 카드가 밀려난다. -->
        <p
          v-if="targetIssue"
          class="font-bold text-danger"
          :class="wizard.step === undefined ? '' : 'order-1'"
        >
          {{ targetIssue }}
        </p>

        <AppLockZone class="min-w-0 transition-opacity" :lock="workingLock">
          <ModelAxes
            :part="axesPart"
            :task-types="taskTypes"
            :task-type="project.taskType"
            :options="options"
            :chosen="chosen"
            :preferred-runtime="settings.runtime"
            @pick-task-type="pickTaskType"
            @add="addModel"
            @remove="removeModel"
          />
        </AppLockZone>
      </AppPanel>

      <ChosenModels
        v-show="wizard.shows(RUN_STEP)"
        :chosen="chosen"
        :values="settings.hyperparameters"
        :locks="chosenLocks"
        :statuses="rowStatuses"
        :estimates="estimates"
        :started-at="rowStartedAt"
        :now="training.now.value"
        :running="working"
        @remove="removeModel"
        @set-param="setParam"
      />
    </div>

    <!--
      **학습 중에 나가면 학습이 멈춘다.** 나가기는 [멈추기]와 같은 `training.cancel()`이라
      학습을 마친 모델만 남고(결정문 39 §7), 조용히 보내면 학생은 돌아와서 "나머지 결과가 왜
      없지"를 만난다. 끝난 것이 남는지는 `train-leave-keeps.spec.ts`가 문다.

      **이 화면 안에 있어야 한다.** 밖에 두면 이 화면의 루트가 둘이 된다.

      **`<Transition>`은 저장소에 없다** (2026-09-02 R24 C-4에서 이 주석을 고쳤다).
      2026-08-05에 넣었다가 **작업 공간이 통째로 비고 `<main>`에 빈 주석 자리만 남아**
      되돌렸고(`App.vue`), 그때 배운 것이 *"화면마다 루트가 하나"*다. 다시 넣는 날을
      위해 그 규칙은 `tests/ui-rules.spec.ts`가 지킨다.
    -->
    <!--
      **문구가 끝난 개수로 갈린다. 조립하지 않는다** (CLAUDE.md §3 규칙 3) -
      0개일 때 "완료된 모델은 기록됩니다"는 거짓이다.
    -->
    <AppDialog
      :open="stopping !== null"
      :title="t('train.stopTitle')"
      :description="stopping ? t('train.stopKeeps', { count: stopping }) : t('train.stopNothing')"
      @close="keepTraining"
    >
      <template #actions>
        <AppButton variant="secondary" @click="keepTraining">{{ t('train.stopStay') }}</AppButton>
        <AppButton variant="danger" @click="confirmStop">{{ t('train.stopGo') }}</AppButton>
      </template>
    </AppDialog>

    <AppDialog
      :open="leavingTo !== null"
      :title="t('train.leaveTitle')"
      :description="t('train.leaveBody')"
      @close="stay"
    >
      <template #actions>
        <AppButton variant="secondary" @click="stay">{{ t('train.leaveStay') }}</AppButton>
        <AppButton variant="danger" @click="leave">{{ t('train.leaveGo') }}</AppButton>
      </template>
    </AppDialog>
  </div>

  <div v-else class="flex min-h-full flex-col gap-5">
    <AppEmpty :reason="t('train.emptyReason')" :next="t('train.emptyNext')" />
    <StepActionBar v-if="wizard.step !== undefined" :wizard="wizard" end-is-next />
  </div>
</template>
