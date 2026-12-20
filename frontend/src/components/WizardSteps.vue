<script setup lang="ts">
/**
 * 마법사의 번호 줄 (`open-decisions.md` 125).
 *
 * **이름은 그 스텝이 보이는 카드의 제목 그대로다.** `lg`부터 번호와 이름이 전부 선으로 이어져 서고, 그 아래에서는 나뉜
 * 막대와 지금 스텝의 이름 한 줄이다 — 다섯 이름이 안 들어가는 폭에 번호만 세우면 무엇이 남았는지 안 보인다. 막대는
 * 가늘어도 누르는 높이는 44px다. 화면 머리(`StepHeader`)가 세우고, 넓으면 제목의 오른쪽이다. 단추의 접근 이름은 폭과 무관하게 늘 있다. 스텝이 하나면 안 선다.
 *
 * **✓를 달지 않는다.** 이 앱에서 그 표시는 끝낸 할 일이고(`StepActionBar`), 본 스텝은 끝낸 스텝이 아니다.
 */
import { nextTick, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { useFormat } from '@/composables/useFormat'
import { WIZARD_BESIDE_MAX_STEPS } from '@/limits'
import { takeFocus, type StepWizard } from '@/step-wizard'

const props = defineProps<{ wizard: StepWizard }>()

const { t } = useI18n()
const format = useFormat()

/**
 * **초점이 사라지면 지금 스텝으로 데려온다.** 누른 것이 스텝과 함께 감춰지거나(실험·모델 줄) 잠기면(끝의
 * 이전·다음) 초점이 문서로 떨어져, 키보드와 낭독기가 화면 처음부터 다시 걷는다. 번호 줄 안의 초점은
 * 지금 번호를 따라간다. **초점이 없던 사람에게는 만들지 않는다** — 누르지도 않은 번호에 테두리가 선다.
 * 바뀌기 전에 누른 것을 쥐고, 화면이 바뀐 뒤에 그것이 살아 있는지 본다 — 그래서 `sync`다. 그리기 직전에 보면 부모가 이미
 * [다음]을 지운 뒤라 쥘 것이 없다(모델 → 학습하기).
 */
const nav = ref<HTMLElement | null>(null)
watch(
  () => props.wizard.step,
  async () => {
    const at = document.activeElement
    if (!(at instanceof HTMLElement) || at === document.body) return
    await nextTick()
    const usable = !(at instanceof HTMLButtonElement) || at.matches(':enabled')
    const alive = at.isConnected && at.getClientRects().length > 0 && usable
    if (alive && !nav.value?.contains(at)) return
    nav.value?.querySelector<HTMLElement>('[aria-current="step"]')?.focus({ preventScroll: true })
  },
  { flush: 'sync' },
)

/** 단계를 넘어온 초점을 받는다. 늦게 서는 동안 다른 곳을 눌렀으면 뺏지 않는다. */
onMounted(() => {
  if (nav.value === null || !takeFocus() || document.activeElement !== document.body) return
  nav.value.querySelector<HTMLElement>('[aria-current="step"]')?.focus({ preventScroll: true })
})
</script>

<template>
  <nav
    v-if="wizard.steps.length > 1 && wizard.step !== undefined"
    ref="nav"
    data-kind="wizard-steps"
    :aria-label="t(`steps.${wizard.screen}.label`)"
    class="min-w-0"
  >
    <!-- 막대 위아래의 누르는 자리는 이웃한 여백과 겹친다 — 안 겹치면 막대가 제목에서 떨어져 뜬다. 아래는 덜 겹친다 — 포커스 링이 "2 / 5"를 덮는다.
         `relative`라 겹친 자리는 글이 아니라 막대가 받는다. `lg`의 48px는 이름이 두 줄일 때의 높이다 — 군집화로 스텝이 빠져 한 줄이 되어도 아래가 안 움직인다. -->
    <ol class="relative flex gap-1.5 max-lg:-mt-3 max-lg:-mb-1 lg:items-center lg:gap-2">
      <template v-for="(key, index) in wizard.steps" :key="key">
        <li
          v-if="index > 0"
          aria-hidden="true"
          class="h-0.5 w-6 min-w-3 rounded-pill"
          :class="[
            index <= wizard.step ? 'bg-brand' : 'bg-line-strong',
            wizard.steps.length > WIZARD_BESIDE_MAX_STEPS ? 'max-xl:hidden' : 'max-lg:hidden',
          ]"
        />
        <li class="max-lg:min-w-0 max-lg:grow max-lg:basis-0">
          <button
            type="button"
            :aria-current="index === wizard.step ? 'step' : undefined"
            :aria-label="t(key)"
            class="flex min-h-11 w-full items-center gap-2 rounded-control leading-tight font-bold transition-colors lg:min-h-12 lg:px-2 lg:py-1"
            :class="
              index === wizard.step
                ? 'text-brand lg:bg-brand-soft'
                : 'text-ink-soft hover:text-ink lg:hover:bg-surface-sunken'
            "
            @click="wizard.go(key)"
          >
            <span
              class="h-2 w-full rounded-pill lg:hidden"
              :class="index <= wizard.step ? 'bg-brand' : 'bg-line-strong'"
              aria-hidden="true"
            />
            <!-- 지나온 번호는 색만이 아니라 채움과 굵기로도 갈린다. -->
            <span
              class="grid size-7 shrink-0 place-items-center rounded-pill tabular-nums max-lg:hidden"
              :class="
                index === wizard.step
                  ? 'border border-brand bg-brand text-ink-invert'
                  : index < wizard.step
                    ? 'border-2 border-brand bg-brand-soft text-brand'
                    : 'border border-line-strong bg-surface'
              "
              aria-hidden="true"
            >
              {{ format.count(index + 1) }}
            </span>
            <span class="text-left max-lg:hidden">{{ t(key) }}</span>
          </button>
        </li>
      </template>
    </ol>
  </nav>
</template>
