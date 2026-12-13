<script setup lang="ts">
/**
 * 목업 — 프로젝트 대시보드 (#52). 앱 코드가 아니다. 개발 서버에서만 라우트가 선다.
 *
 * 원본: views/ProjectHomeView.vue + components/ProjectSummary.vue + components/summary/**.
 * 요소를 하나도 빼지 않았다.
 * - [이어서 하기] → 할 일 카드의 결론 단추.
 * - 단계 여섯 줄 → 단계 카드(진행률 막대 · 할 일 체크 · 완료 표시 · 잠김 이유 · [들어가기]).
 *   지금 할 단계는 `on` 테두리, 잠긴 단계는 점선 테두리 + 🔒 이유 문장.
 * - 프로젝트 요약(오른쪽 열) → 숫자 칸(fact) + 요약 판. 표/이미지에 따라 줄이 바뀐다.
 * - 맨 아래 흐름도 카드 → 실제 FlowCard에 상태별 가짜 ProjectFile(`flowFiles.ts`)을 넘겨 그린다.
 * 값은 지어낸 것이다.
 */
import { fact, panel, choice, on, cardTitle } from './looks'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import './glass.css'

import AppBadge from '@/components/AppBadge.vue'
import AppButton from '@/components/AppButton.vue'
import { useFormat } from '@/composables/useFormat'
import { STEP_ICONS } from '@/icons'
import { PROJECT_FILE_WARN_BYTES } from '@/limits'
import { STEP_IDS, type StepId } from '@/router/steps'
import MockStepFrame from './MockStepFrame.vue'
import FlowCard from '@/components/flow/FlowCard.vue'
import { flowMockFile } from './flowFiles'

const { t } = useI18n()
const format = useFormat()


/* ── 목업 상태 ── */
type State = 'fresh' | 'early' | 'late' | 'done' | 'image' | 'big'
const state = ref<State>('early')
const states: { id: State; label: string }[] = [
  { id: 'fresh', label: '① 갓 만듦' },
  { id: 'early', label: '② 초반(표)' },
  { id: 'late', label: '③ 후반(표)' },
  { id: 'done', label: '④ 모두 마침' },
  { id: 'image', label: '⑤ 이미지' },
  { id: 'big', label: '⑥ 큰 파일' },
]
const isImage = computed(() => state.value === 'image')

/** 단계별 할 일 — 키는 등록부(router/steps)가 주는 것과 같다 */
const TASKS: Record<StepId, string[]> = {
  data: ['datasetReady'],
  preprocess: ['targetChosen', 'featuresChosen'],
  train: ['taskTypeChosen', 'algorithmsChosen', 'trainingDone'],
  results: [],
  predict: [],
  portfolio: ['portfolioAnswered'],
}
const DONE_BY_STATE: Record<State, string[]> = {
  fresh: [],
  early: ['datasetReady', 'targetChosen'],
  late: ['datasetReady', 'targetChosen', 'featuresChosen', 'taskTypeChosen', 'algorithmsChosen', 'trainingDone'],
  done: ['datasetReady', 'targetChosen', 'featuresChosen', 'taskTypeChosen', 'algorithmsChosen', 'trainingDone', 'portfolioAnswered'],
  image: ['datasetReady'],
  big: ['datasetReady', 'targetChosen', 'featuresChosen', 'taskTypeChosen', 'algorithmsChosen', 'trainingDone'],
}
const done = computed(() => new Set(DONE_BY_STATE[state.value]))
const trained = computed(() => done.value.has('trainingDone'))

function labelKey(task: string): string {
  if (isImage.value && (task === 'datasetReady' || task === 'targetChosen')) return `tasks.image.${task}`
  return `tasks.${task}`
}
function purposeKey(step: StepId): string {
  if (step === 'data' || step === 'predict') return `steps.${step}.${isImage.value ? 'image' : 'tabular'}.purpose`
  if (step === 'preprocess') return `steps.preprocess.${isImage.value ? 'image' : 'tabular'}.purpose`
  return `steps.${step}.purpose`
}
function lockedLine(step: StepId): string {
  if (step === 'preprocess') return t(`steps.preprocess.${isImage.value ? 'image' : 'tabular'}.locked`)
  if (step === 'results') return t('steps.results.locked')
  if (step === 'predict') return t('steps.predict.locked')
  return t('tasks.lockedBy', { task: t(labelKey(step === 'train' ? 'featuresChosen' : 'trainingDone')) })
}
function unlockedFor(step: StepId): boolean {
  const d = done.value
  switch (step) {
    case 'data': return true
    case 'preprocess': return d.has('datasetReady')
    case 'train': return d.has('targetChosen') && d.has('featuresChosen')
    default: return trained.value
  }
}

const steps = computed(() => {
  const list = STEP_IDS.map((step) => {
    const tasks = TASKS[step].map((key) => ({ key, labelKey: labelKey(key), done: done.value.has(key) }))
    const doneCount = tasks.filter((x) => x.done).length
    return {
      step,
      tasks,
      unlocked: unlockedFor(step),
      ratio: tasks.length === 0 ? (unlockedFor(step) ? 1 : 0) : doneCount / tasks.length,
      doneCount,
      complete: tasks.length > 0 && doneCount === tasks.length,
      here: false,
    }
  })
  const now = list.find((s) => s.unlocked && s.tasks.some((x) => !x.done))
  if (now) now.here = true
  return list
})
const now = computed(() => {
  const s = steps.value.find((x) => x.here)
  const task = s?.tasks.find((x) => !x.done)
  return s && task ? { step: s.step, labelKey: task.labelKey } : null
})
const allTasks = computed(() => steps.value.flatMap((s) => s.tasks))
const doneTasks = computed(() => allTasks.value.filter((x) => x.done).length)
/** 지금 할 일이 프로젝트 전체 할 일 중 몇 번째인가 — 할 일 카드 원 안의 숫자. */
const nowNumber = computed(() => {
  const i = allTasks.value.findIndex((x) => now.value !== null && x.labelKey === now.value.labelKey && !x.done)
  return i >= 0 ? i + 1 : undefined
})

/* ── 요약 ── */
const algorithms = computed(() =>
  state.value === 'fresh' || state.value === 'early' || isImage.value
    ? []
    : state.value === 'big'
      ? ['decision_tree', 'knn', 'random_forest', 'logistic_regression', 'naive_bayes', 'svm', 'neural_network', 'k_means', 'linear_regression']
      : ['decision_tree', 'knn', 'random_forest'],
)
const runs = computed(() => (trained.value ? 6 : 0))
const taskType = computed(() => (done.value.has('taskTypeChosen') ? 'classification' : undefined))
const bytes = computed(() => (state.value === 'big' ? 132_000_000 : isImage.value ? 46_000_000 : 2_400_000))
const warn = computed(() => bytes.value > PROJECT_FILE_WARN_BYTES)
const tabular = computed(() =>
  state.value === 'fresh'
    ? null
    : { file: 'iris.csv', rows: 150, columns: 5, target: done.value.has('targetChosen') ? 'species' : undefined, features: done.value.has('featuresChosen') ? 4 : 0 },
)
const image = { photos: 200, categories: 3, unlabeled: 80, perCategory: [60, 40, 20] }

/* 흐름도 — 실제 FlowCard에 상태별 가짜 ProjectFile을 넘긴다. 스토어는 안 거친다. */
const flowFile = computed(() => flowMockFile(state.value))

/* 공통 모양 — StepsMockup과 같은 문법 */
/** 잠긴 단계 — 흐리게(opacity)가 아니라 점선 테두리 + 🔒 이유 문장으로 */
const lockedCls = 'border-dashed border-line-strong'
const seg = 'rounded-field px-3 py-1 font-bold'
const row = 'flex justify-between gap-4'
const dt = 'shrink-0 font-bold whitespace-nowrap text-ink-soft'
</script>

<template>
  <div class="flex min-h-full flex-col">
    <!-- 목업 전용 -->
    <div data-mock-strip class="mx-4 mt-4 flex flex-wrap items-center gap-2 rounded-field border border-dashed border-line-strong px-3 py-2 sm:mx-5">
      <span class="font-bold text-ink-soft">목업 대시보드</span>
      <button v-for="s in states" :key="s.id" type="button" :class="[seg, state === s.id ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="state = s.id">{{ s.label }}</button>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <!-- 전부 켬: 이 화면에서 동시에 켤 수 있는 조건부(문구·경고·잠김 이유·배지·진행 막대 등)를 다 켠다. 배타적인 분기는 가장 긴 쪽 -->
      <button type="button" :class="[seg, 'text-ink-soft']" @click="state = states[states.length - 1]!.id">전부 켬</button>
    </div>

    <MockStepFrame
      :title="t('project.dashboard')"
      :purpose="t('project.homeLead')"
      :done="now === null"
      :number="nowNumber"
      :task="now ? t(now.labelKey) : t('tasks.allDone')"
    >
      <template #actions>
        <AppButton v-if="now !== null">{{ t('project.resume', { task: t(now.labelKey) }) }}</AppButton>
      </template>

      <!-- ② 한눈 요약 -->
      <template #facts>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('tasks.title') }}</dt>
          <dd class="text-2xl font-bold tabular-nums">{{ doneTasks }} / {{ allTasks.length }}</dd>
          <div class="mt-2 h-2 overflow-hidden rounded-pill bg-surface" aria-hidden="true">
            <div class="h-full rounded-pill bg-positive" :style="{ width: `${(doneTasks / allTasks.length) * 100}%` }" />
          </div>
        </div>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('meta.algorithms') }}</dt>
          <dd class="text-2xl font-bold tabular-nums">{{ t('meta.countUnit', algorithms.length) }}</dd>
        </div>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('meta.runs') }}</dt>
          <dd class="text-2xl font-bold tabular-nums">{{ t('meta.countUnit', runs) }}</dd>
        </div>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('meta.size') }}</dt>
          <dd class="text-2xl font-bold tabular-nums" :class="warn ? 'text-caution' : ''">{{ format.bytes(bytes) }}</dd>
          <div class="mt-2 h-2 overflow-hidden rounded-pill bg-surface" aria-hidden="true">
            <div class="h-full rounded-pill" :class="warn ? 'bg-caution' : 'bg-chart-1'" :style="{ width: `${Math.min(100, (bytes / PROJECT_FILE_WARN_BYTES) * 100)}%` }" />
          </div>
        </div>
      </template>

      <!-- ③ 작업판: 단계 카드 + 요약 -->
      <div class="grid gap-5 xl:grid-cols-3">
        <ol class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:col-span-2">
          <li
            v-for="(entry, index) in steps"
            :key="entry.step"
            data-kind="choice" :class="[choice, entry.here ? on : entry.unlocked ? 'border-line' : lockedCls]"
          >
            <div class="flex items-center gap-2 font-bold break-keep">
              <span
                class="grid size-9 shrink-0 place-items-center rounded-full"
                :class="entry.complete ? 'bg-positive text-ink-invert' : entry.here ? 'bg-brand text-ink-invert' : 'bg-surface-sunken text-ink-soft'"
                aria-hidden="true"
              >
                <span v-if="entry.complete">✓</span>
                <component :is="STEP_ICONS[entry.step]" v-else :size="18" />
              </span>
              <span class="text-ink-faint tabular-nums">{{ index + 1 }}</span>
              {{ t(`steps.${entry.step}.label`) }}
              <AppBadge v-if="entry.here" class="ml-auto">{{ t('tasks.title') }}</AppBadge>
            </div>

            <!--
              진행률 막대만 — 할 일 문장은 할 일 카드 하나가 말한다(같은 문장을 카드마다 ☑로 되풀이하지 않는다).
              할 일이 없는 단계는 열렸는지만.
            -->
            <div
              class="h-2 overflow-hidden rounded-pill bg-surface-sunken"
              role="progressbar"
              :aria-label="t(`steps.${entry.step}.label`)"
              aria-valuemin="0"
              :aria-valuemax="Math.max(1, entry.tasks.length)"
              :aria-valuenow="entry.tasks.length === 0 ? (entry.unlocked ? 1 : 0) : entry.doneCount"
            >
              <div class="h-full rounded-pill" :class="entry.complete || (entry.tasks.length === 0 && entry.unlocked) ? 'bg-positive' : 'bg-brand'" :style="{ width: `${entry.ratio * 100}%` }" />
            </div>

            <p v-if="entry.unlocked && (entry.here || entry.tasks.length === 0)" class="text-ink-soft break-keep">{{ t(purposeKey(entry.step)) }}</p>

            <div class="mt-auto">
              <AppButton v-if="entry.unlocked" :variant="entry.here ? 'primary' : 'secondary'" class="w-full">{{ t('project.openStep') }}</AppButton>
              <p v-else class="flex gap-2 font-bold text-ink-soft break-keep"><span aria-hidden="true">🔒</span>{{ lockedLine(entry.step) }}</p>
            </div>
          </li>
        </ol>

        <!-- 프로젝트 요약 (읽기 전용) -->
        <aside data-kind="panel" :class="panel">
          <h3 :class="cardTitle">{{ t('meta.title') }}</h3>
          <dl class="flex flex-col gap-1.5">
            <div :class="row">
              <dt :class="dt">{{ t('meta.taskType') }}</dt>
              <dd class="text-right">{{ taskType === undefined ? t('meta.none') : t(`taskTypes.${taskType}`) }}</dd>
            </div>

            <!-- 표 데이터 줄 -->
            <template v-if="!isImage">
              <div :class="row">
                <dt :class="dt">{{ t('meta.tabular.dataset') }}</dt>
                <dd class="truncate">{{ tabular?.file ?? t('meta.none') }}</dd>
              </div>
              <div v-if="tabular" :class="row">
                <dt :class="dt">{{ t('meta.tabular.rows') }}</dt>
                <dd class="tabular-nums">{{ format.count(tabular.rows) }}</dd>
              </div>
              <div v-if="tabular" :class="row">
                <dt :class="dt">{{ t('meta.tabular.columns') }}</dt>
                <dd class="tabular-nums">{{ format.count(tabular.columns) }}</dd>
              </div>
              <div :class="row">
                <dt :class="dt">{{ t('meta.tabular.target') }}</dt>
                <dd class="truncate">{{ tabular?.target ?? t('meta.none') }}</dd>
              </div>
              <div :class="row">
                <dt :class="dt">{{ t('meta.tabular.features') }}</dt>
                <dd class="tabular-nums">{{ t('meta.countUnit', tabular?.features ?? 0) }}</dd>
              </div>
            </template>

            <!-- 이미지 데이터 줄 — 범주별 사진 수를 막대로 -->
            <template v-else>
              <div :class="row">
                <dt :class="dt">{{ t('meta.image.photos') }}</dt>
                <dd class="tabular-nums">{{ t('meta.image.countUnit', image.photos) }}</dd>
              </div>
              <div :class="row">
                <dt :class="dt">{{ t('meta.image.categories') }}</dt>
                <dd class="tabular-nums">{{ t('meta.countUnit', image.categories) }}</dd>
              </div>
              <div class="flex h-3 overflow-hidden rounded-pill" aria-hidden="true">
                <span v-for="(n, i) in image.perCategory" :key="i" :class="['bg-chart-1', 'bg-chart-2', 'bg-chart-3'][i]" :style="{ width: `${(n / image.photos) * 100}%` }" />
                <span class="bg-surface-sunken" :style="{ width: `${(image.unlabeled / image.photos) * 100}%` }" />
              </div>
              <div v-if="image.unlabeled > 0" :class="row">
                <dt :class="dt">{{ t('meta.image.unlabeled') }}</dt>
                <dd class="font-bold text-caution tabular-nums">{{ t('meta.image.countUnit', image.unlabeled) }}</dd>
              </div>
            </template>

            <div :class="row">
              <dt :class="dt">{{ t('meta.algorithms') }}</dt>
              <dd v-if="algorithms.length === 0" class="text-right">{{ t('meta.none') }}</dd>
              <!-- 가로로 감긴다 — 아홉 개여도 세로 아홉 줄이 되지 않는다 -->
              <dd v-else class="flex min-w-0 flex-wrap justify-end gap-1.5 text-right">
                <AppBadge v-for="a in algorithms" :key="a">{{ t(`algorithms.${a}`) }}</AppBadge>
              </dd>
            </div>
            <div :class="row">
              <dt :class="dt">{{ t('meta.runs') }}</dt>
              <dd class="tabular-nums">{{ t('meta.countUnit', runs) }}</dd>
            </div>
            <div :class="[row, 'mt-2 border-t border-line pt-2']">
              <dt :class="dt">{{ t('meta.created') }}</dt>
              <dd class="text-right">{{ format.dateTime('2026-12-01T09:00:00') }}</dd>
            </div>
            <div :class="row">
              <dt :class="dt">{{ t('meta.updated') }}</dt>
              <dd class="text-right">{{ format.dateTime('2026-12-12T14:20:00') }}</dd>
            </div>
            <div :class="row">
              <dt :class="dt">{{ t('meta.size') }}</dt>
              <dd :class="warn ? 'font-bold text-caution' : ''">{{ format.bytes(bytes) }}</dd>
            </div>
          </dl>
          <p v-if="warn" class="leading-relaxed text-caution break-keep">
            {{ t('meta.sizeWarning', { limit: format.bytes(PROJECT_FILE_WARN_BYTES) }) }}
          </p>
        </aside>
      </div>

      <!-- ④ 세부: 흐름도 카드 (원본 FlowCard 자리) -->
      <template #details>
        <!-- 실제 부품이다. 갓 만듦(데이터 없음)에서는 실제처럼 아무것도 그리지 않는다. -->
        <FlowCard v-if="flowFile" :key="state" :file="flowFile" />
      </template>
    </MockStepFrame>
  </div>
</template>
