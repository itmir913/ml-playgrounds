<script setup lang="ts">
/**
 * 한 단계의 **할 일 카드이자 동작 바** — 누르는 것이 전부 여기 모인다 (architecture.md §8.13.1
 * "동작 바는 화면들이 함께 쓴다", `open-decisions.md` 59·123).
 *
 * **모든 단계 화면이 이것 하나를 쓴다.** 화면마다 갈려 있으면 한 교사가 두 수업에서 다른 화면을
 * 가르치게 된다. 자리는 넷이고 뜻이 정해져 있다.
 *
 * - 기본 자리: 채우고 비우는 단추
 * - `end`: **그 화면의 결론**([학습하기]·[예측], 파일 예측은 [내려받기])
 * - `more`: 좁은 폭에서 엄지 바가 아니라 본문에 서는 것(파일 확인 조작, 거드는 단추)
 * - `below`: **상태·진행** — 잠김 이유, 진행 문장, 게이지
 *
 * **`step`을 주면 그 단계의 할 일 카드가 선다** (`router/steps.ts`의 `stepTasks`). 지금 할 일
 * 문장 하나와 단추가 한 줄이고, 아래에 할 일 전부가 ☑/☐로 선다. 할 일이 없는 단계·화면에는 카드가 없고
 * 단추 줄만 선다.
 *
 * **`lg` 이상**: 카드(또는 단추 줄)가 셸 아래에 붙는다. **`lg` 미만**: 바닥의 **엄지 바**에 단추 한 줄과
 * 상태 한 줄이 붙고, 카드는 흐름에 선다. 단추가 없으면 바도 없고 높이를 미리 잡지 않는다. 한 폭에는 한 쪽만
 * 그린다(같은 단추가 두 벌 서지 않는다).
 *
 * **`fixed`가 아니다** — `AppShell`의 상태 표시줄이 `<main>` 밖에 있다.
 *
 * **표 머리글보다 앞이어야 한다.** 붙박이 머리글도 `z-10`으로 붙는데 DOM에서 이 바보다 뒤에 있어서,
 * 같은 값이면 표가 바를 덮는다 — 데이터 화면에서 실제로 그렇게 나갔다. 대화상자·팝오버의 `z-50`은
 * 그대로 이 위를 덮는다. 붙는 것은 비치지 않는다(`data-solid`, `styles/glass.css`).
 *
 * 엄지 바는 화면 뿌리(`flex flex-col`, 바깥 여백 `p-4 sm:p-5`)의 **마지막 칸**으로 선다(`order-last`) —
 * 그 여백을 도로 빼 가장자리까지 닿는다.
 */

import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  onUpdated,
  ref,
  shallowRef,
  watch,
} from 'vue'
import { useI18n } from 'vue-i18n'

import { useFormat } from '@/composables/useFormat'
import WizardTask from '@/components/WizardTask.vue'
import WizardTurn from '@/components/WizardTurn.vue'
import { stepTasks, type StepId } from '@/router/steps'
import { wizardTitle, type StepWizard } from '@/step-wizard'
import { useProjectStore } from '@/stores/project'

const props = defineProps<{
  /** 이 화면의 단계. 그 단계에 할 일이 있으면 할 일 카드가 선다. */
  step?: StepId
  /**
   * 한 단계가 아니라 **프로젝트 전체의 지금 할 일**을 말하는 화면(대시보드)이 직접 준다 — 원 안의 차례와 할 일 이름.
   * 있으면 카드가 서고 '모두 마침'은 말하지 않는다(할 일이 남았을 때만 준다). 아래 ☑/☐ 줄은 한 단계의 것이라 안 선다.
   */
  current?: { number: number; labelKey: string }
  /**
   * 카드 없는 단추 줄이 `xl` 이상에서 **본문 격자의 오른쪽 칸**에 선다 — 왼쪽 칸(입력 방식 카드)과 같은 첫 줄이고
   * 아래쪽 정렬이라 두 상자의 아래 선이 같다. 높이는 내용 그대로다. 붙는 것은 이 줄뿐이다 — 격자 칸의 붙박이는 칸 안에서
   * 굴러도 붙는다(헤드리스 Chrome으로 잰 동작). 부모가 그 격자를 깔아 줄 때만 준다. `xl` 미만은 그대로다.
   */
  beside?: boolean
  /**
   * 이 화면의 마법사 (open-decisions.md 125). 켜져 있으면 카드도 ☑/☐ 줄도 없이 **바닥 줄 하나**다 — 왼쪽 [이전]과 거드는
   * 단추, 가운데 남은 할 일이나 상태, 맨 오른쪽이 **앞으로 가는 단추**다. 칠한 단추는 거기 하나뿐이다 — 먼저 할 결론이 있으면 결론이 그 자리에
   * 서고(`endIsNext`), 마치면 [다음]이 서며 결론은 그 왼쪽의 보조로 물러난다.
   */
  wizard?: StepWizard
  /** [다음] 대신 쓸 이름. */
  nextLabel?: string | undefined
  /** [다음]이 없다 — 이 스텝에서 먼저 누를 결론이 그 자리에 선다([학습하기]·[예측하기]·[이 데이터 사용]). */
  endIsNext?: boolean
  /** `end`가 결론이 아니라 거드는 단추다([데이터 교체]). 마법사에서는 `more`와 같은 자리에 선다. */
  endIsTool?: boolean
  /** 이 스텝에서 고르면 바닥 줄에 말이 선다. 좁은 폭에서 그 한 줄의 자리를 처음부터 비워 둔다. */
  keepsNote?: boolean
}>()

const { t, locale } = useI18n()
const project = useProjectStore()
const format = useFormat()

/** 유형을 고르는 단계인가. 좁은 폭에서 할 일이 한 줄에 하나씩 선다 — 이어 세우면 줄이 나뉘는 자리가 유형마다 달라진다. */
const picksType = computed(() => tasks.value.some((task) => task.key === 'taskTypeChosen'))

/**
 * 유형 때문에 빠진 할 일 — **유형을 고르는 단계에서만, `md` 미만에서 자리로 남는다** (`open-decisions.md` 126). 목록이 유형의
 * 카드 위에 있어, 군집화를 눌러 한 줄이 빠지면 누른 카드가 올라간다. 글자는 안 보이고 읽히지도 않는다. 자리의 크기는 사람
 * 확인(브라우저).
 */
const dropped = computed(() => {
  if (props.step === undefined || !picksType.value) return []
  const kept = new Set(tasks.value.map((task) => task.key))
  return stepTasks(props.step, project.facts, undefined, project.dataType).filter(
    (task) => !kept.has(task.key),
  )
})

const tasks = computed(() =>
  props.step === undefined
    ? []
    : stepTasks(props.step, project.facts, project.taskType, project.dataType),
)
const hasCard = computed(() => tasks.value.length > 0 || props.current !== undefined)
const firstOpen = computed(() => tasks.value.findIndex((task) => !task.done))
const done = computed(
  () => props.current === undefined && tasks.value.length > 0 && firstOpen.value < 0,
)
/** 원 안에 서는 것 — 지금 할 일의 차례, 다 마쳤으면 ✓. */
const mark = computed(() =>
  props.current !== undefined
    ? format.count(props.current.number)
    : done.value
      ? '✓'
      : format.count(firstOpen.value + 1),
)
/** 카드의 할 일 문장 열쇠. */
const sentenceKey = computed(
  () => props.current?.labelKey ?? tasks.value[firstOpen.value]?.labelKey ?? '',
)

/** 마법사 모드의 바닥 줄이 서는가. */
const guided = computed(() => props.wizard?.step !== undefined)
/** 결론이 끝나 [다음]이 그 자리에 선 때. 연달아 누른 것을 `WizardTurn`이 흘린다. */
const ranAt = ref<number>()
watch([() => props.endIsNext, () => props.wizard?.step], ([now, step], [was, before]) => {
  // 마법사를 막 켠 것과 앞 스텝으로 되돌아간 것은 끝난 것이 아니다 — 멈추면 [다음]이 까닭 없이 안 눌린다.
  if (!was || now || before === undefined || (step ?? 0) < before) return
  ranAt.value = performance.now()
  // 누른 결론이 [다음]으로 바뀌며 사라지면 초점도 문서로 떨어진다. 그 자리에 선 [다음]이 이어받는다.
  const held = document.activeElement
  if (!(held instanceof HTMLElement) || !guideEl.value?.contains(held)) return
  void nextTick(() => {
    if (held.isConnected && document.activeElement !== document.body) return
    const turns = guideEl.value?.querySelectorAll<HTMLElement>('button[data-turn]')
    turns?.[turns.length - 1]?.focus({ preventScroll: true })
  })
})

/**
 * 마법사의 바닥 줄(과 좁은 폭의 `more`)이 실제로 앉는 곳 — **화면 뿌리의 맨 끝이다.** 눈에는 `order-last`로 이미 맨 아래인데
 * DOM에서 앞이면 Tab이 카드보다 [다음]을 먼저 만난다. 대상이 선택자가 아니라 요소라 떼어 낸 채 띄워도 선다.
 */
const stash = ref<HTMLElement | null>(null)
const host = shallowRef<HTMLElement | null>(null)
onMounted(() => (host.value = stash.value?.parentElement ?? null))

/**
 * **폭에 따라 그리는 곳이 갈린다** — 넓으면 카드·줄 안, 좁으면 엄지 바·본문. 경계는 Tailwind의 `lg`다.
 * `matchMedia`가 없는 환경(jsdom)은 넓은 쪽으로 본다.
 */
const query =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(min-width: 64rem)')
    : null
const wide = ref(query?.matches ?? true)

/**
 * **슬롯은 한 번만 마운트하고 자리만 옮긴다.** 폭 갈래마다 `<slot>`을 따로 그리면 `lg`를 넘는 순간
 * 슬롯 내용이 다시 마운트되어 단추의 지역 상태(`AppButton`의 진행 중)·포커스·열린 팝오버가 사라진다.
 * 그래서 슬롯마다 **상자(`data-slot-holder`) 하나**를 맨 끝에 한 번만 그리고, 폭 갈래의 자리(`spots`)가
 * 서고 나면 `place()`가 그 상자를 지금 폭의 자리로 옮긴다. 옮기는 것은 상자째라 안의 컴포넌트는
 * 그대로다. `Teleport`의 선택자 대상은 문서에 붙어 있어야 해서 쓰지 않는다(떼어 낸 채 띄우는 화면 검사가 많다).
 */
const spots: Record<
  | 'wBelow'
  | 'wActions'
  | 'nMore'
  | 'nActions'
  | 'nBelow'
  | 'gBelow'
  | 'gNote'
  | 'gActions'
  | 'gTools'
  | 'gMore',
  HTMLElement | null
> = {
  wBelow: null,
  wActions: null,
  nMore: null,
  nActions: null,
  nBelow: null,
  // 마법사의 바닥 줄. 이름을 나누지 않으면 켜는 순간 옛 자리가 사라지며 새 자리를 지운다.
  // 좁은 폭의 말은 `gNote`다 — 폭을 줄이면 좁은 칸이 먼저 서고 넓은 칸이 나중에 지워진다.
  gBelow: null,
  gNote: null,
  gActions: null,
  gTools: null,
  gMore: null,
}
const holders: Record<'below' | 'more' | 'main' | 'end', HTMLElement | null> = {
  below: null,
  more: null,
  main: null,
  end: null,
}
const spotRef = (name: keyof typeof spots) => (el: unknown) => {
  spots[name] = el instanceof HTMLElement ? el : null
}
const holderRef = (name: keyof typeof holders) => (el: unknown) => {
  holders[name] = el instanceof HTMLElement ? el : null
}

/** 한 자리에 선 상자들의 순서는 더, 기본, 끝이다. 이미 맞으면 건드리지 않는다. */
function fill(spot: HTMLElement | null, wanted: (HTMLElement | null)[]): void {
  if (!spot) return
  const list = wanted.filter((el): el is HTMLElement => el !== null)
  // 자리에는 상자가 아닌 자식(카드 없는 줄의 below 자리)이 함께 설 수 있다 — 상자만 견준다.
  const current = [...spot.children].filter((el) => el.hasAttribute('data-slot-holder'))
  const same = list.length === current.length && list.every((el, index) => current[index] === el)
  if (same) return
  for (const el of list) spot.appendChild(el)
}

/**
 * 브라우저는 노드를 떼어 다시 붙이면 포커스를 놓고 열린 팝오버를 닫는다. 폭 갈래가 바뀌면 Vue가 옛 자리째
 * 상자를 문서에서 떼므로, 그 **앞**(`flush: 'pre'`)에 상자 안의 포커스와 열린 팝오버를 적어 두었다가
 * 옮긴 뒤 돌려준다.
 */
interface Carried {
  focused: HTMLElement | null
  open: HTMLElement[]
}
let carried: Carried | null = null
function remember(): Carried {
  const boxes = Object.values(holders).filter((el): el is HTMLElement => el !== null)
  const active = document.activeElement
  return {
    focused:
      active instanceof HTMLElement && boxes.some((box) => box.contains(active)) ? active : null,
    open: boxes
      .flatMap((box) => [...box.querySelectorAll<HTMLElement>('[popover]')])
      .filter(isOpen),
  }
}
function place(): void {
  const { focused, open } = carried ?? remember()
  carried = null
  placeBoxes()
  for (const el of open) if (el.isConnected && !isOpen(el)) el.showPopover?.()
  if (focused?.isConnected && document.activeElement !== focused)
    focused.focus({ preventScroll: true })
}
function isOpen(el: HTMLElement): boolean {
  try {
    return el.matches(':popover-open')
  } catch {
    return false
  }
}
function placeBoxes(): void {
  // 마법사에서 거드는 `end`는 `more`와 함께 [이전] 옆(좁으면 본문)에 선다.
  const tool = guided.value && props.endIsTool
  const tools = tool ? [holders.more, holders.end] : [holders.more]
  const last = tool ? [holders.main] : [holders.main, holders.end]
  if (guided.value) {
    fill(wide.value ? spots.gBelow : spots.gNote, [holders.below])
    fill(wide.value ? spots.gTools : spots.gMore, tools)
    fill(spots.gActions, last)
  } else if (wide.value) {
    fill(spots.wBelow, [holders.below])
    fill(spots.wActions, [...tools, ...last])
  } else {
    fill(spots.nBelow, [holders.below])
    fill(spots.nMore, tools)
    fill(spots.nActions, last)
  }
}
function syncWide(): void {
  wide.value = query?.matches ?? true
}

/**
 * **붙는 것의 높이를 재서 내놓는다.** 다른 붙박이(예측 입력, 포트폴리오 목차)와 스크롤 도착 지점이
 * "그 아래(위) 첫 자리"를 알아야 한다. 화면이 상수로 들고 있으면 바가 두 줄이 되는 순간 틀린다.
 *
 * `--step-bar-height`는 **위에서 화면을 덮는 높이**다(`lg` 이상의 카드·줄, 그 아래에서는 0).
 * `--thumb-bar-h`는 **아래를 덮는 높이**다(엄지 바). 값을 `documentElement`에 두는 것은 쓰는 쪽이
 * DOM에서 얼마나 떨어져 있는지 모르기 때문이고, 떠날 때 지운다. 레이아웃이라 jsdom 검사는 값을 못
 * 본다(사람 확인). `ResizeObserver`가 없으면 첫 값만 쓴다.
 */
const TOP_VAR = '--step-bar-height'
const BOTTOM_VAR = '--thumb-bar-h'

const topEl = ref<HTMLElement | null>(null)
const bottomEl = ref<HTMLElement | null>(null)
/** 마법사의 바닥 줄. 엄지 바와 같은 자리라 높이도 같은 값으로 나간다. */
const guideEl = ref<HTMLElement | null>(null)
/**
 * 좁은 폭에서 바닥 줄의 말이 앉는 칸. **한 스텝 안에서는 줄어들지 않는다** — 말이 짧아질 때마다 줄의 윗선이 오르내리면 누르던
 * 화면이 들썩인다. 스텝·폭·언어가 바뀌면 다시 잰다.
 */
const noteEl = ref<HTMLElement | null>(null)
const noteFloor = ref(0)
let noteWidth = 0
function holdNote(): void {
  const el = noteEl.value
  if (!el) return
  if (el.offsetWidth !== noteWidth) {
    noteWidth = el.offsetWidth
    noteFloor.value = 0
    void nextTick(() => (noteFloor.value = el.offsetHeight))
    return
  }
  noteFloor.value = Math.max(noteFloor.value, el.offsetHeight)
}
watch([() => props.wizard?.at, locale], () => {
  noteFloor.value = 0
})
const lowEl = computed(() => (guided.value ? guideEl.value : bottomEl.value))
let observer: ResizeObserver | null = null

/** 위에서 덮는 높이 — 붙는 자리의 위 간격까지다. 좁은 폭의 카드는 안 붙으므로 0이다. */
function coveredAbove(): number {
  const el = wide.value && !guided.value ? topEl.value : null
  if (!el || el.offsetHeight === 0) return 0
  const offset = Number.parseFloat(getComputedStyle(el).top)
  return el.offsetHeight + (Number.isFinite(offset) ? offset : 0)
}

function publish(): void {
  holdNote()
  const style = document.documentElement.style
  style.setProperty(TOP_VAR, `${coveredAbove()}px`)
  style.setProperty(BOTTOM_VAR, `${lowEl.value?.offsetHeight ?? 0}px`)
}

function observe(): void {
  observer?.disconnect()
  observer = null
  publish()
  if (typeof ResizeObserver === 'undefined') return
  observer = new ResizeObserver(publish)
  if (topEl.value) observer.observe(topEl.value)
  if (lowEl.value) observer.observe(lowEl.value)
}

/** 카드가 없는 넓은 폭의 줄은 붙는 상자이자 단추 자리다. */
function actionRowRef(el: unknown): void {
  topEl.value = el instanceof HTMLElement ? el : null
  spots.wActions = topEl.value
}

onMounted(() => {
  query?.addEventListener('change', syncWide)
  place()
  observe()
})
// 갈래가 바뀌거나 슬롯이 생기고 사라진 뒤에 상자를 제자리로 보낸다.
onUpdated(place)
// 폭이 바뀌거나 카드가 생기고 사라지면 붙는 상자가 다른 요소가 된다.
watch([wide, hasCard, guided, host], () => void nextTick(observe))
// 자리 갈래가 바뀌기 전에 포커스·열린 팝오버를 적는다.
watch([wide, hasCard, guided], () => (carried = remember()), { flush: 'pre' })
onBeforeUnmount(() => {
  query?.removeEventListener('change', syncWide)
  observer?.disconnect()
  observer = null
  document.documentElement.style.removeProperty(TOP_VAR)
  document.documentElement.style.removeProperty(BOTTOM_VAR)
})
</script>

<template>
  <!-- ⓪ 마법사 모드의 바닥 줄 — 본문 폭을 다 쓰고 비치지 않아, 굴려도 내용을 반쯤 가리지 않는다. -->
  <Teleport v-if="guided && host !== null" :to="host">
    <!-- 좁은 폭: `more`는 본문에 선다. 마법사에서는 그 스텝의 카드 아래다 — 번호 줄과 카드를 갈라놓지 않는다. -->
    <div
      v-if="!wide && ($slots.more || endIsTool)"
      :ref="spotRef('gMore')"
      data-kind="more-row"
      class="flex flex-wrap items-center gap-3 slot-spot"
      :class="wizardTitle !== undefined ? 'order-1' : ''"
    />
    <div
      v-if="wizard && guided"
      ref="guideEl"
      data-kind="wizard-bar"
      data-solid
      class="sticky z-20 order-last -mx-4 -mb-4 mt-auto flex flex-col gap-2 border-t border-line bg-surface p-3 shadow-card stick-thumb max-lg:rounded-t-panel sm:-mx-5 sm:-mb-5 lg:px-5"
    >
      <!-- 좁은 폭의 말은 단추 위다 — 아래에 두면 말이 길어지고 짧아질 때마다 누르던 단추가 움직인다. -->
      <div
        v-if="!wide"
        ref="noteEl"
        :class="keepsNote ? 'min-h-6' : 'empty:hidden'"
        :style="noteFloor > 0 ? { minHeight: `${noteFloor}px` } : {}"
      >
        <div
          v-if="$slots.below"
          :ref="spotRef('gNote')"
          data-bar-below
          class="below-trim min-w-0 slot-spot"
        />
        <WizardTask v-else :wizard="wizard" />
      </div>
      <div class="flex items-center gap-3 max-lg:flex-wrap max-lg:thumb-actions">
        <WizardTurn :wizard="wizard" :by="-1" />
        <template v-if="wide">
          <div :ref="spotRef('gTools')" class="flex shrink-0 items-center gap-3 slot-spot" />
          <div class="min-w-0 grow">
            <div
              v-if="$slots.below"
              :ref="spotRef('gBelow')"
              data-bar-below
              class="below-trim slot-spot"
            />
            <WizardTask v-else :wizard="wizard" />
          </div>
          <div :ref="spotRef('gActions')" class="flex shrink-0 items-center gap-3 slot-spot" />
        </template>
        <div v-else :ref="spotRef('gActions')" class="contents" />
        <WizardTurn v-if="!endIsNext" :wizard="wizard" :by="1" :since="ranAt" :label="nextLabel" />
      </div>
    </div>
  </Teleport>

  <!-- ① 할 일 카드 — 넓은 폭에서는 붙는다. 잠김 이유·진행은 단추 왼쪽 같은 줄이다. -->
  <section
    v-if="hasCard && !guided"
    ref="topEl"
    data-kind="task-card"
    data-solid
    :aria-label="t('tasks.title')"
    class="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-panel border-2 bg-surface p-5 shadow-card lg:sticky lg:z-20 lg:bg-surface/80 lg:backdrop-blur-lg lg:stick-task-card"
    :class="done ? 'border-positive' : 'border-brand-line'"
  >
    <span
      class="grid size-12 shrink-0 place-items-center rounded-pill text-xl font-bold text-ink-invert"
      :class="done ? 'bg-positive' : 'bg-brand'"
      aria-hidden="true"
    >
      {{ mark }}
    </span>
    <!-- 최소 높이는 "모두 마침"이 두 줄일 때의 것이다 — 상태·폭과 무관하게 카드 높이가 같다. -->
    <div class="flex min-h-12.5 min-w-0 grow basis-52 flex-col justify-center">
      <p v-if="done" class="text-xl leading-tight font-bold text-positive">
        {{ t('tasks.allDone') }}
      </p>
      <template v-else>
        <p class="leading-tight font-bold text-brand">{{ t('tasks.title') }}</p>
        <p class="text-xl leading-tight font-bold">{{ t(sentenceKey) }}</p>
      </template>
    </div>
    <template v-if="wide">
      <div
        v-if="$slots.below"
        :ref="spotRef('wBelow')"
        data-bar-below
        class="below-trim min-w-0 shrink-0 basis-80 slot-spot lg:max-w-md"
      />
      <div
        :ref="spotRef('wActions')"
        class="flex shrink-0 flex-wrap items-center justify-end gap-3 slot-spot"
      />
    </template>
  </section>

  <!--
    카드가 없는 화면의 넓은 폭: 단추 줄이 셸 아래에 붙는다.
  -->
  <div
    v-else-if="wide && !guided"
    :ref="actionRowRef"
    data-kind="action-row"
    data-solid
    class="bar-collapse sticky z-20 flex w-fit max-w-full flex-wrap items-center gap-3 self-end rounded-panel border border-line-strong bg-surface/80 p-3 shadow-card backdrop-blur-lg stick-task-card"
    :class="
      beside ? 'xl:col-span-2 xl:col-start-4 xl:row-start-1 xl:justify-self-end xl:self-end' : ''
    "
  >
    <div
      v-if="$slots.below"
      :ref="spotRef('wBelow')"
      data-bar-below
      class="below-trim min-w-0 slot-spot"
    />
  </div>

  <!-- 할 일 전부: ☑/☐로 끝낸 일과 남은 일을 가른다. -->
  <ul
    v-if="tasks.length > 0 && !guided"
    :aria-label="t('tasks.title')"
    class="flex flex-wrap gap-x-5 gap-y-1.5 px-1"
    :class="picksType ? 'max-md:flex-col' : ''"
  >
    <li
      v-for="task in tasks"
      :key="task.key"
      class="flex items-center gap-1.5"
      :class="task.done ? 'text-ink-faint line-through' : 'font-bold'"
    >
      <span aria-hidden="true">{{ task.done ? '☑' : '☐' }}</span>
      {{ t(task.labelKey) }}
    </li>
    <li
      v-for="task in dropped"
      :key="task.key"
      aria-hidden="true"
      class="invisible flex items-center gap-1.5 font-bold md:hidden"
    >
      <span>☐</span>
      {{ t(task.labelKey) }}
    </li>
  </ul>

  <!-- 좁은 폭: `more`는 본문에 선다. -->
  <div
    v-if="!wide && !guided && $slots.more"
    :ref="spotRef('nMore')"
    data-kind="more-row"
    class="flex flex-wrap items-center gap-3 slot-spot"
  />

  <!-- ② 좁은 폭의 엄지 바: 단추 한 줄 + 상태·진행 한 줄. 단추가 없으면 서지 않는다. -->
  <div
    v-if="!wide && !guided"
    ref="bottomEl"
    data-kind="thumb-bar"
    data-solid
    class="thumb-bar sticky z-20 order-last -mx-4 -mb-4 mt-auto flex flex-col gap-2 rounded-t-panel border-t border-line bg-surface p-3 shadow-card stick-thumb sm:-mx-5 sm:-mb-5"
  >
    <div
      :ref="spotRef('nActions')"
      data-thumb-actions
      class="thumb-actions flex flex-wrap items-center gap-3"
    />
    <div
      v-if="$slots.below"
      :ref="spotRef('nBelow')"
      data-bar-below
      class="below-trim min-w-0 slot-spot"
    />
  </div>

  <!-- 슬롯은 여기서 한 번만 마운트하고 `place()`가 폭에 따라 위 자리로 옮긴다. 순서: 더, 기본, 끝. -->
  <div ref="stash" hidden data-slot-stash>
    <div v-if="$slots.below" :ref="holderRef('below')" data-slot-holder class="contents">
      <slot name="below" />
    </div>
    <div v-if="$slots.more" :ref="holderRef('more')" data-slot-holder class="contents">
      <slot name="more" />
    </div>
    <div v-if="$slots.default" :ref="holderRef('main')" data-slot-holder class="contents">
      <slot />
    </div>
    <div v-if="$slots.end" :ref="holderRef('end')" data-slot-holder class="contents">
      <slot name="end" />
    </div>
  </div>
</template>
