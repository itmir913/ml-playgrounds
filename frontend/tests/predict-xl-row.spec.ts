// @vitest-environment jsdom
/**
 * **표 예측: xl(1280px) 이상에서 입력 방식 카드와 단추 줄이 한 줄에 선다** (소유자 결정, #54).
 *
 * 왼쪽이 선택 카드, 오른쪽이 단추 줄이고 **붙는 것은 단추 줄뿐이다.** 둘은 본문 격자의 같은 첫 줄 칸에 서고
 * 단추 줄은 아래쪽 정렬이라(`self-end`) 두 상자의 아래 선이 같다. 높이도 폭도 늘리지 않는다. 레이아웃은 jsdom이 못 재서 여기서는 격자의 선언을 센다 — 굴린 뒤 단추가 붙는 자리는
 * 헤드리스 Chrome으로 재었다.
 */

import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import StepActionBar from '../src/components/StepActionBar.vue'
import { i18n, setLocale } from '../src/i18n'

const SRC = join(__dirname, '..', 'src')
const panel = readFileSync(join(SRC, 'views', 'predict', 'TabularPredictPanel.vue'), 'utf-8')
const template = panel.slice(panel.indexOf('<template>\n  <!-- 바깥'))

const classesOf = (tag: string): string[] =>
  (/\sclass="([^"]*)"/.exec(tag)?.[1] ?? '').split(/\s+/).filter(Boolean)

beforeEach(async () => {
  setActivePinia(createPinia())
  await setLocale('ko')
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
})

describe('표 예측 xl 배치', () => {
  it('뿌리가 xl에서만 두 칸 두 줄 격자다', () => {
    const root = /:class="wizard\.step === undefined \? '([^']*)' : ''"/.exec(template)?.[1] ?? ''
    const classes = root.split(/\s+/)
    expect(classes).toContain('xl:grid')
    expect(classes).toContain('xl:grid-cols-5')
    expect(classes).toContain('xl:content-start')
    // xl 미만은 지금 그대로다 - 격자 속성은 전부 xl: 뒤에만 있다.
    expect(classes.filter((one) => /^grid/.test(one))).toEqual([])
  })

  it('선택 카드는 첫 줄 왼쪽 칸이고 붙지 않는다', () => {
    const open =
      /<AppPanel\s+v-if="wizard\.shows\('predict\.tabular\.inputTitle'\)"\s+class="([^"]*)"\s*>\s*<div class="grid gap-4 md:grid-cols-2">/.exec(
        template,
      )
    expect(open, 'choice card panel not found').not.toBeNull()
    const classes = open![1]!.split(/\s+/)
    expect(classes).toEqual(
      expect.arrayContaining(['xl:col-span-3', 'xl:col-start-1', 'xl:row-start-1']),
    )
    expect(classes.filter((one) => /sticky|stick-/.test(one))).toEqual([])
  })

  it('나머지 본문은 한 상자로 둘째 줄 전체 폭이다', () => {
    const lower =
      /<div\s+class="(flex min-h-0 flex-col gap-5 xl:[^"]*)"\s+:class="wizard\.step === undefined \? 'flex-1' : ''"\s+data-kind="predict-body"\s*>/.exec(
        template,
      )
    expect(lower, 'lower body wrapper not found').not.toBeNull()
    expect(lower![1]!.split(/\s+/)).toEqual(
      expect.arrayContaining(['xl:col-span-5', 'xl:col-start-1', 'xl:row-start-2']),
    )
  })

  it('단추 줄은 첫 줄 오른쪽 칸 아래쪽에 서고 붙는다', () => {
    const wrapper = mount(StepActionBar, {
      props: { beside: true },
      slots: { end: '<button>예측</button>' },
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    const row = wrapper.find('[data-kind="action-row"]')
    expect(wrapper.findAll('[data-kind="action-row"]')).toHaveLength(1)
    const classes = row.classes()
    expect(classes).toEqual(
      expect.arrayContaining([
        'sticky',
        'stick-task-card',
        'xl:col-span-2',
        'xl:col-start-4',
        'xl:row-start-1',

        'xl:self-end',
        'xl:justify-self-end',
      ]),
    )
    wrapper.unmount()
  })

  it('beside를 안 주면 단추 줄은 지금 그대로다', () => {
    const wrapper = mount(StepActionBar, {
      slots: { end: '<button>예측</button>' },
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    const classes = wrapper.find('[data-kind="action-row"]').classes()
    expect(classes.filter((one) => one.startsWith('xl:'))).toEqual([])
    expect(classes).toContain('self-end')
    wrapper.unmount()
  })

  it('표 예측의 두 바가 모두 beside를 준다', () => {
    const tags = [...template.matchAll(/<StepActionBar\b[^>]*>/g)]
      .map((one) => one[0])
      // 모델이 없을 때의 줄은 마법사의 것이라 바닥에 선다.
      .filter((one) => !one.includes('models.length === 0'))
    expect(tags).toHaveLength(2)
    for (const tag of tags) expect(tag).toMatch(/\s(?:beside|:beside="wizard\.step === undefined")/)
    expect(classesOf(tags[0]!)).toEqual([])
  })
})
