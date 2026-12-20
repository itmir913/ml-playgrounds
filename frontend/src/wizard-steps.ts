/**
 * 마법사 모드의 **스텝 등록부** (`open-decisions.md` 125).
 *
 * **단계마다 빠짐없이 적는다.** 단계(`STEP_IDS`)를 더하면 여기서, 데이터 종류를 더하면 `data/kinds.ts`의 `wizardSteps`에서
 * 컴파일이 깨진다 — 화면을 만들고 마법사를 잊는 길이 없다. 등록한 스텝이 실제 화면에 서는지는 `wizard-routes.spec.ts`가
 * 라우터의 모든 단계를 종류마다 띄워 본다.
 *
 * 화면은 **지금 설 수 없는 스텝을 빼기만 한다**(`useStepWizard`의 둘째 인자). 다 빠지면 단계의 이름으로 스텝 하나가
 * 남는다 — 어떤 상태에서도 이전·다음이 사라지지 않는다.
 */

import type { DataType, TaskType } from '@/project/schema'
import { factAppliesTo, factLabelKey, type FactKey, type StepId } from '@/router/steps'

export interface WizardStepSpec {
  /** 제목 키. **그 스텝의 이름이자 주소다.** */
  readonly key: string
  /**
   * 무엇을 하면 되는지 한 문장의 키. **본문의 첫 줄이 이미 할 일을 말하면 `null`이다** — 같은 말이 두 번 선다. 비워 둘 수 없는
   * 이유: 스텝을 더하는 사람이 여기서 정해야 한다.
   */
  readonly hint: string | null
  /** 이 사실을 정하는 스텝이다. **유형이 안 쓰는 사실이면 스텝도 없다**(군집화의 타깃). */
  readonly fact?: FactKey
}

/** 종류마다 화면이 다른 단계. 그 스텝은 `data/kinds.ts`가 갖는다. */
export type KindWizardStage = 'data' | 'preprocess' | 'predict'
export type KindWizardSteps = Readonly<Record<KindWizardStage, readonly WizardStepSpec[]>>

/** 할 일 하나가 곧 스텝이다. 이름은 할 일의 문구 그대로다. */
export function factStep(fact: FactKey, hint: string | null, dataType?: DataType): WizardStepSpec {
  return { key: factLabelKey(fact, dataType), hint, fact }
}

/** 종류가 달라도 화면이 같은 단계. */
export const COMMON_WIZARD_STEPS: Readonly<
  Record<Exclude<StepId, KindWizardStage>, readonly WizardStepSpec[]>
> = {
  train: [factStep('algorithmsChosen', 'wizard.hint.models'), factStep('trainingDone', null)],
  results: [
    { key: 'results.experimentTitle', hint: null },
    { key: 'results.scoreTitle', hint: null },
    { key: 'results.model', hint: null },
  ],
  portfolio: [{ key: 'steps.portfolio.label', hint: null }],
}

/**
 * 종류마다 화면이 다른 단계에도 **공통으로 먼저 서는 스텝.** 유형은 종류를 가리지 않고 전처리의 맨 앞이다
 * (`open-decisions.md` 126) — 종류마다 적으면 새 종류가 빠뜨릴 수 있다.
 */
const STAGE_HEAD: Readonly<Record<KindWizardStage, readonly WizardStepSpec[]>> = {
  data: [],
  preprocess: [factStep('taskTypeChosen', null)],
  predict: [],
}

function isKindStage(stage: StepId): stage is KindWizardStage {
  return !(stage in COMMON_WIZARD_STEPS)
}

export function wizardStepsFor(
  stage: StepId,
  kind: { readonly dataType: DataType; readonly wizardSteps: KindWizardSteps } | undefined,
  taskType?: TaskType,
): readonly WizardStepSpec[] {
  const declared = isKindStage(stage)
    ? [...STAGE_HEAD[stage], ...(kind?.wizardSteps[stage] ?? [])]
    : COMMON_WIZARD_STEPS[stage]
  return declared.filter(
    (one) => one.fact === undefined || factAppliesTo(one.fact, taskType, kind?.dataType),
  )
}
