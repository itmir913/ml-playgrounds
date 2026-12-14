<script setup lang="ts">
/**
 * 목업 — 교사용 점검 화면의 새 디자인 (#52). 앱 코드가 아니다. 개발 서버에서만 라우트가 선다.
 *
 * 점검은 단계가 아니라 교사 도구라 할 일 카드가 없다(APPROVED.md "2026-12-14 새벽"). 단추는 main의
 * 동작 바 그대로 틀의 `#actions`에 선다(좁은 폭은 엄지 바). 판정·진행·사유 표시는 main과 같은 뜻이다.
 * main에 없던 개선안은 `redesign-candidates/inspect-portfolio/`에 보관했다.
 *
 * 원본: views/InspectView.vue + views/inspect/**.
 *   머리(제목·안내·CSV 경고·파일 n/m 배지) · 빈 상태(폴더/파일 고르기, 끌어 놓기)
 *   동작 바(폴더 선택 · mlpx 파일 선택 · 마감일 설정 팝오버 · 멈추기 · 포트폴리오 다운로드 · 채점 자료 다운로드)
 *   같은 프로젝트 요약 문장 · 명렬 표(정렬 머리 · 같은 프로젝트 배지 · 상태 · 마감 판정)
 *   고른 파일: 머리(파일 이름 · 학생 줄 · 열람 모드 · 학번과 이름 수정 팝오버)
 *     모델 모드: 요약 + 흐름도 단추 · 같은 프로젝트 판 · 무결성 판 · 재실행 대조 판 · 실험 기록 · 실험 상세/빈 상태
 *     포트폴리오 모드: 완성본 / 빈 상태
 * 값은 지어낸 것이고 학생 이름은 가짜다.
 */
import {
  fact,
  panel,
  empty,
  dashedIdle,
  showToasts,
  type ToastExample,
  cardTitle,
  cardHead,
  inner,
  factValue,
} from './looks'
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import './glass.css'

import MockChangeList from './MockChangeList.vue'
import AppBadge from '@/components/AppBadge.vue'
import AppButton from '@/components/AppButton.vue'
import AppEmpty from '@/components/AppEmpty.vue'
import AppTable from '@/components/AppTable.vue'
import AppPopover from '@/components/AppPopover.vue'
import TermPopover from '@/components/TermPopover.vue'
import ProjectSummary from '@/components/ProjectSummary.vue'
import FlowOpenButton from '@/components/flow/FlowOpenButton.vue'
import { ACTION_ICONS, STEP_ICONS } from '@/icons'
import { lockFor } from '@/locks'
import { useWork } from '@/composables/useWork'
import { errorMessageKey, type ClientErrorCode } from '@/errors'
import type { Experiment } from '@/project/schema'
import ExperimentList from '@/views/results/ExperimentList.vue'
import PortfolioPanel from '@/views/inspect/PortfolioPanel.vue'
import MockStepFrame from './MockStepFrame.vue'
import { flowMockFile } from './flowFiles'

const { t } = useI18n()

type State = 'empty' | 'reading' | 'opened' | 'same' | 'deadline' | 'unreadable' | 'noFiles'
const state = ref<State>('opened')
const states: { id: State; label: string }[] = [
  { id: 'empty', label: '① 빈 상태' },
  { id: 'reading', label: '② 읽는 중' },
  { id: 'opened', label: '③ 파일 여럿 읽음' },
  { id: 'same', label: '④ 같은 프로젝트' },
  { id: 'deadline', label: '⑤ 마감 설정' },
  { id: 'unreadable', label: '⑥ 못 여는 파일' },
  { id: 'noFiles', label: '⑦ mlpx 없음' },
]
type Repro = 'idle' | 'preparing' | 'running' | 'stopped' | 'done' | 'blocked'
const repro = ref<Repro>('done')
const repros: Repro[] = ['idle', 'preparing', 'running', 'stopped', 'done', 'blocked']
const integrity = ref<'UNCHANGED' | 'MODIFIED' | 'UNKNOWN'>('MODIFIED')
const hasExperiment = ref(true)
const portfolioWritten = ref(true)
const grading = ref(false)
const bundling = ref(false)
const mode = ref<'model' | 'portfolio'>('model')
const VIEW_MODES = [
  { id: 'model', label: 'inspect.model', icon: STEP_ICONS.results },
  { id: 'portfolio', label: 'inspect.portfolio', icon: STEP_ICONS.portfolio },
] as const

const deadlineOn = computed(() => state.value === 'deadline')
const sameOn = computed(() => state.value === 'same')

type Row = {
  label: string
  id: string
  name: string
  project: string
  experiments: number
  runs: number
  state: 'read' | 'reading' | 'unreadable'
  dataType: 'tabular' | 'image'
  same: string
  late: boolean
}
const roster = computed<Row[]>(() => [
  {
    label: '1반_01.mlpx',
    id: '10101',
    name: '학생 1',
    project: '붓꽃 분류',
    experiments: 4,
    runs: 9,
    state: 'read',
    dataType: 'tabular',
    same: sameOn.value ? 'A' : '',
    late: false,
  },
  {
    label: '1반_02.mlpx',
    id: '10102',
    name: '학생 2',
    project: '타이타닉 생존',
    experiments: 2,
    runs: 3,
    state: 'read',
    dataType: 'tabular',
    same: '',
    late: deadlineOn.value,
  },
  {
    label: '1반_03.mlpx',
    id: '',
    name: '학생 3',
    project: '붓꽃 분류',
    experiments: 3,
    runs: 5,
    state: 'read',
    dataType: 'tabular',
    same: sameOn.value ? 'A' : '',
    late: false,
  },
  {
    label: '1반_04.mlpx',
    id: '10104',
    name: '',
    project: '손글씨 숫자',
    experiments: 1,
    runs: 1,
    state: state.value === 'reading' ? 'reading' : 'read',
    dataType: 'image',
    same: '',
    late: false,
  },
  {
    label: '1반_05.mlpx',
    id: '',
    name: '',
    project: '',
    experiments: 0,
    runs: 0,
    state:
      state.value === 'unreadable' ? 'unreadable' : state.value === 'reading' ? 'reading' : 'read',
    dataType: 'tabular',
    same: '',
    late: false,
  },
])
const readCount = computed(() => roster.value.filter((r) => r.state === 'read').length)
const sameCount = computed(() => roster.value.filter((r) => r.same !== '').length)

/**
 * 열 접기는 실제 `BASE_COLUMNS`(InspectView)와 같다 — 학번·이름·프로젝트·실험·모델은 좁은 화면에서
 * 접히고(`wide`), 파일과 **상태는 남는다**. 묶음 열은 파일 바로 옆(접힘), 마감 열은 상태 바로 앞(남음),
 * 마감을 켜면 상태가 1280px 아래에서 접힌다(`fold`).
 */
type Column = { key: string; label: string; sort: boolean; wide?: boolean; fold?: string }
const COLUMNS = computed<Column[]>(() => {
  const base: Column[] = [
    { key: 'label', label: 'inspect.file', sort: true },
    ...(sameOn.value
      ? [{ key: 'sameProject', label: 'inspect.sameProjectColumn', sort: true, wide: true }]
      : []),
    { key: 'studentId', label: 'inspect.studentId', sort: true, wide: true },
    { key: 'studentName', label: 'inspect.studentName', sort: true, wide: true },
    { key: 'projectName', label: 'inspect.projectName', sort: true, wide: true },
    { key: 'experiments', label: 'inspect.experiments', sort: true, wide: true },
    { key: 'runs', label: 'inspect.runs', sort: true, wide: true },
  ]
  const stateColumn: Column = { key: 'state', label: 'inspect.state', sort: false }
  if (!deadlineOn.value) return [...base, stateColumn]
  return [
    ...base,
    { key: 'updatedAt', label: 'inspect.deadline.column', sort: true },
    { ...stateColumn, fold: 'hidden xl:table-cell' },
  ]
})
const foldOf = (c: Column): string => c.fold ?? (c.wide ? 'hidden md:table-cell' : '')

/** 실제처럼 채점·포트폴리오 묶기 중에는 둘 다 `busyLock`으로 잠긴다. */
const { lock: busyLock, start: startWork, retire } = useWork()
let job: ReturnType<typeof startWork> | null = null
/** 채점·묶기 둘 다 같은 `useWork`의 일이다 — 하나라도 돌면 잠기고 둘 다 끝나면 풀린다. */
function setBusy(g: boolean, b: boolean): void {
  grading.value = g
  bundling.value = b
  if (g || b) job ??= startWork()
  else if (job !== null) {
    job.done()
    job = null
  }
}
onBeforeUnmount(retire)
/** 재실행 대조: 다른 실험을 대조 중이면 [대조 시작]이 잠긴다(실제 `startLock`). 실패 문장은 `failure`. */
const comparingOther = ref(false)
const startLock = computed(() =>
  lockFor('reproduceComparing', { comparingOther: comparingOther.value }),
)
const reproFailure = ref(false)
/** 요약은 실제 `ProjectSummary`에 가짜 ProjectFile을 넘겨 그린다(대시보드의 FlowCard와 같은 방식). */
const SUMMARY_STATE = { tabular: 'done', image: 'image' } as const
const summaryFile = computed(() => flowMockFile(SUMMARY_STATE[opened.value?.dataType ?? 'tabular']))
/** 점수 표의 줄을 누르면 그 모델의 상세(RunDetail)로 간다 — 실제 ExperimentDetail의 `pickRun`. */
const pickedRun = ref('decision_tree')
const sort = ref('label')
const descending = ref(false)
function sortBy(key: string): void {
  if (sort.value === key) descending.value = !descending.value
  else sort.value = key
}
function cell(r: Row, key: string): string {
  switch (key) {
    case 'label':
      return r.label
    case 'studentId':
      return r.state === 'read' ? r.id || t('inspect.noStudentId') : ''
    case 'studentName':
      return r.state === 'read' ? r.name || t('inspect.noStudentName') : ''
    case 'projectName':
      return r.project
    case 'experiments':
      return r.state === 'read' ? t('results.experimentCount', r.experiments) : ''
    case 'runs':
      return r.state === 'read' ? t('meta.countUnit', r.runs) : ''
    case 'state':
      return r.state === 'read'
        ? t(`dataTypes.${r.dataType}`)
        : r.state === 'unreadable'
          ? t('inspect.unreadable')
          : t('inspect.reading')
    case 'sameProject':
      return r.same
    case 'updatedAt':
      return r.state !== 'read'
        ? r.state === 'unreadable'
          ? t('inspect.unreadable')
          : t('inspect.reading')
        : t(`inspect.deadline.${r.late ? 'late' : 'onTime'}`)
    default:
      return ''
  }
}
const openedLabel = ref('1반_01.mlpx')
const opened = computed(() => roster.value.find((r) => r.label === openedLabel.value))
const sameLine = computed(() =>
  sameCount.value === roster.value.length
    ? t('inspect.sameProjectAll', { files: sameCount.value })
    : t('inspect.sameProjectSummary', { files: sameCount.value }),
)

/** 실험 기록은 main의 ExperimentList에 가짜 실험 넷(파일 순서)을 넘겨 그린다. */
const experiments = computed<Experiment[]>(() => {
  const one = flowMockFile('done').document.runs.experiments[0]
  return one ? ['e1', 'e2', 'e3', 'e4'].map((id) => ({ ...one, id })) : []
})
const picked = ref('e4')
/** 포트폴리오 모드는 main의 PortfolioPanel에 가짜 파일을 넘긴다 — 글이 있으면 완성본, 없으면 그 부품의 빈 상태. */
const portfolioFile = computed(() => {
  const file = flowMockFile('done')
  const p = file.document.portfolio
  p.template.sections = [
    { id: 's1', title: t('portfolio.firstSection'), description: '- 어떤 **문제**를 풀었나요?' },
    { id: 's2', title: '모델을 비교해 보니' },
  ]
  p.answers = portfolioWritten.value
    ? { s1: '붓꽃 데이터로 품종을 분류했습니다.', old: '예전 양식에 적었던 글입니다.' }
    : {}
  return file
})
const reproRows = [
  {
    algorithm: 'decision_tree',
    status: 'REPRODUCED',
    diff: 0,
    flipped: 0,
    rulesChanged: false,
    appOutdated: false,
  },
  {
    algorithm: 'knn',
    status: 'NOT_REPRODUCED',
    diff: -0.033,
    flipped: 1,
    rulesChanged: false,
    appOutdated: false,
  },
  {
    algorithm: 'svm',
    status: 'NOT_JUDGED',
    diff: 0.02,
    flipped: 0,
    rulesChanged: true,
    appOutdated: false,
  },
  {
    algorithm: 'random_forest',
    status: 'APP_OUTDATED',
    diff: 0.01,
    flipped: 0,
    rulesChanged: false,
    appOutdated: true,
  },
]
const blockers = [
  'NO_DATASET',
  'NO_CLAIM',
  'IMAGE_NOT_OPEN',
  'ENGINE_MISSING',
  'NO_TEST_DATASET',
  'COMPARING_OTHER',
]
const changedEntries = [
  { path: 'runs.json', state: 'MODIFIED' },
  { path: 'dataset/train.csv', state: 'UNCHANGED' },
  { path: 'notes.txt', state: 'ADDED' },
  { path: 'portfolio/document.md', state: 'REMOVED' },
]

/** 내려받는 파일 이름 — main은 화면에 쓰지 않고 다운로드 이름으로만 쓴다(`downloadBlob`). 목업은 내려받지 않는다. */
const DOWNLOAD_NAMES = ['inspect.gradingName', 'inspect.bundleName'] as const
void DOWNLOAD_NAMES
/** 못 연 줄의 사유 — main `reasonOf`와 같이 코드를 화면이 문장으로 바꾼다(CLAUDE.md §1.4). */
const unreadableCode: ClientErrorCode = 'PROJECT_FILE_NOT_ZIP'
function reasonOf(code: ClientErrorCode): string {
  return t(errorMessageKey(code))
}

const input = 'w-full rounded-field border border-line-strong bg-surface px-3 py-2'
const seg = 'rounded-field px-3 py-1 font-bold'
const silhouetteNote = ref(false)

/* ── 알림 예시 — 실제 화면이 `toasts.push`로 띄우는 인자 그대로, 셸의 진짜 AppToast가 그린다 ── */
const toastExamples = computed<ToastExample[]>(() => [
  // [다시 학습]이 거절될 때 — 실제는 첫 거절 이유가 토스트로 뜬다
  ['caution', 'inspect.comparingOtherRefused'],
  ['caution', 'inspect.engineVersionFallback', { stored: '1.5.2', used: '1.6.1' }],
  // mlpx가 하나도 없는 폴더를 열었을 때 — 본문 패널이 아니라 알림이다(실제 InspectView)
  ['caution', 'inspect.noProjectFiles', { count: 7 }],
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
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <span class="font-bold text-ink-soft">대조</span>
      <button
        v-for="r in repros"
        :key="r"
        type="button"
        :class="[seg, repro === r ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
        @click="repro = r"
      >
        {{ r }}
      </button>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <button
        type="button"
        :class="[seg, 'text-ink-soft']"
        @click="
          integrity =
            integrity === 'UNCHANGED'
              ? 'MODIFIED'
              : integrity === 'MODIFIED'
                ? 'UNKNOWN'
                : 'UNCHANGED'
        "
      >
        무결성: {{ integrity }}
      </button>
      <button type="button" :class="[seg, 'text-ink-soft']" @click="hasExperiment = !hasExperiment">
        실험 {{ hasExperiment ? '있음' : '없음' }}
      </button>
      <button
        type="button"
        :class="[seg, 'text-ink-soft']"
        @click="portfolioWritten = !portfolioWritten"
      >
        글 {{ portfolioWritten ? '있음' : '없음' }}
      </button>
      <button
        type="button"
        :class="[seg, comparingOther ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
        @click="comparingOther = !comparingOther"
      >
        다른 실험 대조 중
      </button>
      <button
        type="button"
        :class="[seg, reproFailure ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
        @click="reproFailure = !reproFailure"
      >
        대조 실패
      </button>
      <button type="button" :class="[seg, 'text-ink-soft']" @click="setBusy(!grading, bundling)">
        채점 묶는 중
      </button>
      <button type="button" :class="[seg, 'text-ink-soft']" @click="setBusy(grading, !bundling)">
        포트폴리오 묶는 중
      </button>
      <button
        type="button"
        :class="[seg, silhouetteNote ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
        @click="silhouetteNote = !silhouetteNote"
      >
        실루엣 표본 안내
      </button>
      <button type="button" :class="[seg, 'text-ink-soft']" @click="showToasts(toastExamples)">
        알림 예시
      </button>
      <!-- 전부 켬: 이 화면에서 동시에 켤 수 있는 조건부(문구·경고·잠김 이유·배지·진행 막대 등)를 다 켠다. 배타적인 분기는 가장 긴 쪽 -->
      <button
        type="button"
        :class="[seg, 'text-ink-soft']"
        @click="
          () => {
            hasExperiment = true
            portfolioWritten = true
            comparingOther = true
            reproFailure = true
            setBusy(true, true)
            silhouetteNote = true
          }
        "
      >
        전부 켬
      </button>
    </div>

    <!--
      할 일 카드 없음(교사 도구). 단추는 main 동작 바 그대로: 기본 자리에 명렬을 채우는 것, 끝에 결론.
      [멈추기]는 main처럼 채점 자료를 묶는 동안에만 앞에 더해진다. 진행은 단추 글자가 말한다(main에 막대 없음).
    -->
    <MockStepFrame :title="t('inspect.title')" :purpose="t('inspect.lead')">
      <template v-if="state !== 'empty'" #more>
        <AppButton variant="secondary"
          ><component :is="ACTION_ICONS.openFile" :size="18" aria-hidden="true" />{{
            t('inspect.pickFolder')
          }}</AppButton
        >
        <AppButton variant="secondary"
          ><component :is="ACTION_ICONS.openFile" :size="18" aria-hidden="true" />{{
            t('inspect.pickFiles')
          }}</AppButton
        >
        <!-- 마감일 설정(DeadlineSetter) -->
        <AppPopover>
          <template #trigger>
            <AppButton variant="secondary"
              ><component :is="ACTION_ICONS.setDeadline" :size="18" aria-hidden="true" />{{
                t('inspect.deadline.set')
              }}</AppButton
            >
          </template>
          <h3 :class="[cardTitle, 'mb-4']">{{ t('inspect.deadline.set') }}</h3>
          <label class="flex flex-col gap-1"
            ><span class="font-bold">{{ t('inspect.deadline.field') }}</span
            ><input type="datetime-local" step="60" value="2026-12-20T23:59" :class="input"
          /></label>
          <p class="mt-4 text-ink-soft">{{ t('inspect.deadline.note') }}</p>
          <AppButton v-if="deadlineOn" class="mt-4" variant="secondary">{{
            t('inspect.deadline.clear')
          }}</AppButton>
        </AppPopover>
        <AppButton v-if="grading" variant="secondary" @click="setBusy(false, bundling)">{{
          t('train.stop')
        }}</AppButton>
      </template>
      <template v-if="state !== 'empty'" #actions>
        <AppButton variant="secondary" :lock="busyLock">
          <component :is="ACTION_ICONS.exportFile" :size="18" aria-hidden="true" />
          {{
            bundling && !grading
              ? t('inspect.bundling', { done: 2, total: roster.length })
              : t('inspect.bundle')
          }}
        </AppButton>
        <AppButton :lock="busyLock">
          <component :is="ACTION_ICONS.exportFile" :size="18" aria-hidden="true" />
          {{
            grading
              ? t('inspect.bundling', { done: 3, total: roster.length })
              : t('inspect.grading')
          }}
        </AppButton>
      </template>

      <!-- ② 한눈 요약: main 머리의 맥락(제출물 n/m) 하나 -->
      <template v-if="state !== 'empty'" #facts>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('inspect.submissions') }}</dt>
          <dd :class="factValue">
            {{ t('inspect.readOf', { read: readCount, total: roster.length }) }}
          </dd>
        </div>
      </template>

      <!-- CSV 경고(main StepHeader의 note, 결정 110) -->
      <p class="text-ink-soft break-keep">{{ t('inspect.csvFormulaCaution') }}</p>

      <!-- 빈 상태 = 끌어다 놓는 과녁. main처럼 입구 둘이 그 안에 선다(AppEmpty) -->
      <div
        v-if="state === 'empty'"
        data-kind="empty"
        :class="[empty, dashedIdle, 'min-h-64 flex-1']"
      >
        <div class="flex flex-col items-center gap-4">
          <div>
            <p class="font-bold">{{ t('inspect.emptyReason') }}</p>
            <p class="max-w-prose text-ink-soft">{{ t('inspect.emptyNext') }}</p>
          </div>
          <div class="flex flex-wrap justify-center gap-3">
            <AppButton size="lg"
              ><component :is="ACTION_ICONS.openFile" :size="20" aria-hidden="true" />{{
                t('inspect.pickFolder')
              }}</AppButton
            >
            <AppButton size="lg" variant="secondary"
              ><component :is="ACTION_ICONS.openFile" :size="20" aria-hidden="true" />{{
                t('inspect.pickFiles')
              }}</AppButton
            >
          </div>
        </div>
      </div>

      <template v-else>
        <!-- ③ 작업판: 명렬 -->
        <section class="flex flex-col gap-2">
          <p v-if="sameCount > 0" class="text-ink-soft">{{ sameLine }}</p>
          <div
            data-kind="panel-table"
            class="overflow-auto rounded-card border border-line bg-surface shadow-card lg:max-h-150"
          >
            <table class="w-full tabular-nums text-left th-left">
              <thead class="sticky top-0 z-10 bg-surface-sunken" data-solid>
                <tr>
                  <th
                    v-for="c in COLUMNS"
                    :key="c.key"
                    scope="col"
                    class="px-3 py-0 text-left"
                    :class="foldOf(c)"
                  >
                    <button
                      v-if="c.sort"
                      type="button"
                      class="flex w-full items-center gap-1 py-2.5"
                      @click="sortBy(c.key)"
                    >
                      {{ t(c.label) }}
                      <component
                        :is="descending ? ACTION_ICONS.moveDown : ACTION_ICONS.moveUp"
                        :size="16"
                        :class="sort === c.key ? '' : 'invisible'"
                        aria-hidden="true"
                      />
                    </button>
                    <span v-else class="block py-2.5">{{ t(c.label) }}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="r in roster"
                  :key="r.label"
                  class="cursor-pointer border-t border-line hover:bg-surface-sunken"
                  :class="openedLabel === r.label ? 'bg-brand-soft font-bold' : ''"
                  @click="openedLabel = r.label"
                >
                  <td v-for="c in COLUMNS" :key="c.key" class="px-3 py-2" :class="foldOf(c)">
                    <AppBadge v-if="c.key === 'sameProject' && r.same !== ''">{{
                      r.same
                    }}</AppBadge>
                    <!-- main: 상태는 값이 아직 없는 줄만 회색, 마감은 지난 줄만 글자색(이내는 평문) -->
                    <span
                      v-else-if="c.key === 'state'"
                      class="whitespace-nowrap"
                      :class="r.state === 'read' ? 'text-ink-soft' : 'text-ink-faint'"
                      >{{ cell(r, c.key) }}</span
                    >
                    <span
                      v-else-if="c.key === 'updatedAt' && r.late"
                      class="whitespace-nowrap text-danger"
                      >{{ cell(r, c.key) }}</span
                    >
                    <span
                      v-else-if="c.key === 'updatedAt' && r.state !== 'read'"
                      class="whitespace-nowrap text-ink-faint"
                      >{{ cell(r, c.key) }}</span
                    >
                    <template v-else>{{ cell(r, c.key) }}</template>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <!-- ④ 고른 파일 -->
        <div class="mt-2 flex flex-col gap-3">
          <p v-if="!opened" class="text-ink-soft">{{ t('inspect.pickOne') }}</p>
          <!-- main `reasonOf(code)`: 못 여는 사유를 코드별 문장으로(교사가 왜 못 여는지 아는 유일한 자리) -->
          <p
            v-else-if="opened.state === 'unreadable'"
            data-kind="inner"
            :class="inner"
            class="bg-surface"
          >
            {{ reasonOf(unreadableCode) }}
          </p>
          <p v-else-if="opened.state === 'reading'" class="text-ink-soft">
            {{ t('inspect.reading') }}
          </p>
          <template v-else>
            <header :class="cardHead">
              <div class="flex min-w-0 flex-col gap-1">
                <h3 :class="[cardTitle, 'truncate']">{{ opened.label }}</h3>
                <p class="truncate text-ink-soft">
                  {{ [opened.id, opened.name].filter(Boolean).join(' ') }}
                </p>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <div class="flex gap-2" role="group" :aria-label="t('inspect.viewMode')">
                  <AppButton
                    v-for="one in VIEW_MODES"
                    :key="one.id"
                    :variant="mode === one.id ? 'primary' : 'secondary'"
                    :aria-pressed="mode === one.id"
                    @click="mode = one.id"
                  >
                    <component :is="one.icon" :size="18" aria-hidden="true" />{{ t(one.label) }}
                  </AppButton>
                </div>
                <!-- 학번과 이름 수정(StudentEditor) -->
                <AppPopover align="right">
                  <template #trigger>
                    <AppButton variant="secondary"
                      ><component :is="ACTION_ICONS.editSection" :size="16" aria-hidden="true" />{{
                        t('inspect.editStudent')
                      }}</AppButton
                    >
                  </template>
                  <h3 :class="[cardTitle, 'mb-4']">{{ t('inspect.editStudent') }}</h3>
                  <div class="flex flex-col gap-3">
                    <label class="flex flex-col gap-1"
                      ><span class="font-bold">{{ t('inspect.studentId') }}</span
                      ><input type="text" :value="opened.id" :class="input"
                    /></label>
                    <label class="flex flex-col gap-1"
                      ><span class="font-bold">{{ t('inspect.studentName') }}</span
                      ><input type="text" :value="opened.name" :class="input"
                    /></label>
                  </div>
                  <p class="mt-4 text-ink-soft">{{ t('inspect.editHint') }}</p>
                </AppPopover>
              </div>
            </header>

            <div v-if="mode === 'model'" class="grid gap-5 lg:grid-cols-3">
              <div class="flex min-w-0 flex-col gap-5">
                <!-- 요약(ProjectSummary) + 흐름도 단추(FlowOpenButton) -->
                <aside data-kind="panel" :class="panel">
                  <!-- 실제 부품: 과제 유형 · 종류별 요약 행 · 알고리즘 · 생성·수정 시각(마감 지나면 빨강) · 용량 경고 -->
                  <ProjectSummary
                    :key="opened.label"
                    :file="summaryFile"
                    with-name
                    :late="opened.late"
                  />
                  <div class="mt-3"><FlowOpenButton :file="flowMockFile('late')" lite /></div>
                </aside>

                <!-- 같은 프로젝트(SameProjectPanel) -->
                <section v-if="sameOn && opened.same" data-kind="panel" :class="panel">
                  <div :class="cardHead">
                    <h3 :class="[cardTitle, 'text-ink-soft']">
                      {{ t('inspect.sameProjectTitle') }}
                    </h3>
                    <AppBadge class="font-bold whitespace-nowrap">{{ opened.same }}</AppBadge>
                  </div>
                  <div>
                    <p class="text-ink-soft">{{ t('inspect.sameProjectNote') }}</p>
                    <p class="break-all text-ink-soft">3f2a9c10-7b4e-4d21-9a0f-1c2b3d4e5f60</p>
                  </div>
                  <ul class="-my-1 list-outside list-disc space-y-1 pl-5">
                    <li
                      v-for="r in roster.filter((x) => x.same === opened?.same)"
                      :key="r.label"
                      class="break-words"
                    >
                      <span :class="r.label === opened.label ? 'font-bold' : ''">{{
                        r.label
                      }}</span>
                      <span v-if="r.label === opened.label" class="ml-2 text-ink-faint">{{
                        t('inspect.thisFile')
                      }}</span>
                    </li>
                  </ul>
                </section>

                <!-- 무결성(IntegrityPanel) -->
                <section data-kind="panel" :class="panel">
                  <div :class="cardHead">
                    <h3 :class="[cardTitle, 'text-ink-soft']">{{ t('inspect.integrity') }}</h3>
                    <!-- main IntegrityPanel: 바뀐 흔적이 있을 때의 주의색만. 그대로면 색 없음 -->
                    <AppBadge class="whitespace-nowrap"
                      ><span
                        class="font-bold"
                        :class="integrity === 'UNCHANGED' ? '' : 'text-caution'"
                        >{{ t(`fileHash.${integrity}`) }}</span
                      ></AppBadge
                    >
                  </div>
                  <p class="text-ink-faint">{{ t('inspect.integrityNote') }}</p>
                  <!-- 그대로가 아닌 엔트리만(main은 '변경 없음'을 거른다) -->
                  <ul
                    v-if="integrity === 'MODIFIED'"
                    data-kind="inner"
                    :class="inner"
                    class="bg-surface"
                  >
                    <li
                      v-for="e in changedEntries.filter((x) => x.state !== 'UNCHANGED')"
                      :key="e.path"
                      class="-my-1 flex flex-wrap justify-between gap-x-4"
                    >
                      <span class="font-mono break-all">{{ e.path }}</span>
                      <span class="text-caution">{{ t(`entryHash.${e.state}`) }}</span>
                    </li>
                  </ul>
                </section>

                <!-- 재실행 대조(ReproducePanel) -->
                <section v-if="hasExperiment" data-kind="panel" :class="panel">
                  <div :class="cardHead">
                    <h3 :class="[cardTitle, 'text-ink-soft']">{{ t('inspect.reproduce') }}</h3>
                    <AppBadge class="font-bold whitespace-nowrap">{{
                      t('results.experimentName', { index: 4 })
                    }}</AppBadge>
                  </div>
                  <p class="text-ink-soft">{{ t('inspect.reproduceLead') }}</p>
                  <ul class="-my-1 flex flex-col gap-1 text-caution">
                    <li>
                      {{
                        t('inspect.matrixMismatch', {
                          model: t('predict.modelName', {
                            algorithm: t('algorithms.knn'),
                            runtime: 'ml.js',
                          }),
                        })
                      }}
                    </li>
                  </ul>
                  <ul v-if="repro === 'blocked'" class="-my-1 flex flex-col gap-1 text-ink-soft">
                    <li v-for="b in blockers" :key="b">{{ t(`inspect.blocked.${b}`) }}</li>
                  </ul>
                  <div class="mt-1 flex flex-wrap items-center gap-3">
                    <AppButton
                      v-if="repro === 'running' || repro === 'preparing'"
                      variant="secondary"
                      @click="repro = 'stopped'"
                      >{{ t('train.stop') }}</AppButton
                    >
                    <AppButton v-else :lock="startLock" @click="repro = 'running'">{{
                      t('inspect.reproduceStart')
                    }}</AppButton>
                    <span v-if="repro !== 'blocked'" class="text-ink-faint">{{
                      repro === 'idle'
                        ? t('train.estimateUnknown')
                        : repro === 'preparing'
                          ? t('train.estimate.minutes', { value: 2 })
                          : t('train.estimate.seconds', { value: 20 })
                    }}</span>
                  </div>
                  <!-- main ReproducePanel: 진행·멈춤 문장, 그 아래 실패 문장. 진행 막대는 없다 -->
                  <div
                    v-if="
                      reproFailure ||
                      repro === 'running' ||
                      repro === 'preparing' ||
                      repro === 'stopped'
                    "
                  >
                    <template v-if="repro === 'running' || repro === 'preparing'">
                      <p class="text-ink-soft">
                        {{
                          repro === 'preparing'
                            ? t('inspect.preparingDownload')
                            : t('inspect.reproducing', { done: 2, total: 4 })
                        }}
                      </p>
                      <p v-if="repro === 'preparing'" class="text-ink-soft">
                        {{ t('inspect.preparingStart') }}
                      </p>
                    </template>
                    <p v-else-if="repro === 'stopped'" class="text-ink-soft">
                      {{ t('inspect.reproduceStopped', { done: 2, total: 4 }) }}
                    </p>
                    <p v-if="reproFailure" class="text-caution">
                      {{ t('errors.JOB_FAILED', { detail: 'Worker terminated' }) }}
                    </p>
                  </div>
                  <ul
                    v-if="repro === 'done' || repro === 'stopped' || repro === 'running'"
                    class="flex flex-col gap-3"
                  >
                    <li
                      v-for="one in repro === 'done' ? reproRows : reproRows.slice(0, 2)"
                      :key="one.algorithm"
                      class="flex flex-col gap-1 border-t border-line pt-3 first:border-t-0 first:pt-0"
                    >
                      <p class="font-bold break-words">{{ t(`algorithms.${one.algorithm}`) }}</p>
                      <!-- last:-mb-px: 줄 끝은 배지(글줄 안쪽 1px)라 반행간 4px을 빼면 배지가 목록 아래 선·여백 안으로 3px 들어간다 — 보이는 간격 12 -->
                      <dl class="flex flex-wrap items-baseline gap-x-4 gap-y-1 last:-mb-px">
                        <div class="flex items-baseline gap-1.5">
                          <dt>
                            <AppBadge>{{ t('inspect.verdict') }}</AppBadge>
                          </dt>
                          <dd>{{ t(`reproduction.${one.status}`) }}</dd>
                        </div>
                        <div class="flex items-baseline gap-1.5">
                          <dt>
                            <AppBadge>{{ t('inspect.difference') }}</AppBadge>
                          </dt>
                          <dd class="break-words text-ink-soft">
                            <span v-if="one.flipped" class="mr-2">{{
                              t('inspect.flipped', { count: one.flipped })
                            }}</span>
                            {{
                              one.diff === 0
                                ? t('inspect.noDifference')
                                : t('inspect.delta', {
                                    metric: t('metrics.accuracy'),
                                    value: one.diff,
                                  })
                            }}
                          </dd>
                        </div>
                      </dl>
                      <p v-if="one.rulesChanged" class="text-ink-soft">
                        {{ t('inspect.rulesChanged', { version: '0.31.0' }) }}
                      </p>
                      <p v-if="one.appOutdated" class="text-ink-soft">
                        {{ t('inspect.appOutdated', { file: '0.40.0', app: '0.39.1' }) }}
                      </p>
                    </li>
                  </ul>
                </section>

                <!-- 실험 기록 — main처럼 결과 화면의 부품(ExperimentList)을 그대로 쓴다(사본을 만들지 않는다) -->
                <section v-if="hasExperiment" class="flex flex-col gap-1.5">
                  <h3 :class="[cardTitle, 'text-ink-soft']">{{ t('results.experimentTitle') }}</h3>
                  <ExperimentList
                    :experiments="experiments"
                    :selected="picked"
                    @pick="picked = $event"
                  />
                </section>
              </div>

              <!-- 오른쪽: 실험 상세(ExperimentDetail) 또는 빈 상태 -->
              <div class="flex min-w-0 flex-col gap-5 lg:col-span-2">
                <template v-if="hasExperiment">
                  <!-- 실험 상세(ExperimentDetail): 바뀐 설정(ChangeList) -->
                  <section data-kind="panel" :class="panel">
                    <h3 :class="[cardTitle, 'text-ink-soft']">{{ t('results.changeTitle') }}</h3>
                    <AppBadge v-if="picked === 'e1'" class="self-start">{{
                      t('results.firstRun')
                    }}</AppBadge>
                    <AppBadge v-else-if="picked === 'e2'" class="self-start break-keep">{{
                      t('results.noChange')
                    }}</AppBadge>
                    <MockChangeList v-else />
                  </section>
                  <!-- 점수 표 — main ExperimentDetail: 성공한 모델이 없으면 표 대신 '점수 없음'만 선다 -->
                  <section v-if="picked !== 'e3'" data-kind="panel" :class="panel">
                    <h3 :class="[cardTitle, 'text-ink-soft']">{{ t('results.scoreTitle') }}</h3>
                    <p class="text-ink-faint">{{ t('results.detailLead') }}</p>
                    <AppTable>
                      <thead>
                        <tr>
                          <th>{{ t('results.model') }}</th>
                          <th>{{ t('results.where') }}</th>
                          <!-- 머리글을 눌러 설명을 연다 — TermPopover가 그 용어 자체를 글자로 그린다(main ExperimentDetail) -->
                          <th class="whitespace-normal">
                            <TermPopover
                              :title="t('metrics.accuracy')"
                              :body="t('metricHelp.accuracy')"
                            />
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        <!-- 줄을 누르면 그 모델의 상세(RunDetail)가 아래에 선다 — main ExperimentDetail의 `pickRun`(줄 클릭) -->
                        <tr
                          v-for="r in [
                            { algorithm: 'decision_tree', runtime: 'mljs', score: '93.3%' },
                            { algorithm: 'knn', runtime: 'pyodide-sklearn', score: '90.0%' },
                          ]"
                          :key="r.algorithm"
                          class="cursor-pointer"
                          :class="pickedRun === r.algorithm ? 'bg-brand-soft font-bold' : ''"
                          @click="pickedRun = r.algorithm"
                        >
                          <th class="text-left">{{ t(`algorithms.${r.algorithm}`) }}</th>
                          <td class="whitespace-nowrap">{{ t(`runtimes.${r.runtime}`) }}</td>
                          <td>{{ r.score }}</td>
                        </tr>
                      </tbody>
                    </AppTable>
                    <!-- 군집 실험에서 표본으로 잰 실루엣 — main처럼 표 아래의 흐린 줄, 자료 종류마다 문장이 다르다 -->
                    <p v-if="silhouetteNote" class="text-ink-faint">
                      {{
                        t(`results.${opened.dataType}.silhouetteSampled`, {
                          used: 2000,
                          total: 5400,
                        })
                      }}
                    </p>
                  </section>
                  <section v-else data-kind="panel" :class="panel">
                    <div>
                      <p class="font-bold">{{ t('results.noSuccess') }}</p>
                      <p class="text-ink-soft">{{ t('results.noSuccessNext') }}</p>
                    </div>
                  </section>
                  <!-- 모델 하나의 상세(RunDetail) — 성공한 모델이 있을 때만 -->
                  <section v-if="picked !== 'e3'" data-kind="panel" :class="panel">
                    <p class="font-bold">
                      {{ t('results.detailFor', { model: t(`algorithms.${pickedRun}`) }) }}
                    </p>
                    <h4 class="font-bold">{{ t('results.paramTitle') }}</h4>
                    <p class="text-ink-soft">{{ t('train.noTuning') }}</p>
                  </section>
                  <!-- 실패한 모델 — main처럼 맨 끝, 접어 둔 무색 상자 -->
                  <details class="rounded-panel border border-line bg-surface">
                    <summary class="cursor-pointer px-4 py-2.5 font-bold text-ink-soft">
                      {{ t('results.failedTitle', 1) }}
                    </summary>
                    <ul class="flex flex-col gap-3 border-t border-line p-3">
                      <li class="flex flex-col gap-1">
                        <span class="font-bold">{{ t('algorithms.svm') }}</span>
                        <span class="text-ink-soft">{{
                          t('errors.TARGET_SINGLE_CLASS', { target: 'species' })
                        }}</span>
                        <details class="text-ink-faint">
                          <summary class="cursor-pointer">{{ t('results.failureDetail') }}</summary>
                          <p class="mt-1 break-words">ConvergenceWarning</p>
                        </details>
                      </li>
                    </ul>
                  </details>
                </template>
                <!-- 끌어 놓을 수 없는 빈 상태 — main처럼 AppEmpty(테두리 없음). 점선은 끌어 놓는 자리의 뜻이다 -->
                <AppEmpty
                  v-else
                  data-kind="empty"
                  :reason="t('inspect.noExperiment')"
                  :next="t('inspect.noExperimentNext')"
                />
              </div>
            </div>

            <!-- 포트폴리오 모드 — main의 PortfolioPanel 그대로(완성본·빈 상태를 그 부품이 가른다) -->
            <PortfolioPanel v-else :key="String(portfolioWritten)" :file="portfolioFile" />
          </template>
        </div>
      </template>
    </MockStepFrame>
  </div>
</template>
