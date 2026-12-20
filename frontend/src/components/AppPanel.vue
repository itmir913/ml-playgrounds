<script setup lang="ts">
/**
 * **작업판** — 단계 화면 본문의 카드 하나 (#52, `open-decisions.md` 123 "목업의 모양과 실제 부품").
 *
 * 목업의 `panel`·`cardTitle`을 부품으로 옮긴 것이다. 화면마다 클래스 문자열을 복사하면 한쪽만 바뀌어
 * 통일감이 깨진다(점검 간격이 그랬다). 안쪽 여백과 간격은 이 상자가 갖고, 화면은 내용만 놓는다.
 *
 * - `title`: 카드 제목. 줄 높이를 좁혀 글자 윗면이 카드 위 여백과 왼쪽 여백이 같아 보이게 한다.
 * - 기본 자리: 본문. 자식 사이 간격은 `gap-4` 하나다 — 자식에 `mt-*`를 붙이지 않는다.
 *
 * `ink-trim`(`styles/utilities.css`)이 글 문단의 보이지 않는 반행간을 상쇄해, 보이는 간격이 gap과 같다.
 * 크기·늘어남(`min-w-0 3xl:flex-1` 등)은 부르는 쪽이 `class`로 준다.
 *
 * **마법사 모드의 스텝에서는 틀을 벗는다** (`open-decisions.md` 125). 화면에 하나뿐인 것에 테두리를 두르면 원래 화면에서 한 장을 떼어
 * 온 것으로 보인다. 대신 고르는 것이 칸으로 선다(`pick-cards`). 제목도 화면 머리가 이미 크게 세웠으므로(`wizardTitle`) 여기서는 안 세운다.
 */
import { wizardTitle } from '@/step-wizard'

defineProps<{
  title?: string
  /** 마법사의 한 스텝에 판이 둘 설 때의 둘째. 틀이 없으니 얇은 선이 위 판과 가른다. */
  second?: boolean
  /**
   * 카드 **틀만** 쓴다 — 쌓는 간격(`gap-4`)과 글 상쇄(`ink-trim`)를 안 준다. 자식이 제 위 여백(`mt-*`)으로 간격을 갖는 오래된
   * 판(전처리)이 같은 틀(바탕·선·그림자·안쪽 여백)을 복사하지 않고 이 부품에서 받기 위한 것이다. 새 판은 쓰지 않는다.
   */
  flow?: boolean
}>()
</script>

<template>
  <section
    data-kind="panel"
    :class="[
      wizardTitle === undefined
        ? 'rounded-card border border-line bg-surface p-4 shadow-card sm:p-5'
        : second
          ? 'pick-cards border-t border-line pt-5'
          : 'pick-cards',
      // 제목이 빠진 자리에 그 아래 글의 위 여백만 남는다.
      flow ? (wizardTitle === undefined ? '' : '*:first:mt-0') : 'flex flex-col gap-4 ink-trim',
    ]"
  >
    <h3
      v-if="title !== undefined && wizardTitle === undefined"
      class="text-xl leading-tight font-bold"
    >
      {{ title }}
    </h3>
    <slot />
  </section>
</template>
