<script setup lang="ts">
/**
 * 알림 더미. 앱 껍데기에 한 번만 놓는다.
 *
 * `aria-live="polite"`로 두어 스크린리더가 읽던 것을 끊지 않게 한다. 학습이 끝났다는
 * 알림 때문에 읽던 문장이 잘리면 안 된다.
 */

import { onBeforeUnmount, onMounted, onUpdated, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { ACTION_ICONS } from '@/icons'
import { TOAST_MAX_SCREEN_SHARE } from '@/limits'
import { shownWizard } from '@/step-wizard'
import { type Toast, type ToastTone, useToastStore } from '@/stores/toasts'

/** **받는 속성이 없다** — 앱 껍데기에 한 번 놓는 층이다. 넘어오면 실행 중 그물이 운다. */
defineOptions({ inheritAttrs: false })

const { t } = useI18n()
const toasts = useToastStore()

/** 좁은 폭의 마법사에서 알림 글 칸이 자랄 수 있는 높이. CSS가 쓰도록 변수로 건넨다(`toast-text-cap`). */
const capStyle = { '--toast-max-h': `${TOAST_MAX_SCREEN_SHARE * 100}dvh` }

function detailOf(toast: Toast): string {
  return typeof toast.params.detail === 'string' ? toast.params.detail : ''
}

const TONES: Readonly<Record<ToastTone, string>> = {
  info: 'border-brand-line bg-info-soft text-ink',
  success: 'border-positive/30 bg-positive-soft text-ink',
  caution: 'border-caution/30 bg-caution-soft text-ink',
  danger: 'border-danger/30 bg-danger-soft text-ink',
}

/** 아래에 글이 더 있는가. 있으면 아래를 흐려 구를 수 있다고 말한다 — 좁은 폭의 마법사에서만 넘친다. */
function markMore(el: unknown): void {
  if (el instanceof HTMLElement)
    el.toggleAttribute('data-more', el.scrollHeight - el.scrollTop - el.clientHeight > 2)
}
/** 화면에 붙은 뒤에 잰다 — 그 전에는 높이가 0이다. 폭이 바뀌면 글 칸의 크기가 달라져 다시 잰다. */
const stack = ref<HTMLElement | null>(null)
const sizes =
  typeof ResizeObserver === 'undefined'
    ? null
    : new ResizeObserver((entries) => entries.forEach((entry) => markMore(entry.target)))
function markAll(): void {
  sizes?.disconnect()
  stack.value?.querySelectorAll('[data-kind="toast-text"]').forEach((el) => {
    markMore(el)
    sizes?.observe(el)
  })
}
onMounted(markAll)
onBeforeUnmount(() => sizes?.disconnect())
onUpdated(markAll)

/**
 * 왼쪽 막대. **면이라 글자와 다른 값을 쓴다** — 주황이 그렇다(`styles/theme.css`의
 * `--color-caution-vivid`). 글자로 쓸 만큼 진한 주황은 6px 막대에서 갈색으로 읽혀
 * 빨강과 안 갈렸다.
 */
const BARS: Readonly<Record<ToastTone, string>> = {
  info: 'bg-info',
  success: 'bg-positive',
  caution: 'bg-caution-vivid',
  danger: 'bg-danger',
}
</script>

<template>
  <!--
    **하단 바를 덮지 않는다** (architecture.md §8.6). `md` 미만에서는 레일과 상태
    표시줄이 `fixed`로 화면 아래에 붙어 있어서, `bottom-0`이면 알림이 그 둘을 통째로
    가린다 — 단계를 옮길 수도, 저장 상태를 볼 수도 없게 된다(2026-08-14 실기기).
    `md` 이상에서는 `--shell-bottom`이 0이라 예전과 같은 자리다.

    **마법사의 좁은 폭에서는 툴바 위에 겹친다** — 화면이 짧아 구르지 않으면 아래의 알림이 고르는 자리를 덮고 비켜 주지 않는다.
    **툴바를 꼭 맞게 다 덮는다** — 반만 덮으면 아래로 툴바 단추가 삐져나와 잘못 그려진 것처럼 보였다(2026-12-20, 사용자).
    폭을 꽉 채우고 가장 낮은 높이를 툴바와 같게 두어, 툴바가 잠깐 알림으로 바뀐 것으로 읽히게 한다.
    **글이 길면 아래로 자란다** — 툴바 높이에 묶으면 실패의 원문이 한 줄 반만 보였다(2026-12-20, 사용자). 스텝의 제목을
    덮어도 읽어야 할 글이 먼저다. 짧은 알림은 자라지 않으니 평소에는 제목을 덮지 않는다.
    자라는 끝은 화면의 `TOAST_MAX_SCREEN_SHARE`(`limits.ts`)이고, 넘는 글은 그 안에서 구르며 아래가 흐려진다.
    가장 새것 하나만 선다(닫으면 앞의 것이 선다).
    **닫기 단추는 오른쪽 위에 떠 있다** — 단추가 칸을 차지하면 그 아래가 비어 긴 원문이 좁은 폭에 갇혔다(2026-12-20, 사용자).
    첫 줄만 단추 자리를 비우고, 아래 글은 그 밑으로 폭을 다 쓴다.
  -->
  <div
    ref="stack"
    class="pointer-events-none fixed inset-x-0 z-50 flex flex-col gap-3 toast-stack"
    :class="
      shownWizard
        ? 'items-stretch max-lg:toast-stack-top lg:items-end lg:p-6'
        : 'items-center p-4 sm:items-end sm:p-6'
    "
    :style="capStyle"
    aria-live="polite"
  >
    <div
      v-for="toast in toasts.items"
      :key="toast.id"
      class="pointer-events-auto relative flex w-full max-w-md items-start gap-3 overflow-hidden rounded-panel border bg-surface pr-3 shadow-pop"
      :class="[
        TONES[toast.tone],
        shownWizard
          ? 'max-lg:min-h-toolbar max-lg:max-w-none max-lg:rounded-none max-lg:border-x-0 max-lg:border-t-0 max-lg:shadow-none max-lg:not-last:hidden'
          : '',
      ]"
    >
      <span class="w-1.5 self-stretch" :class="BARS[toast.tone]" aria-hidden="true" />

      <div
        data-kind="toast-text"
        class="flex-1 py-4"
        :class="
          shownWizard
            ? 'max-lg:toast-text-cap max-lg:overflow-y-auto max-lg:py-6 data-more:mask-b-from-50%'
            : ''
        "
        @scroll.passive="markMore($event.target)"
      >
        <p
          class="text-base font-medium"
          :class="
            shownWizard ? 'leading-relaxed max-lg:pr-10 max-lg:leading-tight' : 'leading-relaxed'
          "
        >
          {{ t(toast.key, toast.params) }}
        </p>
        <!--
          남의 라이브러리가 던진 원문. 번역되지 않으므로 우리 문장과 섞지 않고
          아래에 기술 정보로 붙인다 (errors.ts의 failureDetail).
        -->
        <p v-if="detailOf(toast)" class="mt-1 text-base break-all text-ink-soft">
          {{ detailOf(toast) }}
        </p>
      </div>

      <button
        type="button"
        :class="shownWizard ? 'max-lg:absolute max-lg:top-5.5 max-lg:right-3 max-lg:mt-0' : ''"
        class="mt-3 rounded-field px-2 py-1 text-base font-bold text-ink-soft transition-colors hover:bg-surface-sunken hover:text-ink"
        :aria-label="t('common.dismiss')"
        @click="toasts.dismiss(toast.id)"
      >
        <component :is="ACTION_ICONS.dismiss" :size="18" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>
