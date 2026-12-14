<script setup lang="ts">
/**
 * 목업 — 학습 단계의 이미지 갈래 (#52). 앱 코드가 아니다. 개발 서버에서만 라우트가 선다.
 *
 * **실제 앱은 `views/TrainView.vue` 하나가 표와 이미지를 함께 그린다.** 그래서 이 목업도
 * `StepsMockup.vue`의 학습 단계와 같은 구조·같은 카드·같은 순서다: 숫자 칸 → 모델 고르기
 * (ModelAxes: 유형 → 모델 → 실행 방법 → [담기]) → 고른 모델(ChosenModels: 줄별 상태·이유·
 * 하이퍼파라미터). 이미지에서 다른 것은 화면이 정하지 않는다 — 등록부가 정한다.
 *   - 유형: `supportedTaskTypes('image')` — 백본이 할 줄 아는 과제만 (회귀는 목록에 없다).
 *   - 모델·실행 방법: `algorithmOptions({ dataType: 'image' })` → `modelAxes` → `lockFor('modelCard')`.
 *   - 담긴 줄: `lockFor('chosenModel')`, [학습하기]: `lockFor('train')`.
 *   - 숫자 칸: ImageTrainContext(사진 수·범주 수, 군집이면 범주 칸 없음).
 *   - 학습 중 사진 준비 문구: data/kinds.ts의 `preparingKey`·`engineStateKeys`·`engineDownloadingWithPercent`.
 *
 * 동작 바는 TrainView와 같다: 준비 중(백본·사진 세기 전부)에는 [취소](묻지 않는다), 도는 중에는 [멈추기](묻는다), 안 돌면 [학습].
 */
import {
  fact,
  panel,
  empty,
  cardTitle,
  dialogBox,
  cardHead,
  inner,
  factValue,
  chosenGrid,
} from './looks'
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import './glass.css'

import AppBadge from '@/components/AppBadge.vue'
import AppButton from '@/components/AppButton.vue'
import AppChoices, { type Choice } from '@/components/AppChoices.vue'
import AppInput from '@/components/AppInput.vue'
import AppLockZone from '@/components/AppLockZone.vue'
import { formatBytes } from '@/composables/useFormat'
import { useWork } from '@/composables/useWork'
import { lockFor, lockReasons } from '@/locks'
import { algorithmOptions, supportedTaskTypes } from '@/ml/algorithms'
import { reasonParams, type RuntimeContext } from '@/ml/backend'
import { parametersFor } from '@/ml/hyperparams'
import { modelAxes, usesTarget, type AxisChoice } from '@/ml/selection'
import type { TaskType } from '@/project/schema'
import { NO_FACTS, stepTasks } from '@/router/steps'
import MockStepFrame from './MockStepFrame.vue'

const { t, locale } = useI18n()

/* ── 상태 띠 ── */
type Prep =
  'idle' | 'absent' | 'downloading' | 'percent' | 'downloaded' | 'ready' | 'counting' | 'training'
const prep = ref<Prep>('idle')
const preps: { id: Prep; label: string }[] = [
  { id: 'idle', label: '① 학습 전' },
  { id: 'absent', label: '② 준비' },
  { id: 'downloading', label: '③ 백본 받는 중' },
  { id: 'percent', label: '④ 받는 중(비율)' },
  { id: 'downloaded', label: '⑤ 받음' },
  { id: 'ready', label: '⑥ 추출 시작' },
  { id: 'counting', label: '⑦ 사진 준비 중' },
  { id: 'training', label: '⑧ 학습 중' },
]
/** 백본을 받고 사진을 세는 동안 전부 — TrainView의 `preparingJob`. 이때는 [취소](묻지 않는다), 게이지·줄 배지 없음. */
const preparing = computed(() =>
  ['absent', 'downloading', 'percent', 'downloaded', 'ready', 'counting'].includes(prep.value),
)
/** 준비가 끝나고 모델이 도는 동안 — TrainView의 `training.running`. 이때만 [멈추기]·게이지·줄 배지. */
const running = computed(() => prep.value === 'training')
/** 준비 중이거나 도는 중 — 실제 TrainView의 `working`. [제거]·하이퍼파라미터가 이때 잠긴다. */
const working = computed(() => preparing.value || running.value)
const stopping = ref(false)
const trained = ref(false)
/** 준비·학습이 도는 동안 모델 축을 멈추는 잠금 — 실제 TrainView처럼 `useWork`의 잠금이다. 목업 띠가 일을 잡고 놓는다. */
const { lock: workingLock, start: startWork, retire } = useWork()
let job: ReturnType<typeof startWork> | null = null
function setPrep(id: Prep): void {
  prep.value = id
  const busy = id !== 'idle'
  if (busy && job === null) job = startWork()
  else if (!busy && job !== null) {
    job.done()
    job = null
  }
}
onBeforeUnmount(retire)

/* ── 유형: 실제 등록부가 사진에서 고를 수 있게 하는 것만 (TrainView `taskTypes`) ── */
const taskTypes = supportedTaskTypes('image')
const taskType = ref<TaskType | undefined>('classification')

const tasks = computed(() =>
  stepTasks(
    'train',
    {
      ...NO_FACTS,
      datasetReady: true,
      targetChosen: true,
      featuresChosen: true,
      taskTypeChosen: taskType.value !== undefined,
      algorithmsChosen: chosen.value.length > 0,
      trainingDone: trained.value,
    },
    taskType.value ?? 'classification',
    'image',
  ),
)

/** 분류는 범주 붙은 사진만, 군집은 전부 센다 — 학습이 세는 것과 같다(ImageTrainContext) */
const categories = [
  { name: '고양이', count: 24, cls: 'bg-chart-1' },
  { name: '강아지', count: 18, cls: 'bg-chart-2' },
  { name: '토끼', count: 12, cls: 'bg-chart-3' },
]
const unlabeled = 5
const photos = computed(
  () =>
    categories.reduce((s, c) => s + c.count, 0) + (taskType.value === 'clustering' ? unlabeled : 0),
)

const done = 31
const preparingText = computed(() => {
  switch (prep.value) {
    case 'counting':
      return t('meta.image.preparing', { done, total: photos.value })
    case 'percent':
      return t('meta.image.engineDownloadingPercent', { percent: '42%' })
    case 'absent':
      return t('meta.image.engineAbsent')
    case 'downloading':
      return t('meta.image.engineDownloading')
    case 'downloaded':
      return t('meta.image.engineDownloaded')
    case 'ready':
      return t('meta.image.engineReady')
    default:
      return ''
  }
})

/* ── 모델 고르기 (ModelAxes) — 판정은 실제 `algorithmOptions` → `modelAxes` → `lockFor('modelCard')` ── */
const context: RuntimeContext = {
  serverStatus: 'unavailable',
  rowCount: 59,
  dataType: 'image',
  limitsOff: false,
}
const pickedModel = ref('knn')
const engine = ref('mljs')
type Row = { algorithm: string; runtime: string; open: boolean }
const chosen = ref<Row[]>([
  { algorithm: 'knn', runtime: 'mljs', open: false },
  { algorithm: 'k_means', runtime: 'mljs', open: false },
])
const axesInput = computed(() => ({
  options: algorithmOptions(
    { dataType: 'image', taskType: taskType.value ?? 'classification' },
    context,
  ),
  algorithm: pickedModel.value,
  runtime: engine.value,
  chosen: chosen.value,
}))
const axes = computed(() => modelAxes(axesInput.value))
/** 축 칸 — 실제 ModelAxes `withReason`: 잠긴 칸은 등록부의 잠금과 이유 문장을 들고, 누르면 이유가 축 아래 한 줄로 선다(AppChoices). */
function toChoice(axis: 'algorithms' | 'runtimes', c: AxisChoice, label: string): Choice {
  const reason = cardReason(axis, c)
  return reason === null
    ? { id: c.id, label }
    : {
        id: c.id,
        label,
        lock: lockFor('modelCard', { axes: axesInput.value, axis, id: c.id }),
        reason,
      }
}
const taskChoices = computed<Choice[]>(() =>
  taskTypes.map((id) => ({ id, label: t(`taskTypes.${id}`) })),
)
const modelChoices = computed<Choice[]>(() =>
  axes.value.algorithms.map((c) => toChoice('algorithms', c, t(`algorithms.${c.id}`))),
)
const runtimeChoices = computed<Choice[]>(() =>
  axes.value.runtimes.map((c) => toChoice('runtimes', c, t(`runtimes.${c.id}`))),
)
/** 고른 실행 방법이 요구하는 준비(실제 ModelAxes `preparation`) — 축 아래 한 줄, 요구가 없으면 줄이 없다. */
const preparation = computed(() => {
  const found = axes.value.runtimes.find((one) => one.id === engine.value)?.preparation
  return found === undefined
    ? null
    : t('train.engineCost', {
        size: formatBytes(locale.value, found.bytes),
        seconds: Math.ceil(found.ms / 1000),
      })
})
function cardReason(axis: 'algorithms' | 'runtimes', c: AxisChoice): string | null {
  const reason = lockReasons(lockFor('modelCard', { axes: axesInput.value, axis, id: c.id }))[0]
  return reason === undefined || c.reason === undefined
    ? null
    : t(`client.${c.reason}`, reasonParams(c.reason, c.maxRows))
}
const addBlocked = computed(() => {
  const reason = axes.value.blocked
  if (reason === null) return null
  const c = axes.value.algorithms.find((one) => one.id === pickedModel.value)
  return reason === 'alreadyAdded'
    ? t('train.alreadyAdded')
    : t(`client.${reason}`, reasonParams(reason, c?.maxRows))
})

/* ── 고른 모델 (ChosenModels) ── */
function rowReasons(algorithm: string): readonly string[] {
  return lockReasons(lockFor('chosenModel', { row: { algorithm }, taskType: taskType.value }))
}
type ModelStatus = 'waiting' | 'starting' | 'downloading' | 'running' | 'done' | 'failed'
const STATUS_TONE: Record<ModelStatus, { accent: string; badge: string; key: string }> = {
  waiting: {
    accent: 'border-l-line-strong',
    badge: 'bg-surface-sunken text-ink-soft',
    key: 'train.modelWaiting',
  },
  downloading: {
    accent: 'border-l-brand',
    badge: 'bg-brand text-ink-invert',
    key: 'train.modelDownloading',
  },
  starting: {
    accent: 'border-l-brand',
    badge: 'bg-brand text-ink-invert',
    key: 'train.modelStarting',
  },
  running: {
    accent: 'border-l-brand',
    badge: 'bg-brand text-ink-invert',
    key: 'train.modelRunning',
  },
  done: {
    accent: 'border-l-positive',
    badge: 'bg-positive text-ink-invert',
    key: 'train.modelDone',
  },
  failed: {
    accent: 'border-l-danger',
    badge: 'bg-danger text-ink-invert',
    key: 'train.modelFailed',
  },
}
/** 안 도는 동안은 상태가 없다(지어내지 않는다). 잠긴 줄은 학습이 건너뛰므로 상태가 없다. */
function statusOf(i: number): ModelStatus | null {
  if (!running.value || rowReasons(chosen.value[i]!.algorithm).length) return null
  const firstOpen = chosen.value.findIndex((r) => !rowReasons(r.algorithm).length)
  if (i !== firstOpen) return 'waiting'
  return 'running'
}
const trainable = computed(() => chosen.value.filter((r) => !rowReasons(r.algorithm).length).length)

const TRAIN_BLOCK_KEYS: Record<string, string> = {
  NO_MODEL: 'train.nothingToTrain',
  NO_TRAINABLE_MODEL: 'train.nothingTrainable',
}
const trainLock = computed(() =>
  lockFor('train', { taskType: taskType.value, chosen: chosen.value }),
)
const trainBlockKey = computed(() => {
  const first = lockReasons(trainLock.value)[0]
  return first === undefined ? null : (TRAIN_BLOCK_KEYS[first] ?? null)
})

const input = 'rounded-field border border-line-strong bg-surface px-2 py-1 tabular-nums'
const seg = 'rounded-field px-3 py-1 font-bold'
const dialog = `fixed inset-0 z-50 m-auto w-11/12 max-w-lg ${dialogBox}`
</script>

<template>
  <div class="flex min-h-full flex-col">
    <!-- 목업 전용: 상태 전환 -->
    <div
      data-mock-strip
      class="mx-4 mt-4 flex flex-wrap items-center gap-2 rounded-field border border-dashed border-line-strong px-3 py-2 sm:mx-5"
    >
      <span class="font-bold text-ink-soft">이미지 학습</span>
      <button
        v-for="s in preps"
        :key="s.id"
        type="button"
        :class="[seg, prep === s.id ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
        @click="setPrep(s.id)"
      >
        {{ s.label }}
      </button>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <button
        type="button"
        :class="[seg, taskType === undefined ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
        @click="taskType = undefined"
      >
        유형 안 고름
      </button>
      <!-- 전부 켬: 동시에 켤 수 있는 조건부를 다 켠다. 배타적인 분기는 가장 긴 쪽 -->
      <button
        type="button"
        :class="[seg, 'text-ink-soft']"
        @click="setPrep(preps[preps.length - 1]!.id)"
      >
        전부 켬
      </button>
    </div>

    <MockStepFrame
      :title="t('steps.train.label')"
      :purpose="t('steps.train.purpose')"
      :tasks="tasks"
    >
      <template #actions>
        <!-- TrainView #end 그대로: [결과 보기](안 도는 동안) · 준비 중 [취소](묻지 않는다) · 도는 중 [멈추기](묻는다) 아니면 [학습하기] -->
        <AppButton v-if="trained && !running" variant="secondary">{{
          t('train.seeResults')
        }}</AppButton>
        <AppButton v-if="preparing" variant="secondary" @click="setPrep('idle')">{{
          t('common.cancel')
        }}</AppButton>
        <AppButton v-if="running" variant="secondary" @click="stopping = true">{{
          t('train.stop')
        }}</AppButton>
        <AppButton v-else :lock="trainLock" @click="setPrep('absent')">{{
          t('train.start')
        }}</AppButton>
      </template>

      <!-- TrainView 동작 바의 상태 줄: 준비 문구 → 진행 → 막힌 이유. 게이지는 진짜 학습 중에만(모델 단위). -->
      <template v-if="preparing || running || trainBlockKey" #below>
        <p v-if="preparing" class="min-w-0 font-bold" role="status">{{ preparingText }}</p>
        <div v-else-if="running" class="flex w-full flex-col gap-2">
          <p class="min-w-0 font-bold" role="status">
            {{ t('train.progress', { completed: 0, total: trainable }, trainable) }}
          </p>
          <div
            class="h-2 w-full overflow-hidden rounded-pill bg-surface-sunken"
            role="progressbar"
            :aria-valuenow="0"
            aria-valuemin="0"
            :aria-valuemax="trainable"
          >
            <div class="h-full w-0 rounded-pill bg-brand" />
          </div>
        </div>
        <p v-else-if="trainBlockKey" class="min-w-0 text-ink-soft">{{ t(trainBlockKey) }}</p>
      </template>

      <!-- ImageTrainContext 그대로: 사진·범주 둘(군집이면 범주 칸이 없다) -->
      <template #facts>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('meta.image.photos') }}</dt>
          <dd :class="factValue">{{ t('meta.image.countUnit', photos) }}</dd>
        </div>
        <div v-if="usesTarget(taskType)" data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('meta.image.categories') }}</dt>
          <dd :class="factValue">{{ t('meta.countUnit', categories.length) }}</dd>
        </div>
      </template>

      <!-- ═══ 모델 고르기 (ModelAxes) — StepsMockup 학습과 같은 카드·같은 순서 ═══ -->
      <section data-kind="panel" :class="panel">
        <div>
          <h3 :class="cardTitle">{{ t('train.modelsTitle') }}</h3>
          <p class="text-ink-soft">{{ t('train.modelsLead') }}</p>
        </div>
        <!-- 실제 AppLockZone(workingLock): 준비·학습이 도는 동안 흐림 + 못 누름, 문장 없음 -->
        <AppLockZone class="flex flex-col gap-4 transition-opacity" :lock="workingLock">
          <!-- supportedTaskTypes('image') — 회귀는 잠긴 카드가 아니라 목록에 없다(유형 축은 잠그지 않는다, architecture.md §10.5) -->
          <AppChoices
            class="-mt-1"
            :label="t('train.taskTitle')"
            :items="taskChoices"
            :selected="taskType"
            @pick="taskType = taskTypes.find((x) => x === $event)"
          />
          <hr class="border-t border-dashed border-line-strong" />

          <div v-if="!taskType" data-kind="empty" :class="[empty, 'border-line-strong']">
            <div>
              <p class="font-bold">{{ t('train.noTaskTypeReason') }}</p>
              <p class="text-ink-soft">{{ t('train.noTaskTypeNext') }}</p>
            </div>
          </div>
          <template v-else>
            <AppChoices
              class="-mt-1"
              :label="t('train.pickModel')"
              :items="modelChoices"
              :selected="pickedModel"
              @pick="pickedModel = $event"
            />
            <hr class="border-t border-dashed border-line-strong" />
            <AppChoices
              class="-mt-1"
              :label="t('train.pickRuntime')"
              :hint="t('train.pickRuntimeHint')"
              :items="runtimeChoices"
              :selected="engine"
              @pick="engine = $event"
            />
            <p v-if="preparation" class="text-ink-soft">{{ preparation }}</p>
            <hr class="border-t border-dashed border-line-strong" />
            <div
              class="flex flex-col items-end gap-y-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end sm:gap-x-4"
            >
              <p v-if="addBlocked" class="min-w-0 text-ink-soft">{{ addBlocked }}</p>
              <AppButton
                @click="
                  !addBlocked &&
                  chosen.push({ algorithm: pickedModel, runtime: engine, open: false })
                "
                >{{ t('train.addModel') }}</AppButton
              >
            </div>
          </template>
        </AppLockZone>
      </section>

      <!-- ═══ 고른 모델 (ChosenModels) ═══ -->
      <section data-kind="panel" :class="panel">
        <div :class="cardHead">
          <h3 :class="cardTitle">{{ t('train.chosenTitle') }}</h3>
          <span v-if="chosen.length" class="-my-1 text-ink-soft">{{
            t('train.modelSummary', chosen.length)
          }}</span>
        </div>
        <p v-if="!chosen.length" class="text-ink-soft">{{ t('train.noModelChosen') }}</p>
        <div v-if="chosen.length" data-kind="chosen-grid" :class="chosenGrid">
          <article
            v-for="(m, i) in chosen"
            :key="m.algorithm + m.runtime"
            data-kind="inner"
            class="border-l-4 bg-surface"
            :class="[inner, statusOf(i) ? STATUS_TONE[statusOf(i)!].accent : 'border-l-line']"
          >
            <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span class="-my-1 font-bold">{{ t(`algorithms.${m.algorithm}`) }}</span>
              <span
                v-if="statusOf(i)"
                class="rounded-field px-2 py-0.5 font-bold"
                :class="STATUS_TONE[statusOf(i)!].badge"
                >{{ t(STATUS_TONE[statusOf(i)!].key) }}</span
              >
              <AppBadge>{{ t(`runtimes.${m.runtime}`) }}</AppBadge>
              <!-- ChosenModels처럼: 경과 시간은 도는 줄에만, 예상 시간은 끝난 줄에서만 사라진다 -->
              <span
                v-if="!rowReasons(m.algorithm).length"
                class="-my-1 ml-auto flex items-baseline gap-x-3 text-ink-soft"
              >
                <span v-if="statusOf(i) === 'running'" class="tabular-nums">{{
                  t('train.elapsed', { minutes: 0, seconds: '12' })
                }}</span>
                <span>{{ t('train.estimateUnknown') }}</span>
              </span>
              <AppButton v-if="!working" variant="ghost" @click="chosen.splice(i, 1)">{{
                t('train.removeModel')
              }}</AppButton>
            </div>
            <!-- 줄 안의 잠긴 이유(실제 `lockFor('chosenModel')`) — 유형을 바꿔도 줄은 남는다 -->
            <p v-for="r in rowReasons(m.algorithm)" :key="r" class="text-caution">
              {{ t(`client.${r}`) }}
            </p>
            <div
              v-if="!working && parametersFor(m.runtime, m.algorithm).length"
              data-kind="inner"
              :class="inner"
              class="bg-surface-sunken"
            >
              <details :open="m.open" @toggle="m.open = ($event.target as HTMLDetailsElement).open">
                <summary class="-my-1 cursor-pointer font-bold">{{ t('train.tuning') }}</summary>
                <div class="mt-4 grid gap-3 md:grid-cols-2">
                  <label
                    v-for="p in parametersFor(m.runtime, m.algorithm)"
                    :key="p.name"
                    class="flex flex-col gap-1"
                  >
                    <span class="font-bold">{{ t(`hyperparams.${p.name}`) }}</span>
                    <span class="flex items-center gap-2">
                      <!-- 잠긴 줄의 손잡이는 값을 보이되 고칠 수 없다(실제 AppInput `readable` + 줄의 잠금) -->
                      <AppInput
                        type="number"
                        readable
                        :lock="lockFor('chosenModel', { row: m, taskType })"
                        :value="p.default"
                        :class="[input, 'w-28']"
                      />
                      <span class="text-ink-soft tabular-nums">{{
                        t('train.range', { min: p.min, max: p.max })
                      }}</span>
                    </span>
                  </label>
                </div>
              </details>
            </div>
          </article>
        </div>
      </section>
    </MockStepFrame>

    <!-- [멈추기]는 묻는다 — 끝난 모델이 남기 때문이다. [취소]는 묻지 않는다. -->
    <dialog v-if="stopping" open :class="dialog" data-solid>
      <h3 :class="cardTitle">{{ t('train.stopTitle') }}</h3>
      <p class="text-ink-soft">{{ t('train.stopNothing') }}</p>
      <div class="flex justify-end gap-2">
        <AppButton variant="secondary" @click="stopping = false">{{
          t('train.stopStay')
        }}</AppButton>
        <AppButton
          variant="danger"
          @click="
            () => {
              stopping = false
              setPrep('idle')
            }
          "
          >{{ t('train.stopGo') }}</AppButton
        >
      </div>
    </dialog>
  </div>
</template>
