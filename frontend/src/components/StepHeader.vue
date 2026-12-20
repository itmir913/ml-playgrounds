<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import WizardSteps from '@/components/WizardSteps.vue'
import { useFormat } from '@/composables/useFormat'
import { STEP_ICONS } from '@/icons'
import { WIZARD_BESIDE_MAX_STEPS } from '@/limits'
import { focusWaits, shownWizard, wizardHint, wizardTitle } from '@/step-wizard'

/**
 * 작업 공간의 머리 (architecture.md §8.9).
 *
 * 이 단계가 무엇을 하는 곳인지 한 줄. **길잡이 역할은 하지 않는다** — 이동은 레일이 쥔다.
 * 히어로가 아니라서 낮고 조용하다.
 *
 * **지금의 맥락(파일 이름, 행 수 …)은 머리가 아니라 머리 아래의 숫자 칸이다**(`StepFacts`, #52). 머리에
 * 이름-값 슬롯이 있던 때에는 화면마다 그 줄이 다른 모양이었고, 숫자 칸으로 모은 뒤에는 쓰는 화면이 없어
 * 슬롯을 지웠다(`tests/inspect-glass.spec.ts`가 되살아남을 문다).
 *
 * **높이가 화면마다 달라지면 안 된다.** 오른쪽에 무엇이 오느냐에 따라 머리가 커지면 아래 내용이 통째로
 * 밀리고, 제목 자체도 정렬 때문에 위아래로 움직인다. 단계를 옮길 때마다 화면이 몇 px씩 뛰는 원인이
 * 여기였다. 그래서 둘을 건다 — **바닥이 아니라 위에 맞추고**(제목의 y가 고정된다), **최소 높이를
 * 준다**(오른쪽이 비어도 같은 높이다). 글자가 길어 두 줄이 되면 늘어나지만 그건 언어가 바뀔 때이지 단계를
 * 옮길 때가 아니다.
 *
 * **동작 슬롯을 쓰는 것은 대시보드의 [바로가기] 하나뿐이다** (§8.9). 단계 화면의 머리에는
 * 버튼이 없다 — 동작은 본문에 서고, 자리는 무엇에 걸리는 동작인가가 정한다.
 *
 * **마법사 모드의 스텝에서는 스텝의 이름이 화면 제목이다** (`open-decisions.md` 125). 단계의 이름은 그 위 작은 줄로 물러나고
 * 안내문은 빠진다. 무엇을 하면 되는지 본문이 말하지 않는 스텝에는 제목 아래에 한 문장이 선다(`wizardHint`). 오른쪽(좁으면 맨 위)에 번호 줄이 선다.
 */
defineProps<{
  title: string
  purpose: string
  /**
   * 안내 바로 아래의 한 문장. **한 문장은 한 키다**(CLAUDE.md §3) — 안내에 이어 붙이지 않고 따로 받는다. 지금은 점검 화면의
   * CSV 경고 하나다(open-decisions.md 110).
   */
  note?: string
}>()

const { t } = useI18n()
const format = useFormat()
/** 번호 줄의 이름이 많아 `lg`에서는 제목 옆에 안 들어가는가. */
const crowded = computed(() => (shownWizard.value?.steps.length ?? 0) > WIZARD_BESIDE_MAX_STEPS)

/** 단계를 넘어온 초점은 번호 줄(`WizardSteps`)이 받는다. 그것이 없거나 늦게 서는 화면에서는 Tab이 제목 다음부터 걷게 자리만 옮긴다. */
const head = ref<HTMLElement | null>(null)
onMounted(() => {
  const name = head.value?.querySelector('h2')
  if (focusWaits() && name) document.getSelection()?.collapse(name, 0)
})
</script>

<template>
  <header v-if="shownWizard && wizardTitle" ref="head" class="flex flex-col gap-2">
    <div
      class="flex min-h-14 flex-col gap-2 lg:gap-3"
      :class="
        crowded
          ? '2xl:flex-row 2xl:items-center 2xl:justify-between 2xl:gap-8'
          : 'lg:flex-row lg:items-center lg:justify-between lg:gap-4 xl:gap-8'
      "
    >
      <WizardSteps
        :wizard="shownWizard"
        :class="crowded ? 'max-2xl:lg:-ml-2 2xl:order-1 2xl:-mr-2' : 'lg:order-1 lg:-mr-2'"
      />
      <div aria-live="polite" :class="crowded ? '2xl:shrink-0' : 'lg:shrink-0'">
        <p class="flex items-center gap-1.5 leading-tight font-bold text-brand">
          <component :is="STEP_ICONS[shownWizard.screen]" :size="18" aria-hidden="true" />
          {{ title }}
          <span class="ml-auto tabular-nums lg:hidden">
            {{ format.count((shownWizard.step ?? 0) + 1) }} /
            {{ format.count(shownWizard.steps.length) }}
          </span>
        </p>
        <h2 class="mt-1 text-2xl leading-tight font-bold tracking-tight">
          {{ t(wizardTitle) }}
        </h2>
      </div>
    </div>
    <p v-if="wizardHint" data-kind="wizard-hint" class="text-lg leading-snug">
      {{ t(wizardHint) }}
    </p>
  </header>
  <header
    v-else
    ref="head"
    class="flex min-h-14 flex-wrap items-start justify-between gap-x-6 gap-y-2"
  >
    <div class="min-w-0">
      <h2 class="text-2xl leading-tight font-bold tracking-tight">{{ title }}</h2>
      <p class="mt-0.5 text-base leading-normal text-ink-soft">{{ purpose }}</p>
      <p v-if="note" class="mt-0.5 text-base text-ink-soft">{{ note }}</p>
    </div>

    <div class="flex flex-wrap items-center gap-x-6 gap-y-2">
      <slot name="actions" />
    </div>
  </header>
</template>
