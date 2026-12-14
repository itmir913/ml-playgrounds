<script setup lang="ts">
/**
 * **한눈 요약 줄** — 단계 화면의 숫자 칸(`StepFact`)들을 놓는 `<dl>` (#52, `open-decisions.md` 123).
 *
 * 칸 수를 따른다. 좁으면 두 칸씩 접고, `lg`부터 한 줄에 같은 폭이다. **칸은 데이터에 따라 늘어나지
 * 않는다** — 값이 있는 것만 정해진 개수로 세운다. **칸이 하나도 없으면 줄 자체를 안 그린다**(`empty:hidden`) —
 * 읽을 표가 없을 때 종류별 문맥은 아무것도 안 낸다.
 */
</script>

<template>
  <dl class="flex flex-wrap gap-3 *:grow *:basis-2/5 empty:hidden lg:flex-nowrap lg:*:basis-0">
    <slot />
  </dl>
</template>
