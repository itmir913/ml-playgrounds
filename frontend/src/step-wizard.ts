/**
 * 마법사 모드 — 모델을 만드는 순서를 [다음]만 눌러 따라가는 방식 (`open-decisions.md` 125).
 *
 * **프로젝트가 아니라 보는 방식이다.** 켜고 끈 것은 하나이고 이 기기에만 남으며(`prefs.ts`), 지금 스텝은 이번 세션의
 * 것이다. 모듈 하나가 들고 있는 이유는 스위치가 셸(툴바·상태 표시줄)에, 카드가 화면에 서서 부모가 다르기
 * 때문이다(`theme.ts`와 같은 모양).
 *
 * **스텝의 목록은 화면이 준다** (`useStepWizard`). 나눌 카드가 없는 화면(데이터를 올리기 전, 사진)은 스텝이 하나다 —
 * 카드는 전부 서고 바닥 줄의 이전·다음만 선다. 거기서 끊기면 따라가던 순서가 사라진다.
 */

import { computed, onBeforeUnmount, reactive, ref, shallowRef, type ComputedRef } from 'vue'

import { turnPage } from '@/locks'
import { readFlag, writeFlag } from '@/prefs'
import { STEP_IDS, stepTasks, type StepId } from '@/router/steps'
import { useProjectStore } from '@/stores/project'

/** 스텝이 서는 화면. **포트폴리오는 글을 쓰는 자리라 스텝이 없다** — 순서의 끝으로만 선다. */
export type WizardScreen = Exclude<StepId, 'portfolio'>

export function isWizardScreen(step: StepId): step is WizardScreen {
  return step !== 'portfolio'
}

/** **고른 적이 없으면 꺼져 있다** — 폭마다 다르면 같은 교실의 PC와 휴대폰이 다른 화면으로 시작한다. */
const on = ref(readFlag('wizard', false))

export function wizardOn(): boolean {
  return on.value
}

export function setWizard(next: boolean): void {
  on.value = next
  writeFlag('wizard', next)
}

/**
 * 화면마다의 지금 스텝과 그 프로젝트. **다른 프로젝트를 열면 처음부터다** — 다른 화면에 다녀온 것은 같은
 * 프로젝트라 보던 스텝으로 돌아온다.
 */
const places = ref<
  Partial<Record<WizardScreen, { readonly projectId: string | null; readonly step: number }>>
>({})

export function wizardStepOf(screen: WizardScreen, projectId: string | null): number {
  const place = places.value[screen]
  return place?.projectId === projectId ? place.step : 0
}

export function goToWizardStep(screen: WizardScreen, projectId: string | null, step: number): void {
  places.value = { ...places.value, [screen]: { projectId, step } }
}

/** 이웃한 단계에서 들어선다 — 앞으로 가면 첫 스텝, 되돌아가면 마지막 스텝이다. 스텝 수는 그 화면이 떠야 알아 화면이 맞춘다. */
export function enterWizardStage(screen: WizardScreen, projectId: string | null, by: -1 | 1): void {
  const entry = by < 0 ? Infinity : 0
  goToWizardStep(screen, projectId, entry)
}

/** 지금 떠 있는 화면의 마법사. 화면이 뜰 때 앉고 내려갈 때 비운다. */
interface Registered {
  readonly step: ComputedRef<number | undefined>
}
const registered = shallowRef<Registered | null>(null)

/** 지금 보이는 스텝. 마법사가 아니면 undefined다. */
export const shownWizardStep = computed(() => registered.value?.step.value)

/** 화면이 들고 쓰는 것. 부품(`WizardSteps`·`WizardTurn`)이 이것을 그대로 받는다. */
export interface StepWizard {
  readonly screen: WizardScreen
  /** 스텝마다의 제목 키. **그 스텝이 보이는 카드의 제목이다.** */
  readonly steps: readonly string[]
  /** 지금 스텝. **없으면 마법사가 아니다** — 화면이 카드를 전부 세운다. */
  readonly step: number | undefined
  /** 이 스텝에 서는 것인가. 마법사가 아니거나 스텝이 하나뿐이면 늘 선다. */
  readonly shows: (...steps: readonly number[]) => boolean
  readonly go: (step: number) => void
  readonly turn: (by: -1 | 1) => void
}

/** 이 스텝에서 그쪽으로 넘기면 나오는 **단계**. 이 화면 안에서 넘기거나 순서의 끝이면 없다. */
export function stageBeside(wizard: StepWizard, by: -1 | 1): StepId | undefined {
  const next = (wizard.step ?? 0) + by
  if (next >= 0 && next < wizard.steps.length) return undefined
  return STEP_IDS[STEP_IDS.indexOf(wizard.screen) + by]
}

export function useStepWizard(screen: WizardScreen, titles: () => readonly string[]): StepWizard {
  const project = useProjectStore()
  const steps = computed(titles)
  const step = computed(() =>
    wizardOn() && steps.value.length > 0
      ? Math.min(wizardStepOf(screen, project.projectId), steps.value.length - 1)
      : undefined,
  )

  /** **마법사가 아닐 때는 아무것도 안 한다** — 꺼진 화면에서 부른 것이 나중에 켤 때 튀어나오지 않는다. */
  function go(next: number): void {
    if (step.value !== undefined) goToWizardStep(screen, project.projectId, next)
  }
  /** 이전·다음. **잠금과 같은 판정으로 멈춘다**(`turnPage`). */
  function turn(by: -1 | 1): void {
    if (step.value !== undefined) go(turnPage(step.value, by, steps.value.length))
  }
  function shows(...wanted: readonly number[]): boolean {
    return step.value === undefined || steps.value.length === 1 || wanted.includes(step.value)
  }

  // **고를 것이 남은 채로 들어오면 첫 스텝에서 연다.** 할 일 카드가 가리키는 카드가 거기다. `trainingDone`은
  // 고르는 것이 아니라 어느 스텝에서든 누르는 [학습하기]다. 들어온 뒤에는 데려오지 않는다 — 잠그는 스텝이 없다.
  const open = stepTasks(screen, project.facts, project.taskType, project.dataType)
  if (open.some((task) => !task.done && task.key !== 'trainingDone')) {
    goToWizardStep(screen, project.projectId, 0)
  }

  const mine: Registered = { step }
  registered.value = mine
  onBeforeUnmount(() => {
    // 다음 화면이 먼저 앉았을 수 있다. 남의 것을 비우지 않는다.
    if (registered.value === mine) registered.value = null
  })

  return reactive({ screen, steps, step, shows, go, turn })
}
