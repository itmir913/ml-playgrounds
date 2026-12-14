<script setup lang="ts">
/**
 * 목업 — 프로젝트 대시보드 (#52). 앱 코드가 아니다. 개발 서버에서만 라우트가 선다.
 *
 * 원본: views/ProjectHomeView.vue + components/ProjectSummary.vue + components/summary/**.
 * 잠금·할 일 판정은 앱과 같은 등록부(router/steps·data/kinds)를 그대로 부른다 — 겉만 바꾼다.
 * - [이어서 하기] → 할 일 카드의 결론 단추.
 * - 단계 여섯 줄 → 단계 카드(할 일 ☑/☐ 목록 · 설명 · 잠김 이유 · [들어가기]). main ProjectHomeView와 같은 요소.
 *   지금 할 단계는 `on` 테두리, 잠긴 단계는 점선 테두리 + 이유 문장.
 * - 프로젝트 요약(오른쪽 열) → 숫자 칸 + 요약 판(main ProjectSummary와 같은 줄). 표/이미지에 따라 줄이 바뀐다.
 * main에 없던 판정·막대는 redesign-candidates/dashboard-welcome/에 보관했다.
 * - 맨 아래 흐름도 카드 → 실제 FlowCard에 상태별 가짜 ProjectFile(`flowFiles.ts`)을 넘겨 그린다.
 * 값은 지어낸 것이다.
 */
import { fact, panel, choice, on, cardTitle, factValue } from './looks'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import './glass.css'

import AppButton from '@/components/AppButton.vue'
import { useFormat } from '@/composables/useFormat'
import { STEP_ICONS } from '@/icons'
import { PROJECT_FILE_WARN_BYTES } from '@/limits'
import { dataKindFor, lockedSentenceFor, stepTextKey } from '@/data/kinds'
import type { DataType, TaskType } from '@/project/schema'
import {
  currentTask,
  isStepUnlocked,
  NO_FACTS,
  stepBlockers,
  stepTasks,
  STEP_IDS,
  type ProjectFacts,
  type StepId,
} from '@/router/steps'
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

/** 상태별 사실 — 판정은 앱과 같은 등록부(router/steps)가 한다. 목업이 손으로 잠그거나 할 일을 고르지 않는다. */
const FACTS_BY_STATE: Record<State, Partial<ProjectFacts>> = {
  fresh: {},
  early: { datasetReady: true, targetChosen: true },
  late: {
    datasetReady: true,
    targetChosen: true,
    featuresChosen: true,
    taskTypeChosen: true,
    algorithmsChosen: true,
    trainingDone: true,
    modelReady: true,
  },
  done: {
    datasetReady: true,
    targetChosen: true,
    featuresChosen: true,
    taskTypeChosen: true,
    algorithmsChosen: true,
    trainingDone: true,
    modelReady: true,
    portfolioAnswered: true,
  },
  image: { datasetReady: true },
  big: {
    datasetReady: true,
    targetChosen: true,
    featuresChosen: true,
    taskTypeChosen: true,
    algorithmsChosen: true,
    trainingDone: true,
    modelReady: true,
  },
}
const facts = computed<ProjectFacts>(() => ({ ...NO_FACTS, ...FACTS_BY_STATE[state.value] }))
const dataType = computed<DataType>(() => (isImage.value ? 'image' : 'tabular'))
const taskType = computed<TaskType | undefined>(() =>
  facts.value.taskTypeChosen ? 'classification' : undefined,
)
const kind = computed(() => dataKindFor(dataType.value))
const trained = computed(() => facts.value.trainingDone)

const now = computed(() => currentTask(facts.value, taskType.value, dataType.value))
const steps = computed(() =>
  STEP_IDS.map((step) => {
    const tasks = stepTasks(step, facts.value, taskType.value, dataType.value)
    const unlocked = isStepUnlocked(step, facts.value, taskType.value, dataType.value)
    const here = now.value?.step === step
    return {
      step,
      tasks,
      unlocked,
      here,
      complete: tasks.length > 0 && tasks.every((x) => x.done),
      explains: (here || (unlocked && tasks.length === 0)) && kind.value !== undefined,
    }
  }),
)
/** 지금 할 일이 프로젝트 전체 할 일 중 몇 번째인가 — 할 일 카드 원 안의 숫자. */
const nowNumber = computed(() => {
  const all = steps.value.flatMap((s) => s.tasks)
  const i = all.findIndex((x) => now.value !== null && x.key === now.value.key)
  return i >= 0 ? i + 1 : undefined
})
function lockedText(step: StepId): string {
  return lockedSentenceFor(
    kind.value,
    step,
    stepBlockers(step, facts.value, taskType.value, dataType.value),
    dataType.value,
    t,
  )
}

/* ── 요약 ── */
const algorithms = computed(() =>
  state.value === 'fresh' || state.value === 'early' || isImage.value
    ? []
    : state.value === 'big'
      ? [
          'decision_tree',
          'knn',
          'random_forest',
          'logistic_regression',
          'naive_bayes',
          'svm',
          'neural_network',
          'k_means',
          'linear_regression',
        ]
      : ['decision_tree', 'knn', 'random_forest'],
)
const runs = computed(() => (trained.value ? 6 : 0))
const bytes = computed(() =>
  state.value === 'big' ? 132_000_000 : isImage.value ? 46_000_000 : 2_400_000,
)
const warn = computed(() => bytes.value > PROJECT_FILE_WARN_BYTES)
const tabular = computed(() =>
  state.value === 'fresh'
    ? null
    : {
        file: 'iris.csv',
        rows: 150,
        columns: 5,
        target: facts.value.targetChosen ? 'species' : undefined,
        features: facts.value.featuresChosen ? 4 : 0,
      },
)
const image = { photos: 200, categories: 3, unlabeled: 80 }

/* 흐름도 — 실제 FlowCard에 상태별 가짜 ProjectFile을 넘긴다. 스토어는 안 거친다. */
const flowFile = computed(() => flowMockFile(state.value))

/* 공통 모양 — StepsMockup과 같은 문법 */
/** 잠긴 단계 — 점선 테두리 + 이유 문장 */
const lockedCls = 'border-dashed border-line-strong'
const seg = 'rounded-field px-3 py-1 font-bold'
const row = 'flex justify-between gap-4'
const dt = 'shrink-0 font-bold whitespace-nowrap text-ink-soft'
</script>

<template>
  <div class="flex min-h-full flex-col">
    <!-- 목업 전용 -->
    <div
      data-mock-strip
      class="mx-4 mt-4 flex flex-wrap items-center gap-2 rounded-field border border-dashed border-line-strong px-3 py-2 sm:mx-5"
    >
      <span class="font-bold text-ink-soft">목업 대시보드</span>
      <button
        v-for="s in states"
        :key="s.id"
        type="button"
        :class="[seg, state === s.id ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
        @click="state = s.id"
      >
        {{ s.label }}
      </button>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <!-- 전부 켬: 이 화면에서 동시에 켤 수 있는 조건부(문구·경고·잠김 이유·배지·진행 막대 등)를 다 켠다. 배타적인 분기는 가장 긴 쪽 -->
      <button
        type="button"
        :class="[seg, 'text-ink-soft']"
        @click="state = states[states.length - 1]!.id"
      >
        전부 켬
      </button>
    </div>

    <MockStepFrame
      :title="t('project.dashboard')"
      :purpose="t('project.homeLead')"
      :done="now === null ? undefined : false"
      :number="nowNumber"
      :task="now ? t(now.labelKey) : undefined"
    >
      <template v-if="now !== null" #actions>
        <AppButton>{{ t('project.resume', { task: t(now.labelKey) }) }}</AppButton>
      </template>

      <!-- ② 한눈 요약 — main ProjectSummary가 이미 가진 값만(정본: '추가한 모델' 대신 '데이터 종류') -->
      <template #facts>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('meta.dataType') }}</dt>
          <dd :class="factValue">{{ kind ? t(kind.labelKey) : t('meta.none') }}</dd>
        </div>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('meta.runs') }}</dt>
          <dd :class="factValue">{{ t('meta.countUnit', runs) }}</dd>
        </div>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('meta.size') }}</dt>
          <dd :class="[factValue, warn ? 'text-caution' : '']">{{ format.bytes(bytes) }}</dd>
        </div>
      </template>

      <!-- ③ 작업판: 단계 카드 + 요약 -->
      <div class="grid gap-5 xl:grid-cols-3">
        <ol class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:col-span-2">
          <li
            v-for="entry in steps"
            :key="entry.step"
            data-kind="choice"
            :class="[choice, entry.here ? on : entry.unlocked ? 'border-line' : lockedCls]"
          >
            <div class="flex items-center gap-2 font-bold break-keep">
              <span
                class="grid size-9 shrink-0 place-items-center rounded-full"
                :class="
                  entry.complete
                    ? 'bg-positive text-ink-invert'
                    : entry.here
                      ? 'bg-brand text-ink-invert'
                      : 'bg-surface-sunken text-ink-soft'
                "
                aria-hidden="true"
              >
                <component :is="STEP_ICONS[entry.step]" :size="18" />
              </span>
              {{ t(`steps.${entry.step}.label`) }}
            </div>

            <!-- 할 일 ☑/☐ 목록 — main ProjectHomeView처럼 단계마다. 할 일이 없는 단계는 목록을 그리지 않는다 -->
            <ul v-if="entry.tasks.length > 0" class="flex min-w-0 flex-wrap gap-x-4 gap-y-1">
              <li
                v-for="task in entry.tasks"
                :key="task.key"
                class="whitespace-nowrap"
                :class="task.done ? 'text-ink-faint line-through' : 'text-ink-soft'"
              >
                <span aria-hidden="true">{{ task.done ? '☑' : '☐' }}</span>
                {{ t(task.labelKey) }}
              </li>
            </ul>

            <p
              v-if="entry.explains && kind"
              class="text-ink-soft break-keep"
              :class="entry.tasks.length > 0 ? '' : 'pt-1'"
            >
              {{ t(stepTextKey(kind, entry.step, 'purpose')) }}
            </p>

            <div class="mt-auto" :class="entry.explains && kind ? 'pt-1' : ''">
              <AppButton v-if="entry.unlocked" variant="secondary" class="w-full">{{
                t('project.openStep')
              }}</AppButton>
              <p v-else class="font-bold text-ink-soft break-keep">{{ lockedText(entry.step) }}</p>
            </div>
          </li>
        </ol>

        <!-- 프로젝트 요약 (읽기 전용) -->
        <aside data-kind="panel" :class="panel">
          <h3 :class="cardTitle">{{ t('meta.title') }}</h3>
          <dl class="-my-1 flex flex-col gap-1.5">
            <div :class="row">
              <dt :class="dt">{{ t('meta.taskType') }}</dt>
              <dd class="text-right">
                {{ taskType === undefined ? t('meta.none') : t(`taskTypes.${taskType}`) }}
              </dd>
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

            <!-- 이미지 데이터 줄 (범주별 막대는 두지 않는다 — 정본) -->
            <template v-else>
              <div :class="row">
                <dt :class="dt">{{ t('meta.image.photos') }}</dt>
                <dd class="tabular-nums">{{ t('meta.image.countUnit', image.photos) }}</dd>
              </div>
              <div :class="row">
                <dt :class="dt">{{ t('meta.image.categories') }}</dt>
                <dd class="tabular-nums">{{ t('meta.countUnit', image.categories) }}</dd>
              </div>
              <div v-if="image.unlabeled > 0" :class="row">
                <dt :class="dt">{{ t('meta.image.unlabeled') }}</dt>
                <dd class="tabular-nums">{{ t('meta.image.countUnit', image.unlabeled) }}</dd>
              </div>
            </template>

            <div :class="row">
              <dt :class="dt">{{ t('meta.algorithms') }}</dt>
              <dd v-if="algorithms.length === 0" class="text-right">{{ t('meta.none') }}</dd>
              <!-- 가로로 감긴다 — 아홉 개여도 세로 아홉 줄이 되지 않는다 -->
              <dd v-else class="flex min-w-0 flex-col items-end gap-1.5 text-right">
                <span v-for="a in algorithms" :key="a">{{ t(`algorithms.${a}`) }}</span>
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
          <p v-if="warn" class="text-caution break-keep">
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
