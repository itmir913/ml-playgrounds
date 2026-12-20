<script setup lang="ts">
/**
 * 버튼.
 *
 * **일반적인 웹보다 굵고 크다.** 취향이 아니라 대상 때문이다 — 중고등학교 컴퓨터실의
 * 낮은 해상도 모니터와 휴대폰에서 학생이 눌러야 하는 것들이다.
 *
 * **고정 너비를 주지 않는다** (docs/i18n.md 규칙 7). 같은 문장이 영어에서 30% 정도
 * 길어서, 폭을 박으면 그 자리는 한국어에서만 맞는다. 여백으로만 키운다.
 *
 * **오래 걸리는 일은 `@click`이 아니라 `action`으로 준다** (CLAUDE.md §4).
 * 그러면 버튼이 도는 동안 스스로 꺼져서 두 번 눌리지 않는다. 파일을 두 번 내려받거나
 * 같은 프로젝트를 두 번 만드는 것은 **학생이 느리다고 생각해서 한 번 더 누르는 순간
 * 실제로 일어난다.** `@click`으로는 그 보장을 할 수 없다 — 리스너의 반환값을 Vue가
 * 기다려 주지 않는다.
 *
 * **다만 이 보장에는 조건이 있다 — `action`이 실제로 비켜 줘야 한다.** 일이 한 작업(task)
 * 안에서 동기로 끝나면 꺼짐이 화면에 서기도 전에 풀리고, 그동안 쌓인 클릭이 전부 한 번씩
 * 더 돈다 (`screen.ts`의 `yieldToScreen`). 오래 걸리는 계산을 메인 스레드에서 돌린다면
 * 시작하자마자 한 번, 그리고 단위마다 한 번 양보하라.
 *
 * **꺼진 것만으로는 도는 중인지 모른다** (2026-08-14, 사용자). 도는 버튼은 회색으로 바꾸지
 * 않고 제 색에 도는 표시를 걸며, 오래 걸리는 자리에는 `pending` 슬롯으로 도는 동안의
 * 글자를 준다. 안 주면 원래 글자가 그대로 있는다.
 */

import { computed, ref } from 'vue'

import { LOCKED_FACE } from '@/components/locked-face'
import { forwardAttrs, isLocked, type Lock } from '@/locks'

/**
 * **넘겨받은 속성을 뿌리에 흘리지 않는다** (결정문 65 "구조 뒤 감사에서 더한 것", `@/locks`의
 * `forwardAttrs`). 흘리면 화면이 이 부품의 이름으로 잠금을 걸 수 있다.
 */
defineOptions({ inheritAttrs: false })

type Variant = 'primary' | 'secondary' | 'subtle' | 'ghost' | 'ghost-danger' | 'danger'
type Size = 'md' | 'lg'

const props = withDefaults(
  defineProps<{
    variant?: Variant
    size?: Size
    type?: 'button' | 'submit'
    /**
     * 잠금. **`@/locks`만 만든다** (결정문 65) — 등록된 판정 함수의 결과이거나 진행 중(`useWork`)이다.
     * 조건을 boolean으로 받는 길은 없다. 이 파일이 낸 값이 아니면 그리는 순간 던진다.
     */
    lock?: Lock | undefined
    /**
     * 보이는 글자가 이름과 다를 때 준다 — 아이콘만 있거나, 좁은 폭에서 글자가 숨거나 짧아질 때다.
     * 읽을 이름이 없으면 스크린리더가 읽을 것이 없다.
     */
    label?: string | undefined
    /**
     * 이 단추가 시작한 일이 **이미 도는 중인가.** 모양만 바꾸고 잠그지 않는다(잠그는 것은 `lock`이다). 도는 동안 단추가
     * 다시 마운트되면 제 `running`을 잃어 일하는 중이 아니라 잠긴 것으로 보인다.
     */
    busy?: boolean
    /**
     * 누르면 할 일. **끝날 때까지 버튼이 꺼진다.**
     *
     * 던져도 여기서 삼키지 않는다 — 실패를 다루는 것은 부르는 쪽의 일이다.
     * 다만 꺼진 상태는 어떤 경우에도 풀어 준다.
     */
    action?: (() => unknown | Promise<unknown>) | undefined
  }>(),
  {
    variant: 'primary',
    size: 'md',
    type: 'button',
    lock: undefined,
    label: undefined,
    action: undefined,
  },
)

/** action이 도는 중인가. 이 동안 버튼은 꺼져 있다. */
const running = ref(false)

const blocked = computed(() => isLocked(props.lock) || running.value)
/** 일하는 중의 모양인가. */
const working = computed(() => running.value || props.busy)

async function run(): Promise<void> {
  if (props.action === undefined || blocked.value) return
  running.value = true
  try {
    await props.action()
  } finally {
    running.value = false
  }
}

/**
 * `if`로 고르지 않는다. 변종을 늘리는 일이 표에 줄 하나 넣는 일이어야 한다.
 *
 * **넷은 무게 순서다** — primary > secondary > subtle > ghost. 나란히 놓인 선택지의
 * 무게가 같으면 학생은 어느 것이 보통의 길인지 모른다. subtle이 있는 이유가 그것이다:
 * ghost는 글자처럼 보여서 버튼인 줄 모르고, secondary는 흰 면이라 그 위와 비중이 같다.
 *
 * **모든 변종이 테두리를 갖는다. 보이든 안 보이든.** 테두리가 있는 것만 2px 높으면
 * 나란히 세운 순간 줄이 어긋나고, 원인이 색이 아니라 상자라서 눈으로는 안 잡힌다.
 * 실제로 첫 화면의 버튼 셋이 64·66·69px이었다. 안 보여야 하는 자리는 `transparent`로
 * 두고 **자리는 언제나 차지한다** — 칸의 안쪽 폭이 상태에 따라 달라지면 안 된다는
 * 규칙(CLAUDE.md)의 변종 판이다. `tests/ui-rules.spec.ts`가 이 표를 검사한다.
 *
 * **ghost만 밑줄을 갖는다** (2026-08-13). 면도 테두리도 없어서 가만히 있을 때는 버튼인
 * 줄 모르고, hover로는 못 알린다 — 휴대폰에는 hover가 없다. 실선인 이유는 **점선이
 * 이미 다른 뜻이기 때문이다**: 점선 밑줄에 아이콘이 붙은 글자는 눌러도 아무 일이 안
 * 일어나고 설명만 펼쳐진다(`TermPopover`·`이유 보기`). 실선은 실제로 무언가를 한다.
 *
 * **두께는 1px로 못 박는다.** 굵은 글자에 기본값을 두면 브라우저가 2px을 그어서 줄이
 * 글자만큼 무거워진다 — 조용해야 하는 변종에서 그건 목적을 뒤집는다.
 *
 * **ghost는 나란한 선택지에 쓰지 마라.** 줄 안에서 눈에 안 띄어야 하는 것([빼기] 같은
 * 것)에만 쓴다. 대화상자의 [취소]처럼 **고르는 것 둘이 나란히 설 때 한쪽만 면이 없으면
 * 그건 버튼이 아니라 글자로 보인다.** 그 자리는 secondary다.
 */
const VARIANTS: Readonly<Record<Variant, string>> = {
  primary: 'border border-brand bg-brand text-ink-invert shadow-card hover:bg-brand-strong',
  secondary: 'border border-line bg-surface text-ink hover:bg-surface-sunken',
  subtle: 'border border-transparent bg-surface-sunken text-ink-soft hover:bg-line hover:text-ink',
  ghost:
    'border border-transparent text-ink-soft underline decoration-1 underline-offset-4 hover:bg-surface-sunken hover:text-ink',
  danger: 'border border-danger bg-danger text-ink-invert shadow-card hover:brightness-95',
  /**
   * **되돌릴 수 없는 것이 줄에 섞여 설 때** (2026-08-29 화면 실측 C-7). 범주 머리 줄의
   * `범주 지우기`가 `이름 바꾸기`와 같은 무게로 서 있었다 — 셋을 채운 버튼으로 바꾸면
   * 머리 줄이 무거워지므로(그래서 `ghost`다) **색으로만 가른다.**
   */
  'ghost-danger':
    'border border-transparent text-danger underline decoration-1 underline-offset-4 hover:bg-danger-soft',
}

/*
 * **잠긴 모양은 흐림이 아니다** (`open-decisions.md` 123). 흐리면 글자 대비가 바탕에 따라 떨어지고, 살아 있는
 * `subtle`과도 같아 보인다. 회색 면 + 점선 테두리 + 진한 회색 글자가 모든 변종에 같다. 변종의 색을 얹지 않고
 * **갈아 끼운다** — 변종이 가진 배경 그림(유리 단추의 그러데이션)도 함께 빠진다. 대비는 `app-button.spec.ts`가 잰다.
 *
 * 점선은 `border-dashed`가 아니라 `lock-outline`이다 — 끌어 놓는 자리를 그 클래스로 찾는 검사가 있어,
 * 잠긴 단추가 같은 이름을 달면 검사가 단추를 잰다. 모양은 `LOCKED_FACE` 하나이고 `AppChoices`도 같은 것을 쓴다.
 *
 * 도는 중인 버튼(`running`)은 잠긴 것이 아니라 일하는 중이라 제 색을 지키고, 도는 표시를 함께 건다.
 */

const SIZES: Readonly<Record<Size, string>> = {
  md: 'px-4 py-2.5 text-base',
  lg: 'px-6 py-3.5 text-lg',
}
</script>

<template>
  <button
    v-bind="forwardAttrs($attrs)"
    :type="type"
    :disabled="blocked"
    :aria-label="label"
    :aria-busy="working"
    class="relative inline-flex items-center justify-center gap-2 rounded-control font-bold transition-colors disabled:pointer-events-none"
    :class="[isLocked(lock) && !working ? LOCKED_FACE : VARIANTS[variant], SIZES[size]]"
    @click="run"
  >
    <!--
      **도는 동안 글자가 바뀐다.** `pending`을 안 준 버튼은 원래 글자를 그대로 쓴다 —
      짧게 끝나는 자리까지 글자가 깜빡이면 그게 더 시끄럽다.
    -->
    <slot v-if="working" name="pending"><slot /></slot>
    <slot v-else />
    <!-- 도는 표시는 오른쪽 여백에 겹쳐 선다 — 자리를 차지하면 옆 버튼이 밀린다. -->
    <span
      v-if="working"
      data-spinner
      aria-hidden="true"
      class="absolute top-1/2 right-0.5 size-3 -translate-y-1/2 animate-spin rounded-full border-2 border-current border-t-transparent"
    />
  </button>
</template>
