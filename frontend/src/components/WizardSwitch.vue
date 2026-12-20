<script setup lang="ts">
/**
 * 마법사 모드를 켜고 끄는 스위치 (`open-decisions.md` 125).
 *
 * **프로젝트가 열려 있으면 어느 화면에나 같은 이름으로 선다** — 켜는 것이 화면 하나가 아니라 순서 전체다.
 *
 * **자리가 둘이고 폭마다 하나만 보인다** — `xl`부터 툴바, 그 아래는 상태 표시줄(`bar`)이다. 경계가 `lg`가 아닌
 * 이유: 1024px에서 영어·일본어 이름이 툴바를 넘쳐 [파일로 저장]이 잘렸다. 사람 확인(브라우저).
 */
import { useI18n } from 'vue-i18n'

import AppButton from '@/components/AppButton.vue'
import { ACTION_ICONS } from '@/icons'
import { setWizard, wizardOn } from '@/step-wizard'

defineProps<{
  /** 상태 표시줄에 서는 쪽. 그 줄은 좁아 `md`부터 이름이 서고 그 아래는 그림만 선다. */
  bar?: boolean
}>()

const { t } = useI18n()

function flip(): void {
  setWizard(!wizardOn())
}
</script>

<template>
  <button
    v-if="bar"
    type="button"
    :aria-pressed="wizardOn()"
    :aria-label="t('common.wizard')"
    :title="t('common.wizard')"
    class="flex shrink-0 items-center gap-1.5 rounded-control p-1 transition-colors hover:bg-surface-sunken hover:text-ink xl:hidden"
    :class="wizardOn() ? 'bg-brand-soft text-brand' : ''"
    @click="flip"
  >
    <component :is="ACTION_ICONS.wizard" :size="18" aria-hidden="true" />
    <span class="max-md:hidden" aria-hidden="true">{{ t('common.wizard') }}</span>
  </button>
  <span v-else class="max-xl:hidden">
    <AppButton variant="secondary" :aria-pressed="wizardOn()" @click="flip">
      <!-- 켜짐과 꺼짐은 색만이 아니라 손잡이의 자리로도 갈린다. -->
      <span
        class="flex h-5 w-9 shrink-0 items-center rounded-pill border p-0.5"
        :class="
          wizardOn()
            ? 'justify-end border-brand bg-brand text-ink-invert'
            : 'border-current text-ink-faint'
        "
        aria-hidden="true"
      >
        <span class="size-3.5 rounded-pill bg-current" />
      </span>
      {{ t('common.wizard') }}
    </AppButton>
  </span>
</template>
