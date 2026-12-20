<script setup lang="ts">
/**
 * 기계학습 유형 — 분류 · 회귀 · 군집화. **전처리의 맨 위다** (`open-decisions.md` 126). 타깃이 있는지부터 유형이 정하므로
 * 타깃과 특성보다 먼저 고른다. 데이터 종류를 가리지 않으므로 판이 아니라 화면이 세운다.
 *
 * **아무것도 꺼지지 않는다** (architecture.md §10.5). 알고리즘이 없는 유형은 등록부가 목록에서 빼고(`supportedTaskTypes`), 지금
 * 데이터로 못 하는 유형도 고를 수 있다 — 고르는 것은 묻는 일이지 저지르는 일이 아니다. `task-type-trap.spec.ts`가 문다.
 *
 * **다른 것은 아무것도 안 건드린다** (`open-decisions.md` 55). 뜻을 잃은 모델과 타깃은 파일에 남고, 유형을 되돌리면 돌아온다.
 */

import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import AppChoices, { type Choice } from '@/components/AppChoices.vue'
import AppPanel from '@/components/AppPanel.vue'
import { supportedTaskTypes } from '@/ml/algorithms'
import { withTaskType } from '@/project/settings'
import { wizardTitle } from '@/step-wizard'
import { useProjectStore } from '@/stores/project'

const { t } = useI18n()
const project = useProjectStore()

/** 고를 수 있는 유형. **데이터 종류가 좁힌다** — 이미지에 회귀는 성립하지 않는다. */
const taskTypes = computed(() => supportedTaskTypes(project.file?.document.manifest.dataType))

const choices = computed<Choice[]>(() =>
  taskTypes.value.map((taskType) => ({
    id: taskType,
    label: t(`taskTypes.${taskType}`),
    ...(wizardTitle.value === undefined ? {} : { note: t(`wizard.taskType.${taskType}`) }),
  })),
)

function pick(id: string): void {
  const file = project.file
  // 문자열로 온 것을 유형으로 되돌린다. 목록에 있는 것만 통과한다.
  const taskType = taskTypes.value.find((one) => one === id)
  if (!file || !taskType || file.document.manifest.taskType === taskType) return
  project.update((live) => ({
    ...live,
    document: withTaskType(live.document, taskType, new Date().toISOString()),
  }))
}
</script>

<template>
  <AppPanel>
    <!-- 이 화면의 카드 제목은 h2다. 마법사에서는 화면 제목이 같은 말을 한다. -->
    <h2 v-if="wizardTitle === undefined" class="text-xl leading-tight font-bold">
      {{ t('train.taskTitle') }}
    </h2>
    <AppChoices
      :class="wizardTitle === undefined ? '' : 'wrap-anywhere'"
      :label="t('train.taskTitle')"
      hide-label
      :items="choices"
      :selected="project.taskType"
      @pick="pick"
    />
  </AppPanel>
</template>
