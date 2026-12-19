<script setup lang="ts">
import WizardStages from '@/components/WizardStages.vue'
import type { StepId } from '@/router/steps'
import { wizardOn } from '@/step-wizard'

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
 */
defineProps<{
  title: string
  purpose: string
  /** 이 화면의 단계. 마법사 모드인 동안 오른쪽에 모델을 만드는 순서가 선다 (open-decisions.md 125). */
  stage?: StepId
  /**
   * 안내 바로 아래의 한 문장. **한 문장은 한 키다**(CLAUDE.md §3) — 안내에 이어 붙이지 않고 따로 받는다. 지금은 점검 화면의
   * CSV 경고 하나다(open-decisions.md 110).
   */
  note?: string
}>()
</script>

<template>
  <!-- 순서가 서면 줄을 나누지 않고 안내문이 접힌다 — 머리가 세 줄이 되면 카드가 그만큼 내려간다. -->
  <header
    class="flex min-h-14 flex-wrap items-start justify-between gap-x-6 gap-y-2"
    :class="stage !== undefined && wizardOn() ? 'xl:flex-nowrap' : ''"
  >
    <div class="min-w-0">
      <h2 class="text-2xl leading-tight font-bold tracking-tight">{{ title }}</h2>
      <p class="mt-0.5 text-base leading-normal text-ink-soft">{{ purpose }}</p>
      <p v-if="note" class="mt-0.5 text-base text-ink-soft">{{ note }}</p>
    </div>

    <div class="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-2">
      <WizardStages v-if="stage !== undefined && wizardOn()" :stage="stage" />
      <slot name="actions" />
    </div>
  </header>
</template>
