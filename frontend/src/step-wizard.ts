/**
 * 마법사 모드 — 모델을 만드는 순서를 [다음]만 눌러 따라가는 방식 (`open-decisions.md` 125).
 *
 * **프로젝트가 아니라 보는 방식이다.** 켜고 끈 것은 하나이고 이 기기에만 남으며(`prefs.ts`), 지금 스텝은 이번 세션의
 * 것이다. 모듈 하나가 들고 있는 이유는 스위치가 셸(툴바·상태 표시줄)에, 카드가 화면에 서서 부모가 다르기
 * 때문이다(`theme.ts`와 같은 모양).
 *
 * **스텝의 목록은 등록부가 준다** (`wizard-steps.ts`). 화면은 지금 설 수 없는 것을 빼기만 하고, 다 빠지면(데이터를 올리기 전)
 * 스텝 하나가 남는다 — 카드는 전부 서고 바닥 줄의 이전·다음만 선다. 거기서 끊기면 따라가던 순서가 사라진다.
 */

import { computed, onBeforeUnmount, reactive, ref, shallowRef } from 'vue'

import { turnPage } from '@/locks'
import { readFlag, writeFlag } from '@/prefs'
import { dataKindFor } from '@/data/kinds'
import { STEP_IDS, stepTasks, type StepId } from '@/router/steps'
import { useProjectStore } from '@/stores/project'
import { wizardStepsFor } from '@/wizard-steps'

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
 * 프로젝트라 보던 스텝으로 돌아온다. **번호가 아니라 이름(키)이다** — 유형과 실험 수에 따라 목록이 달라져 번호는 밀린다.
 */
const places = ref<
  Partial<Record<StepId, { readonly projectId: string | null; readonly step: string | undefined }>>
>({})

/** 되돌아 들어설 때의 자리 — 스텝 수는 그 화면이 떠야 안다. */
const LAST = 'last'

/** 기억한 스텝의 키. 없으면 첫 스텝이다. */
export function wizardStepOf(screen: StepId, projectId: string | null): string | undefined {
  const place = places.value[screen]
  return place?.projectId === projectId ? place.step : undefined
}

export function goToWizardStep(
  screen: StepId,
  projectId: string | null,
  step: string | undefined,
): void {
  places.value = { ...places.value, [screen]: { projectId, step } }
}

/** 이웃한 단계에서 들어선다 — 앞으로 가면 첫 스텝, 되돌아가면 마지막 스텝이다. */
export function enterWizardStage(screen: StepId, projectId: string | null, by: -1 | 1): void {
  goToWizardStep(screen, projectId, by < 0 ? LAST : undefined)
}

/**
 * 단계를 넘는 단추에 초점이 있었는가. 단추는 화면과 함께 사라져 초점이 문서로 떨어진다 — 새 화면의 번호 줄(`WizardSteps`)이 설 때 한 번
 * 꺼내 이어받는다. **초점이 없던 사람에게는 만들지 않는다.**
 */
let focusCrosses = false
export function carryFocus(held: boolean): void {
  focusCrosses = held
}
export function focusWaits(): boolean {
  return focusCrosses
}
export function takeFocus(): boolean {
  const held = focusCrosses
  focusCrosses = false
  return held
}

/** 화면이 들고 쓰는 것. 부품(`WizardSteps`·`WizardTurn`)이 이것을 그대로 받는다. */
export interface StepWizard {
  readonly screen: StepId
  /** 스텝마다의 제목 키. **그 스텝의 이름이자 주소다.** */
  readonly steps: readonly string[]
  /** 지금 스텝의 차례. **없으면 마법사가 아니다** — 화면이 카드를 전부 세운다. */
  readonly step: number | undefined
  /** 지금 스텝의 키. */
  readonly at: string | undefined
  /** 지금 스텝에서 무엇을 하면 되는지. 본문이 이미 말하면 없다. */
  readonly hint: string | undefined
  /** 이 스텝에 서는 것인가. 마법사가 아니거나 스텝이 하나뿐이면 늘 선다. */
  readonly shows: (...steps: readonly string[]) => boolean
  readonly go: (step: string) => void
  readonly turn: (by: -1 | 1) => void
}

/** 지금 떠 있는 화면의 마법사. 화면이 뜰 때 앉고 내려갈 때 비운다. */
const registered = shallowRef<StepWizard | null>(null)

/** 지금 보이는 마법사. 꺼져 있거나 스텝이 없는 화면이면 undefined다. */
export const shownWizard = computed(() =>
  registered.value?.step === undefined ? undefined : registered.value,
)

/**
 * 지금 스텝의 제목 키. **있으면 그것이 화면 제목이다** — 머리(`StepHeader`)가 크게 세우고, 판(`AppPanel`)은 테두리와 제
 * 제목을 내려놓는다. 스텝의 이름이 곧 단계의 이름인 화면(데이터를 올리기 전, 사진)에서는 없다 — 판이 여럿이라 저마다의
 * 틀과 제목이 있어야 갈린다.
 */
export const wizardTitle = computed(() => {
  const wizard = shownWizard.value
  const key = wizard?.at
  return wizard === undefined || key === `steps.${wizard.screen}.label` ? undefined : key
})

/** 지금 스텝의 안내. 머리(`StepHeader`)가 제목 바로 아래에 세운다. */
export const wizardHint = computed(() => shownWizard.value?.hint)

/** 이 스텝에서 그쪽으로 넘기면 나오는 **단계**. 이 화면 안에서 넘기거나 순서의 끝이면 없다. */
export function stageBeside(wizard: StepWizard, by: -1 | 1): StepId | undefined {
  const next = (wizard.step ?? 0) + by
  if (next >= 0 && next < wizard.steps.length) return undefined
  return STEP_IDS[STEP_IDS.indexOf(wizard.screen) + by]
}

/**
 * 화면이 제 마법사를 세운다. **스텝을 적지 않는다** — 등록부(`wizard-steps.ts`)의 것에서 지금 설 수 없는 것을 빼기만 한다.
 */
export function useStepWizard(
  screen: StepId,
  stands: (key: string) => boolean = () => true,
): StepWizard {
  const project = useProjectStore()
  const declared = computed(() =>
    wizardStepsFor(
      screen,
      project.dataType === undefined ? undefined : dataKindFor(project.dataType),
      project.taskType,
    ).filter((one) => stands(one.key)),
  )
  const steps = computed<readonly string[]>(() =>
    declared.value.length === 0 ? [`steps.${screen}.label`] : declared.value.map((one) => one.key),
  )
  const step = computed(() => {
    if (!wizardOn()) return undefined
    const place = wizardStepOf(screen, project.projectId)
    if (place === LAST) return steps.value.length - 1
    // 목록에서 빠진 스텝이면 처음이다(지운 실험의 모델).
    return Math.max(0, place === undefined ? 0 : steps.value.indexOf(place))
  })
  const at = computed(() => (step.value === undefined ? undefined : steps.value[step.value]))
  const hint = computed(() => declared.value.find((one) => one.key === at.value)?.hint ?? undefined)

  /** **마법사가 아닐 때는 아무것도 안 한다** — 꺼진 화면에서 부른 것이 나중에 켤 때 튀어나오지 않는다. */
  function go(next: string): void {
    if (step.value !== undefined) goToWizardStep(screen, project.projectId, next)
  }
  /** 이전·다음. **잠금과 같은 판정으로 멈춘다**(`turnPage`). */
  function turn(by: -1 | 1): void {
    if (step.value === undefined) return
    const next = steps.value[turnPage(step.value, by, steps.value.length)]
    if (next !== undefined) go(next)
  }
  function shows(...wanted: readonly string[]): boolean {
    return at.value === undefined || steps.value.length === 1 || wanted.includes(at.value)
  }

  // **고를 것이 남은 채로 들어오면 그 할 일의 스텝에서 연다.** `trainingDone`은 고르는 것이 아니라 마지막 스텝의
  // [학습하기]다. 들어온 뒤에는 데려오지 않는다 — 잠그는 스텝이 없다.
  // **순서는 스텝의 것이다** — 사진은 할 일의 순서(사진, 범주)와 스텝의 순서(범주, 사진)가 다르다.
  const pending = stepTasks(screen, project.facts, project.taskType, project.dataType)
    .filter((task) => !task.done && task.key !== 'trainingDone')
    .map((task) => task.labelKey)
  if (pending.length > 0) {
    goToWizardStep(
      screen,
      project.projectId,
      steps.value.find((one) => pending.includes(one)),
    )
  }

  const mine: StepWizard = reactive({ screen, steps, step, at, hint, shows, go, turn })
  registered.value = mine
  onBeforeUnmount(() => {
    // 다음 화면이 먼저 앉았을 수 있다. 남의 것을 비우지 않는다.
    if (registered.value === mine) registered.value = null
  })

  return mine
}
