<script setup lang="ts">
/**
 * 마법사 모드를 켜고 끄는 스위치 (`open-decisions.md` 125).
 *
 * **프로젝트가 열려 있으면 어느 화면에나 같은 이름으로 선다** — 켜는 것이 화면 하나가 아니라 순서 전체다.
 *
 * **셸의 자리가 둘이고 폭마다 하나만 보인다** — `xl`부터 툴바, 그 아래는 상태 표시줄(`bar`)이다. 경계가 `lg`가 아닌
 * 이유: 1024px에서 영어·일본어 이름이 툴바를 넘쳐 [파일로 저장]이 잘렸다. 사람 확인(브라우저).
 */
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'

import { ACTION_ICONS } from '@/icons'
import { ROUTE_PROJECT_HOME } from '@/router/names'
import { setWizard, wizardOn } from '@/step-wizard'

defineProps<{
  /** 상태 표시줄에 서는 쪽. 옆의 배색·상한 단추처럼 어느 폭에서나 그림만 선다. */
  bar?: boolean
  /** 대시보드의 머리 아래에 서는 쪽. `md` 미만에서 이름과 함께 선다. */
  home?: boolean
}>()

const { t } = useI18n()
const route = useRoute()

function flip(): void {
  setWizard(!wizardOn())
}
</script>

<template>
  <!-- 켜진 동안에는 마우스를 올려도 켜진 색을 지킨다 — 꺼진 것의 색이 덮으면 꺼진 것으로 보인다. -->
  <button
    v-if="bar"
    type="button"
    :aria-pressed="wizardOn()"
    :aria-label="t('wizard.name')"
    :title="t('wizard.name')"
    class="flex shrink-0 items-center rounded-control p-1 transition-colors xl:hidden"
    :class="[
      wizardOn()
        ? 'bg-brand-soft text-brand hover:text-brand-strong'
        : 'hover:bg-surface-sunken hover:text-ink',
      route.name === ROUTE_PROJECT_HOME ? 'max-md:hidden' : '',
    ]"
    @click="flip"
  >
    <component :is="ACTION_ICONS.wizard" :size="18" aria-hidden="true" />
  </button>
  <span v-else :class="home ? 'md:hidden' : 'max-xl:hidden'">
    <!-- 툴바에서는 테두리가 없다 — 테두리는 누르는 단추의 것이다(`open-decisions.md` 127). 자리는 차지한다. -->
    <button
      type="button"
      :aria-pressed="wizardOn()"
      class="inline-flex items-center justify-center gap-2 rounded-control border px-4 py-2.5 text-base font-bold transition-colors hover:bg-surface-sunken"
      :class="
        home ? 'border-line bg-surface text-ink' : 'border-transparent text-ink-soft hover:text-ink'
      "
      @click="flip"
    >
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
      {{ t('wizard.name') }}
    </button>
  </span>
</template>
