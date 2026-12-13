<script setup lang="ts">
/**
 * 목업 — 교사용 점검 화면의 새 디자인 (#52). 앱 코드가 아니다. 개발 서버에서만 라우트가 선다.
 *
 * 점검은 단계가 아니라 교사 도구지만 같은 틀(`MockStepFrame`)을 쓴다. 할 일 등록부가 없으니
 * `done`/`task`만 주고, 결론 단추는 채점 자료 다운로드다. 나머지 동작 바는 본문 판으로 내렸다.
 *
 * **기존 화면의 항목을 하나도 빼지 않는다.** 원본: views/InspectView.vue + views/inspect/**.
 *   머리(제목·안내·CSV 경고·파일 n/m 배지) · 빈 상태(폴더/파일 고르기, 끌어 놓기)
 *   동작 바(폴더 선택 · mlpx 파일 선택 · 마감일 설정 팝오버 · 멈추기 · 포트폴리오 다운로드 · 채점 자료 다운로드)
 *   같은 프로젝트 요약 문장 · 명렬 표(정렬 머리 · 같은 프로젝트 배지 · 상태 · 마감 판정)
 *   고른 파일: 머리(파일 이름 · 학생 줄 · 열람 모드 · 학번과 이름 수정 팝오버)
 *     모델 모드: 요약 + 흐름도 단추 · 같은 프로젝트 판 · 무결성 판 · 재실행 대조 판 · 실험 기록 · 실험 상세/빈 상태
 *     포트폴리오 모드: 완성본 / 빈 상태
 * 값은 지어낸 것이고 학생 이름은 가짜다.
 */
import { fact, panel, empty, dashedIdle, choice, on, off, showToasts, type ToastExample, cardTitle, cardHead, inner } from './looks'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import './glass.css'

import AppBadge from '@/components/AppBadge.vue'
import AppButton from '@/components/AppButton.vue'
import AppPopover from '@/components/AppPopover.vue'
import TermPopover from '@/components/TermPopover.vue'
import ProjectSummary from '@/components/ProjectSummary.vue'
import FlowOpenButton from '@/components/flow/FlowOpenButton.vue'
import { ACTION_ICONS, STEP_ICONS } from '@/icons'
import { issueBusyLock, lockFor } from '@/locks'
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

type Row = { label: string; id: string; name: string; project: string; experiments: number; runs: number; state: 'read' | 'reading' | 'unreadable'; dataType: 'tabular' | 'image'; same: string; late: boolean }
const roster = computed<Row[]>(() => [
  { label: '1반_01.mlpx', id: '10101', name: '학생 1', project: '붓꽃 분류', experiments: 4, runs: 9, state: 'read', dataType: 'tabular', same: sameOn.value ? 'A' : '', late: false },
  { label: '1반_02.mlpx', id: '10102', name: '학생 2', project: '타이타닉 생존', experiments: 2, runs: 3, state: 'read', dataType: 'tabular', same: '', late: deadlineOn.value },
  { label: '1반_03.mlpx', id: '', name: '학생 3', project: '붓꽃 분류', experiments: 3, runs: 5, state: 'read', dataType: 'tabular', same: sameOn.value ? 'A' : '', late: false },
  { label: '1반_04.mlpx', id: '10104', name: '', project: '손글씨 숫자', experiments: 1, runs: 1, state: state.value === 'reading' ? 'reading' : 'read', dataType: 'image', same: '', late: false },
  { label: '1반_05.mlpx', id: '', name: '', project: '', experiments: 0, runs: 0, state: state.value === 'unreadable' ? 'unreadable' : state.value === 'reading' ? 'reading' : 'read', dataType: 'tabular', same: '', late: false },
])
const readCount = computed(() => roster.value.filter((r) => r.state === 'read').length)
const lateCount = computed(() => roster.value.filter((r) => r.late).length)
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
    ...(sameOn.value ? [{ key: 'sameProject', label: 'inspect.sameProjectColumn', sort: true, wide: true }] : []),
    { key: 'studentId', label: 'inspect.studentId', sort: true, wide: true },
    { key: 'studentName', label: 'inspect.studentName', sort: true, wide: true },
    { key: 'projectName', label: 'inspect.projectName', sort: true, wide: true },
    { key: 'experiments', label: 'inspect.experiments', sort: true, wide: true },
    { key: 'runs', label: 'inspect.runs', sort: true, wide: true },
  ]
  const stateColumn: Column = { key: 'state', label: 'inspect.state', sort: false }
  if (!deadlineOn.value) return [...base, stateColumn]
  return [...base, { key: 'updatedAt', label: 'inspect.deadline.column', sort: true }, { ...stateColumn, fold: 'hidden xl:table-cell' }]
})
const foldOf = (c: Column): string => c.fold ?? (c.wide ? 'hidden md:table-cell' : '')

/** 실제처럼 채점·포트폴리오 묶기 중에는 둘 다 `busyLock`으로 잠긴다. */
const busyLock = computed(() => issueBusyLock(grading.value || bundling.value))
/** 재실행 대조: 다른 실험을 대조 중이면 [대조 시작]이 잠긴다(실제 `startLock`). 실패 문장은 `failure`. */
const comparingOther = ref(false)
const startLock = computed(() => lockFor('reproduceComparing', { comparingOther: comparingOther.value }))
const reproFailure = ref(false)
/** 요약은 실제 `ProjectSummary`에 가짜 ProjectFile을 넘겨 그린다(대시보드의 FlowCard와 같은 방식). */
const summaryFile = computed(() => flowMockFile(opened.value?.dataType === 'image' ? 'image' : 'done'))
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
    case 'label': return r.label
    case 'studentId': return r.state === 'read' ? r.id || t('inspect.noStudentId') : ''
    case 'studentName': return r.state === 'read' ? r.name || t('inspect.noStudentName') : ''
    case 'projectName': return r.project
    case 'experiments': return r.state === 'read' ? t('results.experimentCount', r.experiments) : ''
    case 'runs': return r.state === 'read' ? t('meta.countUnit', r.runs) : ''
    case 'state': return r.state === 'read' ? t(`dataTypes.${r.dataType}`) : r.state === 'unreadable' ? t('inspect.unreadable') : t('inspect.reading')
    case 'sameProject': return r.same
    case 'updatedAt': return r.state !== 'read' ? (r.state === 'unreadable' ? t('inspect.unreadable') : t('inspect.reading')) : t(`inspect.deadline.${r.late ? 'late' : 'onTime'}`)
    default: return ''
  }
}
const openedLabel = ref('1반_01.mlpx')
const opened = computed(() => roster.value.find((r) => r.label === openedLabel.value))
const sameLine = computed(() =>
  sameCount.value === roster.value.length ? t('inspect.sameProjectAll', { files: sameCount.value }) : t('inspect.sameProjectSummary', { files: sameCount.value }),
)

const experiments = [
  { id: 'e4', order: 4, startedAt: '2026. 12. 13. 오전 10:34', score: '93.3%' as string | null },
  { id: 'e3', order: 3, startedAt: '2026. 12. 13. 오전 10:21', score: null },
  { id: 'e2', order: 2, startedAt: '2026. 12. 13. 오전 10:09', score: '86.7%' },
  { id: 'e1', order: 1, startedAt: '2026. 12. 13. 오전 10:02', score: '80.0%' },
]
const picked = ref('e4')
const reproRows = [
  { algorithm: 'decision_tree', status: 'REPRODUCED', diff: 0, flipped: 0, rulesChanged: false, appOutdated: false },
  { algorithm: 'knn', status: 'NOT_REPRODUCED', diff: -0.033, flipped: 1, rulesChanged: false, appOutdated: false },
  { algorithm: 'svm', status: 'NOT_JUDGED', diff: 0.02, flipped: 0, rulesChanged: true, appOutdated: false },
  { algorithm: 'random_forest', status: 'APP_OUTDATED', diff: 0.01, flipped: 0, rulesChanged: false, appOutdated: true },
]
const blockers = ['NO_DATASET', 'NO_CLAIM', 'IMAGE_NOT_OPEN', 'ENGINE_MISSING', 'NO_TEST_DATASET', 'COMPARING_OTHER']
const changedEntries = [
  { path: 'runs.json', state: 'MODIFIED' },
  { path: 'dataset/train.csv', state: 'UNCHANGED' },
  { path: 'notes.txt', state: 'ADDED' },
  { path: 'portfolio/document.md', state: 'REMOVED' },
]
const sections = [
  { title: '무엇을 했나요', answer: '붓꽃 데이터로 품종을 분류했습니다.' },
  { title: '모델을 비교해 보니', answer: '' },
]

const input = 'w-full rounded-field border border-line-strong bg-surface px-3 py-2'
const seg = 'rounded-field px-3 py-1 font-bold'
const silhouetteNote = ref(false)

/* ── 알림 예시 — 실제 화면이 `toasts.push`로 띄우는 인자 그대로, 셸의 진짜 AppToast가 그린다 ── */
const toastExamples = computed<ToastExample[]>(() => [
  // [다시 학습]이 거절될 때 — 실제는 첫 거절 이유가 토스트로 뜬다
  ['caution', 'inspect.comparingOtherRefused'],
  ['caution', 'inspect.engineVersionFallback', { stored: '1.5.2', used: '1.6.1' }],
])
</script>

<template>
  <div class="flex min-h-full flex-col">
    <!-- 목업 전용 -->
    <div data-mock-strip class="mx-4 mt-4 flex flex-wrap items-center gap-2 rounded-field border border-dashed border-line-strong px-3 py-2 sm:mx-5">
      <span class="font-bold text-ink-soft">목업 상태</span>
      <button v-for="s in states" :key="s.id" type="button" :class="[seg, state === s.id ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="state = s.id">{{ s.label }}</button>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <span class="font-bold text-ink-soft">대조</span>
      <button v-for="r in repros" :key="r" type="button" :class="[seg, repro === r ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="repro = r">{{ r }}</button>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <button type="button" :class="[seg, 'text-ink-soft']" @click="integrity = integrity === 'UNCHANGED' ? 'MODIFIED' : integrity === 'MODIFIED' ? 'UNKNOWN' : 'UNCHANGED'">무결성: {{ integrity }}</button>
      <button type="button" :class="[seg, 'text-ink-soft']" @click="hasExperiment = !hasExperiment">실험 {{ hasExperiment ? '있음' : '없음' }}</button>
      <button type="button" :class="[seg, 'text-ink-soft']" @click="portfolioWritten = !portfolioWritten">글 {{ portfolioWritten ? '있음' : '없음' }}</button>
      <button type="button" :class="[seg, comparingOther ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="comparingOther = !comparingOther">다른 실험 대조 중</button>
      <button type="button" :class="[seg, reproFailure ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="reproFailure = !reproFailure">대조 실패</button>
      <button type="button" :class="[seg, 'text-ink-soft']" @click="grading = !grading">채점 묶는 중</button>
      <button type="button" :class="[seg, 'text-ink-soft']" @click="bundling = !bundling">포트폴리오 묶는 중</button>
      <button type="button" :class="[seg, silhouetteNote ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="silhouetteNote = !silhouetteNote">실루엣 표본 안내</button>
      <button type="button" :class="[seg, 'text-ink-soft']" @click="showToasts(toastExamples)">알림 예시</button>
      <!-- 전부 켬: 이 화면에서 동시에 켤 수 있는 조건부(문구·경고·잠김 이유·배지·진행 막대 등)를 다 켠다. 배타적인 분기는 가장 긴 쪽 -->
      <button type="button" :class="[seg, 'text-ink-soft']" @click="hasExperiment = true; portfolioWritten = true; comparingOther = true; reproFailure = true; grading = true; bundling = true; silhouetteNote = true">전부 켬</button>
    </div>

    <!--
      점검은 단계가 아니라 교사 도구라 할 일 등록부가 없다 — `done`/`task`만 준다.
      결론 단추는 "채점 자료 다운로드"(소유자 확정). 보조는 포트폴리오 다운로드, 묶는 중에는 멈추기.
    -->
    <MockStepFrame
      thumb-below
      below-min="min-h-61.5"
      :title="t('inspect.title')"
      :purpose="t('inspect.lead')"
      :done="false"
      :task="state === 'empty' ? t('inspect.emptyReason') : t('inspect.grading')"
    >
      <template #actions>
        <template v-if="state === 'empty'">
          <AppButton variant="secondary"><component :is="ACTION_ICONS.openFile" :size="18" aria-hidden="true" />{{ t('inspect.pickFiles') }}</AppButton>
          <AppButton><component :is="ACTION_ICONS.openFile" :size="18" aria-hidden="true" />{{ t('inspect.pickFolder') }}</AppButton>
        </template>
        <template v-else>
          <!-- 실제처럼 셋이 함께 선다: 멈추기는 더해지고, 다운로드 둘은 묶는 동안 `busyLock`으로 잠긴다 -->
          <!-- 멈추기 자리는 늘 잡아 둔다(묶기 시작·끝에 단추 줄이 움직이지 않게). 쉬는 동안은 보이지도 눌리지도 않는다 -->
          <AppButton variant="secondary" :class="grading || bundling ? '' : 'invisible'" @click="grading = false; bundling = false">{{ t('train.stop') }}</AppButton>
          <AppButton variant="secondary" :lock="busyLock">
            <component :is="ACTION_ICONS.exportFile" :size="18" aria-hidden="true" />
            {{ bundling ? t('inspect.bundling', { done: 2, total: roster.length }) : t('inspect.bundle') }}
          </AppButton>
          <AppButton :lock="busyLock">
            <component :is="ACTION_ICONS.exportFile" :size="18" aria-hidden="true" />
            {{ grading ? t('inspect.bundling', { done: 3, total: roster.length }) : t('inspect.grading') }}
          </AppButton>
        </template>
      </template>

      <!-- ② 한눈 요약 -->
      <template v-if="state !== 'empty'" #facts>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('inspect.submissions') }}</dt>
          <dd class="text-2xl font-bold tabular-nums">{{ t('inspect.readOf', { read: readCount, total: roster.length }) }}</dd>
          <div class="mt-2 h-1.5 overflow-hidden rounded-pill bg-surface"><div class="h-full rounded-pill bg-brand" :style="{ width: `${(readCount / roster.length) * 100}%` }" /></div>
        </div>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('inspect.sameProjectColumn') }}</dt>
          <dd class="text-2xl font-bold tabular-nums" :class="sameCount ? 'text-caution' : ''">{{ sameCount }}</dd>
        </div>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('inspect.deadline.late') }}</dt>
          <dd class="text-2xl font-bold tabular-nums" :class="lateCount ? 'text-danger' : ''">{{ deadlineOn ? lateCount : '–' }}</dd>
        </div>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('inspect.unreadable') }}</dt>
          <dd class="text-2xl font-bold tabular-nums" :class="state === 'unreadable' ? 'text-danger' : ''">{{ state === 'unreadable' ? 1 : 0 }}</dd>
        </div>
      </template>

    <!-- CSV 경고(원본 StepHeader의 안내) -->
    <p class="flex items-center gap-2 text-caution break-keep"><span aria-hidden="true">⚠</span>{{ t('inspect.csvFormulaCaution') }}</p>

    <!-- 명렬을 채우는 것 · 마감일 — 엄지 바에서 내린 동작 바의 나머지 -->
    <section v-if="state !== 'empty'" data-kind="panel" :class="panel">
      <div class="flex flex-wrap items-center gap-3">
        <AppButton variant="secondary"><component :is="ACTION_ICONS.openFile" :size="18" aria-hidden="true" />{{ t('inspect.pickFolder') }}</AppButton>
        <AppButton variant="secondary"><component :is="ACTION_ICONS.openFile" :size="18" aria-hidden="true" />{{ t('inspect.pickFiles') }}</AppButton>
        <!-- 마감일 설정(DeadlineSetter) -->
        <AppPopover>
          <template #trigger>
            <AppButton variant="secondary"><component :is="ACTION_ICONS.setDeadline" :size="18" aria-hidden="true" />{{ t('inspect.deadline.set') }}</AppButton>
          </template>
          <h3 :class="[cardTitle, 'mb-4']">{{ t('inspect.deadline.set') }}</h3>
          <label class="flex flex-col gap-1"><span class="font-bold">{{ t('inspect.deadline.field') }}</span><input type="datetime-local" step="60" value="2026-12-20T23:59" :class="input" /></label>
          <p class="mt-4 leading-relaxed text-ink-faint">{{ t('inspect.deadline.note') }}</p>
          <AppButton v-if="deadlineOn" class="mt-4" variant="secondary">{{ t('inspect.deadline.clear') }}</AppButton>
        </AppPopover>
      </div>
      <!-- 묶는 동안 진행 막대 -->
      <div v-if="grading || bundling" class="h-2 w-full overflow-hidden rounded-pill bg-surface-sunken" role="progressbar">
        <div class="h-full rounded-pill bg-brand" :style="{ width: grading ? '60%' : '40%' }" />
      </div>
      <p class="text-ink-soft">⤓ {{ t('inspect.gradingName') }} · {{ t('inspect.bundleName') }}</p>
    </section>

    <!-- 빈 상태 = 끌어다 놓는 과녁 -->
    <div v-if="state === 'empty'" data-kind="empty" :class="[empty, dashedIdle, 'min-h-64 flex-1']">
      <div class="flex flex-col items-center gap-2">
        <component :is="ACTION_ICONS.openFile" :size="40" class="text-ink-faint" aria-hidden="true" />
        <p class="font-bold">{{ t('inspect.emptyReason') }}</p>
        <p class="max-w-prose text-ink-soft">{{ t('inspect.emptyNext') }}</p>
      </div>
    </div>

    <template v-else>
      <p v-if="state === 'noFiles'" data-kind="panel" :class="panel" class="text-caution">{{ t('inspect.noProjectFiles', { count: 7 }) }}</p>

      <!-- ③ 작업판: 명렬 -->
      <section class="flex flex-col gap-2">
        <p v-if="sameCount > 0" class="flex items-center gap-2 text-ink-soft"><AppBadge>A</AppBadge>{{ sameLine }}</p>
        <div data-kind="panel-table" class="overflow-auto rounded-card border border-line bg-surface shadow-card lg:max-h-150">
          <table class="w-full tabular-nums text-left [&_th]:text-left">
            <thead class="sticky top-0 z-10 bg-surface-sunken" data-solid>
              <tr>
                <th v-for="c in COLUMNS" :key="c.key" scope="col" class="px-3 py-0 text-left" :class="foldOf(c)">
                  <button v-if="c.sort" type="button" class="flex w-full items-center gap-1 py-2.5" @click="sortBy(c.key)">
                    {{ t(c.label) }}
                    <component :is="descending ? ACTION_ICONS.moveDown : ACTION_ICONS.moveUp" :size="16" :class="sort === c.key ? '' : 'invisible'" aria-hidden="true" />
                  </button>
                  <span v-else class="block py-2.5">{{ t(c.label) }}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in roster" :key="r.label" class="cursor-pointer border-t border-line hover:bg-surface-sunken" :class="openedLabel === r.label ? 'bg-brand-soft font-bold' : ''" @click="openedLabel = r.label">
                <td v-for="c in COLUMNS" :key="c.key" class="px-3 py-2" :class="foldOf(c)">
                  <AppBadge v-if="c.key === 'sameProject' && r.same !== ''">{{ r.same }}</AppBadge>
                  <span v-else-if="c.key === 'state'" class="inline-flex items-center gap-1.5 whitespace-nowrap" :class="r.state === 'read' ? 'text-ink-soft' : 'text-ink-faint'">
                    <span class="size-2 rounded-full" :class="r.state === 'read' ? 'bg-positive' : r.state === 'unreadable' ? 'bg-danger' : 'bg-chart-3'" aria-hidden="true" />{{ cell(r, c.key) }}
                  </span>
                  <span v-else-if="c.key === 'updatedAt'" class="whitespace-nowrap" :class="r.late ? 'text-danger' : r.state !== 'read' ? 'text-ink-faint' : 'text-positive'">{{ cell(r, c.key) }}</span>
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
        <p v-else-if="opened.state === 'unreadable'" data-kind="inner" :class="inner" class="bg-surface leading-relaxed text-danger">{{ t('inspect.unreadable') }} (오류 코드 문장)</p>
        <p v-else-if="opened.state === 'reading'" class="text-ink-soft">{{ t('inspect.reading') }}</p>
        <template v-else>
          <header :class="cardHead">
            <div class="flex min-w-0 flex-col gap-1">
              <h3 :class="[cardTitle, 'truncate']">{{ opened.label }}</h3>
              <p class="truncate text-ink-soft">{{ [opened.id, opened.name].filter(Boolean).join(' ') }}</p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <div class="flex gap-2" role="group" :aria-label="t('inspect.viewMode')">
                <AppButton v-for="one in VIEW_MODES" :key="one.id" :variant="mode === one.id ? 'primary' : 'secondary'" :aria-pressed="mode === one.id" @click="mode = one.id">
                  <component :is="one.icon" :size="18" aria-hidden="true" />{{ t(one.label) }}
                </AppButton>
              </div>
              <!-- 학번과 이름 수정(StudentEditor) -->
              <AppPopover align="right">
                <template #trigger>
                  <AppButton variant="secondary"><component :is="ACTION_ICONS.editSection" :size="16" aria-hidden="true" />{{ t('inspect.editStudent') }}</AppButton>
                </template>
                <h3 :class="[cardTitle, 'mb-4']">{{ t('inspect.editStudent') }}</h3>
                <div class="flex flex-col gap-3">
                  <label class="flex flex-col gap-1"><span class="font-bold">{{ t('inspect.studentId') }}</span><input type="text" :value="opened.id" :class="input" /></label>
                  <label class="flex flex-col gap-1"><span class="font-bold">{{ t('inspect.studentName') }}</span><input type="text" :value="opened.name" :class="input" /></label>
                </div>
                <p class="mt-4 leading-relaxed text-ink-faint">{{ t('inspect.editHint') }}</p>
              </AppPopover>
            </div>
          </header>

          <div v-if="mode === 'model'" class="grid gap-5 lg:grid-cols-3">
            <div class="flex min-w-0 flex-col gap-5">
              <!-- 요약(ProjectSummary) + 흐름도 단추(FlowOpenButton) -->
              <aside data-kind="panel" :class="panel">
                <!-- 실제 부품: 과제 유형 · 종류별 요약 행 · 알고리즘 · 생성·수정 시각(마감 지나면 빨강) · 용량 경고 -->
                <ProjectSummary :key="opened.label" :file="summaryFile" with-name :late="opened.late" />
                <div class="mt-3"><FlowOpenButton :file="flowMockFile('late')" lite /></div>
              </aside>

              <!-- 같은 프로젝트(SameProjectPanel) -->
              <section v-if="sameOn && opened.same" data-kind="panel" :class="panel">
                <div :class="cardHead">
                  <h3 :class="[cardTitle, 'text-ink-soft']">{{ t('inspect.sameProjectTitle') }}</h3>
                  <AppBadge class="font-bold whitespace-nowrap">{{ opened.same }}</AppBadge>
                </div>
                <p class="text-ink-faint">{{ t('inspect.sameProjectNote') }}</p>
                <p class="break-all text-ink-soft">3f2a9c10-7b4e-4d21-9a0f-1c2b3d4e5f60</p>
                <ul class="list-outside list-disc space-y-1 pl-5">
                  <li v-for="r in roster.filter((x) => x.same === opened?.same)" :key="r.label" class="break-words">
                    <span :class="r.label === opened.label ? 'font-bold' : ''">{{ r.label }}</span>
                    <span v-if="r.label === opened.label" class="ml-2 text-ink-faint">{{ t('inspect.thisFile') }}</span>
                  </li>
                </ul>
              </section>

              <!-- 무결성(IntegrityPanel) -->
              <section data-kind="panel" :class="panel">
                <div :class="cardHead">
                  <h3 :class="[cardTitle, 'text-ink-soft']">{{ t('inspect.integrity') }}</h3>
                  <AppBadge class="whitespace-nowrap"><span class="font-bold" :class="integrity === 'UNCHANGED' ? 'text-positive' : 'text-caution'">{{ t(`fileHash.${integrity}`) }}</span></AppBadge>
                </div>
                <p class="leading-relaxed text-ink-faint">{{ t('inspect.integrityNote') }}</p>
                <ul v-if="integrity === 'MODIFIED'" data-kind="inner" :class="inner" class="bg-surface">
                  <li v-for="e in changedEntries" :key="e.path" class="flex flex-wrap justify-between gap-x-4">
                    <span class="font-mono break-all">{{ e.path }}</span>
                    <span class="text-caution">{{ t(`entryHash.${e.state}`) }}</span>
                  </li>
                </ul>
              </section>

              <!-- 재실행 대조(ReproducePanel) -->
              <section v-if="hasExperiment" data-kind="panel" :class="panel">
                <div :class="cardHead">
                  <h3 :class="[cardTitle, 'text-ink-soft']">{{ t('inspect.reproduce') }}</h3>
                  <AppBadge class="font-bold whitespace-nowrap">{{ t('results.experimentName', { index: 4 }) }}</AppBadge>
                </div>
                <p class="text-ink-faint">{{ t('inspect.reproduceLead') }}</p>
                <ul class="flex flex-col gap-1 text-caution">
                  <li>{{ t('inspect.matrixMismatch', { model: t('predict.modelName', { algorithm: t('algorithms.knn'), runtime: 'ml.js' }) }) }}</li>
                </ul>
                <ul v-if="repro === 'blocked'" class="flex flex-col gap-1 text-ink-soft">
                  <li v-for="b in blockers" :key="b" class="flex gap-2"><span aria-hidden="true">🔒</span>{{ t(`inspect.blocked.${b}`) }}</li>
                </ul>
                <div class="mt-1 flex flex-wrap items-center gap-3">
                  <AppButton v-if="repro === 'running' || repro === 'preparing'" variant="secondary" @click="repro = 'stopped'">{{ t('train.stop') }}</AppButton>
                  <AppButton v-else :lock="startLock" @click="repro = 'running'">{{ t('inspect.reproduceStart') }}</AppButton>
                  <span v-if="repro !== 'blocked'" class="text-ink-faint">{{ repro === 'idle' ? t('train.estimateUnknown') : repro === 'preparing' ? t('train.estimate.minutes', { value: 2 }) : t('train.estimate.seconds', { value: 20 }) }}</span>
                </div>
                <!-- 실제 `failure`: 대조가 실패하면 그 실험 자리에 에러 문장이 남는다 -->
                <p v-if="reproFailure" class="text-caution">{{ t('errors.JOB_FAILED', { detail: 'Worker terminated' }) }}</p>
                <template v-if="repro === 'running' || repro === 'preparing'">
                  <p class="text-ink-soft">{{ repro === 'preparing' ? t('inspect.preparingDownload') : t('inspect.reproducing', { done: 2, total: 4 }) }}</p>
                  <p v-if="repro === 'preparing'" class="text-ink-soft">{{ t('inspect.preparingStart') }}</p>
                  <div class="h-2 overflow-hidden rounded-pill bg-surface-sunken" role="progressbar"><div class="h-full rounded-pill bg-brand" :style="{ width: repro === 'preparing' ? '10%' : '50%' }" /></div>
                </template>
                <p v-else-if="repro === 'stopped'" class="text-ink-soft">{{ t('inspect.reproduceStopped', { done: 2, total: 4 }) }}</p>
                <ul v-if="repro === 'done' || repro === 'stopped' || repro === 'running'" class="flex flex-col gap-3">
                  <li v-for="one in repro === 'done' ? reproRows : reproRows.slice(0, 2)" :key="one.algorithm" class="flex flex-col gap-1 border-t border-line pt-3 first:border-t-0 first:pt-0">
                    <p class="font-bold break-words">{{ t(`algorithms.${one.algorithm}`) }}</p>
                    <dl class="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                      <div class="flex items-baseline gap-1.5">
                        <dt class="text-ink-soft">{{ t('inspect.verdict') }}</dt>
                        <dd :class="one.status === 'REPRODUCED' ? 'text-positive' : one.status === 'NOT_REPRODUCED' ? 'text-danger' : 'text-ink-soft'">{{ t(`reproduction.${one.status}`) }}</dd>
                      </div>
                      <div class="flex items-baseline gap-1.5">
                        <dt class="text-ink-soft">{{ t('inspect.difference') }}</dt>
                        <dd class="break-words text-ink-soft">
                          <span v-if="one.flipped" class="mr-2">{{ t('inspect.flipped', { count: one.flipped }) }}</span>
                          {{ one.diff === 0 ? t('inspect.noDifference') : t('inspect.delta', { metric: t('metrics.accuracy'), value: one.diff }) }}
                        </dd>
                      </div>
                    </dl>
                    <p v-if="one.rulesChanged" class="text-ink-soft">{{ t('inspect.rulesChanged', { version: '0.31.0' }) }}</p>
                    <p v-if="one.appOutdated" class="text-ink-soft">{{ t('inspect.appOutdated', { file: '0.40.0', app: '0.39.1' }) }}</p>
                  </li>
                </ul>
              </section>

              <!-- 실험 기록(ExperimentList) — 고르는 카드 -->
              <section v-if="hasExperiment" class="flex flex-col gap-1.5">
                <h3 :class="[cardTitle, 'text-ink-soft']">{{ t('results.experimentTitle') }}</h3>
                <button
                  v-for="e in experiments"
                  :key="e.id"
                  type="button"
                  data-kind="choice" :class="[choice, picked === e.id ? on : off]"
                  @click="picked = e.id"
                >
                  <!-- 실제 ExperimentList와 같은 줄: 번호 · 시작 시각, 아래에 지표 이름과 대표 점수(실패면 그 문장) -->
                  <span class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span class="font-bold">{{ t('results.experimentName', { index: e.order }) }}</span>
                    <span class="text-ink-faint">{{ e.startedAt }}</span>
                  </span>
                  <span v-if="e.score" class="flex items-baseline gap-2">
                    <span class="text-ink-soft">{{ t('metrics.accuracy') }}</span>
                    <span class="font-bold tabular-nums">{{ e.score }}</span>
                  </span>
                  <span v-else class="text-ink-faint">{{ t('results.noSuccess') }}</span>
                </button>
              </section>
            </div>

            <!-- 오른쪽: 실험 상세(ExperimentDetail) 또는 빈 상태 -->
            <div class="flex min-w-0 flex-col gap-5 lg:col-span-2">
              <template v-if="hasExperiment">
                <!-- 실험 상세(ExperimentDetail): 바뀐 설정(ChangeList) -->
                <section data-kind="panel" :class="panel">
                  <h3 :class="[cardTitle, 'text-ink-soft']">{{ t('results.changeTitle') }}</h3>
                  <AppBadge v-if="picked === 'e1'" class="self-start">{{ t('results.firstRun') }}</AppBadge>
                  <p v-else-if="picked === 'e2'" class="text-ink-soft">{{ t('results.noChange') }}</p>
                  <ul v-else class="flex flex-col gap-2">
                    <li class="flex flex-wrap items-center gap-2">
                      <AppBadge>{{ t('runtimes.mljs') }}</AppBadge>
                      <span class="font-bold">{{ t('algorithms.knn') }}</span>
                      <span class="tabular-nums">{{ t('results.change', { from: t('meta.none'), to: '5' }) }}</span>
                    </li>
                    <li class="flex flex-wrap items-center gap-2">
                      <span>{{ t('results.changedColumnsNamed', 1, { named: { count: 1, names: 'petal_width' } }) }}</span>
                      <AppPopover size="wide" side="top">
                        <template #trigger="{ open }">
                          <button type="button" :aria-expanded="open" class="py-2.5 text-brand underline decoration-dotted underline-offset-4">{{ t('results.changedColumns', 3, { named: { count: 3 } }) }}</button>
                        </template>
                        <ul class="list-disc pl-5"><li>petal_width</li><li>sepal_width</li><li>color</li></ul>
                      </AppPopover>
                    </li>
                    <li>
                      <AppPopover size="wide" side="top">
                        <template #trigger="{ open }">
                          <button type="button" :aria-expanded="open" class="py-2.5 text-brand underline decoration-dotted underline-offset-4">{{ t('results.whatChanged') }}</button>
                        </template>
                        <div class="flex flex-wrap gap-4">
                          <p><AppBadge>{{ t('results.membersAdded') }}</AppBadge> species_virginica</p>
                          <p><AppBadge>{{ t('results.membersRemoved') }}</AppBadge> sepal_width</p>
                        </div>
                      </AppPopover>
                    </li>
                    <li class="text-ink-soft">{{ t('results.unknownChange', { path: 'preprocess.extra' }) }}</li>
                  </ul>
                </section>
                <!-- 점수 표 — 지표마다 (i) -->
                <section data-kind="panel" :class="panel">
                  <h3 :class="[cardTitle, 'text-ink-soft']">{{ t('results.scoreTitle') }}</h3>
                  <p class="text-ink-faint">{{ t('results.detailLead') }}</p>
                  <!-- 군집 실험에서 표본으로 잰 실루엣 — 실제는 판 끝의 흐린 줄, 자료 종류마다 문장이 다르다 -->
                  <p v-if="silhouetteNote" class="text-ink-faint">{{ opened.dataType === 'image' ? t('results.image.silhouetteSampled', { used: 2000, total: 5400 }) : t('results.tabular.silhouetteSampled', { used: 2000, total: 5400 }) }}</p>
                  <div class="overflow-x-auto">
                    <table class="w-full tabular-nums text-left [&_th]:text-left">
                      <thead><tr class="bg-surface-sunken">
                        <th class="px-3 py-2 text-left">{{ t('results.model') }}</th>
                        <th class="px-3 py-2 text-left">{{ t('results.where') }}</th>
                        <th class="px-3 py-2"><span class="inline-flex items-center gap-1">{{ t('metrics.accuracy') }}<TermPopover :title="t('metrics.accuracy')" :body="t(`metricHelp.${'accuracy'}`)" /></span></th>
                      </tr></thead>
                      <tbody>
                        <!-- 줄을 누르면 그 모델의 상세(RunDetail)가 아래에 선다 — 실제 ExperimentDetail의 `pickRun` -->
                        <tr v-for="r in [{ algorithm: 'decision_tree', runtime: 'mljs', score: '93.3%' }, { algorithm: 'knn', runtime: 'pyodide-sklearn', score: '90.0%' }]" :key="r.algorithm" class="border-t border-line" :class="pickedRun === r.algorithm ? 'bg-brand-soft font-bold' : ''">
                          <td class="px-3 py-0"><button type="button" class="w-full py-2.5 text-left hover:underline" :aria-pressed="pickedRun === r.algorithm" @click="pickedRun = r.algorithm">{{ t(`algorithms.${r.algorithm}`) }}</button></td>
                          <td class="px-3 py-2"><AppBadge>{{ t(`runtimes.${r.runtime}`) }}</AppBadge></td>
                          <td class="px-3 py-2">{{ r.score }}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <div v-if="picked === 'e3'" data-kind="inner" :class="inner" class="bg-surface-sunken items-center text-center">
                    <p class="font-bold">{{ t('results.noSuccess') }}</p>
                    <p class="text-ink-soft">{{ t('results.noSuccessNext') }}</p>
                  </div>
                  <div data-kind="inner" :class="inner">
                    <p class="font-bold text-danger">{{ t('results.failedTitle', 1) }}</p>
                    <details><summary class="cursor-pointer">{{ t('results.failureDetail') }}</summary><p class="mt-1 font-mono text-ink-soft">ConvergenceWarning</p></details>
                  </div>
                </section>
                <!-- 모델 하나의 상세(RunDetail) -->
                <section data-kind="panel" :class="panel">
                  <p class="font-bold">{{ t('results.detailFor', { model: t(`algorithms.${pickedRun}`) }) }}</p>
                  <h4 class="font-bold">{{ t('results.paramTitle') }}</h4>
                  <p class="text-ink-soft">{{ t('train.noTuning') }}</p>
                </section>
              </template>
              <div v-else data-kind="empty" :class="[empty, dashedIdle, 'min-h-64 flex-1']">
                <div><p class="font-bold">{{ t('inspect.noExperiment') }}</p><p class="text-ink-soft">{{ t('inspect.noExperimentNext') }}</p></div>
              </div>
            </div>
          </div>

          <!-- 포트폴리오 모드(PortfolioPanel) -->
          <section v-else class="flex min-w-0 flex-1 flex-col">
            <div v-if="portfolioWritten" data-kind="panel" :class="panel">
              <article v-for="(s, i) in sections" :key="i" class="grid grid-cols-[3rem_1fr] gap-x-4 border-line py-5 first:pt-0 [&+&]:border-t">
                <span class="text-2xl font-extrabold text-ink-faint tabular-nums">{{ String(i + 1).padStart(2, '0') }}</span>
                <div class="min-w-0">
                  <h3 :class="cardTitle">{{ s.title }}</h3>
                  <p v-if="s.answer === ''" class="mt-2 border-l-2 border-line pl-4 text-ink-faint">{{ t('portfolio.unanswered') }}</p>
                  <p v-else class="mt-2 max-w-prose border-l-2 border-brand-line pl-4 whitespace-pre-wrap">{{ s.answer }}</p>
                  <div v-if="i === 0" class="mt-3 h-32 w-44 rounded-panel border border-line bg-chart-2/20" role="img" :aria-label="t('portfolio.photoAlt')" :title="t('portfolio.removePhoto')" />
                </div>
              </article>
              <div class="mt-3 border-t border-line pt-4">
                <h3 :class="cardTitle">{{ t('portfolio.orphanTitle') }}</h3>
                <p class="text-ink-soft">{{ t('portfolio.orphanLead') }}</p>
                <p class="whitespace-pre-wrap">예전 양식에 적었던 글입니다.</p>
              </div>
            </div>
            <div v-else data-kind="empty" :class="[empty, dashedIdle, 'min-h-64 flex-1']">
              <div><p class="font-bold">{{ t('inspect.portfolioEmpty') }}</p><p class="text-ink-soft">{{ t('inspect.portfolioEmptyNext') }}</p></div>
            </div>
          </section>
        </template>
      </div>
    </template>
    </MockStepFrame>
  </div>
</template>
