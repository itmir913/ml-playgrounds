// @vitest-environment jsdom
/**
 * 축 하나의 미니 카드 (`components/AppChoices.vue`).
 *
 * **글자가 칸을 뚫고 나간 적이 있다.** 그래서 이 컴포넌트는 라벨을 조각으로 나눠
 * 그리는데(나열 기호 `, `·`、`마다, 그리고 병기 괄호 앞), **나눠 그린 것이 원래 문장과 같은
 * 글자여야 한다.** 공백 하나가 새거나 빠지면 `의사결정트리 (Decision Tree)`나
 * `ml.js· 내 컴퓨터`가 되는데, 눈으로만 보이고 타입에도 린트에도 안 걸린다.
 */

import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'

import AppChoices, { type Choice } from '../src/components/AppChoices.vue'
import { LOCKED_FACE } from '../src/components/locked-face'
import { i18n, setLocale } from '../src/i18n'
import { lockFor } from '../src/locks'
import { contrast, luminance, over } from './fixtures/contrast'
import { glassBackdrops, glassTokens } from './fixtures/glass'

function textOf(label: string): string {
  const wrapper = mount(AppChoices, {
    props: { label: '축', items: [{ id: 'a', label, enabled: true }] },
    global: { plugins: [i18n] },
  })
  return wrapper.find('button').text()
}

beforeEach(async () => {
  await setLocale('ko')
})

describe('나눠 그려도 글자는 그대로다', () => {
  it('쉼표로 이어 붙인 라벨', () => {
    expect(textOf('13번째 실험, K-평균(K-Means), ml.js · 내 컴퓨터')).toBe(
      '13번째 실험, K-평균(K-Means), ml.js · 내 컴퓨터',
    )
  })

  /** 일본어는 `、`로 잇고 뒤에 공백이 없다 — 조각 사이에 칸이 새로 생기면 안 된다. */
  it('`、`로 이어 붙인 일본어 라벨', () => {
    expect(textOf('13回目の実験、決定木(Decision Tree)、ml.js · このコンピュータ')).toBe(
      '13回目の実験、決定木(Decision Tree)、ml.js · このコンピュータ',
    )
  })

  it('병기 괄호만 있는 라벨', () => {
    expect(textOf('의사결정트리(Decision Tree)')).toBe('의사결정트리(Decision Tree)')
  })

  it('나눌 것이 없는 라벨', () => {
    expect(textOf('군집화')).toBe('군집화')
  })
})

/**
 * **잠긴 칸에는 이유가 있다** (0.30.0 최종 승인 감사 C-12). 이유가 선택 속성이던 때는 잠겼는데 문장이
 * 없는 칸이 타입을 지났고, 누르면 조용했다. **검사가 아니라 타입이 막는다** — 아래
 * `@ts-expect-error`가 서 있다는 것이 그 증거이고, `Choice`의 갈래를 풀면 이 줄이 "쓰지 않은
 * 기대"로 `vue-tsc`에서 운다.
 */
describe('잠긴 칸에는 이유가 있다', () => {
  it('잠금은 이유 문장과 함께만 넘긴다', () => {
    const lock = lockFor('pageFirst', { page: 0 })
    // @ts-expect-error 잠금만 있고 이유가 없는 칸은 누르면 조용하다.
    const silent: Choice = { id: 'a', label: 'a', lock }
    // @ts-expect-error 이유를 `undefined`로 적어도 같다.
    const blank: Choice = { id: 'a', label: 'a', lock, reason: undefined }
    const told: Choice = { id: 'a', label: 'a', lock, reason: 'why' }
    const open: Choice = { id: 'a', label: 'a' }

    expect([silent, blank, told, open]).toHaveLength(4)
  })
})

/**
 * **못 고르는 칸은 한눈에 갈린다** (`open-decisions.md` 123). 유리에서 면의 진하기만 달랐을 때는 고를 수 있는
 * 칸과 같아 보였다. 글자와 점선의 대비는 같은 모양을 쓰는 `app-button.spec.ts`가 잰다.
 */
describe('못 고르는 칸', () => {
  const cells = () =>
    mount(AppChoices, {
      props: {
        label: '축',
        items: [
          { id: 'open', label: '선형 회귀' },
          { id: 'off', label: 'K-평균', lock: lockFor('pageFirst', { page: 0 }), reason: '이유' },
        ],
      },
      global: { plugins: [i18n] },
    })

  it('잠긴 단추와 같은 모양에 자물쇠가 서고, 이름은 그대로다', () => {
    const [open, off] = cells().findAll('button')
    expect(off!.classes()).toEqual(expect.arrayContaining(LOCKED_FACE.split(' ')))
    expect(off!.classes()).not.toContain('shadow-float')
    expect(off!.find('[data-lock-mark]').attributes('aria-hidden')).toBe('true')
    expect(off!.text()).toBe('K-평균')
    // 이름과 한 덩어리다 - 밖에 서면 긴 이름에서 자물쇠만 윗줄에 남는다.
    expect(off!.find('span.inline-block > [data-lock-mark]').exists()).toBe(true)

    expect(open!.classes()).toContain('shadow-float')
    expect(open!.classes()).not.toContain('lock-outline')
    expect(open!.find('[data-lock-mark]').exists()).toBe(false)
  })

  it('유리 두 배색에서 잠긴 면이 살아 있는 면보다 어둡다', () => {
    for (const theme of ['light', 'dark'] as const) {
      const tokens = glassTokens(theme)
      for (const back of glassBackdrops(theme)) {
        const card = over(back, tokens.surface!)
        const live = luminance(over(card, tokens.choice!))
        const off = luminance(over(card, tokens.locked!))
        expect(off, `${theme} on ${back}`).toBeLessThan(live)
        // 밝은 쪽은 옅게 둔다 - 잠긴 칸이 많은 화면에서 회색이 무겁다. 어두운 쪽은 그림자가 안 보여 면이 더 갈려야 한다.
        const gap = (live + 0.05) / (off + 0.05)
        expect(gap, `${theme} on ${back}`).toBeGreaterThan(theme === 'light' ? 1.12 : 1.6)
        // 얹힌 칸도 이름이 읽힌다.
        for (const face of [tokens.choice!, tokens['choice-hover']!])
          expect(contrast(tokens.ink!, over(card, face)), theme).toBeGreaterThanOrEqual(4.5)
      }
    }
  })
})

describe('접히는 자리를 정해 둔다', () => {
  it('조각마다 덩어리로 다닌다 - 한 이름이 두 줄로 갈리지 않게', () => {
    const wrapper = mount(AppChoices, {
      props: {
        label: '축',
        items: [
          { id: 'a', label: '13번째 실험, K-평균(K-Means), ml.js · 내 컴퓨터', enabled: true },
        ],
      },
      global: { plugins: [i18n] },
    })

    // 조각 셋이 각자 inline-block이다. 그 사이에서만 줄이 갈린다.
    expect(wrapper.findAll('button > span.inline-block')).toHaveLength(3)
  })

  it('쉼표는 앞 조각에 붙는다 - 줄 첫머리에 쉼표가 서지 않게', () => {
    const wrapper = mount(AppChoices, {
      props: {
        label: '축',
        items: [{ id: 'a', label: '13번째 실험, ml.js · 내 컴퓨터', enabled: true }],
      },
      global: { plugins: [i18n] },
    })

    expect(wrapper.findAll('button > span.inline-block')[0]?.text()).toBe('13번째 실험,')
  })

  /**
   * **일본어 라벨도 조각으로 다닌다.** `、`를 안 보던 때는 일본어 라벨이 통째로 한 조각이라
   * 끝이 아닌 자리의 병기 괄호(`決定木(Decision Tree)`)가 안 떼어졌다.
   */
  it('일본어 `、`에서도 갈리고 병기 괄호가 떨어진다', () => {
    const wrapper = mount(AppChoices, {
      props: {
        label: '軸',
        items: [
          { id: 'a', label: '決定木(Decision Tree)、ml.js · このコンピュータ', enabled: true },
        ],
      },
      global: { plugins: [i18n] },
    })

    const pieces = wrapper.findAll('button > span.inline-block')
    expect(pieces.map((piece) => piece.text())).toEqual([
      '決定木(Decision Tree)、',
      'ml.js · このコンピュータ',
    ])
    expect(pieces[0]?.find('span.inline-block').text()).toBe('(Decision Tree)')
  })
})

/**
 * **한 줄에 세우면** (`row`, #38 그리기의 붓 굵기). 눈금 셋 중 하나만 아랫줄로 떨어지면 차례가 안
 * 읽힌다. 기본 격자는 그대로여야 한다 — 다른 축은 받은 폭에 따라 접힌다.
 */
describe('한 줄에 세우면', () => {
  const ITEMS: readonly Choice[] = [
    { id: 'thin', label: '가는 붓' },
    { id: 'medium', label: '보통' },
    { id: 'thick', label: '굵은 붓' },
  ]

  function grid(row: boolean) {
    return mount(AppChoices, {
      props: { label: '붓 굵기', items: ITEMS, row },
      global: { plugins: [i18n] },
    })
  }

  it('칸이 한 줄로 서고 이름이 줄을 안 바꾼다', () => {
    const wrapper = grid(true)
    expect(wrapper.find('[role="group"]').classes()).toEqual(
      expect.arrayContaining(['grid-flow-col', 'auto-cols-fr']),
    )
    expect(wrapper.find('[role="group"]').classes()).not.toContain('grid-cols-2')
    expect(wrapper.find('button').classes()).toContain('whitespace-nowrap')
  })

  it('기본은 받은 폭에 따라 접히는 격자다', () => {
    const wrapper = grid(false)
    expect(wrapper.find('[role="group"]').classes()).toEqual(
      expect.arrayContaining(['grid-cols-2', '@md:grid-cols-3']),
    )
    expect(wrapper.find('[role="group"]').classes()).not.toContain('grid-flow-col')
    expect(wrapper.find('button').classes()).not.toContain('whitespace-nowrap')
  })

  it('칸 이름 앞의 표시는 그 칸의 `id`를 받고, 글자는 그대로다', () => {
    const wrapper = mount(AppChoices, {
      props: { label: '붓 굵기', items: ITEMS, row: true },
      slots: {
        mark: '<template #mark="{ id }"><i :data-mark="id" aria-hidden="true" /></template>',
      },
      global: { plugins: [i18n] },
    })
    expect(wrapper.findAll('i').map((one) => one.attributes('data-mark'))).toEqual([
      'thin',
      'medium',
      'thick',
    ])
    expect(wrapper.findAll('button').map((one) => one.text())).toEqual([
      '가는 붓',
      '보통',
      '굵은 붓',
    ])
  })
})

/**
 * **축 이름을 화면에서만 숨긴다** (`hideLabel`, #38 그리기의 붓 굵기). 승인된 A3 목업에는 이름 줄이
 * 없고, 그 줄이 캔버스 높이 공식을 2rem 줄였다. **접근 가능한 이름은 그대로다** — 묶음의 `aria-label`.
 */
describe('축 이름을 화면에서만 숨기면', () => {
  const ITEMS: readonly Choice[] = [{ id: 'a', label: '가는 붓' }]

  it('이름 줄이 안 서고, 묶음의 이름은 그대로다', () => {
    const wrapper = mount(AppChoices, {
      props: { label: '붓 굵기', items: ITEMS, hideLabel: true },
      global: { plugins: [i18n] },
    })
    expect(wrapper.find('h3').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('붓 굵기')
    expect(wrapper.find('[role="group"]').attributes('aria-label')).toBe('붓 굵기')
    // 위에 아무것도 없으니 띄울 것도 없다.
    expect(wrapper.find('[role="group"]').classes()).not.toContain('mt-1.5')
  })

  it('기본은 이름 줄이 그대로 선다 — 지금 쓰는 축들은 안 바뀐다', () => {
    const wrapper = mount(AppChoices, {
      props: { label: '붓 굵기', items: ITEMS },
      global: { plugins: [i18n] },
    })
    expect(wrapper.find('h3').text()).toBe('붓 굵기')
    expect(wrapper.find('[role="group"]').classes()).toContain('mt-1.5')
  })
})
