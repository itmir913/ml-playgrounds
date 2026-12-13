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
 * 동작 바는 TrainView와 같다: 준비 중에는 [취소](묻지 않는다), 도는 중에는 [멈추기](묻는다), 안 돌면 [학습].
 */
import { fact, panel, choice, on, off, empty, cardTitle, dialogBox, cardHead, inner } from './looks'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import './glass.css'

import AppBadge from '@/components/AppBadge.vue'
import AppButton from '@/components/AppButton.vue'
import AppInput from '@/components/AppInput.vue'
import { formatBytes } from '@/composables/useFormat'
import { lockFor, lockReasons } from '@/locks'
import { algorithmOptions, supportedTaskTypes } from '@/ml/algorithms'
import { reasonParams, type RuntimeContext } from '@/ml/backend'
import { parametersFor } from '@/ml/hyperparams'
import { modelAxes, type AxisChoice } from '@/ml/selection'
import type { TaskType } from '@/project/schema'
import { NO_FACTS, stepTasks } from '@/router/steps'
import MockStepFrame from './MockStepFrame.vue'

const { t, locale } = useI18n()

/* ── 상태 띠 ── */
type Prep = 'idle' | 'absent' | 'downloading' | 'percent' | 'downloaded' | 'ready' | 'counting'
const prep = ref<Prep>('idle')
const preps: { id: Prep; label: string }[] = [
  { id: 'idle', label: '① 학습 전' },
  { id: 'absent', label: '② 준비' },
  { id: 'downloading', label: '③ 백본 받는 중' },
  { id: 'percent', label: '④ 받는 중(비율)' },
  { id: 'downloaded', label: '⑤ 받음' },
  { id: 'ready', label: '⑥ 추출 시작' },
  { id: 'counting', label: '⑦ 사진 준비 중' },
]
const running = computed(() => prep.value !== 'idle')
/** 백본을 받고 여는 동안 — TrainView의 `preparingJob`. 이때는 [취소]다. */
const preparing = computed(() => ['absent', 'downloading', 'percent', 'downloaded', 'ready'].includes(prep.value))
const stopping = ref(false)
const trained = ref(false)

/* ── 유형: 실제 등록부가 사진에서 고를 수 있게 하는 것만 (TrainView `taskTypes`) ── */
const taskTypes = supportedTaskTypes('image')
const taskType = ref<TaskType | undefined>('classification')

const tasks = computed(() =>
  stepTasks(
    'train',
    { ...NO_FACTS, datasetReady: true, targetChosen: true, featuresChosen: true, taskTypeChosen: taskType.value !== undefined, algorithmsChosen: chosen.value.length > 0, trainingDone: trained.value },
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
const photos = computed(() => categories.reduce((s, c) => s + c.count, 0) + (taskType.value === 'clustering' ? unlabeled : 0))
const max = Math.max(...categories.map((c) => c.count))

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
const context: RuntimeContext = { serverStatus: 'unavailable', rowCount: 59, dataType: 'image', limitsOff: false }
const pickedModel = ref('knn')
const engine = ref('mljs')
type Row = { algorithm: string; runtime: string; open: boolean }
const chosen = ref<Row[]>([
  { algorithm: 'knn', runtime: 'mljs', open: true },
  { algorithm: 'k_means', runtime: 'mljs', open: false },
])
const axesInput = computed(() => ({
  options: algorithmOptions({ dataType: 'image', taskType: taskType.value ?? 'classification' }, context),
  algorithm: pickedModel.value,
  runtime: engine.value,
  chosen: chosen.value,
}))
const axes = computed(() => modelAxes(axesInput.value))
function cardReason(axis: 'algorithms' | 'runtimes', c: AxisChoice): string | null {
  const reason = lockReasons(lockFor('modelCard', { axes: axesInput.value, axis, id: c.id }))[0]
  return reason === undefined || c.reason === undefined ? null : t(`client.${c.reason}`, reasonParams(c.reason, c.maxRows))
}
const preparation = computed(() => axes.value.runtimes.find((one) => one.id === engine.value)?.preparation)
const addBlocked = computed(() => {
  const reason = axes.value.blocked
  if (reason === null) return null
  const c = axes.value.algorithms.find((one) => one.id === pickedModel.value)
  return reason === 'alreadyAdded' ? t('train.alreadyAdded') : t(`client.${reason}`, reasonParams(reason, c?.maxRows))
})

/* ── 고른 모델 (ChosenModels) ── */
function rowReasons(algorithm: string): readonly string[] {
  return lockReasons(lockFor('chosenModel', { row: { algorithm }, taskType: taskType.value }))
}
type ModelStatus = 'waiting' | 'starting' | 'downloading' | 'running' | 'done' | 'failed'
const STATUS_TONE: Record<ModelStatus, { accent: string; badge: string; key: string }> = {
  waiting: { accent: 'border-l-line-strong', badge: 'bg-surface-sunken text-ink-soft', key: 'train.modelWaiting' },
  downloading: { accent: 'border-l-brand', badge: 'bg-brand text-ink-invert', key: 'train.modelDownloading' },
  starting: { accent: 'border-l-brand', badge: 'bg-brand text-ink-invert', key: 'train.modelStarting' },
  running: { accent: 'border-l-brand', badge: 'bg-brand text-ink-invert', key: 'train.modelRunning' },
  done: { accent: 'border-l-positive', badge: 'bg-positive text-ink-invert', key: 'train.modelDone' },
  failed: { accent: 'border-l-danger', badge: 'bg-danger text-ink-invert', key: 'train.modelFailed' },
}
/** 안 도는 동안은 상태가 없다(지어내지 않는다). 잠긴 줄은 학습이 건너뛰므로 상태가 없다. */
function statusOf(i: number): ModelStatus | null {
  if (!running.value || rowReasons(chosen.value[i]!.algorithm).length) return null
  const firstOpen = chosen.value.findIndex((r) => !rowReasons(r.algorithm).length)
  if (i !== firstOpen) return 'waiting'
  return prep.value === 'counting' ? 'running' : prep.value === 'downloading' || prep.value === 'percent' ? 'downloading' : 'starting'
}
const trainable = computed(() => chosen.value.filter((r) => !rowReasons(r.algorithm).length).length)

const TRAIN_BLOCK_KEYS: Record<string, string> = {
  NO_MODEL: 'train.nothingToTrain',
  NO_TRAINABLE_MODEL: 'train.nothingTrainable',
}
const trainLock = computed(() => lockFor('train', { taskType: taskType.value, chosen: chosen.value }))
const trainBlockKey = computed(() => {
  const first = lockReasons(trainLock.value)[0]
  return first === undefined ? null : TRAIN_BLOCK_KEYS[first] ?? null
})

const locked = 'cursor-not-allowed border-dashed border-line-strong bg-surface-sunken'
const input = 'rounded-field border border-line-strong bg-surface px-2 py-1 tabular-nums'
const seg = 'rounded-field px-3 py-1 font-bold'
const dialog = `fixed inset-0 z-50 m-auto w-[min(32rem,90vw)] ${dialogBox}`
</script>

<template>
  <div class="flex min-h-full flex-col">
    <!-- 목업 전용: 상태 전환 -->
    <div data-mock-strip class="mx-4 mt-4 flex flex-wrap items-center gap-2 rounded-field border border-dashed border-line-strong px-3 py-2 sm:mx-5">
      <span class="font-bold text-ink-soft">이미지 학습</span>
      <button v-for="s in preps" :key="s.id" type="button" :class="[seg, prep === s.id ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="prep = s.id">{{ s.label }}</button>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <button type="button" :class="[seg, taskType === undefined ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="taskType = undefined">유형 안 고름</button>
      <!-- 전부 켬: 동시에 켤 수 있는 조건부를 다 켠다. 배타적인 분기는 가장 긴 쪽 -->
      <button type="button" :class="[seg, 'text-ink-soft']" @click="prep = preps[preps.length - 1]!.id">전부 켬</button>
    </div>

    <MockStepFrame
      holds-below
      :title="t('steps.train.label')"
      :purpose="t('steps.train.purpose')"
      :tasks="tasks"
      :task="running ? t('train.progress', { completed: 0, total: trainable }, trainable) : undefined"
    >
      <template #actions>
        <!-- 준비 중에는 [취소]만(TrainView의 preparingJob, 묻지 않는다). 도는 중에는 [멈추기](묻는다). -->
        <AppButton v-if="preparing" variant="secondary" @click="prep = 'idle'">{{ t('common.cancel') }}</AppButton>
        <AppButton v-else-if="running" variant="secondary" @click="stopping = true">{{ t('train.stop') }}</AppButton>
        <template v-else>
          <AppButton v-if="trained" variant="secondary">{{ t('train.seeResults') }}</AppButton>
          <AppButton :lock="trainLock" @click="prep = 'absent'">{{ t('train.start') }}</AppButton>
        </template>
      </template>

      <!-- TrainView #below: 게이지는 모델 단위. 준비 중에는 막대가 없다. 학습 전에는 [학습하기]를 막는 이유. -->
      <template v-if="(running && !preparing) || (!running && trainBlockKey)" #below>
        <div
          v-if="running"
          class="h-2 w-full overflow-hidden rounded-pill bg-surface-sunken"
          role="progressbar"
          :aria-valuenow="0"
          aria-valuemin="0"
          :aria-valuemax="trainable"
          :aria-label="t('train.progress', { completed: 0, total: trainable }, trainable)"
        >
          <div class="h-full w-0 rounded-pill bg-brand" />
        </div>
        <p v-else-if="trainBlockKey" class="flex items-center gap-2 text-ink-soft">🔒 {{ t(trainBlockKey) }}</p>
      </template>

      <!-- ImageTrainContext — 군집이면 범주 칸이 없다 -->
      <template #facts>
        <div data-kind="fact" :class="fact"><dt class="text-ink-soft">{{ t('meta.image.photos') }}</dt><dd class="text-2xl font-bold tabular-nums">{{ t('meta.image.countUnit', photos) }}</dd></div>
        <div v-if="taskType !== 'clustering'" data-kind="fact" :class="fact"><dt class="text-ink-soft">{{ t('meta.image.categories') }}</dt><dd class="text-2xl font-bold tabular-nums">{{ t('meta.countUnit', categories.length) }}</dd></div>
        <div data-kind="fact" :class="fact"><dt class="text-ink-soft">{{ t('train.taskTitle') }}</dt><dd class="text-2xl font-bold">{{ taskType ? t(`flow.task.${taskType}`) : t('meta.none') }}</dd></div>
        <div data-kind="fact" :class="fact"><dt class="text-ink-soft">{{ t('train.chosenTitle') }}</dt><dd class="text-2xl font-bold tabular-nums">{{ t('meta.countUnit', chosen.length) }}</dd></div>
        <div data-kind="fact" :class="fact"><dt class="text-ink-soft">{{ t('meta.image.backbone') }}</dt><dd class="text-2xl font-bold">MobileNet</dd></div>
      </template>

      <!-- 학습 중: 사진 준비 문구 (data/kinds.ts의 engineStateKeys·preparingKey) -->
      <section v-if="running" data-kind="panel" :class="panel" role="status">
        <div class="flex items-center gap-3">
          <span class="size-6 shrink-0 overflow-hidden" aria-hidden="true"><svg viewBox="0 0 24 24" class="size-6 animate-spin text-brand"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="3" stroke-dasharray="40 20" /></svg></span>
          <p class="font-bold break-keep">{{ preparingText }}</p>
        </div>
        <p v-if="!preparing" class="text-ink-soft tabular-nums">{{ t('train.elapsed', { minutes: 0, seconds: '12' }) }}</p>
      </section>

      <!-- ═══ 모델 고르기 (ModelAxes) — StepsMockup 학습과 같은 카드·같은 순서 ═══ -->
      <section data-kind="panel" :class="panel">
        <div>
          <h3 :class="cardTitle">{{ t('train.modelsTitle') }}</h3>
          <p class="text-ink-soft">{{ t('train.modelsLead') }}</p>
        </div>
        <p v-if="running" data-kind="lock-line" class="flex items-center gap-2 rounded-panel border border-dashed border-line-strong bg-surface-sunken px-3 py-2 font-bold text-ink-soft">🔒 {{ t('stages.TRAINING') }} — {{ t('train.progress', { completed: 0, total: trainable }, trainable) }}</p>
        <div class="flex flex-col gap-4" :inert="running">
          <fieldset class="flex flex-col gap-2">
            <legend class="mb-2 font-bold">{{ t('train.taskTitle') }}</legend>
            <!-- supportedTaskTypes('image') — 회귀는 잠긴 카드가 아니라 목록에 없다(유형 축은 잠그지 않는다, architecture.md §10.5) -->
            <div class="grid gap-3" :class="taskTypes.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-3'">
              <button v-for="x in taskTypes" :key="x" type="button" data-kind="choice" :class="[choice, taskType === x ? on : off]" :aria-pressed="taskType === x" @click="taskType = x">
                <span class="text-lg font-bold break-keep">{{ t(`taskTypes.${x}`) }}</span>
              </button>
            </div>
            <!-- 학습에 들어갈 사진: 범주별 막대 (분류에서는 범주 없는 사진이 빠진다) -->
            <ul class="flex flex-col gap-1.5" :aria-label="t('meta.image.photosPerCategory')">
              <li v-for="c in categories" :key="c.name" class="flex items-center gap-2">
                <span class="w-16 truncate text-ink-soft">{{ c.name }}</span>
                <span class="h-3 grow overflow-hidden rounded-full bg-surface-sunken" aria-hidden="true"><span class="block h-full" :class="c.cls" :style="{ width: `${(c.count / max) * 100}%` }" /></span>
                <span class="w-10 text-right tabular-nums">{{ c.count }}</span>
              </li>
              <li class="flex items-center gap-2">
                <span class="w-16 truncate text-ink-soft">{{ t('meta.image.unlabeled') }}</span>
                <span class="h-3 grow overflow-hidden rounded-full" :class="taskType === 'clustering' ? 'bg-surface-sunken' : 'border border-dashed border-line-strong'" aria-hidden="true"><span v-if="taskType === 'clustering'" class="block h-full bg-ink-faint" :style="{ width: `${(unlabeled / max) * 100}%` }" /></span>
                <span class="w-10 text-right tabular-nums" :class="taskType === 'clustering' ? '' : 'text-ink-soft line-through'">{{ unlabeled }}</span>
              </li>
            </ul>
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
                  v-for="m in axes.algorithms"
                  :key="m.id"
                  type="button"
                  :disabled="!!cardReason('algorithms', m)"
                  data-kind="choice" :class="[choice, 'py-2.5', cardReason('algorithms', m) ? locked : pickedModel === m.id ? on : off]"
                  :aria-pressed="pickedModel === m.id"
                  @click="pickedModel = m.id"
                >
                  <span class="font-bold break-keep">{{ t(`algorithms.${m.id}`) }}</span>
                  <span v-if="cardReason('algorithms', m)" class="text-ink-soft">🔒 {{ cardReason('algorithms', m) }}</span>
                </button>
              </div>
            </fieldset>
            <fieldset class="flex flex-col gap-2">
              <legend class="mb-2 font-bold">{{ t('train.pickRuntime') }}</legend>
              <p class="text-ink-soft">{{ t('train.pickRuntimeHint') }}</p>
              <div class="grid gap-2 sm:grid-cols-3">
                <button
                  v-for="e in axes.runtimes"
                  :key="e.id"
                  type="button"
                  :disabled="!!cardReason('runtimes', e)"
                  data-kind="choice" :class="[choice, 'py-2.5', cardReason('runtimes', e) ? locked : engine === e.id ? on : off]"
                  @click="engine = e.id"
                >
                  <span class="font-bold">{{ t(`runtimes.${e.id}`) }}</span>
                  <span v-if="cardReason('runtimes', e)" class="text-ink-soft">🔒 {{ cardReason('runtimes', e) }}</span>
                </button>
              </div>
              <p v-if="preparation" class="text-ink-soft">{{ t('train.engineCost', { size: formatBytes(locale, preparation.bytes), seconds: Math.ceil(preparation.ms / 1000) }) }}</p>
            </fieldset>
            <div class="flex flex-wrap items-center justify-end gap-3 border-t border-line pt-4">
              <p v-if="addBlocked" class="grow basis-64 text-ink-soft">{{ addBlocked }}</p>
              <AppButton @click="!addBlocked && chosen.push({ algorithm: pickedModel, runtime: engine, open: false })">{{ t('train.addModel') }}</AppButton>
            </div>
          </template>
        </div>
      </section>

      <!-- ═══ 고른 모델 (ChosenModels) ═══ -->
      <section data-kind="panel" :class="panel">
        <div :class="cardHead">
          <h3 :class="cardTitle">{{ t('train.chosenTitle') }}</h3>
          <span class="text-ink-soft">{{ t('train.modelSummary', { count: chosen.length }) }}</span>
        </div>
        <p v-if="!chosen.length" class="text-ink-soft">{{ t('train.noModelChosen') }}</p>
        <article
          v-for="(m, i) in chosen"
          :key="m.algorithm + m.runtime"
          data-kind="inner" :class="inner" class="border-l-4 bg-surface"
          :class="statusOf(i) ? STATUS_TONE[statusOf(i)!].accent : 'border-l-line'"
        >
          <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span class="text-lg font-bold">{{ t(`algorithms.${m.algorithm}`) }}</span>
            <span v-if="statusOf(i)" class="rounded-field px-2 py-0.5 font-bold" :class="STATUS_TONE[statusOf(i)!].badge">{{ t(STATUS_TONE[statusOf(i)!].key) }}</span>
            <AppBadge>{{ t(`runtimes.${m.runtime}`) }}</AppBadge>
            <span v-if="!rowReasons(m.algorithm).length && !running" class="ml-auto text-ink-soft tabular-nums">⏱ {{ t('train.estimateUnknown') }}</span>
            <AppButton v-if="!running" variant="ghost" :label="t('train.removeModel', { name: t(`algorithms.${m.algorithm}`) })" @click="chosen.splice(i, 1)">{{ t('remove') }}</AppButton>
          </div>
          <!-- 줄 안의 잠긴 이유(실제 `lockFor('chosenModel')`) — 유형을 바꿔도 줄은 남는다 -->
          <p v-for="r in rowReasons(m.algorithm)" :key="r" class="text-caution">{{ t(`client.${r}`) }}</p>
          <details v-if="!running && parametersFor(m.runtime, m.algorithm).length" :open="m.open" data-kind="inner" :class="inner" class="bg-surface-sunken" @toggle="m.open = ($event.target as HTMLDetailsElement).open">
            <summary class="cursor-pointer font-bold">{{ t('train.tuning') }}</summary>
            <div class="grid gap-3 md:grid-cols-2">
              <label v-for="p in parametersFor(m.runtime, m.algorithm)" :key="p.name" class="flex flex-col gap-1">
                <span class="font-bold">{{ t(`hyperparams.${p.name}`) }}</span>
                <span class="flex items-center gap-2">
                  <!-- 잠긴 줄의 손잡이는 값을 보이되 고칠 수 없다(실제 AppInput `readable` + 줄의 잠금) -->
                  <AppInput type="number" readable :lock="lockFor('chosenModel', { row: m, taskType })" :value="p.default" :class="[input, 'w-28']" />
                  <span class="text-ink-soft tabular-nums">{{ t('train.range', { min: p.min, max: p.max }) }}</span>
                </span>
              </label>
            </div>
          </details>
        </article>
      </section>
    </MockStepFrame>

    <!-- [멈추기]는 묻는다 — 끝난 모델이 남기 때문이다. [취소]는 묻지 않는다. -->
    <dialog v-if="stopping" open :class="dialog" data-solid>
      <h3 :class="cardTitle">{{ t('train.stopTitle') }}</h3>
      <p class="text-ink-soft">{{ t('train.stopNothing') }}</p>
      <div class="flex justify-end gap-2">
        <AppButton variant="secondary" @click="stopping = false">{{ t('train.stopStay') }}</AppButton>
        <AppButton variant="danger" @click="stopping = false; prep = 'idle'; trained = true">{{ t('train.stopGo') }}</AppButton>
      </div>
    </dialog>
  </div>
</template>
