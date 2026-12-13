/**
 * 목업 공통 모양 (#52, 감사 10). 앱 코드가 아니다 — 구현 때 부품(AppFact·AppChoice 등)이 될 자리를
 * 문자열 하나로 먼저 모은다. 화면마다 복사하면 한쪽만 바뀌어 통일감이 깨진다(점검 간격이 그랬다).
 */

/** ② 숫자 칸(네 변 여백이 같다 — 측정기 inset): 가라앉은 면 + 다른 카드와 같은 1px 선(소유자: 테두리 없는 카드와 있는 카드가 섞이면 안 된다). 그림자는 없다. 이름(dt)은 text-ink-soft 글자. */
export const fact = 'rounded-panel border border-line bg-surface-sunken p-4'

/**
 * 글자 위계(소유자 허락): 페이지 제목 > 카드 제목 > 기본 설명 문장 > 보조 문장. 가장 작은 글자는 text-base(화면 규칙).
 * 목업의 제목·설명은 이 넷만 쓴다.
 */
export const pageTitle = 'text-2xl font-bold tracking-tight'
/**
 * 카드(작업판·대화상자·팝오버) 제목. 줄 높이를 좁혀(leading-tight) 글자 윗면이 줄 상자 윗면에 붙는다 —
 * 카드 위 여백과 왼쪽 여백이 눈으로 같다(소유자: 제목 위 여백이 왼쪽보다 넓어 보이면 안 된다, 측정기 inset).
 * 오른쪽에 단추가 있는 머리 줄은 위로 맞춘다(cardHead).
 */
export const cardTitle = 'text-xl font-bold leading-tight'
/**
 * 제목 + 오른쪽 단추가 한 줄인 카드 머리. 세로 가운데로 맞춘다(소유자) — 줄의 윗면(단추가 있으면 단추)이
 * 카드 위 여백에 서고, 그 여백은 왼쪽 여백과 같다(측정기 inset).
 */
export const cardHead = 'flex flex-wrap items-center justify-between gap-3'
/** 기본 설명 문장. */
export const lead = 'text-lg'
/** 보조 문장. */
export const note = 'text-base text-ink-soft'

/** ③ 작업판의 여백. 테두리·면 색이 상태에 따라 바뀌는 작업판(끌어 놓는 범주 카드 등)은 이것만 가져다 쓴다. */
export const panelPad = 'p-4 sm:p-5'

/** ③ 작업판: 카드. */
export const panel = `flex flex-col gap-4 rounded-card border border-line bg-surface shadow-card ${panelPad}`

/** ③ 고르는 카드: 두꺼운 테두리. 켜짐은 on, 꺼짐은 off를 함께 준다. */
export const choice = 'flex flex-col gap-2 rounded-panel border-2 bg-surface p-3 text-left'
/** 고르는 카드끼리의 간격(목록·격자의 gap). */
export const choiceList = 'gap-3'
export const on = 'border-brand ring-2 ring-brand-line'
export const off = 'border-line hover:border-brand-line'

/**
 * ④ 빈 상태: 점선 큰 상자. 배치(flex/grid·최소 높이)와 점선 색은 부르는 쪽이 준다 — 끌어 놓을 수 있는 빈 상태는
 * 끄는 동안 색이 바뀌기 때문이다. 쉬는 때의 색은 `dashedIdle`.
 */
export const empty = 'flex flex-col items-center justify-center gap-2 rounded-card border-2 border-dashed px-6 py-12 text-center break-keep'

/** ④ 끌어 놓는 자리: 작업판 안의 작은 점선 상자. 색은 `empty`와 같은 이유로 부르는 쪽이 준다. */
export const drop = 'flex flex-col items-center justify-center gap-2 rounded-panel border-2 border-dashed px-4 py-6 text-center break-keep'

/**
 * 대화상자의 상자(<dialog>): 여백·선·자식 사이 간격 하나. 자리(fixed·폭·최대 높이)는 부르는 쪽이 준다.
 * 자식 사이 간격은 이 gap 하나다 — 자식에 mt-*를 붙이지 않는다.
 */
export const dialogBox = 'flex flex-col gap-4 rounded-card border border-line bg-surface p-5 text-ink shadow-pop'

/**
 * 안쪽 보조 상자(data-kind="inner"): 카드 안에서 한 묶음을 두르는 상자. 면 색은 부르는 쪽이 준다(가라앉은 면이 기본).
 * 가로로 늘어놓을 것은 안에 줄(div)을 하나 더 둔다 — 상자 자신은 늘 세로 쌓기다. 상자끼리의 간격은 `innerList`.
 */
export const inner = 'flex flex-col gap-4 rounded-panel border border-line p-4'
export const innerList = 'gap-4'

/** 숫자 칸끼리의 간격(dl의 gap). */
export const factList = 'gap-3'

/** 그림 칸(사진·그림 자리, data-kind="thumb"): 여백 없이 가운데, 다른 카드와 같은 1px 선. 크기·면 색은 부르는 쪽이 준다. */
export const thumb = 'grid place-items-center rounded-panel border border-line'

/** 점선 상자의 쉬는 때 색. */
export const dashedIdle = 'border-line-strong bg-surface'

import { useToastStore } from '@/stores/toasts'

/** 알림 예시 한 줄: 실제 화면의 `toasts.push(tone, key, params)` 인자 그대로. */
export type ToastExample = Parameters<ReturnType<typeof useToastStore>['push']>

/**
 * 알림 예시를 **실제 토스트 저장소**에 넣는다 — 셸의 진짜 `AppToast`가 그리므로 모양·자리·색·자동 닫힘이
 * 실제와 같다. 목업마다 토스트 모양을 흉내 내지 않는다.
 */
export function showToasts(examples: ToastExample[]): void {
  const toasts = useToastStore()
  for (const args of examples) toasts.push(...args)
}
