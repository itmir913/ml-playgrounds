// @vitest-environment jsdom
/**
 * 버튼이 도는 동안의 모양 (`components/AppButton.vue`).
 *
 * **꺼진 것만으로는 도는 중인지 모른다.** 회색 버튼은 "지금 하는 중"과 "아직 못 누름"이
 * 같은 모양이라, 오래 걸리는 자리에서 학생은 아무 일도 안 일어난 줄 알고 다시 누르러
 * 간다 — 예측 화면에서 실제로 그렇게 보였다 (2026-08-14, 사용자).
 *
 * `action`으로 준 일이 끝날 때까지 버튼이 꺼지는 것은 예전부터의 계약이고
 * (CLAUDE.md §4), 여기서는 **그 동안 글자가 바뀌는지**까지 본다.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import AppButton from '../src/components/AppButton.vue'
import { lockFor } from '../src/locks'
import { contrast, over, token } from './fixtures/contrast'
import { glassBackdrops, glassSolidTokens, glassTokens } from './fixtures/glass'

const VARIANTS = ['primary', 'secondary', 'subtle', 'ghost', 'ghost-danger', 'danger'] as const

/** 실제 등록부가 낸 잠금 — 흉내 낸 값은 부품이 던진다. */
const locked = () => lockFor('pageFirst', { page: 0 })

const button = (props: Record<string, unknown>) =>
  mount(AppButton, { slots: { default: '저장' }, props }).find('button')

/** 내가 끝내 줄 때까지 안 끝나는 일. 도는 중의 화면을 붙잡아 둔다. */
function pending(): { promise: Promise<void>; finish: () => void } {
  let finish!: () => void
  const promise = new Promise<void>((resolve) => {
    finish = resolve
  })
  return { promise, finish }
}

describe('도는 동안', () => {
  it('꺼지고, 글자가 바뀌고, 끝나면 되돌아온다', async () => {
    const job = pending()
    const wrapper = mount(AppButton, {
      slots: { default: '예측하기', pending: '진행 중…' },
      props: { action: () => job.promise },
    })

    expect(wrapper.text()).toBe('예측하기')
    expect(wrapper.find('button').attributes('disabled')).toBeUndefined()

    await wrapper.find('button').trigger('click')
    expect(wrapper.text()).toBe('진행 중…')
    expect(wrapper.find('button').attributes('disabled')).toBeDefined()
    // 읽어 주는 쪽에도 같은 사실이 가야 한다.
    expect(wrapper.find('button').attributes('aria-busy')).toBe('true')

    job.finish()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(wrapper.text()).toBe('예측하기')
    expect(wrapper.find('button').attributes('disabled')).toBeUndefined()
  })

  /**
   * **안 준 버튼은 글자가 그대로다.** 짧게 끝나는 자리까지 글자가 깜빡이면 그게 더
   * 시끄럽고, 그 자리는 도는 중인지 알 필요도 없다.
   */
  it('pending을 안 주면 원래 글자를 그대로 쓴다', async () => {
    const job = pending()
    const wrapper = mount(AppButton, {
      slots: { default: '저장' },
      props: { action: () => job.promise },
    })

    await wrapper.find('button').trigger('click')
    expect(wrapper.text()).toBe('저장')
    job.finish()
  })

  /**
   * **던져도 꺼진 채로 남지 않는다.** 실패를 다루는 것은 부르는 쪽의 일이지만, 다시
   * 누를 수 없게 되는 것은 그 자리에서 학생이 할 수 있는 일이 없어진다는 뜻이다.
   */
  it('일이 실패해도 글자와 상태가 되돌아온다', async () => {
    const wrapper = mount(AppButton, {
      slots: { default: '예측하기', pending: '진행 중…' },
      props: { action: () => Promise.reject(new Error('실패')) },
      // **버튼은 실패를 삼키지 않는다** — 다루는 것은 부르는 쪽의 일이라, 여기서는
      // 그 실패가 갈 자리를 만들어 준다. 안 만들면 처리 안 된 거부로 남는다.
      global: { config: { errorHandler: () => {} } },
    })

    await wrapper.find('button').trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(wrapper.text()).toBe('예측하기')
    expect(wrapper.find('button').attributes('disabled')).toBeUndefined()
  })
})

/**
 * **잠긴 모양은 흐림이 아니라 회색 면 + 점선 테두리 + 진한 회색 글자다** (`open-decisions.md` 123).
 * 흐리면 대비가 바탕을 따라 무너지고, 살아 있는 `subtle`과도 같아 보인다.
 */
describe('잠긴 모양', () => {
  it('모든 변종이 같은 회색 면과 점선 테두리를 갖고, 변종의 색을 벗는다', () => {
    const faces = VARIANTS.map((variant) => {
      const one = button({ variant, lock: locked() })
      expect(one.attributes('disabled'), variant).toBeDefined()
      const classes = one.classes()
      expect(classes, variant).toEqual(
        expect.arrayContaining([
          'border',
          'lock-outline',
          'border-ink-faint',
          'bg-surface-sunken',
          'text-ink-soft',
        ]),
      )
      for (const gone of ['bg-brand', 'bg-danger', 'bg-surface', 'text-ink-invert', 'text-danger'])
        expect(classes, `${variant} keeps ${gone}`).not.toContain(gone)
      expect(
        classes.filter((name) => name.includes('opacity')),
        variant,
      ).toEqual([])
      return classes.filter((name) => !/^(px|py|text-(base|lg))/.test(name)).sort()
    })
    for (const face of faces) expect(face).toEqual(faces[0])
  })

  it('살아 있는 버튼은 어느 변종도 점선이 아니다 - subtle과 잠긴 것이 갈린다', () => {
    for (const variant of VARIANTS) {
      const classes = button({ variant }).classes()
      expect(classes, variant).not.toContain('lock-outline')
    }
  })

  it('점선은 이름 있는 유틸리티가 긋고, 끌어 놓는 자리의 클래스를 안 쓴다', () => {
    const css = readFileSync(join(process.cwd(), 'src', 'styles', 'utilities.css'), 'utf-8')
    const body = /@utility lock-outline \{([^}]*)\}/.exec(css)?.[1] ?? ''
    // border 유틸리티가 --tw-border-style을 읽어 선 모양을 정한다 - 변수를 못 바꾸면 순서에 따라 실선이 이긴다.
    expect(body).toMatch(/--tw-border-style:\s*dashed;/)
    expect(body).toMatch(/(?:^|\s)border-style:\s*dashed;/)
    expect(button({ lock: locked() }).classes()).not.toContain('border-dashed')
  })

  it('흐림(opacity)으로 끄는 말이 부품에 없다', () => {
    const source = readFileSync(join(process.cwd(), 'src', 'components', 'AppButton.vue'), 'utf-8')
    expect(source).not.toMatch(/opacity/)
  })

  it('두 배색에서 글자는 4.5, 점선은 3 이상이다 - 색은 버튼이 단 클래스에서 읽는다', () => {
    const classes = button({ lock: locked() }).classes()
    const named = (prefix: string) =>
      classes.filter((name) => name.startsWith(prefix)).map((name) => name.slice(prefix.length))
    const [face] = named('bg-')
    const [text] = named('text-').filter((name) => name !== 'base' && name !== 'lg')
    const [line] = named('border-')
    for (const file of ['theme.css', 'dark.css']) {
      const ground = token(file, face!)
      expect(contrast(token(file, text!), ground), `${file} text`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(token(file, line!), ground), `${file} dashed line`).toBeGreaterThanOrEqual(3)
    }
  })

  it('유리 두 배색에서도 그렇다 - 카드 위의 면은 반투명한 층을 합성해서 잰다', () => {
    const classes = button({ lock: locked() }).classes()
    const named = (prefix: string) =>
      classes.filter((name) => name.startsWith(prefix)).map((name) => name.slice(prefix.length))
    const [face] = named('bg-')
    const [text] = named('text-').filter((name) => name !== 'base' && name !== 'lg')
    const [line] = named('border-')
    for (const theme of ['light', 'dark'] as const) {
      const tokens = glassTokens(theme)
      const solid = glassSolidTokens(theme)
      // 카드(반투명) 위, 바탕 바로 위, 붙는 것의 불투명한 층.
      const grounds = {
        card: glassBackdrops(theme).map((back) => over(back, tokens.surface!, tokens[face!]!)),
        canvas: glassBackdrops(theme).map((back) => over(back, tokens[face!]!)),
        solid: [over(solid.surface!, solid[face!]!)],
      }
      for (const [place, list] of Object.entries(grounds)) {
        for (const ground of list) {
          const measured = (color: string) => contrast(over(ground, color), ground)
          expect(measured(tokens[text!]!), `${theme} text on ${place}`).toBeGreaterThanOrEqual(4.5)
          expect(measured(tokens[line!]!), `${theme} line on ${place}`).toBeGreaterThanOrEqual(3)
        }
      }
    }
  })

  it('도는 중에는 제 색을 지키고 도는 표시가 선다', async () => {
    for (const variant of VARIANTS) {
      const job = pending()
      const wrapper = mount(AppButton, {
        slots: { default: '저장' },
        props: { variant, action: () => job.promise },
      })
      const before = wrapper.find('button').classes()
      expect(wrapper.find('[data-spinner]').exists(), variant).toBe(false)

      await wrapper.find('button').trigger('click')
      expect(wrapper.find('button').classes(), variant).toEqual(before)
      expect(wrapper.find('button').attributes('disabled')).toBeDefined()
      expect(wrapper.find('[data-spinner]').attributes('aria-hidden'), variant).toBe('true')
      expect(wrapper.find('[data-spinner]').classes()).toContain('animate-spin')

      // 도는 동안 다른 이유로 잠겨도 회색으로 바뀌지 않는다 - 하는 중이다.
      await wrapper.setProps({ lock: locked() })
      expect(wrapper.find('button').classes(), variant).toEqual(before)

      job.finish()
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(wrapper.find('[data-spinner]').exists(), variant).toBe(false)
      expect(wrapper.find('button').classes()).toContain('lock-outline')
    }
  })
})
