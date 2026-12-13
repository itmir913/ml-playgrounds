<script setup lang="ts">
/**
 * 목업 — 모든 화면이 함께 쓰는 틀 (#52). 앱 코드가 아니다.
 *
 * 한 화면은 네 켜다. 위에서 아래로 중요도 순이다.
 *   ① 할 일 카드 — 지금 할 일 문장과 그 답인 결론 단추. 아래에 이 단계의 할 일 **전부**를
 *      ☑/☐로 보인다(실제 `StepChecklist`와 같은 등록부, `stepTasks`). 끝낸 일과 남은 일이 함께 보인다.
 *   ② 한눈 요약 — 숫자 칸 몇 개. 글을 읽기 전에 상태가 보인다.
 *   ③ 작업판   — 학생이 실제로 고르고 누르는 카드들.
 *   ④ 세부     — 표·설명.
 *
 * 폭에 따라:
 *   PC(xl~)    ① 한 줄, ② 4칸, ③ 여러 열
 *   태블릿(md) ① 문장만 카드에(단추는 엄지 바 — 한 줄에 다 못 선다), ② 2칸(4칸이면 이름이 몇 글자씩 짓눌린다), ③ 2~3열
 *   휴대폰     ① 문장은 위에 두고, 결론 단추는 화면 아래 엄지 자리에 붙는다. ② 2칸, ③ 1열
 *
 * **엄지 바 규칙** (감사 8): `actions` 슬롯에는 결론 단추 1개 + 보조 1개까지만 둔다.
 * 단추 크기는 하나(md, AppButton 기본)다. 확인창 없이 되돌릴 수 없는 동작(danger)은 두지 않는다 —
 * 위험한 동작은 보조(secondary)로 두고 누르면 danger 확인창이 뜬다.
 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import type { StepTask } from '@/router/steps'

import { lead, pageTitle } from './looks'

const { t } = useI18n()

const props = withDefaults(defineProps<{
  title: string
  purpose: string
  /** 이 단계의 할 일 전부. 주면 ☑/☐ 목록이 서고, 다 끝났는지·몇 번째인지도 여기서 나온다. */
  tasks?: StepTask[] | undefined
  /** 할 일 목록이 없는 화면(첫 화면·점검 등)에서만 직접 준다. */
  done?: boolean | undefined
  /** 지금 할 일 문장. 없으면 첫 미완료 할 일의 이름을 쓴다. */
  task?: string | undefined
  /** 할 일 번호(원 안의 숫자). 여러 단계의 할 일을 모은 화면이 직접 준다. */
  number?: number | undefined
  /** 이 화면이 #below(잠김 이유·진행 막대)를 어떤 상태에서든 쓴다 — 휴대폰 엄지 바에 그 자리를 늘 잡아 둔다. */
  holdsBelow?: boolean
  /**
   * 휴대폰 엄지 바에만 이유 자리를 늘 잡아 둔다 — 넓은 화면의 할 일 카드는 그대로. 분기마다 엄지 바 높이가 달라
   * 그 위 내용이 가려지는 폭이 바뀌던 화면(결과 전부 켬·점검 빈 상태·학습)이 쓴다(측정기 shift: thumb height).
   */
  thumbBelow?: boolean
  /** 엄지 바의 이유 자리 높이(이 화면의 가장 긴 #below가 잘림 없이 서는 높이). 기본은 세 줄. */
  belowMin?: string
}>(), { belowMin: 'min-h-18',  number: undefined, done: undefined, tasks: undefined, task: undefined, holdsBelow: false, thumbBelow: false })

const isDone = computed(() => props.done ?? (props.tasks ? props.tasks.every((x) => x.done) : false))
const firstOpen = computed(() => props.tasks?.findIndex((x) => !x.done) ?? -1)
const sentence = computed(() => {
  if (props.task) return props.task
  const open = props.tasks?.[firstOpen.value]
  return open ? t(open.labelKey) : ''
})
const number = computed(() =>
  props.number !== undefined ? String(props.number) : firstOpen.value >= 0 ? String(firstOpen.value + 1) : '1',
)
</script>

<template>
  <div class="flex min-h-full flex-col gap-5 p-4 sm:p-5">
    <!-- 머리는 화면마다 설명 길이가 달라도 같은 높이(가장 긴 설명 기준) — 화면을 넘겨도 할 일 카드가 같은 자리에 선다 -->
    <!-- 머리 높이를 미리 잡아 두지 않는다 — 목적이 한 줄인 화면에서 할 일 카드 위만 넓어진다(소유자). 간격은 틀의 gap 하나. -->
    <header class="min-w-0">
      <h2 :class="pageTitle">{{ title }}</h2>
      <p :class="[lead, 'mt-0.5 text-ink-soft']">{{ purpose }}</p>
    </header>

    <!--
      ① 할 일 카드 — 넓은 화면에서는 셸 아래에 붙어 따라온다(실제 StepActionBar의 md:sticky stick-below-shell).
      스크롤해도 결론 단추와 진행 막대(#below)가 늘 보인다(감사: 회귀 1·2). 붙으므로 불투명(data-solid).
    -->
    <!--
      한 줄(소유자): [원][할 일 문장][잠김 이유·진행 막대][단추]. 줄은 감기지 않는다 — 문장 칸이 줄어든다.
      높이가 상태마다 같도록: 문구 블록은 두 줄 높이를, 이유 자리(holdsBelow)는 폭·높이를 늘 잡아 둔다. 줄 전체는 세로 가운데.
    -->
    <section
      data-kind="task"
      class="z-20 flex items-center gap-x-5 rounded-panel border-2 bg-surface p-5 shadow-card lg:sticky"
      :class="isDone ? 'border-positive' : 'border-brand-line'"
      data-solid
      data-probe="task"
      style="top: calc(var(--shell-top) + var(--spacing) * 5)"
    >
      <span
        class="grid size-12 shrink-0 place-items-center rounded-full text-xl font-bold text-ink-invert"
        :class="isDone ? 'bg-positive' : 'bg-brand'"
        aria-hidden="true"
      >
        {{ isDone ? '✓' : number }}
      </span>
      <!-- 문구 블록은 배지와 세로 가운데. 이름표 + 문장 두 줄(넓으면 한 줄) 높이를 늘 잡아 문장 길이가 바뀌어도 카드 높이가 그대로다 -->
      <div class="flex min-h-20 min-w-0 flex-1 flex-col justify-center break-keep lg:min-h-13" data-probe="sentence" data-probe-reserve>
        <p class="font-bold" :class="isDone ? 'text-positive' : 'text-brand'">
          {{ isDone ? t('tasks.allDone') : t('tasks.title') }}
        </p>
        <p v-if="sentence && !(isDone && tasks)" class="text-xl font-bold tracking-tight">{{ sentence }}</p>
      </div>
      <!-- 넓은 화면(lg~): 잠김 이유·진행 막대(#below)는 단추 바로 왼쪽. 그보다 좁으면 한 줄에 다 못 서므로 아래 ⑤의 엄지 바로. -->
      <div v-if="holdsBelow || $slots.below" class="hidden min-h-13 w-96 shrink-0 items-center break-keep lg:flex" data-probe-reserve><slot name="below" /></div>
      <div class="hidden shrink-0 items-center justify-end gap-3 lg:flex lg:empty:hidden" data-probe="actions"><slot name="actions" /></div>
    </section>

    <!-- 할 일 전부: 붙는 카드 밖, 한 줄. ☑/☐로 끝낸 일과 남은 일을 가른다(취소선은 겹표시라 뺐다 — 감사) -->
    <ul v-if="tasks && tasks.length > 0" class="-mt-2 flex flex-wrap gap-x-5 gap-y-1.5 px-1" :aria-label="t('tasks.title')">
      <li v-for="x in tasks" :key="x.key" class="flex items-center gap-1.5" :class="x.done ? 'text-ink-faint' : 'font-bold text-ink'">
        <span aria-hidden="true">{{ x.done ? '☑' : '☐' }}</span>
        {{ t(x.labelKey) }}
      </li>
    </ul>

    <!-- ② 한눈 요약 -->
    <dl v-if="$slots.facts" class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <slot name="facts" />
    </dl>

    <!-- ③ 작업판 -->
    <slot />

    <!-- ④ 세부 -->
    <slot name="details" />

    <!--
      ⑤ 휴대폰의 엄지 자리 — 결론 단추가 늘 손 닿는 곳에 있다. 그 폭에서는 하단 단계 바가
      화면 끝을 덮으므로 그 높이(`--shell-bottom`, base.css) 위에 붙는다. 단추 크기는 md 하나, 긴 문구는 줄을 바꿔 쌓는다.
    -->
    <div
      v-if="$slots.actions || $slots.below || holdsBelow || thumbBelow"
      data-kind="thumb-bar"
      class="sticky -mx-4 mt-auto flex flex-col sm:-mx-5 gap-2 rounded-t-panel border-t border-line bg-surface p-3 shadow-card lg:hidden"
      style="bottom: var(--shell-bottom)"
      data-solid
    >
      <!-- 이유·진행 막대 자리: 이 화면이 쓸 수 있으면(holdsBelow) 늘 같은 높이로 잡아 둔다(세 줄까지 잘림 없이) -->
      <div v-if="holdsBelow || thumbBelow || $slots.below" class="flex items-center" :class="belowMin"><slot name="below" /></div>
      <!-- 문구를 줄임표로 숨기지 않는다: 한 줄에 다 못 서면 단추가 아랫줄로 쌓인다(측정기 clip).
           단추가 없는 분기(모두 마침·종류 모름)에도 단추 한 줄(md 단추 46px) 높이를 잡아 둔다 — 엄지 바 높이가 분기마다 같다 -->
      <div class="flex min-h-11.5 flex-wrap gap-3 [&>*]:grow [&>*]:basis-36 [&>*]:whitespace-nowrap">
        <slot name="actions" />
      </div>
    </div>
  </div>
</template>
