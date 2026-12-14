<script setup lang="ts">
/**
 * 목업 — 모든 화면이 함께 쓰는 틀 (#52). 앱 코드가 아니다. 정본은 `APPROVED.md`.
 *
 * 한 화면은 네 켜다. 위에서 아래로 중요도 순이다.
 *   ① 할 일 카드 — 할 일이 있는 단계에만 선다(APPROVED.md "2026-12-14 새벽"). 지금 할 일 문장과 결론 단추,
 *      아래에 이 단계의 할 일 전부를 ☑/☐로(실제 `StepChecklist`와 같은 등록부, `stepTasks`).
 *      할 일이 없는 화면(결과·예측·사진 전처리)과 점검·포트폴리오에는 카드가 없고 단추 줄만 선다(main `StepActionBar`처럼
 *      넓은 폭에서 붙는다).
 *   ② 한눈 요약 — 숫자 칸. main이 이미 계산하는 값만.
 *   ③ 작업판   — 학생이 실제로 고르고 누르는 카드들.
 *   ④ 세부     — 표·설명.
 *
 * 좁은 폭(lg 미만)에서는 **주 단추(`actions`)만** 화면 아래 엄지 바에 붙는다 — 한 줄, 그 아래 상태·진행(`below`) 한 줄까지.
 * 나머지 단추(`more`)는 본문 위쪽에 선다(2차 감사 뒤 결정). 단추가 있는 화면에만, 예약 높이 없이.
 * 넓은 폭에서는 `more`와 `actions`가 카드(또는 단추 줄)의 오른쪽에 한 묶음으로 선다. 한 폭에는 한 쪽만 그린다.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useSlots, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import type { StepTask } from '@/router/steps'

import { belowTrim, cardTitle, note, pageTitle } from './looks'

const { t } = useI18n()
const slots = useSlots()

const props = withDefaults(
  defineProps<{
    title: string
    purpose: string
    /** 머리(제목·목적문)를 그리지 않는다 — main `PredictView`가 종류를 모를 때 머리 없이 빈 상태만 세우는 것처럼. */
    bare?: boolean | undefined
    /** 이 단계의 할 일 전부. 비어 있지 않을 때만 할 일 카드가 선다. */
    tasks?: StepTask[] | undefined
    /** 지금 할 일 문장. 없으면 첫 미완료 할 일의 이름을 쓴다. */
    task?: string | undefined
    /** 할 일 번호(원 안의 숫자). 여러 단계의 할 일을 모은 화면(대시보드)이 직접 준다. */
    number?: number | undefined
    /** 여러 단계를 모은 화면(대시보드)이 직접 주는 '모두 마침'. 단계 화면은 tasks에서 계산한다. */
    done?: boolean | undefined
  }>(),
  { number: undefined, done: undefined, tasks: undefined, task: undefined, bare: false },
)

/** 넓은 폭(Tailwind `lg`, 64rem)인가 — 단추는 넓으면 카드·줄에, 좁으면 엄지 바·본문에 한 번만 그린다. */
const query = typeof window !== 'undefined' ? window.matchMedia('(min-width: 64rem)') : undefined
const wide = ref(query?.matches ?? true)
function syncWide(): void {
  wide.value = query?.matches ?? true
}

/** 할 일 카드는 등록부 할 일이 있는 단계(또는 대시보드처럼 직접 주는 화면)에만. */
const hasCard = computed(
  () => (props.tasks !== undefined && props.tasks.length > 0) || props.done !== undefined,
)
const hasButtons = computed(() => Boolean(slots.actions || slots.more))
// 빈 배열의 every()는 참이다 — 할 일이 없으면 '모두 마침'이 아니다(main StepChecklist처럼)
const isDone = computed(
  () =>
    props.done ??
    (props.tasks !== undefined && props.tasks.length > 0 && props.tasks.every((x) => x.done)),
)
const firstOpen = computed(() => props.tasks?.findIndex((x) => !x.done) ?? -1)
const sentence = computed(() => {
  if (props.task) return props.task
  const open = props.tasks?.[firstOpen.value]
  return open ? t(open.labelKey) : ''
})
const number = computed(() =>
  props.number !== undefined
    ? String(props.number)
    : firstOpen.value >= 0
      ? String(firstOpen.value + 1)
      : '1',
)
// 붙는 할 일 카드(또는 카드 없는 화면의 단추 줄)·엄지 바의 높이를 틀에 알린다 — 같이 붙는 다른 판(예측 입력)이 그 아래·위에 선다(glass.css)
const frame = ref<HTMLElement | null>(null)
const taskCard = ref<HTMLElement | null>(null)
const thumbBar = ref<HTMLElement | null>(null)
let ro: ResizeObserver | undefined
function publish(): void {
  if (frame.value)
    frame.value.style.setProperty('--task-card-h', `${taskCard.value?.offsetHeight ?? 0}px`)
  if (frame.value)
    frame.value.style.setProperty('--thumb-bar-h', `${thumbBar.value?.offsetHeight ?? 0}px`)
  document.documentElement.style.setProperty(
    '--thumb-bar-h',
    `${thumbBar.value?.offsetHeight ?? 0}px`,
  )
}
function observe(): void {
  ro?.disconnect()
  ro = new ResizeObserver(publish)
  if (frame.value) ro.observe(frame.value)
  if (taskCard.value) ro.observe(taskCard.value)
  if (thumbBar.value) ro.observe(thumbBar.value)
  publish()
}
onMounted(() => {
  query?.addEventListener('change', syncWide)
  observe()
})
// 폭이 바뀌면 붙는 상자가 다른 요소로 바뀐다 — 새 요소를 다시 지켜본다
watch(wide, () => void nextTick(observe))
onBeforeUnmount(() => {
  query?.removeEventListener('change', syncWide)
  ro?.disconnect()
  document.documentElement.style.removeProperty('--thumb-bar-h')
})
</script>

<template>
  <div ref="frame" class="flex min-h-full flex-col gap-5 p-4 sm:p-5">
    <header v-if="!bare" class="min-w-0">
      <h2 :class="pageTitle">{{ title }}</h2>
      <p :class="[note, 'mt-0.5']">{{ purpose }}</p>
    </header>

    <!--
      ① 할 일 카드 — 넓은 화면에서는 셸 아래에 붙는다. 붙으므로 불투명(data-solid).
      평소 슬림한 한 줄 [원][문장][단추], 높이 예약 없음. 잠김 이유·진행 막대(#below)는 뜰 때만 단추 왼쪽 같은 줄.
    -->
    <section
      v-if="hasCard"
      ref="taskCard"
      data-kind="task"
      class="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-panel border-2 bg-surface p-5 shadow-card lg:sticky lg:z-20"
      :class="isDone ? 'border-positive' : 'border-brand-line'"
      data-solid
      data-probe="task"
      style="top: calc(var(--shell-top) + var(--spacing) * 5)"
    >
      <span
        class="grid size-12 shrink-0 place-items-center rounded-full text-ink-invert"
        :class="[cardTitle, isDone ? 'bg-positive' : 'bg-brand']"
        aria-hidden="true"
      >
        {{ isDone ? '✓' : number }}
      </span>
      <!-- 한 줄에 원과 같이 서려면 최소 폭이 안쪽 폭 안에 들어야 한다(좁은 폭에서 원이 혼자 한 줄에 서던 결함) -->
      <!-- min-h-12.5: 글이 가장 큰 때(모두 마침이 좁은 폭에서 두 줄 = 25 + 25)의 높이로 고정한다 — 상태·폭과 무관하게 카드 높이가 같다 -->
      <div
        class="flex min-h-12.5 min-w-0 grow basis-52 flex-col justify-center break-keep"
        data-probe="sentence"
      >
        <p v-if="isDone" :class="[cardTitle, 'text-positive']">{{ t('tasks.allDone') }}</p>
        <template v-else>
          <p class="font-bold leading-tight text-brand">{{ t('tasks.title') }}</p>
          <p v-if="sentence" :class="cardTitle">{{ sentence }}</p>
        </template>
      </div>
      <!-- 잠김 이유·진행 막대: 넓은 폭은 단추 왼쪽 같은 줄(APPROVED.md 움직임). 찌그러지지 않게 최소 폭을 두고, 모자라면 줄을 바꾼다 -->
      <template v-if="wide">
        <div
          v-if="$slots.below"
          class="min-w-0 shrink-0 basis-80 items-center break-keep lg:flex lg:max-w-md lg:empty:hidden"
          :class="belowTrim"
        >
          <slot name="below" />
        </div>
        <div
          v-if="hasButtons"
          class="flex shrink-0 items-center justify-end gap-3 empty:hidden"
          data-probe="actions"
        >
          <slot name="more" /><slot name="actions" />
        </div>
      </template>
    </section>

    <!-- 카드가 없는 화면의 넓은 폭: 단추(와 진행·잠김 이유) 줄이 main `StepActionBar`처럼 셸 아래에 붙는다 -->
    <div
      v-else-if="wide && (hasButtons || $slots.below)"
      ref="taskCard"
      data-kind="action-row"
      class="sticky z-20 flex w-fit max-w-full flex-wrap items-center gap-3 self-end rounded-panel border border-line-strong bg-surface p-3 shadow-card"
      data-solid
      style="top: calc(var(--shell-top) + var(--spacing) * 5)"
    >
      <div v-if="$slots.below" class="min-w-0 flex-1 break-keep empty:hidden" :class="belowTrim">
        <slot name="below" />
      </div>
      <slot name="more" />
      <slot name="actions" />
    </div>

    <!-- 할 일 전부: ☑/☐로 끝낸 일과 남은 일을 가른다 -->
    <ul
      v-if="tasks && tasks.length > 0"
      class="flex flex-wrap gap-x-5 gap-y-1.5 px-1"
      :aria-label="t('tasks.title')"
    >
      <li
        v-for="x in tasks"
        :key="x.key"
        class="flex items-center gap-1.5"
        :class="x.done ? 'text-ink-faint' : 'font-bold text-ink'"
      >
        <span aria-hidden="true">{{ x.done ? '☑' : '☐' }}</span>
        {{ t(x.labelKey) }}
      </li>
    </ul>

    <!-- 좁은 폭: 주 단추 말고 나머지 단추는 본문에 선다(엄지 바에는 주 단추만) -->
    <div
      v-if="!wide && $slots.more"
      data-kind="more-row"
      class="flex flex-wrap items-center gap-3 empty:hidden"
    >
      <slot name="more" />
    </div>

    <!-- ② 한눈 요약: 칸 수를 따른다. 좁으면 두 칸씩, lg부터 한 줄에 같은 폭 -->
    <dl
      v-if="$slots.facts"
      class="flex flex-wrap gap-3 *:grow *:basis-2/5 lg:flex-nowrap lg:*:basis-0"
    >
      <slot name="facts" />
    </dl>

    <!-- ③ 작업판 -->
    <slot />

    <!-- ④ 세부 -->
    <slot name="details" />

    <!--
      ⑤ 좁은 폭의 엄지 바 — 주 단추가 있는 화면에만. 하단 단계 바(`--shell-bottom`) 위에 붙는다.
      예약 높이 없음: 단추 줄이 비면 바 전체가 서지 않는다. 한 줄 + 상태·진행 한 줄이 상한이다.
    -->
    <div
      v-if="!wide && $slots.actions"
      ref="thumbBar"
      data-kind="thumb-bar"
      class="thumb-bar sticky z-30 -mx-4 -mb-4 mt-auto flex flex-col gap-2 rounded-t-panel border-t border-line bg-surface p-3 shadow-card sm:-mx-5 sm:-mb-5"
      style="bottom: var(--shell-bottom)"
      data-solid
    >
      <div data-thumb-actions class="thumb-actions flex flex-wrap gap-3">
        <slot name="actions" />
      </div>
      <!-- 잠김 이유·진행 막대: 좁은 폭은 단추 아래 행(APPROVED.md 움직임) -->
      <div v-if="$slots.below" class="flex items-center break-keep empty:hidden">
        <slot name="below" />
      </div>
    </div>
  </div>
</template>
