<script setup lang="ts">
/**
 * 마법사의 바닥 줄에 서는 한 문장 (`open-decisions.md` 125) — 지금 남은 할 일 하나(`wizardTask`), 없으면 다음 단계가 잠긴
 * 이유다. 둘 다 없으면 아무것도 안 선다. **새 문장이 아니다** — 할 일 카드와 레일이 하는 말 그대로다.
 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import { dataKindFor, lockedSentenceFor } from '@/data/kinds'
import { stepBlockers, wizardTask } from '@/router/steps'
import { stageBeside, type StepWizard } from '@/step-wizard'
import { useProjectStore } from '@/stores/project'

const props = defineProps<{ wizard: StepWizard }>()

const { t } = useI18n()
const project = useProjectStore()

const task = computed(() =>
  wizardTask(
    props.wizard.screen,
    props.wizard.at,
    project.facts,
    project.taskType,
    project.dataType,
  ),
)
const locked = computed(() => {
  const stage = stageBeside(props.wizard, 1)
  if (stage === undefined) return ''
  const blockers = stepBlockers(stage, project.facts, project.taskType, project.dataType)
  if (blockers.length === 0) return ''
  return lockedSentenceFor(
    dataKindFor(project.dataType ?? ''),
    stage,
    blockers,
    project.dataType,
    t,
  )
})
</script>

<template>
  <p v-if="task?.earlier" class="font-bold text-caution">
    {{ t('tasks.lockedBy', { task: t(task.labelKey) }) }}
  </p>
  <!-- 지금 스텝의 할 일은 화면 제목이 이미 말한다. -->
  <template v-else-if="task?.labelKey === wizard.at && task" />
  <p v-else-if="task" class="flex flex-wrap gap-x-3 font-bold">
    <span class="text-brand">{{ t('tasks.title') }}</span>
    <span>{{ t(task.labelKey) }}</span>
  </p>
  <p v-else-if="locked" class="text-ink-soft">{{ locked }}</p>
</template>
