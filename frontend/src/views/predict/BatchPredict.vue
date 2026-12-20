<script setup lang="ts">
/**
 * 일괄 예측 — 파일로 여러 줄을 한 번에 예측한다
 * (open-decisions.md "일괄 예측은 `행 × 모델` 매트릭스다", architecture.md §8.13.1).
 *
 * **왼쪽 입력이 한 줄이냐 파일이냐로 갈리는 자리의 "파일" 쪽이다.** 답을 보여주는 오른쪽
 * 대신 여기는 **결과가 표 자체다** — 1열이 행 번호, 2열부터 모델이다.
 *
 * **판정과 계산은 전부 화면 밖에 있다** (`ml/predict.ts`의 `predictPage` 등). 여기가
 * 하는 일은 파일에서 모델 바이트를 꺼내 그 함수들에 넘기고, 페이지를 캐시하고,
 * 결과를 그리는 것까지다 - "조용히 틀린 결과"를 막으려고 계산 자체는 순수 함수에
 * 맡긴다.
 */

import { computed, onBeforeUnmount, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import AppBadge from '@/components/AppBadge.vue'
import AppButton from '@/components/AppButton.vue'
import AppTable from '@/components/AppTable.vue'
import { useFormat } from '@/composables/useFormat'
import { errorMessageKey, type ClientErrorCode } from '@/errors'
import { useUiLocale } from '@/composables/useUiLocale'
import { nameList } from '@/data/columns'
import { importTable, openTable, TABULAR_ACCEPT, type TableDocument } from '@/data/table'
import { clearIfHeld, latestOnly, useWork } from '@/composables/useWork'
import { toCanonicalCsv } from '@/data/serialize'
import { anyLock, lockFor, turnPage, type WatchWriteId } from '@/locks'
import { pageSizeOf, predictPageSize } from '@/limits-switch'
import { INK_ORDERS, pickOrder, reorder } from '@/palette'
import type { Prediction } from '@/ml/metrics'
import {
  interpreterFor,
  loadModel,
  loadModelProba,
  type LoadContext,
  type Predict,
  type ProbaModel,
} from '@/ml/models'
import {
  assignAnswerColors,
  cellColorIndex,
  answerState,
  chosenProbability,
  predictDownloadGrid,
  predictPage,
  predictPageSignature,
  rowValues,
  trainingRowsFor,
  type Answer,
  type PredictableModel,
  type PredictionField,
} from '@/ml/predict'
import type { Dataset, Preprocessor } from '@/ml/preprocess'
import { whereTrainedKeyOf } from '@/ml/results'
import { applyPredictDataset, readPredictDataset, removePredictDataset } from '@/project/dataset'
import { downloadBytes, readFileBytes } from '@/project/download'
import { yieldToScreen } from '@/screen'
import { MLPX_EXTENSION, projectFileName } from '@/project/format'
import { useProjectStore } from '@/stores/project'
import { useToastStore } from '@/stores/toasts'

const props = defineProps<{
  /** 마법사의 스텝(`open-decisions.md` 125). 파일을 정하는 쪽과 답을 읽는 쪽이다. 없으면 둘 다 선다. */
  part?: 'file' | 'answers' | undefined
  /** 지금 보이는(필터를 지난) 쓸 수 있는 모델들. */
  models: readonly PredictableModel[]
  preprocessors: ReadonlyMap<string, Preprocessor>
  /** 참조형 모델의 훈련 행을 만드는 데 필요한 훈련 정본. 없으면 참조형만 못 쓴다. */
  dataset: Dataset | null
  /** 채워야 하는 칸 - 여러 실험의 합집합이다 (§8.13.1 "칸은 실험들의 합집합이다"). */
  fields: readonly PredictionField[]
  /** 실험 id -> 화면에 쓰는 이름. 결과 화면의 세로줄과 같은 이름이어야 한다. */
  experimentNames: ReadonlyMap<string, string>
}>()

const { t } = useI18n()

/** CSV 인코딩을 판정할 때 쓰는 언어 (`data/encoding.ts`의 `CODE_PAGE_BY_LOCALE`). 좁히기는 `useUiLocale` 하나다. */
const uiLocale = useUiLocale()
const format = useFormat()
const project = useProjectStore()
const toasts = useToastStore()

const predictDataset = computed(() => readPredictDataset(project.file))

/** 예측할 파일이 붙어 있는가. */
const hasFile = computed(() => predictDataset.value !== null)

const fileInput = shallowRef<HTMLInputElement | null>(null)
const dragging = shallowRef(false)
/**
 * 지금 이 판에서 도는 일들 (architecture.md §8.10.4). **읽기와 붙이기·삭제가 겹친다** —
 * 붙이는 동안 판에 새 파일을 끌어다 놓을 수 있고, 그때 `busy`가 칸 하나면 먼저 끝난
 * 읽기가 **붙이는 중인 자물쇠를 연다.**
 */
const { busy, lock: busyLock, start, alive, retire } = useWork()
/** 아직 확정하지 않은 파일. 확정하면 비운다 - 데이터 화면·테스트 데이터와 같은 모양이다. */
const opened = shallowRef<{ document: TableDocument; fileName: string } | null>(null)
const sheetName = shallowRef<string | undefined>(undefined)
const hasHeader = shallowRef(true)
/** 읽기마다 표를 낸다 — 겹치면 마지막 것만 판에 선다 (`readFile`). */
const nextRead = latestOnly()

async function readFile(file: File): Promise<void> {
  // **붙이는 중이어도 읽는다.** 읽은 것은 판에 설 뿐 프로젝트를 안 건드린다 — 잠금은
  // 셈이 지키므로 여기서 잡아도 붙이는 중인 자물쇠가 열리지 않는다 (§8.10.4).
  const job = start()
  // **읽기가 겹치면 나중에 놓은 파일이 선다** (`latestOnly`) — 데이터 화면의 `readFile`과 같다.
  const current = nextRead()
  try {
    const bytes = await readFileBytes(file)
    const document = await openTable(bytes, file.name, { locale: uiLocale.value })
    if (!current()) return
    opened.value = { document, fileName: file.name }
    sheetName.value = document.sheetNames[0]
    hasHeader.value = true
  } catch (error) {
    if (current()) toasts.pushError(error)
  } finally {
    job.done()
  }
}

/**
 * 파일 고르기 창을 연다. **바가 부른다** — 누르는 것은 전부 화면 위 동작 바에 모이는데
 * (architecture.md §8.13.1 "동작 바는 세 경로가 함께 쓴다"), 바는 판이 그리므로 여기
 * 상태에 손이 닿지 않는다. 파일에 얽힌 것(고르는 중인 시트, 머리글 여부, 읽는 중인지)이
 * 전부 이 컴포넌트에 있어서 **상태를 위로 올리는 대신 손잡이를 내준다.**
 */
function pickFile(): void {
  fileInput.value?.click()
}

function onPick(event: Event): void {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  // 같은 파일을 다시 고를 수 있어야 한다. 값을 비우지 않으면 change가 다시 안 뜬다.
  input.value = ''
  if (file) void readFile(file)
}

function onDrop(event: DragEvent): void {
  dragging.value = false
  const file = event.dataTransfer?.files[0]
  if (file) void readFile(file)
}

/**
 * 붙인다. **`applyTestDataset`과 결정적으로 다르다 - 실험을 지우지 않는다.** 예측
 * 데이터는 점수에 영향을 주지 않으므로 확인 대화상자도 없다 - 되돌릴 수 없는 조작이
 * 아니다.
 */
async function apply(): Promise<void> {
  const source = opened.value
  const file = project.file
  if (!source || !file || busy.value) return

  const job = start()
  /** 개정이 실제로 앉았는가. **아래 `finally`의 판정 근거다.** */
  let seated = false
  try {
    const imported = importTable(source.document, sheetName.value)
    // 읽는 동안 파일이 달라졌을 수 있다 — 지금 파일에 얹는다 (architecture.md §8.10.3).
    await project.save((live) => {
      const applied = applyPredictDataset(live, imported, {
        fileName: source.fileName,
        hasHeader: hasHeader.value,
        now: new Date().toISOString(),
        requiredColumns: props.fields.map((field) => field.name),
      })
      // **여기까지 왔으면 앉는다.** 위 호출은 열이 없으면 던지고, 그때는 안 앉는다.
      seated = true
      return applied.project
    })

    toasts.push('success', 'predict.tabular.fileApplied')
  } catch (error) {
    toasts.pushError(error)
  } finally {
    /**
     * **앉았을 때만 판을 접는다** (architecture.md §8.10.4, 2026-09-02 R23 B-1).
     *
     * 갈래가 셋이다. **저장이 쿼터로 거절돼도 정본은 이미 앉아 있다** — 스토어는 쓰기가
     * 던져도 `file.value`를 먼저 바꾼다(`stores/project.ts`). 그때 판이 남으면 다시 눌러
     * 같은 일이 한 번 더 돌고 같은 알림은 `same()`이 합쳐 아무것도 안 바뀐 것처럼 보인다.
     *
     * **그렇다고 어느 길로 끝나든 접는 것은 아니다.** `applyPredictDataset`은 **필요한
     * 열이 없으면 던지고** 그때는 아무것도 안 앉는다 — 판을 접으면 학생은 시트나 머리글을
     * 고칠 자리를 잃고 파일을 다시 고른다 (R23 재감사 B-1).
     *
     * **그래서 개정 함수 안에서 표시를 세운다.** `project.file`이 바뀌었는지로 재면
     * 자동 저장이나 다른 화면의 쓰기가 그 판정을 흔든다.
     */
    if (seated) clearIfHeld(opened, source)
    job.done()
  }
}

async function remove(): Promise<void> {
  const file = project.file
  if (!file || busy.value) return

  const job = start()
  try {
    await project.save((live) => removePredictDataset(live, new Date().toISOString()).project)
  } catch (error) {
    toasts.pushError(error)
  } finally {
    job.done()
  }
}

/** 파일의 모든 행. 칸 이름 -> 값이라 `inputVector`에 그대로 넣을 수 있는 모양이다. */
const rows = computed<Record<string, string>[]>(() => {
  const table = predictDataset.value
  if (!table) return []
  return rowValues(table)
})

/**
 * 한 판에 세울 행 수. **상한을 껐으면 한 판에 전부다** (`limits-switch.ts`).
 *
 * 판을 나눈 이유가 보기 좋으라고가 아니라 **연산 억제**라, 끄기로 한 사람에게는
 * 나눌 이유가 사라진다.
 */
const pageSize = computed(() => pageSizeOf(predictPageSize(), rows.value.length))

const totalPages = computed(() => Math.max(1, Math.ceil(rows.value.length / pageSize.value)))
const page = shallowRef(0)

const pageRows = computed(() => {
  const start = page.value * pageSize.value
  return rows.value.slice(start, start + pageSize.value)
})

const showFeatures = shallowRef(false)

/**
 * 파일에 없는데 어느 모델이 보는 열들. **비어 있지 않으면 그 모델의 칸이 전부 빈다** -
 * `predictPage`가 같은 판정을 (모델마다) 하고 `PREDICT_DATASET_COLUMN_MISSING`을 준다.
 *
 * **화면이 조용히 빈 표를 보여주면 안 되므로 여기서 한 번 더 센다.** 답이 없는 칸은
 * 원래 빈 칸이라(사유로 꺼진 모델, 빈 값이 있는 행) 표만 봐서는 무슨 일이 났는지 알
 * 수 없는데, 이 경우는 **파일 하나를 다시 올리면 전부 풀리는 상태**라 말해 줄 값어치가
 * 있다. 파일을 붙인 뒤에 특성을 바꿔 재학습하면 여기로 온다
 * (open-decisions.md "붙일 때 본 것을 예측 직전에 다시 본다").
 */
const missingColumns = computed(() => {
  const available = new Set(predictDataset.value?.columns ?? [])
  const missing = new Set<string>()
  for (const model of props.models) {
    if (model.reason) continue
    const preprocessor = props.preprocessors.get(model.experiment.id)
    if (!preprocessor) continue
    for (const column of preprocessor.columns) {
      if (!available.has(column.name)) missing.add(column.name)
    }
  }
  return [...missing]
})

/**
 * 같은 알고리즘이 실행 방법만 다르게 둘 이상 있으면 뒤에 실행 방법을 괄호로 붙인다
 * (open-decisions.md "일괄 예측은 `행 × 모델` 매트릭스다"). `predict.modelName`이
 * 이미 "{algorithm} · {runtime}" 모양이므로 그 값을 그대로 괄호 안에 쓴다.
 */
const modelNames = computed(() => {
  const algorithmOf = (model: PredictableModel) => t(`algorithms.${model.run.algorithm}`)
  const counts = new Map<string, number>()
  for (const model of props.models) {
    const name = algorithmOf(model)
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return props.models.map((model) => {
    const algorithm = algorithmOf(model)
    if ((counts.get(algorithm) ?? 0) <= 1) return algorithm
    const runtime = t(whereTrainedKeyOf(model.run))
    return `${algorithm} (${runtime})`
  })
})

/**
 * 페이지 캐시. **서명이 바뀌면 통째로 버린다** (architecture.md §8.13.1) - 파일·모델
 * 선택·전처리 설정 중 하나라도 바뀌면 이전 페이지의 답은 다른 것을 잰 값이다.
 */
const pageCache = shallowRef<{ signature: string; pages: Map<number, Answer[][]> }>({
  signature: '',
  pages: new Map(),
})

/**
 * 캐시를 버려야 하는 조건. **판 크기가 여기 들어 있다** — 상한을 풀면 판 크기가 바뀌고,
 * 캐시의 열쇠가 쪽 번호라 같은 번호가 다른 행을 가리킨다. 아래 감시자가 이 서명이
 * 바뀔 때 캐시를 버리고, **파일이나 판 크기가 바뀌었으면 첫 쪽으로 보낸다** — 모델만
 * 바뀌었으면 그 쪽에 남는다.
 */
const signature = computed(() =>
  predictPageSignature(project.file?.predictDataset?.hash ?? '', props.models, pageSize.value),
)

/**
 * 참조형 모델의 훈련 행. **실험당 한 번만 만든다** - 페이지를 넘길 때마다 훈련 데이터
 * 전체를 다시 전처리하면 저사양 학교 PC에서 느껴질 정도로 비싸다. 서명이 바뀌면
 * (모델 선택이 바뀌면) 함께 버린다 - 유효하지 않은 실험을 계속 들고 있을 이유가 없다.
 */
let trainingRowContexts = new Map<string, LoadContext>()

function contextFor(model: PredictableModel, preprocessor: Preprocessor): LoadContext {
  const seen = trainingRowContexts.get(model.experiment.id)
  if (seen) return seen
  const context: LoadContext = props.dataset
    ? { trainingRows: trainingRowsFor(model.experiment, preprocessor, props.dataset) }
    : {}
  trainingRowContexts.set(model.experiment.id, context)
  return context
}

/**
 * 로드해 둔 predict 함수들. **서명이 같으면 다시 안 만든다.**
 *
 * 없으면 페이지를 넘길 때마다(그리고 내려받을 때는 페이지 수만큼) 모델 JSON을 전부
 * 다시 파싱하고 `loadModel`을 다시 부른다 - 50페이지 × 모델 5개면 250번이다. 페이지를
 * 끊은 이유가 애초에 연산 억제인데(limits.ts의 `PREDICT_PAGE_SIZE`) 그 자리에서 도로
 * 까먹는 셈이다.
 */
interface LoadedModels {
  readonly predictors: Map<string, Predict>
  /** 확률을 내는 모델만 들어 있다 (mlpx-spec.md §5.4). */
  readonly probaModels: Map<string, ProbaModel>
}

let predictorCache: { signature: string; loaded: LoadedModels } | null = null

function predictorsFor(): LoadedModels {
  if (predictorCache?.signature === signature.value) return predictorCache.loaded
  const loaded = loadPredictors()
  predictorCache = { signature: signature.value, loaded }
  return loaded
}

/** predict 함수들을 로드한다. 모델 바이트를 zip에서 꺼내는 것은 이 화면의 일이다. */
function loadPredictors(): LoadedModels {
  const file = project.file
  const predictors = new Map<string, Predict>()
  const probaModels = new Map<string, ProbaModel>()
  if (!file) return { predictors, probaModels }

  for (const model of props.models) {
    const preprocessor = props.preprocessors.get(model.experiment.id)
    const path = model.run.model?.path
    const bytes = path === undefined ? undefined : file.models.get(path)
    if (!preprocessor || bytes === undefined) continue
    try {
      const interpreter = interpreterFor(model.run.model?.format ?? '')
      const context = interpreter?.needsTrainingRows ? contextFor(model, preprocessor) : {}
      const payload: unknown = JSON.parse(new TextDecoder().decode(bytes))
      predictors.set(model.run.id, loadModel(payload, context))
      // 확률을 못 내는 형식이면 null이다. **여기서도 형식 이름을 보지 않는다.**
      const proba = loadModelProba(payload, context)
      if (proba) probaModels.set(model.run.id, proba)
    } catch {
      // predictPage가 이 run을 predictors에서 못 찾으면 MODEL_FILE_INVALID 칸을 준다.
    }
  }
  return { predictors, probaModels }
}

/**
 * 쪽을 계산하거나 내려받는 중인가. **작업 상태에서 온다** (`useWork`, 결정문 65 ③) — 전에는 손으로
 * 켜고 끄는 깃발이었다. 읽기·붙이기(`busy`)와 따로 세는 것은 둘이 겹치기 때문이다.
 */
const pageWork = useWork()
const computing = pageWork.busy
onBeforeUnmount(pageWork.retire)

/**
 * 바의 버튼과 필터가 받는 잠금 — **읽거나 붙이거나 계산하는 동안이다.** 판(`TabularPredictPanel`)이
 * 노출된 이 값을 그대로 건넨다. 전에는 `busy`·`computing` 두 boolean을 내주고 판이 조합했다 —
 * 그 길로는 어떤 조건이든 "바쁨"으로 넣을 수 있었다(결정문 65의 감사가 찾은 옆길).
 */
const lock = computed(() => anyLock(busyLock.value, pageWork.lock.value))

/**
 * 아직 이 화면에 있는가. **가름은 그 계산이 무엇을 내놓느냐다** - 화면에 보이려고 도는
 * 것(`goToPage`)은 떠나면 멈추고, **파일로 나가려고 도는 것(`downloadAction`)은 끝까지
 * 간다.** 학생이 [내려받기]를 눌렀는데 조용히 아무 파일도 안 나오면 그건 버튼이 고장난
 * 것으로 읽힌다 (같은 이유로 아래 catch가 오류를 삼키지 않는다).
 */
onBeforeUnmount(retire)

/**
 * 쪽 넘김 버튼의 잠금. **계산 중(작업 상태)과 끝에 닿음(등록부의 `pageFirst`·`pageLast`)을 잇는다**
 * (`@/locks`, 결정문 65 ③). 템플릿에서 조립하지 않는다.
 */
const atFirstPage = computed(() =>
  anyLock(pageWork.lock.value, lockFor('pageFirst', { page: page.value })),
)
const atLastPage = computed(() =>
  anyLock(pageWork.lock.value, lockFor('pageLast', { page: page.value, pages: totalPages.value })),
)

/** 이 페이지가 캐시에 없으면 계산해 채운다. */
async function ensurePage(index: number): Promise<Answer[][]> {
  if (pageCache.value.signature !== signature.value) {
    pageCache.value = { signature: signature.value, pages: new Map() }
  }
  const cached = pageCache.value.pages.get(index)
  if (cached) return cached

  const start = index * pageSize.value
  const slice = rows.value.slice(start, start + pageSize.value)
  if (slice.length === 0) return []

  // 열 목록을 함께 넘긴다 - 행의 키로는 "열이 없다"와 "값이 다 비었다"가 안 갈린다.
  const { predictors, probaModels } = predictorsFor()
  const result = predictPage(
    props.models,
    slice,
    props.preprocessors,
    predictors,
    probaModels,
    predictDataset.value?.columns ?? [],
  )

  const pages = new Map(pageCache.value.pages)
  pages.set(index, result)
  pageCache.value = { signature: signature.value, pages }
  return result
}

/**
 * `watch`는 감시자 안에서 부를 때의 이름이다 (`@/locks`의 `WATCH_WRITES` — 표가 바뀌면 판이 쪽을
 * 다시 계산한다). 단추에서 부를 때는 없다.
 *
 * **쪽 수 안의 번호만 받는다** — 단추는 `turn`(등록부의 `turnPage`)을, 감시자는 쪽 수 안으로 당긴
 * 번호를 넘긴다. 범위를 여기서 따로 재지 않는다(0.30.0 배포 승인 감사 C-7 — 다른 네 자리와 같은 칸).
 */
async function goToPage(index: number, watch?: WatchWriteId): Promise<void> {
  const job = pageWork.start(watch === undefined ? undefined : { watch })
  try {
    page.value = index
    // **켜 놓은 `computing`이 화면에 서고 나서 계산한다** (`screen.ts`). `ensurePage`는
    // 안에 `await`가 하나도 없고 `predictPage`도 완전한 동기 함수라, 양보하지 않으면
    // 꺼짐이 그려지기 전에 계산이 끝난다 - 그동안 쌓인 클릭이 전부 한 번씩 더 돈다.
    await yieldToScreen()
    if (!alive()) return
    await ensurePage(index)
  } catch (error) {
    // 쪽을 넘기다 터지면 화면이 그 자리에 멈춘다. 무엇이 잘못됐는지는 말해야 한다.
    toasts.pushError(error)
  } finally {
    job.done()
  }
}

/** 쪽 넘김 단추. **누르는 쪽에서도 잠금과 같은 칸으로 멈춘다** (`@/locks`의 `turnPage`, 결정문 65). */
function turn(step: -1 | 1): Promise<void> {
  return goToPage(turnPage(page.value, step, totalPages.value))
}

/**
 * 값마다 다른 글자색. `AnswerList.vue`와 같은 팔레트(architecture.md §8.13.1)이지만
 * **팔레트를 공유하진 않는다** - `PredictView.vue`에서 이 화면과 `AnswerList`는
 * `v-if`/`v-else`로 갈려 동시에 안 보이므로, 같은 값이 두 화면에서 같은 색일 이유가
 * 없다. 그래서 여기서 따로, 뜰 때 한 번만 정한다.
 *
 * **차례는 거리가 정한다** (#18, `palette.ts`). 1,2,3…으로 주면 값이 넷일 때
 * chart-1과 chart-4가 어두운 배색에서 ΔE2000으로 9.3까지 붙는다. **여기는
 * `INK_ORDERS`다** - 표는 배경을 안 칠하고 글자색만 쓰므로 진한 색만 본다.
 */
const CHART_CLASSES = reorder(
  [
    'text-chart-1',
    'text-chart-2',
    'text-chart-3',
    'text-chart-4',
    'text-chart-5',
    'text-chart-6',
    'text-chart-7',
  ],
  pickOrder(INK_ORDERS),
)

/**
 * 값 -> 색 인덱스. **등수(개수 순)가 아니라 처음 본 순서다** - 왜인지, 일곱 개를
 * 넘으면 어떻게 되는지는 `assignAnswerColors`(`ml/predict.ts`)에 있다.
 */
const colorAssignments = shallowRef<ReadonlyMap<Prediction, number>>(new Map())

/**
 * 서명이 바뀌면(파일이 바뀌거나 보이는 모델이 바뀌면) 캐시와 훈련 행 캐시를 버리고
 * 첫 페이지를 다시 계산한다. **처음 보일 때도 돈다** (`immediate`) - 그래야 파일이
 * 이미 붙어 있는 프로젝트를 열었을 때도 표가 비어 있지 않다.
 *
 * **색 배정도 여기서 같이 비운다.** 다른 파일·다른 모델이면 값의 세계 자체가
 * 바뀐 것이라 이전 배정을 들고 있을 이유가 없다.
 *
 * **쪽 번호는 행이 바뀔 때만 첫 쪽으로 간다** (`open-decisions.md` 55 표의 8, R38-D55 C-8).
 * 보이는 모델만 바꾸면 행은 그대로라 같은 쪽의 답을 다시 셀 뿐이다 — 거기서 첫 쪽으로
 * 보내면 학생이 보던 행을 다시 찾아가야 한다. 파일이나 판 크기가 바뀌면 같은 번호가
 * 다른 행이므로 첫 쪽이다.
 */
let rowsKey: string | null = null
watch(
  signature,
  () => {
    pageCache.value = { signature: signature.value, pages: new Map() }
    trainingRowContexts = new Map()
    predictorCache = null
    colorAssignments.value = new Map()
    const nextKey = `${project.file?.predictDataset?.hash ?? ''}|${pageSize.value}`
    const keep = rowsKey === nextKey ? Math.min(page.value, totalPages.value - 1) : 0
    rowsKey = nextKey
    void goToPage(keep, 'batchPage')
  },
  { immediate: true },
)

const currentAnswers = computed(() => pageCache.value.pages.get(page.value) ?? [])

/**
 * 페이지가 새로 계산될 때마다 그 안에서 처음 보는 값에만 색을 배정한다. **이미
 * 배정된 값은 안 건드린다** - 그래야 페이지를 앞뒤로 오가도 같은 값이 같은 색이다.
 */
watch(currentAnswers, (rows) => {
  colorAssignments.value = assignAnswerColors(
    props.models,
    rows,
    colorAssignments.value,
    CHART_CLASSES.length,
  )
})

/**
 * 셀 글자색. 판정(분류인지, 색이 배정된 값인지)은 `cellColorIndex`가 한다
 * (`ml/predict.ts`) - 화면은 그 등수를 팔레트 배열의 자리로 바꾸기만 한다.
 */
function cellColorClass(model: PredictableModel, value: Prediction | undefined): string {
  const index = cellColorIndex(model, value, colorAssignments.value)
  return index === null ? '' : (CHART_CLASSES[index] ?? '')
}

/**
 * 답 하나를 표에 쓸 문자열로. 수치는 언어에 맞게, 아직 없으면 빈 칸이다.
 *
 * **확률을 내는 모델은 그 답의 확신을 괄호로 붙인다** (mlpx-spec.md §5.4) —
 * `FALSE (100%)`. 열을 따로 세우지 않는 이유는 모델이 여럿이면 정작 비교할 열이 화면
 * 밖으로 밀리기 때문이다. **내려받는 파일에서는 반대로 열을 나눈다**
 * (`predictDownloadGrid`) — 저기는 데이터이고 여기는 눈이다.
 *
 * 붙는 숫자는 **답으로 나온 범주의 확률**이지 최댓값이 아니다 (`chosenProbability`).
 */
/** 답을 못 낸 칸에 두는 글자. **빈 칸과 눈으로 갈려야 한다.** */
const FAILED_CELL = '—'

/**
 * 지금 쪽에서 실제로 난 실패 사유들. **같은 코드는 한 줄로 모은다** — 500행 중 300행이
 * 같은 이유면 그 문장이 300번 서는 것은 설명이 아니라 벽이다.
 *
 * 문장은 에러 코드의 것을 그대로 쓴다 (`errorMessageKey`). 한 줄 예측이 쓰는 것과 같은
 * 문장이라, **같은 실패가 경로에 따라 다르게 보이지 않는다.**
 */
const failureReasons = computed(() => {
  const seen = new Map<ClientErrorCode, Record<string, unknown>>()
  for (const row of currentAnswers.value) {
    for (const answer of row) {
      if (answerState(answer) !== 'failed' || !answer?.failure) continue
      if (!seen.has(answer.failure.code)) seen.set(answer.failure.code, answer.failure.params)
    }
  }
  return [...seen].map(([code, params]) => t(errorMessageKey(code), { ...params }))
})

/**
 * 지금 쪽에서 **학습 때 못 본 값**이 든 열들 (open-decisions.md 72). 칸에는 표지만 두고 어느
 * 열인지는 표 아래 한 번 말한다 — 실패 사유(`failureReasons`)와 같은 까닭이다. 판정은
 * `predictPage`가 답에 붙인 `unseen`이고 여기서는 모으기만 한다. **답과 내려받는 파일은 그대로다.**
 */
const unseenColumns = computed(() => {
  const seen = new Set<string>()
  for (const row of currentAnswers.value) {
    for (const answer of row) for (const name of answer?.unseen ?? []) seen.add(name)
  }
  return [...seen]
})

function cellText(answer: Answer | undefined): string {
  const value = answer?.value
  /**
   * **실패한 칸과 빈 칸을 가른다** (V11 R2 감사 B-10). 전에는 넷이 같은 빈 칸이었다 —
   * 사유로 꺼진 모델, 빈 값이 있어 못 푼 행, 열이 없어 못 푼 칸, 답을 안 낸 칸.
   * 이유는 표 아래가 말한다 (`failureReasons`).
   */
  if (value === undefined) return answerState(answer) === 'failed' ? FAILED_CELL : ''
  const text = typeof value === 'number' ? format.prediction(value) : value

  const ratio = chosenProbability(answer)
  return ratio === null
    ? text
    : t('predict.tabular.cellWithProbability', { value: text, percent: format.percent(ratio) })
}

/**
 * 내려받는다. **전체 행이다 - 지금 보이는 페이지가 아니다** (open-decisions.md
 * "일괄 예측은 `행 × 모델` 매트릭스다"). 아직 계산 안 한 페이지는 여기서 마저 계산한다.
 */
async function downloadAction(): Promise<void> {
  const job = pageWork.start()
  try {
    // 여기는 **전체 쪽**을 돈다. 쪽마다 비켜 주지 않으면 500행짜리 파일에서 화면이
    // 통째로 멎고, 학생은 도구가 멈춘 것으로 읽는다.
    await yieldToScreen()
    const answers: Answer[][] = []
    for (let index = 0; index < totalPages.value; index += 1) {
      // **인자로 펼치지 않는다** (2026-09-01 감사 A-2). 상한을 끄면 판 크기가 곧 행
      // 수라 이 한 줄이 파일 전체를 함수 인자로 만든다 — 12만 행 언저리에서 `RangeError`가
      // 나고, 학생이 보는 것은 영어 원문이 붙은 알림이다 (`ml/split.ts`의 `appendAll`).
      for (const row of await ensurePage(index)) answers.push(row)
      await yieldToScreen()
    }

    // **확률 열은 실제로 확률을 낸 모델에만 선다.** 캐시는 위 ensurePage가 이미 채웠다.
    const { probaModels } = predictorsFor()
    const probabilityNames = props.models.map((model, index) =>
      probaModels.has(model.run.id)
        ? t('predict.tabular.probabilityColumn', { model: modelNames.value[index] ?? '' })
        : null,
    )

    const grid = predictDownloadGrid(
      props.models,
      modelNames.value,
      probabilityNames,
      t('predict.tabular.rowNumber'),
      rows.value,
      props.fields.map((field) => field.name),
      answers,
      showFeatures.value,
      /**
       * **파일에는 원값을 쓴다** (2026-09-29 감사 F C-1). 화면의 `format.prediction`은 사람이
       * 읽는 꼴이라 자리 구분 쉼표를 달고(`1,650,000.123`) 유효숫자에서 자른다 — 그 칸을 이
       * 앱에 다시 올리면 **범주 열로 읽히고**(`ml/predict.ts`의 `PREDICTION_INPUT_NOT_NUMBER`
       * 머리말이 적은 그 규칙), 한 번 자른 자릿수는 못 되돌린다. 같은 파일의 확률 열이 이미
       * 원값이다(`predictDownloadGrid`). `batch-predict-download.spec.ts`의
       * *"회귀의 답은 원값으로 실린다"*가 문다.
       */
      (value) => (typeof value === 'number' ? String(value) : value),
    )
    // 확장자만 갈아 끼운다. 문자열을 손으로 쓰면 확장자가 바뀌는 날 여기가 안 따라와
    // `프로젝트.mlpx.csv`가 나간다 (format.ts의 MLPX_EXTENSION).
    const exported = project.file ? projectFileName(project.file.document.manifest) : null
    const name =
      exported === null ? 'predict.csv' : `${exported.slice(0, -MLPX_EXTENSION.length)}.csv`
    downloadBytes(toCanonicalCsv(grid), name)
  } catch (error) {
    // **여기서 잡아 알린다.** 한때 전역 오류 손잡이가 없어 던진 것이 아무 데도 안 갔고, 학생은
    // [내려받기]를 눌렀는데 아무 일도 안 일어나는 것만 봤다 (V11 R4 C-4). 전역 처리기
    // (`app-errors.ts`)는 부르는 쪽이 이 거절을 Vue에 돌려줄 때만 받으므로 그것에 기대지 않는다.
    toasts.pushError(error)
  } finally {
    job.done()
  }
}

/** 고르던 파일을 물린다. */
function cancelPick(): void {
  opened.value = null
}

function setSheet(name: string): void {
  sheetName.value = name
}

function setHasHeader(value: boolean): void {
  hasHeader.value = value
}

/**
 * 바에 내주는 손잡이. **`hasFile`도 함께 준다** — 판이 프로젝트에서 직접 읽을 수도
 * 있지만, 그러면 "파일이 붙었는가"를 두 곳이 각자 판정하게 된다.
 *
 * **v-model 대신 설정 함수를 준다.** 노출된 ref는 읽을 때만 벗겨지고 쓰는 쪽은
 * 보장되지 않는다.
 *
 * **이 목록이 더 길어지면 경계가 잘못된 것이다** — 그때는 파일 고르기 상태를 컴포저블로
 * 빼서 판이 들고 이 컴포넌트가 props로 받아야 한다.
 */
defineExpose({
  pickFile,
  remove,
  download: downloadAction,
  apply,
  cancelPick,
  setSheet,
  setHasHeader,
  busy,
  computing,
  lock,
  hasFile,
  opened,
  sheetName,
  hasHeader,
})
</script>

<template>
  <div class="flex flex-col gap-5">
    <!--
      **설명 줄이 없다.** 같은 말을 세 군데서 했다 — 위 양자택일의 딸림 문장, 여기, 그리고
      아직 파일이 없을 때의 빈 상태. 남은 둘은 각자 다른 상태에서만 뜨는데 이 줄은 파일이
      붙은 뒤에도 "불러오세요"라고 말하고 있었다.
    -->
    <h3 v-if="props.part === undefined" class="text-lg font-bold">
      {{ t('predict.tabular.tableTitle') }}
    </h3>

    <!-- 이미 붙어 있고, 새로 고르는 중이 아니다. -->
    <div
      v-if="project.file?.document.settings.data.predictDataset && !opened"
      class="flex flex-wrap items-center gap-x-4 gap-y-2"
    >
      <span
        class="max-w-56 truncate font-bold text-ink"
        :title="
          typeof project.file.document.settings.data.predictDataset.originalFileName === 'string'
            ? project.file.document.settings.data.predictDataset.originalFileName
            : undefined
        "
      >
        {{ project.file.document.settings.data.predictDataset.originalFileName }}
      </span>
      <!-- 이름은 배지, 값은 plaintext (§8.16). 파일 이름은 그 자체가 값이라 배지가 없다. -->
      <span class="flex items-baseline gap-1.5">
        <AppBadge>{{ t('meta.tabular.rows') }}</AppBadge>
        <span class="font-bold tabular-nums text-ink">{{
          format.count(predictDataset?.rows.length ?? 0)
        }}</span>
      </span>
    </div>

    <!-- 아직 안 붙었거나, 다른 파일로 바꾸는 중이다. -->
    <template
      v-if="
        props.part !== 'answers' && (!project.file?.document.settings.data.predictDataset || opened)
      "
    >
      <!-- 고르는 중일 때는 안 그린다. 그때 눌러야 하는 것은 바의 [이 데이터 사용]이다. -->
      <div
        v-if="!opened"
        class="rounded-panel border-2 border-dashed p-4 text-center transition-colors"
        :class="dragging ? 'border-brand bg-brand-soft' : 'border-line-strong'"
        @dragover.prevent="dragging = true"
        @dragleave="dragging = false"
        @drop.prevent="onDrop"
      >
        <AppButton variant="secondary" :lock="busyLock" @click="fileInput?.click()">
          {{ busy ? t('data.tabular.reading') : t('data.tabular.choose') }}
        </AppButton>
        <p class="mt-1.5 text-ink-faint">{{ t('data.tabular.dropHint') }}</p>
      </div>
    </template>

    <input ref="fileInput" type="file" :accept="TABULAR_ACCEPT" class="hidden" @change="onPick" />

    <!-- 아직 파일이 없다. -->
    <div
      v-if="!predictDataset && !(props.part && opened)"
      class="rounded-panel border border-line bg-surface-sunken p-4"
    >
      <p class="font-bold text-ink-soft">{{ t('predict.tabular.fileEmptyReason') }}</p>
      <p class="mt-1 text-ink-faint">{{ t('predict.tabular.fileEmptyNext') }}</p>
    </div>

    <template v-else-if="predictDataset && props.part !== 'file'">
      <label class="flex cursor-pointer items-center gap-2">
        <input v-model="showFeatures" type="checkbox" class="size-4 shrink-0 accent-brand" />
        <span class="font-bold">{{ t('predict.tabular.showFeatures') }}</span>
      </label>

      <p v-if="computing" class="text-ink-soft">{{ t('predict.tabular.computing') }}</p>

      <p
        v-if="missingColumns.length > 0"
        class="rounded-panel border border-danger/30 bg-danger-soft p-3 font-bold text-ink"
      >
        {{ t('client.PREDICT_DATASET_COLUMN_MISSING', { columns: nameList(missingColumns) }) }}
      </p>

      <!--
        **저장소의 다른 표와 같은 상자다** (§8.9). 여기만 `<table>`을 손으로 짜고 넘칠
        때의 처리와 머리글 색을 따로 붙이고 있었다 — 그러면 `ui-rules`가 표를 지키려고
        쓴 검사가 이 표만 못 본다(그 검사는 `<AppTable`을 훑는다).

        **줄무늬는 여기 남는다.** `data-table`로 올리면 나머지 여덟 자리가 함께 칠해지는데,
        그중 둘은 평평한 줄 배경 위에 자기 색을 얹는다(혼동행렬의 대각선, 결과 표의 고른
        줄). 저장소에서 줄무늬를 쓰는 표는 이것 하나다.

        **칸 색칠도 그대로다.** `AppTable`은 `<slot />`만 두므로 `:class`에 손대지 않는다 —
        혼동행렬이 대각선을 칠하는 것과 같은 기법이다.
      -->
      <AppTable>
        <thead>
          <tr>
            <th class="min-w-20">{{ t('predict.tabular.rowNumber') }}</th>
            <template v-if="showFeatures">
              <!--
                학생의 열 이름은 줄을 바꾼다 - 이유는 `results/panels/ClusterResultPanel.vue`의
                요약 표 머리에 있다.
              -->
              <th
                v-for="field in props.fields"
                :key="field.name"
                class="min-w-32 whitespace-normal"
              >
                {{ field.name }}
              </th>
            </template>
            <th v-for="(model, index) in props.models" :key="model.run.id" class="min-w-40">
              <span class="flex flex-col">
                <span>{{
                  props.experimentNames.get(model.experiment.id) ?? model.experiment.id
                }}</span>
                <span class="font-normal text-ink-faint">{{ modelNames[index] }}</span>
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(row, rowIndex) in pageRows"
            :key="page * pageSize + rowIndex"
            class="odd:bg-surface even:bg-surface-sunken"
          >
            <td class="text-ink-faint">{{ format.count(page * pageSize + rowIndex + 1) }}</td>
            <template v-if="showFeatures">
              <td v-for="field in props.fields" :key="field.name">{{ row[field.name] ?? '' }}</td>
            </template>
            <td
              v-for="(model, modelIndex) in props.models"
              :key="model.run.id"
              class="font-bold"
              :class="cellColorClass(model, currentAnswers[rowIndex]?.[modelIndex]?.value)"
            >
              {{ cellText(currentAnswers[rowIndex]?.[modelIndex]) }}
              <!-- 학습 때 못 본 값이 들어간 답 (open-decisions.md 72). 어느 열인지는 표 아래가 말한다. -->
              <span
                v-if="currentAnswers[rowIndex]?.[modelIndex]?.unseen"
                class="block font-normal text-caution"
              >
                {{ t('predict.tabular.unseenMark') }}
              </span>
            </td>
          </tr>
        </tbody>
      </AppTable>

      <!--
        **답을 못 낸 칸의 이유.** 칸에는 —만 두고 문장은 여기 한 번씩 선다 (V11 R2 B-10).
        같은 이유가 300줄에서 났다고 문장이 300번 서면 그건 설명이 아니라 벽이다.
      -->
      <div v-if="failureReasons.length > 0" class="grid gap-1">
        <p class="text-base text-ink-soft">{{ t('predict.tabular.failedCellsLead') }}</p>
        <p v-for="reason in failureReasons" :key="reason" class="text-base font-medium text-danger">
          {{ reason }}
        </p>
      </div>

      <p v-if="unseenColumns.length > 0" class="text-base font-medium text-caution">
        {{ t('predict.tabular.unseenNote', { columns: nameList(unseenColumns) }) }}
      </p>

      <!-- 마법사에서는 한 쪽뿐이면 안 선다 — 바닥 줄의 이전·다음과 이름이 같다. -->
      <div
        v-if="props.part === undefined || totalPages > 1"
        class="flex items-center justify-between gap-4"
      >
        <AppButton variant="secondary" :lock="atFirstPage" :action="() => turn(-1)">
          {{ t('common.prevPage') }}
        </AppButton>
        <p class="tabular-nums text-ink-soft">
          {{ format.count(page + 1) }} / {{ format.count(totalPages) }}
        </p>
        <AppButton variant="secondary" :lock="atLastPage" :action="() => turn(1)">
          {{ t('common.nextPage') }}
        </AppButton>
      </div>
    </template>
  </div>
</template>
