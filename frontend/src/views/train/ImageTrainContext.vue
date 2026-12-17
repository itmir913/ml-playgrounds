<script setup lang="ts">
/**
 * 학습 화면 머리의 문맥 — **이미지의 것.** `TabularTrainContext`의 형제다.
 *
 * 표가 "타깃 열과 특성 몇 개"를 보이는 자리에 **학습에 들어갈 사진 수와 범주 수**를
 * 보인다. 낱말을 바꾼 것이 아니라 **세는 것이 다르다** — 이미지에는 타깃 열이 없고
 * 특성은 백본이 만든다.
 *
 * **분류에서는 라벨 붙은 사진만 센다.** 학습에 안 들어가는 사진을 세면 화면이 말하는
 * 수와 실제로 학습한 수가 갈리고, 그 차이는 결과가 나온 뒤에야 드러난다.
 */

import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import StepFact from '@/components/StepFact.vue'
import { selectionsToTrain } from '@/ml/selection'
import { trainableRowsOf, trainingClassesOf } from '@/ml/training-source'
import { useProjectStore } from '@/stores/project'

const { t } = useI18n()
const project = useProjectStore()

/** **학습이 세는 것과 같은 함수다** — 갈리면 화면과 학습이 다른 말을 한다. */
const photos = computed(() =>
  project.file === null ? 0 : trainableRowsOf(project.file, project.taskType),
)
/**
 * 범주도 같다 — 학습이 세는 클래스 수(`trainingClassesOf`)다. 빈 범주까지 든 화면 목록(`imageCategories`)을 세던 때는
 * 빈 범주를 만들면 머리와 학습이 갈렸다(0.35.2 경계 감사 C C-2). **클래스를 안 세는 과제(군집)에서는 줄이 없다** — 군집은
 * 범주를 안 쓰는데 *"범주 0개"*를 보이면 학생에게 틀린 신호다(코드 소유자, 0.35.3 최종 감사 기록). 무는 검사:
 * `image-train-context.spec.ts`.
 */
const categories = computed(() =>
  project.file === null ? undefined : trainingClassesOf(project.file, project.taskType),
)

/** 학습할 모델 수 — 표와 체크리스트가 쓰는 같은 함수다(`selectionsToTrain`, `TabularTrainContext`). */
const modelsToTrain = computed(() =>
  project.file === null
    ? 0
    : selectionsToTrain(project.file.document.settings.selectedAlgorithms, project.taskType).length,
)
</script>

<template>
  <StepFact :label="t('meta.image.photos')">{{ t('meta.image.countUnit', photos) }}</StepFact>
  <StepFact v-if="categories !== undefined" :label="t('meta.image.categories')">{{
    t('meta.countUnit', categories)
  }}</StepFact>
  <StepFact :label="t('meta.algorithmsToTrain')">{{ t('meta.countUnit', modelsToTrain) }}</StepFact>
</template>
