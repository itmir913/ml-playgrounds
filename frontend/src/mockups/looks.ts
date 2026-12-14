/**
 * 목업 공통 모양 (#52, 감사 10). 앱 코드가 아니다 — 구현 때 부품(AppFact·AppChoice 등)이 될 자리를
 * 문자열 하나로 먼저 모은다. 화면마다 복사하면 한쪽만 바뀌어 통일감이 깨진다(점검 간격이 그랬다).
 */

/** ② 숫자 칸(네 변 여백이 같다 — 측정기 inset): 가라앉은 면 + 다른 카드와 같은 1px 선(소유자: 테두리 없는 카드와 있는 카드가 섞이면 안 된다). 그림자는 없다. 이름(dt)은 text-ink-soft 글자. */
export const fact = 'rounded-panel border border-line bg-surface-sunken p-4 fact-trim'

/**
 * 글자 위계(소유자): 페이지 제목 > 카드 제목 > 본문 > 보조 문장 네 단계 + 숫자 값(factValue) 하나. 단계마다 이 파일의
 * 상수 하나(크기 + 줄 간격 함께)만 쓴다 — 목업 어디에도 text-*·leading-*를 직접 쓰지 않는다(측정기 type). 가장 작은 글자는 text-base.
 */
export const pageTitle = 'text-2xl leading-tight font-bold tracking-tight'
/**
 * 카드(작업판·대화상자·팝오버) 제목. 줄 높이를 좁혀(leading-tight) 글자 윗면이 줄 상자 윗면에 붙는다 —
 * 카드 위 여백과 왼쪽 여백이 눈으로 같다(소유자: 제목 위 여백이 왼쪽보다 넓어 보이면 안 된다, 측정기 inset).
 * 오른쪽에 단추가 있는 머리 줄은 세로 가운데이고, 단추를 제목 높이로 작게 해 제목 위 여백이 왼쪽 여백과 같다(cardHead, 소유자 결정).
 */
export const cardTitle = 'text-xl font-bold leading-tight'
// 카드 머리줄: 세로 가운데 + 제목 위 여백 = 왼쪽 여백(소유자 결정: 머리줄 단추를 제목 높이로 작게)
export const cardHead = 'flex flex-wrap items-center justify-between gap-3 card-head'
/** 본문(기본 설명 문장·이름·답 아닌 모든 글). 상자가 따로 글자 크기를 주지 않으면 이것과 같다(뿌리 글자). */
export const body = 'text-base leading-normal'
/** 보조 문장: 본문과 같은 크기·줄 간격, 색만 옅다(가장 작은 글자는 text-base). */
export const note = 'text-base leading-normal text-ink-soft'
/** 첫 화면 소개문(소유자 승인 단계) — 허용 조합의 하나. */
export const lead = 'text-lg leading-relaxed'
/** 숫자 칸의 값·답·번호처럼 한눈에 읽는 값 하나(위계 밖의 유일한 예외). */
export const factValue = 'text-2xl leading-tight font-bold tabular-nums'

/** ③ 작업판의 여백. 테두리·면 색이 상태에 따라 바뀌는 작업판(끌어 놓는 범주 카드 등)은 이것만 가져다 쓴다. */
export const panelPad = 'p-4 sm:p-5'

/**
 * 세로로 쌓는 상자의 **보이는 간격**을 gap 하나로(소유자: 간격·여백은 보이는 글자 기준). 본문 줄(leading-normal)은
 * 글자 위아래에 보이지 않는 반행간 4px이 붙어, 글 → 글은 gap + 8, 글 → 단추는 gap + 4, 카드 끝의 글은 여백 + 4로 보인다.
 * 그래서 gap으로 쌓는 자리(상자 자신과 안의 flex-col)의 글 문단은 위아래 반행간을 상쇄한다 — 카드 위·아래 안쪽 여백도 왼쪽과 같아진다
 * (소유자 결정, 측정기 ink-inset). 제목(cardTitle, leading-tight 반행간 2.5)은 2px. 쌓지 않는 묶음 div(제목 + 설명)는 맨 앞·맨 끝 글만.
 * 면·선이 있는 문단(data-kind, 예: 잠김 줄)과 잘리는 문단(truncate — 상자가 보이는 끝)은 뺀다. 묶음(fieldset)은 늘 범례 글로 시작해 위만 4px(범례 자신의 margin은 브라우저가 무시한다).
 * 측정기 ink-gap·ink-inset이 문다.
 */
export const inkTrim = 'ink-trim'

/** 할 일 카드 #below 줄: 잠김 이유 문장(글)이 카드 끝에 서면 아래 반행간을 상쇄한다 — 보이는 아래 여백 = 왼쪽(소유자 결정). 진행 막대(면)는 그대로. */
export const belowTrim = 'below-trim'

/** ③ 작업판: 카드. */
export const panel = `flex flex-col gap-4 rounded-card border border-line bg-surface shadow-card ${panelPad} ${inkTrim}`

/** ③ 고르는 카드: 두꺼운 테두리. 켜짐은 on, 꺼짐은 off를 함께 준다. */
export const choice = `flex flex-col gap-2 rounded-panel border-2 bg-surface p-3 text-left ${inkTrim}`
/** 고르는 카드끼리의 간격(목록·격자의 gap). */
export const choiceList = 'gap-3'
export const on = 'border-brand ring-2 ring-brand-line'
export const off = 'border-line hover:border-brand-line'

/**
 * ④ 빈 상태: 점선 큰 상자. 배치(flex/grid·최소 높이)와 점선 색은 부르는 쪽이 준다 — 끌어 놓을 수 있는 빈 상태는
 * 끄는 동안 색이 바뀌기 때문이다. 쉬는 때의 색은 `dashedIdle`.
 */
export const empty =
  'flex flex-col items-center justify-center gap-2 rounded-card border-2 border-dashed px-6 py-12 text-center break-keep'

/** ④ 끌어 놓는 자리: 작업판 안의 작은 점선 상자. 색은 `empty`와 같은 이유로 부르는 쪽이 준다. */
export const drop =
  'flex flex-col items-center justify-center gap-2 rounded-panel border-2 border-dashed px-4 py-6 text-center break-keep'

/**
 * 대화상자의 상자(<dialog>): 여백·선·자식 사이 간격 하나. 자리(fixed·폭·최대 높이)는 부르는 쪽이 준다.
 * 자식 사이 간격은 이 gap 하나다 — 자식에 mt-*를 붙이지 않는다.
 */
export const dialogBox = `flex flex-col gap-4 rounded-card border border-line bg-surface p-5 text-ink shadow-pop ${inkTrim}`

/**
 * 안쪽 보조 상자(data-kind="inner"): 카드 안에서 한 묶음을 두르는 상자. 면 색은 부르는 쪽이 준다(가라앉은 면이 기본).
 * 가로로 늘어놓을 것은 안에 줄(div)을 하나 더 둔다 — 상자 자신은 늘 세로 쌓기다. 상자끼리의 간격은 `innerList`.
 */
export const inner = `flex flex-col gap-4 rounded-panel border border-line p-4 ${inkTrim}`
export const innerList = 'gap-4'

/**
 * 예측 답 카드(data-kind="answer", 실제 AnswerList): 1px 선 + 4변 여백 하나. 색은 실제 `cardTone(rank)`가 준다(선·면 함께).
 * 격자는 창이 아니라 받은 폭을 본다(@container) — 표·이미지 두 경로가 같은 격자다.
 */
export const answerCard = 'rounded-panel border p-4'
/**
 * 고른 모델 줄 목록(학습 표·이미지 두 경로가 같이 쓴다) — 넓으면 2열, 좁으면 1열. 같은 행은 stretch(기본)로 높이를 맞춘다.
 * 홀수 개면 마지막 카드는 1열 폭 그대로(grid 칸).
 */
// 같은 줄 카드는 가장 긴 카드 높이에 맞춰 늘어난다(stretch, APPROVED.md "2열 이상 격자")
export const chosenGrid = 'grid grid-cols-1 gap-4 lg:grid-cols-2'
export const answerGrid = 'grid grid-cols-1 gap-4 @xl:grid-cols-2 @4xl:grid-cols-3 @6xl:grid-cols-4'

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
