<script setup lang="ts">
/**
 * 마법사의 이전·다음 (`open-decisions.md` 125). `StepActionBar`가 바닥 줄의 양쪽에 세운다.
 *
 * **화면의 끝에서 멈추지 않고 다음 단계의 첫 스텝으로 이어진다** — 학생은 [다음]만 따라가면 데이터에서 예측까지 간다.
 * 이전은 앞 단계의 마지막 스텝이다. 넘을 단계가 잠겼으면 레일과 같은 판정으로 잠긴다(`@/locks`의 `step`).
 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import AppButton from '@/components/AppButton.vue'
import { WIZARD_NEXT_SETTLE_MS } from '@/limits'
import { isLocked, lockFor } from '@/locks'
import { STEP_IDS, type StepId } from '@/router/steps'
import { carryFocus, enterWizardStage, stageBeside, type StepWizard } from '@/step-wizard'
import { useProjectStore } from '@/stores/project'

const props = defineProps<{
  wizard: StepWizard
  by: -1 | 1
  /** 결론([학습하기]·[예측하기])이 끝나 이 단추가 그 자리에 선 때(`performance.now()`). 연달아 누른 것이 여기 떨어진다. */
  since?: number | undefined
  /** [다음] 대신 쓸 이름. 알림이 그 이름을 부를 때다([결과 보기]). */
  label?: string | undefined
}>()

const { t } = useI18n()
const router = useRouter()
const project = useProjectStore()

function lockOf(step: StepId) {
  return lockFor('step', {
    step,
    projectOpen: project.projectId !== null,
    facts: project.facts,
    taskType: project.taskType,
    dataType: project.dataType,
  })
}

/** 넘어갈 단계. 이 화면 안에서 넘기면 없다. */
const stage = computed(() => {
  const beside = stageBeside(props.wizard, props.by)
  if (beside === undefined || props.by > 0) return beside
  // 되돌아갈 때 잠긴 단계는 건너뛴다 — 남의 파일을 열면 바로 앞 단계가 잠겨 있어 돌아갈 길이 막힌다.
  const open = STEP_IDS.slice(0, STEP_IDS.indexOf(beside) + 1).filter(
    (one) => !isLocked(lockOf(one)),
  )
  return open.at(-1) ?? beside
})
const inside = computed(() => {
  const next = (props.wizard.step ?? 0) + props.by
  return next >= 0 && next < props.wizard.steps.length
})

const lock = computed(() => {
  if (stage.value !== undefined) return lockOf(stage.value)
  const page = props.wizard.step ?? 0
  return props.by < 0
    ? lockFor('pageFirst', { page })
    : lockFor('pageLast', { page, pages: props.wizard.steps.length })
})

function turn(): void {
  if (props.since !== undefined && performance.now() - props.since < WIZARD_NEXT_SETTLE_MS) return
  const next = stage.value
  if (inside.value || next === undefined) {
    props.wizard.turn(props.by)
    return
  }
  enterWizardStage(next, project.projectId, props.by)
  const held = document.activeElement
  carryFocus(held instanceof HTMLElement && held.hasAttribute('data-turn'))
  void router.push({ name: next, params: { projectId: project.projectId } }).then((refused) => {
    // 머물렀으면(학습 중 나가기를 물렀을 때) 넘길 초점도 없다.
    if (refused) carryFocus(false)
  })
}
</script>

<template>
  <AppButton data-turn :variant="by < 0 ? 'secondary' : 'primary'" :lock="lock" @click="turn">
    {{ label ?? (by < 0 ? t('common.prevPage') : t('common.nextPage')) }}
  </AppButton>
</template>
