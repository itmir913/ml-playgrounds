<script setup lang="ts">
/**
 * **숫자 칸 하나** — 이름(`dt`)과 값(`dd`) (#52, `open-decisions.md` 123).
 *
 * 가라앉은 면 + 다른 카드와 같은 1px 선, 그림자는 없다. 네 변 여백이 같다(`fact-trim`). 값은 한눈에 읽는
 * 큰 글자이고 길면 잘린다 — 잘린 값은 `title`이 온전히 말한다.
 */
defineProps<{
  /** 칸의 이름. */
  label: string
  /** 잘렸을 때 온전한 값. 없으면 안 준다. */
  title?: string | undefined
}>()
</script>

<template>
  <div
    data-kind="fact"
    class="min-w-0 rounded-panel border border-line bg-surface-sunken p-4 fact-trim"
  >
    <dt class="text-ink-soft">{{ label }}</dt>
    <dd class="truncate text-2xl leading-tight font-bold tabular-nums" :title="title">
      <slot />
    </dd>
  </div>
</template>
