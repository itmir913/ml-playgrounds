<script setup lang="ts">
/**
 * 모델을 만드는 순서 (`open-decisions.md` 125) — 마법사 모드인 동안 화면 머리의 오른쪽에 선다.
 *
 * **이동은 레일이 쥔다**(architecture.md §8.6). 여기는 누르는 것이 아니라 지금 어디이고 무엇이 남았는지를 말하는
 * 자리다. 좁은 폭에서는 세우지 않는다 — 머리가 두 줄이 되고, 하단 바가 같은 순서로 서 있다.
 */
import { useI18n } from 'vue-i18n'

import { STEP_ICONS } from '@/icons'
import { STEP_IDS, type StepId } from '@/router/steps'

const props = defineProps<{ stage: StepId }>()

const { t } = useI18n()
const passed = (step: StepId): boolean => STEP_IDS.indexOf(step) < STEP_IDS.indexOf(props.stage)
</script>

<template>
  <ol
    data-kind="wizard-stages"
    :aria-label="t('shell.steps')"
    class="flex items-center gap-2 max-xl:hidden"
  >
    <template v-for="(step, index) in STEP_IDS" :key="step">
      <li
        v-if="index > 0"
        aria-hidden="true"
        class="h-0.5 w-4 rounded-pill"
        :class="passed(step) || step === stage ? 'bg-brand' : 'bg-line-strong'"
      />
      <li
        :aria-current="step === stage ? 'step' : undefined"
        class="flex items-center gap-1.5 font-bold"
        :class="
          step === stage
            ? 'rounded-pill bg-brand px-3 py-1 text-ink-invert'
            : passed(step)
              ? 'text-brand'
              : 'text-ink-soft'
        "
      >
        <component :is="STEP_ICONS[step]" :size="18" aria-hidden="true" />
        {{ t(`steps.${step}.label`) }}
      </li>
    </template>
  </ol>
</template>
