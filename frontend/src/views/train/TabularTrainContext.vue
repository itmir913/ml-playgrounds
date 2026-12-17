<script setup lang="ts">
/**
 * 학습 화면 머리의 문맥 — **표의 것.**
 *
 * **여기 있어야 하는 이유는 "타깃"과 "특성 n개"가 표에만 있는 말이기 때문이다**
 * (architecture.md §9.3.2). 학습 화면은 데이터 종류를 가리지 않고 뜨는데 머리에는
 * 열 이야기가 박혀 있었고, 그건 타입이 못 잡는 자리였다 — 이미지에는 타깃 열이 없고
 * 특성을 학생이 고르지도 않는다.
 */

import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import StepFact from '@/components/StepFact.vue'
import { columnPlan, selectionsToTrain, usesTarget } from '@/ml/selection'
import { plannedColumnsOf } from '@/ml/plan-cache'
import { readDataset } from '@/project/dataset'
import { tabularDataOf } from '@/project/schema'
import { useProjectStore } from '@/stores/project'

const { t } = useI18n()
const project = useProjectStore()

const data = computed(() => tabularDataOf(project.file?.document))
const dataset = computed(() => readDataset(project.file))

/**
 * 지금 설정으로 학습에 들어갈 특성 수. 0이면 전처리로 돌아가야 한다.
 *
 * **열 종류는 계획이 본 것이다** (`plannedColumnsOf`) — 전처리 판과 같은 덮기다.
 * `train-prep-kind.spec.ts`가 두 화면의 수를 나란히 문다.
 */
const usableFeatures = computed(() => {
  const table = dataset.value
  const current = data.value
  if (!table || !current) return 0
  return columnPlan({
    columns: plannedColumnsOf(project.file),
    rowCount: table.rows.length,
    taskType: project.taskType,
    target: current.target,
    features: current.features,
    preprocessing: current.preprocessing,
  }).usableFeatures
})

/** 안 골랐으면 `없음` — 기본값을 보여주면 고른 것처럼 읽힌다(`ProjectSummary`와 같다). */
const taskTypeName = computed(() =>
  project.taskType === undefined ? t('meta.none') : t(`taskTypes.${project.taskType}`),
)

/**
 * 학습할 모델 수 — **체크리스트와 같은 함수다**(`selectionsToTrain`). 추가한 모델 수가 아니다:
 * 유형에 안 맞는 줄은 학습이 건너뛰는데 칸이 그것까지 세면, 군집으로 바꿨을 때 할 일 카드는
 * "학습할 수 없습니다"라 하고 칸은 7개라 한다. 추가한 수는 모델 목록 제목 옆과 프로젝트 요약이 말한다.
 */
const modelsToTrain = computed(() =>
  project.file === null
    ? 0
    : selectionsToTrain(project.file.document.settings.selectedAlgorithms, project.taskType).length,
)
</script>

<template>
  <!-- 유형이 맨 앞이다 — 타깃이 있는지부터 유형이 정한다(소유자 결정). -->
  <StepFact :label="t('meta.taskType')" :title="taskTypeName">{{ taskTypeName }}</StepFact>
  <!-- 값이 길면 잘리고, 잘린 값은 `title`이 온전히 말한다(`StepFact`). -->
  <!-- 군집에는 타깃이 없다 — 칸이 서 있으면 군집도 정답을 맞히는 것처럼 읽힌다(`usesTarget`, 전처리와 같은 판정). -->
  <StepFact
    v-if="usesTarget(project.taskType)"
    :label="t('meta.tabular.target')"
    :title="data?.target ?? t('meta.none')"
  >
    {{ data?.target ?? t('meta.none') }}
  </StepFact>
  <!-- **프로젝트 요약과 다른 수다.** 저기는 고른 수, 여기는 학습에 들어가는 수라
       같은 이름표를 쓰면 학생은 하나가 어디로 갔는지 알 수 없다 (V11 R5 B-5). -->
  <StepFact :label="t('meta.tabular.usableFeatures')">{{
    t('meta.countUnit', usableFeatures)
  }}</StepFact>
  <StepFact :label="t('meta.algorithmsToTrain')">{{ t('meta.countUnit', modelsToTrain) }}</StepFact>
</template>
