<script setup lang="ts">
/**
 * 목업 — 이미지 데이터 단계 (#52). 앱 코드가 아니다. 개발 서버에서만 라우트가 선다.
 *
 * 옮긴 것: views/data/ImagePanel·ImageGrid·ImageSourceMenu·ImageSourceList·SketchDialog,
 * DataView의 지원하지 않는 종류 빈 상태, 그리고 표 데이터의 열 시각화(ChartDialog·charts/**).
 * 문구는 실제 로케일 키, 값과 사진은 지어낸 것이다(사진은 색 칸 + 간단한 SVG).
 * 문법은 `StepsMockup.vue`와 같다 — ① 할 일 카드 ② 숫자 칸 ③ 작업판 ④ 세부.
 */
import {
  fact,
  panelPad,
  empty,
  drop,
  dashedIdle,
  choice,
  on,
  off,
  showToasts,
  type ToastExample,
  cardTitle,
  cardHead,
  dialogBox,
  thumb,
  factValue,
} from './looks'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import './glass.css'

import AppBadge from '@/components/AppBadge.vue'
import AppButton from '@/components/AppButton.vue'
import AppField from '@/components/AppField.vue'
import AppInput from '@/components/AppInput.vue'
import AppPlainButton from '@/components/AppPlainButton.vue'
import AppPopover from '@/components/AppPopover.vue'
import { ACTION_ICONS } from '@/icons'
import { HISTOGRAM_BIN_LIMIT, IMAGE_GRID_PAGE_SIZE } from '@/limits'
import { useFormat } from '@/composables/useFormat'
import { chartToolsFor, defaultChartTool, type ChartTool } from '@/data/charts'
import type { ColumnSummary } from '@/data/columns'
import { lockFor, lockReasons, turnPage } from '@/locks'
import { NO_FACTS, stepTasks } from '@/router/steps'
import MockStepFrame from './MockStepFrame.vue'

const { t } = useI18n()
const format = useFormat()

type State = 'empty' | 'reading' | 'loaded' | 'unsupported'
const state = ref<State>('loaded')
const states: { id: State; label: string }[] = [
  { id: 'empty', label: '① 사진 없음' },
  { id: 'reading', label: '② 읽는 중' },
  { id: 'loaded', label: '③ 범주별 사진' },
  { id: 'unsupported', label: '④ 지원 안 함' },
]

/* ── 사진 — 범주마다 색과 모양 하나 ── */
type Shape = 'circle' | 'triangle' | 'square'
interface Category {
  name: string
  color: string
  soft: string
  shape: Shape
  count: number
}
const categories = ref<Category[]>([
  { name: '고양이', color: 'fill-chart-1', soft: 'bg-chart-1-soft', shape: 'circle', count: 24 },
  { name: '강아지', color: 'fill-chart-2', soft: 'bg-chart-2-soft', shape: 'triangle', count: 18 },
  { name: '토끼', color: 'fill-chart-3', soft: 'bg-chart-3-soft', shape: 'square', count: 0 },
])
const unlabeledCount = ref(5)
const totalPhotos = computed(
  () => categories.value.reduce((s, c) => s + c.count, 0) + unlabeledCount.value,
)
/** 격자에 서는 칸: 범주들 + '범주 없음'(사진이 있을 때만, 맨 아래 전체 폭 — ImagePanel) */
const cards = computed(() => [
  ...categories.value,
  ...(unlabeledCount.value > 0
    ? [
        {
          name: t('meta.image.unlabeled'),
          color: 'fill-ink-faint',
          soft: 'bg-surface-sunken',
          shape: 'circle' as Shape,
          count: unlabeledCount.value,
          unlabeled: true,
        },
      ]
    : []),
])

/** 목업 전용: 범주가 많을 때(범주 칸 격자가 어떻게 늘어나는지) */
const EXTRA = [
  '햄스터',
  '앵무새',
  '거북',
  '금붕어',
  '고슴도치',
  '도마뱀',
  '오리',
  '닭',
  '말',
  '소',
  '양',
  '돼지',
  '염소',
  '사슴',
  '여우',
  '곰',
  '판다',
]
const manyCategories = ref(false)
function toggleMany(): void {
  manyCategories.value = !manyCategories.value
  const base = categories.value.slice(0, 3)
  categories.value = manyCategories.value
    ? [
        ...base,
        ...EXTRA.map((name, i) => ({
          name,
          color: 'fill-chart-4',
          soft: 'bg-chart-4-soft',
          shape: 'circle' as Shape,
          count: (i * 7) % 15,
        })),
      ]
    : base
}
/** 고양이 칸이 여러 쪽이 되게 — 쪽 크기는 실제 상수(ImageGrid)다 */
categories.value[0]!.count = IMAGE_GRID_PAGE_SIZE * 2 + 4

/** 쪽 크기 — 실제 ImageGrid와 같은 상수. 끝에 닿으면 잠근다(`pageFirst`·`pageLast`, `turnPage`). */
const PAGE = IMAGE_GRID_PAGE_SIZE
const pages = ref<Record<string, number>>({})
function pageOf(name: string): number {
  return pages.value[name] ?? 0
}
function pagesOf(count: number): number {
  return Math.max(1, Math.ceil(count / PAGE))
}
function turn(name: string, count: number, by: -1 | 1): void {
  pages.value[name] = turnPage(pageOf(name), by, pagesOf(count))
}

/* ── 끌어다 놓기 강조 — 판 전체(ImagePanel `dragging`)와 범주 칸(ImageGrid `hovering`) ── */
const dragging = ref(false)
const hovering = ref<string | null>(null)

const selected = ref<Set<string>>(new Set())
function key(cat: string, i: number): string {
  return `${cat}#${i}`
}
function toggle(cat: string, i: number): void {
  const next = new Set(selected.value)
  const k = key(cat, i)
  if (next.has(k)) next.delete(k)
  else next.add(k)
  selected.value = next
}
function everyPicked(cat: string, count: number): boolean {
  return (
    count > 0 &&
    Array.from({ length: count }, (_, i) => selected.value.has(key(cat, i))).every(Boolean)
  )
}
function pickAll(cat: string, count: number): void {
  const next = new Set(selected.value)
  const all = everyPicked(cat, count)
  for (let i = 0; i < count; i++) {
    if (all) next.delete(key(cat, i))
    else next.add(key(cat, i))
  }
  selected.value = next
}

/** 할 일 — 실제 등록부(`stepTasks`)를 가짜 사실로 부른다. 사진이 올라와 있으면 끝난 것이다. */
const tasks = computed(() =>
  stepTasks('data', { ...NO_FACTS, datasetReady: state.value === 'loaded' }, undefined, 'image'),
)

/* ── 사진 추가 메뉴 (ImageSourceMenu → ImageSourceList) — 판의 [사진 추가]와 범주 칸의 [여기에 사진 추가]가 같은 팝오버다 ── */
const sources = computed(() => [
  { id: 'files', label: t('data.image.source.files'), variant: 'primary' as const },
  { id: 'folder', label: t('data.image.source.folder'), variant: 'secondary' as const },
  { id: 'sketch', label: t('data.image.source.sketch'), variant: 'secondary' as const },
])
function chooseSource(id: string): void {
  if (id === 'sketch') sketchOpen.value = true
  else state.value = 'reading'
}

/* ── 읽는 중 묶음 ── */
const batch = [
  { category: '고양이', count: 6 },
  { category: '강아지', count: 4 },
  { category: '', count: 2 },
]

/* ── 대화상자 ── */
const naming = ref<{ mode: 'create' | 'rename'; value: string } | null>(null)
/** 테스트 사진에만 남은 범주 이름 — 그 이름으로는 바꿀 수 없다(`nameTakenByTest`) */
const testOnlyNames = ['햄스터']
/**
 * 이름 창의 거절 사유 — 실제 `categoryName` 관문의 이유 코드와 같은 넷이다(ImagePanel).
 * `nameTaken`은 창 안에 늘 서는 안내이고, 나머지는 [만들기]를 누르면 서는 경고다.
 */
type NameReason = 'nameRequired' | 'nameInvalid' | 'nameTaken' | 'nameTakenByTest'
const NAME_REASON_KEYS = {
  nameRequired: 'data.image.nameRequired',
  nameInvalid: 'data.image.nameInvalid',
  nameTaken: 'data.image.nameTaken',
  nameTakenByTest: 'data.image.nameTakenByTest',
} as const satisfies Record<NameReason, string>
const nameReason = computed<NameReason | null>(() => {
  if (!naming.value) return null
  const v = naming.value.value.trim()
  if (v === '') return 'nameRequired'
  if (v.startsWith('_') || /[\\/:*?"<>|]/.test(v)) return 'nameInvalid'
  if (categories.value.some((c) => c.name === v)) return 'nameTaken'
  if (naming.value.mode === 'rename' && testOnlyNames.includes(v)) return 'nameTakenByTest'
  return null
})
/** [만들기]를 눌러 본 뒤에만 경고가 선다 */
const nameTried = ref(false)
const removing = ref<{ name: string; test: number } | null>(null)
const deleting = ref(false)

/* ── 그리기 ── */
const sketchOpen = ref(false)
const sketchConfirm = ref(false)
const widths = [4, 10, 18] as const
const width = ref<number>(10)
const sheets = ref([1, 2])
const sketchTotal = computed(() => sheets.value.length)

/* ── 열 시각화 (표 데이터의 ChartDialog) ── */
const chartOpen = ref(false)
const chartColumns: readonly ColumnSummary[] = [
  { name: 'sepal_length', kind: 'numeric', missing: 0, unique: 35, samples: ['5.1', '4.9'] },
  {
    name: 'species',
    kind: 'categorical',
    missing: 0,
    unique: 3,
    samples: ['setosa', 'versicolor'],
  },
  { name: 'memo', kind: 'categorical', missing: 150, unique: 0, samples: [] },
]
const chartColumn = ref<string>('sepal_length')
const chartKind = computed(
  () => chartColumns.find((c) => c.name === chartColumn.value)?.kind ?? 'numeric',
)
/** 도구와 그 잠금은 실제 등록부(`data/charts.ts`·`lockFor('chartTool')`)가 낸다 — 열 종류로 갈리는 판정을 목업이 손으로 하지 않는다. */
const chartTools = chartToolsFor('tabular')
const chartGate = computed(() => ({ columns: chartColumns, column: chartColumn.value }))
/** 학생이 고른 도구. 못 그리는 열에서는 이 열의 기본 도구를 그리되 고른 것은 남긴다(ChartDialog `chosenToolId`). */
const chosenTool = ref('')
const tool = computed(() => {
  const chosen = chartTools.find((one) => one.id === chosenTool.value)
  if (chosen && chosen.blockedBy(chartGate.value).length === 0) return chosen.id
  return defaultChartTool('tabular', chartGate.value)?.id ?? ''
})
function toolLock(one: ChartTool) {
  return lockFor('chartTool', { tool: one, gate: chartGate.value })
}
function toolReasons(one: ChartTool): string[] {
  return lockReasons(toolLock(one)).map((block) => t(`data.charts.blocked.${block}`))
}
/** 잠긴 도구를 누르면 그 이유가 도구 아래 한 줄로 선다(실제 `explained`). */
const explained = ref<string | null>(null)
const explanation = computed(() => {
  const one = chartTools.find((x) => x.id === explained.value)
  const reasons = one ? toolReasons(one) : []
  return reasons.length === 0 ? null : format.sentences(reasons)
})
function pickTool(id: string): void {
  explained.value = null
  chosenTool.value = id
}
const chartEmpty = computed(() => chartColumn.value === 'memo')
const bins = ref(12)
const binText = ref('12')
const binBad = computed(
  () =>
    !/^\d+$/.test(binText.value) ||
    Number(binText.value) < 1 ||
    Number(binText.value) > HISTOGRAM_BIN_LIMIT,
)
/** HistogramChart처럼: 자동이면 칸은 읽기 전용(numpy가 고른 수), [적용]은 없다 */
const binAuto = ref(true)
const autoLock = computed(() => lockFor('histogramAuto', { auto: binAuto.value }))
const moveTarget = ref('')
const logScale = ref(false)
const histogram = [2, 5, 9, 14, 18, 22, 16, 12, 8, 5, 1, 0.4]
const groupBy = ref('')
const colorBy = ref('species')
const yAxis = ref('petal_length')
const scatter = Array.from({ length: 36 }, (_, i) => ({
  x: 8 + ((i * 37) % 84),
  y: 88 - (((i * 37) % 84) * 0.7 + ((i * 13) % 20)),
  c: i % 3,
}))

/* 공통 모양 — StepsMockup과 같다 */
const input = 'rounded-field border border-line-strong bg-surface px-2 py-1 tabular-nums'
const seg = 'rounded-field px-3 py-1 font-bold'
const dialog = `fixed inset-0 z-50 m-auto w-11/12 max-w-lg ${dialogBox}`

/* ── 알림 예시 — 실제 화면이 `toasts.push`로 띄우는 인자 그대로, 셸의 진짜 AppToast가 그린다 ── */
const toastExamples: ToastExample[] = [
  ['success', 'data.image.added', { count: 12 }],
  ['info', 'data.image.duplicates', { count: 2 }],
  ['caution', 'data.image.skipped', { count: 1 }],
  ['caution', 'data.image.notImages', { count: 3 }],
]
/* 붓 굵기 이름 (SketchDialog의 WIDTH_KEYS)·빈 그림 거부 (REFUSAL_KEYS) */
const sketchRefused = ref(false)
const sketchFailed = ref(false)
function widthLabel(w: number): string {
  return w === widths[0]
    ? t('data.image.sketch.widthThin')
    : w === widths[1]
      ? t('data.image.sketch.widthMedium')
      : t('data.image.sketch.widthThick')
}
</script>

<template>
  <div class="flex min-h-full flex-col">
    <!-- 목업 전용: 상태 전환 -->
    <div
      data-mock-strip
      class="mx-4 mt-4 flex flex-wrap items-center gap-2 rounded-field border border-dashed border-line-strong px-3 py-2 sm:mx-5"
    >
      <span class="font-bold text-ink-soft">이미지 데이터</span>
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
      <button
        type="button"
        :class="[seg, 'text-ink-soft']"
        @click="
          () => {
            nameTried = true
            naming = { mode: 'create', value: '' }
          }
        "
      >
        이름: 비어 있음
      </button>
      <button
        type="button"
        :class="[seg, 'text-ink-soft']"
        @click="
          () => {
            nameTried = true
            naming = { mode: 'create', value: '_고양이' }
          }
        "
      >
        이름: 쓸 수 없음
      </button>
      <button
        type="button"
        :class="[seg, 'text-ink-soft']"
        @click="
          () => {
            nameTried = false
            naming = { mode: 'create', value: '고양이' }
          }
        "
      >
        이름: 이미 있음
      </button>
      <button
        type="button"
        :class="[seg, 'text-ink-soft']"
        @click="
          () => {
            nameTried = true
            naming = { mode: 'rename', value: '햄스터' }
          }
        "
      >
        이름: 테스트 사진에 있음
      </button>
      <button
        type="button"
        :class="[seg, 'text-ink-soft']"
        @click="removing = { name: '고양이', test: 0 }"
      >
        범주 삭제
      </button>
      <button
        type="button"
        :class="[seg, 'text-ink-soft']"
        @click="removing = { name: '고양이', test: 3 }"
      >
        범주 삭제(테스트 사진)
      </button>
      <button
        type="button"
        :class="[seg, 'text-ink-soft']"
        @click="
          () => {
            sketchRefused = false
            sketchOpen = true
          }
        "
      >
        그리기
      </button>
      <button
        type="button"
        :class="[seg, 'text-ink-soft']"
        @click="
          () => {
            sketchRefused = true
            sketchOpen = true
          }
        "
      >
        그리기: 빈 그림 거부
      </button>
      <button
        type="button"
        :class="[seg, 'text-ink-soft']"
        @click="
          () => {
            sketchFailed = true
            sketchOpen = true
          }
        "
      >
        그리기: 추가 실패
      </button>
      <button type="button" :class="[seg, 'text-ink-soft']" @click="chartOpen = true">
        열 시각화(표)
      </button>
      <button type="button" :class="[seg, 'text-ink-soft']" @click="showToasts(toastExamples)">
        알림 예시
      </button>
      <button
        type="button"
        :class="[seg, manyCategories ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
        @click="toggleMany"
      >
        범주 20개
      </button>
      <button
        type="button"
        :class="[seg, dragging ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
        @click="dragging = !dragging"
      >
        판에 끌어옴
      </button>
      <button
        type="button"
        :class="[seg, hovering ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
        @click="hovering = hovering ? null : '토끼'"
      >
        빈 범주에 끌어옴
      </button>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <!-- 전부 켬: 이 화면에서 동시에 켤 수 있는 조건부(문구·경고·잠김 이유·배지·진행 막대 등)를 다 켠다. 배타적인 분기는 가장 긴 쪽 -->
      <button
        type="button"
        :class="[seg, 'text-ink-soft']"
        @click="
          () => {
            if (!manyCategories) toggleMany()
            dragging = true
            hovering = '토끼'
          }
        "
      >
        전부 켬
      </button>
    </div>

    <!-- 지원하지 않는 종류 (DataView) -->
    <div v-if="state === 'unsupported'" class="flex flex-col gap-5 p-4 sm:p-5">
      <div data-kind="empty" :class="[empty, dashedIdle]">
        <svg viewBox="0 0 48 48" class="size-12 text-ink-faint" aria-hidden="true">
          <rect
            x="8"
            y="6"
            width="32"
            height="36"
            rx="4"
            fill="none"
            stroke="currentColor"
            stroke-width="3"
          />
          <path d="M18 20l12 12M30 20L18 32" stroke="currentColor" stroke-width="3" />
        </svg>
        <div>
          <p class="font-bold">{{ t('data.unsupportedKind') }}</p>
          <p class="max-w-prose text-ink-soft">{{ t('data.unsupportedKindNext') }}</p>
        </div>
      </div>
    </div>

    <MockStepFrame
      v-else
      :title="t('steps.data.label')"
      :purpose="t('steps.data.image.purpose')"
      :tasks="tasks"
      @dragover.prevent="dragging = true"
      @dragleave="dragging = false"
      @drop.prevent="
        () => {
          dragging = false
          state = 'reading'
        }
      "
    >
      <!-- ImagePanel처럼: 아무것도 없을 때는 동작이 빈 상태 안에만 있다(바·엄지 바 없음) -->
      <template v-if="state !== 'empty'" #actions>
        <!-- ImagePanel #end 순서 그대로: [취소] 다음 [사용] -->
        <template v-if="state === 'reading'">
          <AppButton variant="secondary" @click="state = 'loaded'">{{
            t('common.cancel')
          }}</AppButton>
          <AppButton @click="state = 'loaded'">{{ t('data.image.use') }}</AppButton>
        </template>
        <template v-else>
          <AppButton
            @click="
              () => {
                nameTried = false
                naming = { mode: 'create', value: '' }
              }
            "
            >{{ t('data.image.newCategory') }}</AppButton
          >
          <AppPopover>
            <template #trigger
              ><AppButton variant="secondary">{{ t('data.image.add') }}</AppButton></template
            >
            <template #default="{ close }">
              <div class="flex flex-col gap-2">
                <AppButton
                  v-for="s in sources"
                  :key="s.id"
                  :variant="s.variant"
                  @click="
                    () => {
                      close()
                      chooseSource(s.id)
                    }
                  "
                  >{{ s.label }}</AppButton
                >
              </div>
            </template>
          </AppPopover>
        </template>
      </template>

      <template v-if="state !== 'empty'" #facts>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('meta.image.photos') }}</dt>
          <dd :class="factValue">{{ t('meta.image.countUnit', totalPhotos) }}</dd>
        </div>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('meta.image.categories') }}</dt>
          <dd :class="factValue">{{ t('meta.countUnit', categories.length) }}</dd>
        </div>
      </template>

      <!--
        ImagePanel 동작 바의 읽는 중 줄: 읽은 묶음 요약(한 줄 목록)과 굽기 진행. 붙는 자리(#below)에 선다 —
        스크롤해도 [취소]·[사용] 곁에서 진행이 보인다.
      -->
      <template v-if="state === 'reading'" #below>
        <div class="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          <span class="font-bold">{{ t('data.image.readTitle', 12) }}</span>
          <span class="tabular-nums text-ink-soft" role="status">{{
            t('meta.image.preparing', { done: 7, total: 12 })
          }}</span>
        </div>
      </template>

      <!-- 읽는 중: 대기 문구와 읽은 묶음 요약은 본문에 선다(붙는 자리에는 한 줄만) -->
      <div v-if="state === 'reading'" class="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
        <span class="text-ink-soft">{{ t('data.image.readWaiting', 30) }}</span>
        <ul class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <li v-for="(one, i) in batch" :key="i" class="flex items-baseline gap-1.5">
            <span class="max-w-40 truncate font-bold text-ink-soft">{{
              one.category || t('meta.image.unlabeled')
            }}</span>
            <span class="tabular-nums">{{ t('meta.countUnit', one.count) }}</span>
          </li>
        </ul>
      </div>

      <!-- ① 사진 없음 — 판 전체가 받는 자리(ImagePanel `dragging`). 첫 동작은 이 안의 큰 단추 둘(AppEmpty) -->
      <div
        v-if="state === 'empty'"
        data-kind="empty"
        :class="[
          empty,
          'min-h-80 transition-colors',
          dragging ? 'border-brand bg-brand-soft' : dashedIdle,
        ]"
      >
        <div class="flex flex-col items-center gap-4">
          <div>
            <p class="font-bold">{{ t('data.image.emptyReason') }}</p>
            <p class="max-w-prose text-ink-soft">{{ t('data.image.emptyNext') }}</p>
          </div>
          <div class="flex flex-wrap justify-center gap-3">
            <AppButton
              size="lg"
              @click="
                () => {
                  nameTried = false
                  naming = { mode: 'create', value: '' }
                }
              "
              >{{ t('data.image.newCategory') }}</AppButton
            >
            <AppPopover>
              <template #trigger
                ><AppButton size="lg" variant="secondary">{{
                  t('data.image.add')
                }}</AppButton></template
              >
              <template #default="{ close }">
                <div class="flex flex-col gap-2">
                  <AppButton
                    v-for="s in sources"
                    :key="s.id"
                    :variant="s.variant"
                    @click="
                      () => {
                        close()
                        chooseSource(s.id)
                      }
                    "
                    >{{ s.label }}</AppButton
                  >
                </div>
              </template>
            </AppPopover>
          </div>
        </div>
      </div>

      <!--
        ③ 범주별 사진 — 범주 하나 = 카드 하나 (ImageGrid). 같은 줄 카드는 같은 높이(격자 기본 stretch, main과 APPROVED),
        쪽 넘김 줄은 카드 바닥. 칸마다 받는 자리(`hovering`), 판의 드롭과 따로 터진다(.stop).
        '범주 없음'은 범주가 아니라 상태라 격자 밖 맨 아래, 사진이 있을 때만(ImagePanel).
      -->
      <div v-if="state !== 'empty'" class="flex flex-col gap-5">
        <div class="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <section
            v-for="c in cards"
            :key="c.name"
            data-kind="panel"
            class="flex flex-col gap-4 rounded-card border bg-surface shadow-card transition-colors"
            :class="[
              panelPad,
              hovering === c.name ? 'border-brand bg-brand-soft' : 'border-line',
              'unlabeled' in c ? 'lg:col-span-2' : '',
            ]"
            @dragover.prevent.stop="hovering = c.name"
            @dragleave.stop="hovering = null"
            @drop.prevent.stop="
              () => {
                hovering = null
                state = 'reading'
              }
            "
          >
            <header class="flex flex-wrap items-center gap-2 card-head">
              <h3 :class="[cardTitle, 'min-w-0 truncate']">{{ c.name }}</h3>
              <AppBadge>{{ t('meta.image.count', c.count) }}</AppBadge>
              <div class="ml-auto flex flex-wrap gap-1">
                <!-- ImageSourceMenu — 누른 칸에서 여는 팝오버, 판의 [사진 추가]와 같은 메뉴 -->
                <AppPopover>
                  <template #trigger
                    ><AppButton variant="ghost">{{ t('data.image.addHere') }}</AppButton></template
                  >
                  <template #default="{ close }">
                    <div class="flex flex-col gap-2">
                      <AppButton
                        v-for="s in sources"
                        :key="s.id"
                        :variant="s.variant"
                        @click="
                          () => {
                            close()
                            chooseSource(s.id)
                          }
                        "
                        >{{ s.label }}</AppButton
                      >
                    </div>
                  </template>
                </AppPopover>
                <AppButton v-if="c.count > 0" variant="ghost" @click="pickAll(c.name, c.count)">{{
                  everyPicked(c.name, c.count) ? t('common.clearAll') : t('common.selectAll')
                }}</AppButton>
                <template v-if="!('unlabeled' in c)">
                  <AppButton
                    variant="ghost"
                    @click="
                      () => {
                        nameTried = false
                        naming = { mode: 'rename', value: c.name }
                      }
                    "
                    >{{ t('data.image.rename') }}</AppButton
                  >
                  <!-- 셋 중 이것만 되돌릴 수 없다 — 위험색으로 가른다(ImageGrid) -->
                  <AppButton variant="ghost-danger" @click="removing = { name: c.name, test: 0 }">{{
                    t('data.image.removeCategory')
                  }}</AppButton>
                </template>
              </div>
            </header>
            <!-- 빈 칸은 안내문이 아니라 과녁이다 — 사진 한 줄 높이(ImageGrid `min-h-64`) -->
            <div
              v-if="c.count === 0"
              data-kind="drop"
              :class="[drop, 'min-h-64 border-line-strong text-ink-soft']"
            >
              {{ t('data.image.emptyCategory') }}
            </div>
            <template v-else>
              <ul class="grid grid-cols-4 gap-2 sm:grid-cols-8 lg:grid-cols-4 xl:grid-cols-8">
                <li v-for="i in Math.min(PAGE, c.count - pageOf(c.name) * PAGE)" :key="i">
                  <button
                    type="button"
                    class="relative block w-full overflow-hidden rounded-field border-2"
                    :class="
                      selected.has(key(c.name, pageOf(c.name) * PAGE + i - 1))
                        ? on
                        : 'border-transparent'
                    "
                    :aria-pressed="selected.has(key(c.name, pageOf(c.name) * PAGE + i - 1))"
                    :aria-label="c.name"
                    @click="toggle(c.name, pageOf(c.name) * PAGE + i - 1)"
                  >
                    <svg
                      viewBox="0 0 40 40"
                      class="block aspect-square w-full"
                      :class="c.soft"
                      aria-hidden="true"
                    >
                      <g
                        :transform="`rotate(${((i * 23) % 40) - 20} 20 20) translate(${(i % 3) * 2 - 2} 0)`"
                      >
                        <circle
                          v-if="c.shape === 'circle'"
                          cx="20"
                          cy="20"
                          :r="8 + (i % 4)"
                          :class="c.color"
                        />
                        <path
                          v-else-if="c.shape === 'triangle'"
                          d="M20 8L32 31H8z"
                          :class="c.color"
                        />
                        <rect v-else x="10" y="10" width="20" height="20" rx="3" :class="c.color" />
                      </g>
                    </svg>
                  </button>
                </li>
              </ul>
              <div
                v-if="pagesOf(c.count) > 1"
                class="mt-auto flex items-center justify-between gap-4"
              >
                <AppButton
                  variant="secondary"
                  :lock="lockFor('pageFirst', { page: pageOf(c.name) })"
                  @click="turn(c.name, c.count, -1)"
                  >{{ t('common.prevPage') }}</AppButton
                >
                <p class="tabular-nums text-ink-soft">
                  {{ pageOf(c.name) + 1 }} / {{ pagesOf(c.count) }}
                </p>
                <AppButton
                  variant="secondary"
                  :lock="lockFor('pageLast', { page: pageOf(c.name), pages: pagesOf(c.count) })"
                  @click="turn(c.name, c.count, 1)"
                  >{{ t('common.nextPage') }}</AppButton
                >
              </div>
            </template>
          </section>
        </div>
      </div>

      <!-- 선택 막대 — 실제(ImagePanel)처럼 셸의 하단 바 위에 붙는다(휴대폰 엄지 바와 안 겹친다) -->
      <div
        v-if="selected.size > 0"
        class="sticky z-10 stick-above-thumb flex flex-wrap items-center gap-x-3 gap-y-2 rounded-panel border border-line-strong bg-surface px-4 py-2.5 shadow-card"
        data-solid
      >
        <span class="font-bold">{{ t('data.image.selected', selected.size) }}</span>
        <label class="flex max-w-full min-w-0 items-center gap-2">
          <span class="shrink-0 font-bold text-ink-soft">{{ t('data.image.moveTo') }}</span>
          <select v-model="moveTarget" :class="input" class="min-w-0">
            <option value="">{{ t('data.image.pickCategory') }}</option>
            <option v-for="c in categories" :key="c.name">{{ c.name }}</option>
            <option>{{ t('meta.image.unlabeled') }}</option>
          </select>
        </label>
        <div class="ml-auto flex gap-2">
          <AppButton variant="secondary" @click="selected = new Set()">{{
            t('common.clearAll')
          }}</AppButton>
          <AppButton variant="danger" @click="deleting = true">{{
            t('data.image.deletePhotos')
          }}</AppButton>
        </div>
      </div>
    </MockStepFrame>

    <!-- 범주 만들기 / 이름 변경 -->
    <dialog v-if="naming" open :class="dialog" data-solid>
      <h3 :class="cardTitle">
        {{ naming.mode === 'rename' ? t('data.image.renameTitle') : t('data.image.createTitle') }}
      </h3>
      <p class="text-ink-soft">{{ t('data.image.nameDescription') }}</p>
      <label class="-my-1 flex flex-col gap-1">
        <span class="font-bold">{{ t('data.image.categoryName') }}</span>
        <input
          v-model="naming.value"
          type="text"
          class="w-full rounded-field border border-line-strong bg-surface px-3 py-2.5"
        />
        <span class="text-ink-soft">{{ t('data.image.nameHint') }}</span>
      </label>
      <!-- 같은 이름은 치는 동안 늘 선다(안내). 나머지 사유는 [만들기]를 누른 뒤에 선다(경고). -->
      <p v-if="nameReason === 'nameTaken'" role="status" class="text-caution">
        {{ t(NAME_REASON_KEYS.nameTaken) }}
      </p>
      <p v-else-if="nameReason && nameTried" role="alert" class="text-caution">
        {{ t(NAME_REASON_KEYS[nameReason]) }}
      </p>
      <div class="flex justify-end gap-2">
        <AppButton variant="secondary" @click="naming = null">{{ t('common.cancel') }}</AppButton>
        <AppButton @click="nameReason ? (nameTried = true) : (naming = null)">{{
          t(naming.mode === 'rename' ? 'data.image.renameConfirm' : 'data.image.createConfirm')
        }}</AppButton>
      </div>
    </dialog>

    <!-- 범주 삭제 -->
    <dialog v-if="removing" open :class="dialog" data-solid>
      <h3 :class="cardTitle">{{ t('data.image.removeCategoryTitle') }}</h3>
      <p class="text-ink-soft">
        {{
          removing.test > 0
            ? t(
                'data.image.removeCategoryWithTestDescription',
                { count: removing.test, name: removing.name },
                removing.test,
              )
            : t('data.image.removeCategoryDescription', { name: removing.name })
        }}
      </p>
      <div class="flex justify-end gap-2">
        <AppButton variant="secondary" @click="removing = null">{{ t('common.cancel') }}</AppButton>
        <AppButton variant="danger" @click="removing = null">{{
          t('data.image.removeCategory')
        }}</AppButton>
      </div>
    </dialog>

    <!-- 사진 삭제 -->
    <dialog v-if="deleting" open :class="dialog" data-solid>
      <h3 :class="cardTitle">{{ t('data.image.deleteTitle') }}</h3>
      <p class="text-ink-soft">{{ t('data.image.deleteDescription', selected.size) }}</p>
      <div class="flex justify-end gap-2">
        <AppButton variant="secondary" @click="deleting = false">{{
          t('common.cancel')
        }}</AppButton>
        <AppButton
          variant="danger"
          @click="
            () => {
              deleting = false
              selected = new Set()
            }
          "
          >{{ t('data.image.deletePhotos') }}</AppButton
        >
      </div>
    </dialog>

    <!-- 그리기 (SketchDialog) -->
    <dialog
      v-if="sketchOpen"
      open
      class="fixed inset-0 z-50 m-auto max-h-11/12 w-11/12 max-w-4xl overflow-auto"
      :class="dialogBox"
      data-solid
    >
      <h3 :class="cardTitle">{{ t('data.image.sketch.title') }}</h3>
      <p class="text-ink-soft break-keep">{{ t('data.image.sketch.description') }}</p>
      <div class="grid gap-6 md:sketch-columns">
        <div class="flex flex-col gap-3">
          <div class="flex gap-2" role="radiogroup" :aria-label="t('data.image.sketch.width')">
            <!-- SketchDialog처럼 칸마다 점 + 이름(가는 붓·보통·굵은 붓) -->
            <button
              v-for="w in widths"
              :key="w"
              type="button"
              role="radio"
              :aria-checked="width === w"
              class="flex flex-col items-center gap-1"
              data-kind="choice"
              :class="[choice, width === w ? on : off]"
              @click="width = w"
            >
              <span
                class="rounded-full bg-ink"
                :style="{ width: `${w}px`, height: `${w}px` }"
                aria-hidden="true"
              />
              <span class="font-bold">{{ widthLabel(w) }}</span>
            </button>
          </div>
          <div
            data-kind="thumb"
            :class="thumb"
            class="relative aspect-square w-full border-line-strong bg-white"
            role="img"
            :aria-label="t('data.image.sketch.canvas')"
          >
            <svg v-if="!sketchRefused" viewBox="0 0 100 100" class="size-full" aria-hidden="true">
              <path
                d="M25 70 Q30 20 50 30 T75 65"
                fill="none"
                class="stroke-slate-900"
                :stroke-width="width / 3"
                stroke-linecap="round"
              />
            </svg>
            <p
              v-if="sketchRefused || sheets.length === 0"
              role="status"
              class="absolute inset-0 grid place-items-center px-4 text-center font-bold"
              :class="sketchRefused ? 'text-amber-700' : 'text-slate-400'"
            >
              {{ sketchRefused ? t('data.image.sketch.refuseEmpty') : t('data.image.sketch.hint') }}
            </p>
          </div>
          <div class="grid grid-cols-2 gap-2 md:flex md:items-center">
            <AppButton variant="secondary"
              ><component :is="ACTION_ICONS.undoStroke" :size="18" aria-hidden="true" />{{
                t('data.image.sketch.undo')
              }}</AppButton
            >
            <AppButton variant="secondary"
              ><component :is="ACTION_ICONS.clearSketch" :size="18" aria-hidden="true" />{{
                t('data.image.sketch.clear')
              }}</AppButton
            >
            <AppButton
              variant="secondary"
              class="col-span-2 md:ml-auto"
              @click="sheets.push(sheets.length + 1)"
              >{{ t('data.image.sketch.next') }}</AppButton
            >
          </div>
        </div>
        <section class="flex flex-col gap-3" :aria-label="t('data.image.sketch.tray')">
          <div class="flex items-baseline justify-between gap-2">
            <h4 class="font-bold">{{ t('data.image.sketch.tray') }}</h4>
            <span class="tabular-nums text-ink-soft">{{
              t('data.image.sketch.trayCount', sketchTotal)
            }}</span>
          </div>
          <ul class="grid grid-cols-3 gap-2">
            <li v-for="(s, index) in sheets" :key="s" class="relative">
              <svg
                viewBox="0 0 40 40"
                class="block aspect-square w-full rounded-field border border-line bg-white"
                role="img"
                :aria-label="t('data.image.sketch.sheet', { index: index + 1 })"
              >
                <path
                  :d="`M8 ${30 - index * 3} Q20 6 32 ${26 + index}`"
                  fill="none"
                  class="stroke-slate-900"
                  stroke-width="2"
                />
              </svg>
              <button
                type="button"
                class="absolute top-1 right-1 grid size-6 place-items-center rounded-full bg-surface text-ink-soft shadow-card"
                :aria-label="t('data.image.sketch.removeSheet', { index: index + 1 })"
                @click="sheets.splice(index, 1)"
              >
                <component :is="ACTION_ICONS.dismiss" :size="16" aria-hidden="true" />
              </button>
            </li>
            <li class="relative">
              <svg
                viewBox="0 0 40 40"
                class="block aspect-square w-full rounded-field border-2 border-brand bg-white"
                role="img"
                :aria-label="t('data.image.sketch.liveAlt')"
              >
                <path
                  d="M10 28 Q12 8 20 12 T30 26"
                  fill="none"
                  class="stroke-slate-900"
                  stroke-width="2"
                />
              </svg>
              <span
                class="absolute bottom-1 left-1 rounded-field bg-brand px-1.5 text-ink-invert"
                >{{ t('data.image.sketch.live') }}</span
              >
            </li>
          </ul>
          <p v-if="sheets.length === 0" class="text-ink-soft break-keep">
            {{ t('data.image.sketch.trayNote') }}
          </p>
        </section>
      </div>
      <!-- [추가] 실패는 창 안에서 말한다 — 알림은 모달 뒤에 덮인다(SketchDialog) -->
      <p v-if="sketchFailed" role="alert" class="text-danger">
        {{ t('client.IMAGE_PHOTOS_EXCEED_STORAGE', { requiredMb: 12, availableMb: 3 }) }}
      </p>
      <div class="flex justify-end gap-2">
        <AppButton
          variant="secondary"
          @click="sketchTotal > 0 ? (sketchConfirm = true) : (sketchOpen = false)"
          >{{ t('common.cancel') }}</AppButton
        >
        <AppButton @click="sketchOpen = false">{{
          sketchTotal === 0
            ? t('data.image.sketch.add')
            : t('data.image.sketch.addCount', sketchTotal)
        }}</AppButton>
      </div>
    </dialog>
    <!-- 버리기 확인은 그리기 창을 내리지 않고 그 위에 쌓는다 — 무엇을 버리는지 보인다(SketchDialog) -->
    <dialog
      v-if="sketchOpen && sketchConfirm"
      open
      :class="dialog.replace('z-50', 'z-60')"
      data-solid
    >
      <h3 :class="cardTitle">{{ t('data.image.sketch.discardTitle') }}</h3>
      <p class="text-ink-soft">{{ t('data.image.sketch.discardDescription', sketchTotal) }}</p>
      <div class="flex justify-end gap-2">
        <AppButton variant="secondary" @click="sketchConfirm = false">{{
          t('common.cancel')
        }}</AppButton>
        <AppButton
          variant="danger"
          @click="
            () => {
              sketchConfirm = false
              sketchOpen = false
            }
          "
          >{{ t('data.image.sketch.discardConfirm') }}</AppButton
        >
      </div>
    </dialog>

    <!-- 열 시각화 (표 데이터의 ChartDialog · charts/**) -->
    <dialog
      v-if="chartOpen"
      open
      class="fixed inset-0 z-50 m-auto max-h-11/12 w-11/12 max-w-6xl overflow-auto"
      :class="dialogBox"
      data-solid
    >
      <div :class="cardHead">
        <div class="min-w-0 break-keep">
          <h3 :class="cardTitle">{{ t('data.charts.title') }}</h3>
          <p class="mt-1 text-ink-soft">{{ t('data.charts.lead') }}</p>
        </div>
        <AppButton variant="secondary" @click="chartOpen = false">{{
          t('common.dismiss')
        }}</AppButton>
      </div>
      <div class="grid grid-cols-1 gap-5 md:grid-cols-10">
        <div class="flex min-w-0 flex-col gap-4 md:col-span-3">
          <label class="flex min-w-0 flex-col gap-1.5">
            <span class="flex items-baseline gap-2 font-bold text-ink-soft">
              {{ t('data.charts.column') }}
              <span class="font-normal">{{ t(`columnKind.${chartKind}`) }}</span>
            </span>
            <select v-model="chartColumn" :class="input">
              <option v-for="c in chartColumns" :key="c.name" :value="c.name">{{ c.name }}</option>
            </select>
          </label>
          <div class="@container">
            <div class="grid grid-cols-1 gap-2 @sm:grid-cols-2">
              <AppPlainButton
                v-for="one in chartTools"
                :key="one.id"
                announce
                look="sunken"
                :lock="toolLock(one)"
                class="w-full rounded-field border px-3 py-2 text-left text-base font-bold"
                :class="
                  one.id === tool
                    ? 'border-brand bg-brand-soft text-brand'
                    : toolReasons(one).length > 0
                      ? ''
                      : 'border-line-strong bg-surface text-ink'
                "
                @click="pickTool(one.id)"
                @refused="explained = one.id"
              >
                {{ t(`data.charts.${one.id}.name`) }}
              </AppPlainButton>
            </div>
          </div>

          <!-- 차트마다의 조작 -->
          <div v-if="!chartEmpty && tool === 'histogram'" class="flex flex-col gap-3">
            <AppField
              :label="t('data.charts.histogram.binCount')"
              :hint="t('data.charts.histogram.binRange', { min: 1, max: HISTOGRAM_BIN_LIMIT })"
              :error="
                binBad
                  ? t('data.charts.histogram.binInvalid', { min: 1, max: HISTOGRAM_BIN_LIMIT })
                  : undefined
              "
            >
              <template #under-label>
                <label class="flex items-center gap-2 text-ink"
                  ><input
                    v-model="binAuto"
                    type="checkbox"
                    class="size-5 shrink-0 accent-brand"
                  />{{ t('data.charts.histogram.binAuto') }}</label
                >
              </template>
              <template #default="field">
                <div class="flex min-w-0 items-center gap-2">
                  <AppInput
                    v-bind="field"
                    type="number"
                    class="w-full min-w-0 rounded-field border border-line-strong bg-surface px-2 py-2.5"
                    readable
                    :lock="autoLock"
                    :value="binText"
                    :min="1"
                    :max="HISTOGRAM_BIN_LIMIT"
                    step="1"
                    @input="binText = ($event.target as HTMLInputElement).value"
                  />
                  <AppButton
                    v-if="!binAuto"
                    class="shrink-0"
                    variant="secondary"
                    @click="!binBad && (bins = Number(binText))"
                    >{{ t('data.charts.histogram.binApply') }}</AppButton
                  >
                </div>
              </template>
            </AppField>
            <label class="flex items-center gap-2 text-base font-bold text-ink-soft"
              ><input v-model="logScale" type="checkbox" class="size-5 shrink-0 accent-brand" />{{
                t('data.charts.histogram.logScale')
              }}</label
            >
          </div>
          <label v-if="!chartEmpty && tool === 'box'" class="flex flex-col gap-1">
            <span class="font-bold text-ink-soft">{{ t('data.charts.box.groupBy') }}</span>
            <select v-model="groupBy" :class="input">
              <option value="">{{ t('data.charts.box.groupNone') }}</option>
              <option>species</option>
            </select>
          </label>
          <div v-if="!chartEmpty && tool === 'scatter'" class="flex flex-col gap-2">
            <label class="flex flex-col gap-1"
              ><span class="font-bold text-ink-soft">{{ t('data.charts.scatter.yAxis') }}</span
              ><select v-model="yAxis" :class="input">
                <option>petal_length</option>
                <option>sepal_width</option>
              </select></label
            >
            <label class="flex flex-col gap-1"
              ><span class="font-bold text-ink-soft">{{ t('data.charts.scatter.colorBy') }}</span
              ><select v-model="colorBy" :class="input">
                <option value="">{{ t('data.charts.scatter.colorNone') }}</option>
                <option>species</option>
              </select></label
            >
          </div>

          <p v-if="tool === ''" class="text-ink-soft">{{ t('data.charts.nothingToDraw') }}</p>
          <p v-if="explanation" role="status" class="text-caution">{{ explanation }}</p>
        </div>

        <!-- 그림 자리 -->
        <figure class="flex min-h-64 min-w-0 flex-col gap-2 md:col-span-7">
          <div v-if="chartEmpty" data-kind="empty" :class="[empty, 'flex-1 border-line-strong']">
            <div>
              <p class="font-bold">{{ t('data.charts.noValues') }}</p>
              <p class="text-ink-soft">{{ t('data.charts.noValuesNext') }}</p>
            </div>
          </div>
          <template v-else>
            <svg
              viewBox="0 0 300 160"
              class="w-full rounded-panel bg-surface-sunken"
              role="img"
              :aria-label="t(`data.charts.${tool}.name`)"
            >
              <text x="4" y="12" class="fill-ink-soft" font-size="9">
                {{ tool === 'scatter' ? yAxis : t('data.charts.axisCount') }}
              </text>
              <g v-if="tool === 'histogram'" class="fill-chart-2">
                <rect
                  v-for="(h, i) in histogram.slice(0, bins)"
                  :key="i"
                  :x="20 + i * (270 / Math.min(bins, histogram.length))"
                  :y="150 - (logScale ? Math.log2(h + 1) * 28 : h * 5.5)"
                  :width="270 / Math.min(bins, histogram.length) - 2"
                  :height="logScale ? Math.log2(h + 1) * 28 : h * 5.5"
                >
                  <title>
                    {{
                      t('data.charts.histogram.point', {
                        range: `${4 + i * 0.3}~${4.3 + i * 0.3}`,
                        count: h,
                      })
                    }}
                  </title>
                </rect>
              </g>
              <g v-else-if="tool === 'box'">
                <g
                  v-for="(b, i) in groupBy ? [0, 1, 2] : [1]"
                  :key="i"
                  :transform="`translate(${groupBy ? 50 + i * 85 : 135} 0)`"
                >
                  <path
                    d="M15 20v25M15 110v25M5 20h20M5 135h20"
                    class="stroke-chart-2"
                    stroke-width="2"
                    fill="none"
                  />
                  <rect
                    x="0"
                    :y="45 - b * 5"
                    width="30"
                    height="65"
                    class="fill-chart-2-soft stroke-chart-2"
                    stroke-width="2"
                  >
                    <title>
                      {{
                        t('data.charts.box.point', {
                          min: 4.3,
                          q1: 5.1,
                          median: 5.8,
                          q3: 6.4,
                          max: 7.9,
                        })
                      }}
                    </title>
                  </rect>
                  <path :d="`M0 ${78 - b * 5}h30`" class="stroke-chart-2" stroke-width="3" />
                  <circle cx="15" cy="148" r="3" class="fill-chart-2" />
                </g>
              </g>
              <g v-else-if="tool === 'bar'" class="fill-chart-1">
                <rect
                  v-for="(h, i) in [50, 50, 50]"
                  :key="i"
                  :x="40 + i * 85"
                  :y="150 - h * 2.4"
                  width="60"
                  :height="h * 2.4"
                >
                  <title>
                    {{
                      t('data.charts.bar.point', {
                        value: ['setosa', 'versicolor', 'virginica'][i],
                        count: h,
                      })
                    }}
                  </title>
                </rect>
              </g>
              <g v-else>
                <circle
                  v-for="(p, i) in scatter"
                  :key="i"
                  :cx="20 + p.x * 2.7"
                  :cy="10 + p.y * 1.4"
                  :r="i % 9 === 0 ? 5 : 3"
                  :class="
                    colorBy ? ['fill-chart-1', 'fill-chart-2', 'fill-chart-3'][p.c] : 'fill-chart-2'
                  "
                  :opacity="i % 9 === 0 ? 1 : 0.7"
                >
                  <title>
                    {{
                      i % 9 === 0
                        ? t('data.charts.scatter.pointMany', {
                            count: 4,
                            name: 'setosa',
                            x: 5.1,
                            y: 1.4,
                          })
                        : t('data.charts.scatter.point', { name: 'setosa', x: 5.1, y: 1.4 })
                    }}
                  </title>
                </circle>
              </g>
            </svg>
            <!-- 알림 줄 — 실제 차트는 상황에 따라 하나씩 선다. 목업은 그 차트의 것을 모두 보인다 -->
            <ul class="flex list-disc flex-col gap-1 pl-5 text-ink-soft break-keep">
              <li>{{ t('data.charts.missing', 3) }}</li>
              <template v-if="tool === 'histogram'">
                <li>{{ t('data.charts.histogram.capped', { count: HISTOGRAM_BIN_LIMIT }) }}</li>
                <li>{{ t('data.charts.histogram.hidden', { count: 2 }) }}</li>
              </template>
              <template v-else-if="tool === 'box'">
                <li>{{ t('data.charts.box.outliers', 2) }}</li>
                <li>{{ t('data.charts.box.blank', { count: 4 }) }}</li>
                <li>{{ t('data.charts.box.omitted', { count: 2, rows: 3 }) }}</li>
              </template>
              <template v-else-if="tool === 'bar'">
                <li>{{ t('data.charts.bar.omitted', { shown: 20, distinct: 45, rows: 61 }) }}</li>
              </template>
              <template v-else>
                <li>{{ t('data.charts.scatter.colorsRepeat', { count: 12 }) }}</li>
                <li>{{ t('data.charts.scatter.merged') }}</li>
                <li>{{ t('data.charts.scatter.widened') }}</li>
                <li>{{ t('data.charts.scatter.skipped', 3) }}</li>
              </template>
            </ul>
          </template>
        </figure>
      </div>
    </dialog>
  </div>
</template>
