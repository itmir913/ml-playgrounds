<script setup lang="ts">
/**
 * 고른 것의 설명 한 문단. **자리는 가장 긴 설명의 높이다** — 고를 때마다 문단의 줄 수가 달라지면 그 아래가 통째로
 * 들썩인다(`open-decisions.md` 125). 나머지 설명은 같은 칸에 안 보이게 겹쳐 둔다.
 */
const props = defineProps<{
  texts: Readonly<Record<string, string>>
  selected: string
}>()
</script>

<template>
  <div class="grid">
    <p
      v-for="(text, id) in props.texts"
      :key="id"
      class="col-start-1 row-start-1"
      :class="id === props.selected ? '' : 'invisible'"
      :aria-hidden="id !== props.selected"
    >
      {{ text }}
    </p>
  </div>
</template>
