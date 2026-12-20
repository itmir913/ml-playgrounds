<script setup lang="ts">
/**
 * 툴바 맨 오른쪽의 전체 화면 단추 (`open-decisions.md` 127). **브라우저의 전체 화면이다** — 주소창과 탭이 사라진 만큼 작은 교실
 * 화면이 넓어진다. 앱의 레일은 그대로라 단계를 옮길 길이 남는다.
 *
 * **못 쓰는 기기에는 안 세운다.** 잠가 두어도 학생이 풀 길이 없다. 휴대폰 폭(`md` 미만)에도 안 선다.
 *
 * **켜졌는지는 브라우저에게 묻는다** — Esc로 끝내면 이 단추를 안 지난다.
 */
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { ACTION_ICONS } from '@/icons'

const { t } = useI18n()

const able = document.fullscreenEnabled === true
const full = ref(false)

function sync(): void {
  full.value = Boolean(document.fullscreenElement)
}

/** 브라우저가 거절하면(권한, 이미 끝난 전체 화면) 화면은 그대로이고 할 말도 없다. 모양은 `sync`가 맞춘다. */
function flip(): void {
  const asked = document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen()
  asked.catch(sync)
}

onMounted(() => {
  sync()
  document.addEventListener('fullscreenchange', sync)
})
onBeforeUnmount(() => document.removeEventListener('fullscreenchange', sync))
</script>

<template>
  <!-- 높이와 면은 옆의 [파일로 저장](`AppButton`의 secondary)과 같다. -->
  <button
    v-if="able"
    type="button"
    :aria-label="full ? t('shell.fullscreenExit') : t('shell.fullscreen')"
    :title="full ? t('shell.fullscreenExit') : t('shell.fullscreen')"
    class="flex size-11.5 shrink-0 items-center justify-center rounded-control border border-line bg-surface text-ink transition-colors hover:bg-surface-sunken max-md:hidden"
    @click="flip"
  >
    <component
      :is="full ? ACTION_ICONS.exitFullscreen : ACTION_ICONS.enterFullscreen"
      :size="20"
      aria-hidden="true"
    />
  </button>
</template>
