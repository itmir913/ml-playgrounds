/**
 * 예측 목업의 가짜 모델 한 줄 (#52). 앱 코드가 아니다 — 표·이미지 두 경로가 같은 답 목록(MockAnswerList)을 쓰도록
 * 모양을 하나로 둔다. 값은 지어낸 것이고 판정은 실제 함수(`showsClusterNames` 등)를 부른다.
 */
import type { PredictableModel } from '@/ml/predict'
import type { TaskType } from '@/project/schema'

export type MockModel = {
  id: string
  exp: number
  algorithm: string
  runtime: string
  answer: string
  probs: { name: string; p: number }[]
  params: { label: string; value: string }[]
  omitted?: 'overBudget' | 'tooLarge' | 'engineUnsupported'
  failed?: string
  unseen?: string[]
  pending?: boolean
  /** 군집 실험의 모델 — 화면이 알고리즘 이름으로 가르지 않도록 실험의 과제 유형을 따로 든다(main은 experiment.settings.taskType). */
  clustering?: boolean
}

/**
 * 실제 판정 함수에 넘길 최소 모양. 목업 모델은 실험 기록이 없으므로 판정이 읽는 칸(과제 유형)만 채운다 —
 * 알고리즘 이름이 아니라 모델의 `clustering` 표시가 군집 실험인지를 정한다(main은 `experiment.settings.taskType`).
 */
export function asPredictable(m: MockModel): PredictableModel {
  const taskType: TaskType = m.clustering === true ? 'clustering' : 'classification'
  return {
    experiment: { settings: { taskType } },
    run: { id: m.id, algorithm: m.algorithm },
  } as unknown as PredictableModel
}
