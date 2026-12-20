// @vitest-environment jsdom
/**
 * **앱 툴바의 오른쪽** (`open-decisions.md` 127) — 프로젝트 요약은 없고, 누르는 단추에만 테두리가 있으며, 맨 끝이 전체 화면이다.
 * 폭마다 안 넘치는지와 실제로 전체 화면이 되는지는 사람 확인이다 — jsdom에는 그 기능이 없다.
 */
import 'fake-indexeddb/auto'

import { mount, shallowMount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick, type Component } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import AppToolbar from '../src/components/AppToolbar.vue'
import ExportButton from '../src/components/ExportButton.vue'
import FlowButton from '../src/components/FlowButton.vue'
import FullscreenButton from '../src/components/FullscreenButton.vue'
import ProjectSummary from '../src/components/ProjectSummary.vue'
import WizardSwitch from '../src/components/WizardSwitch.vue'
import { i18n, setLocale } from '../src/i18n'
import { useProjectStore } from '../src/stores/project'
import { resetDatabase } from './fixtures/database'
import { surveyProject } from './fixtures/prep-kind'

const t = (key: string): string => i18n.global.t(key)
const mounted: VueWrapper[] = []
let full: Element | null = null
const request = vi.fn(() => Promise.resolve())
const exit = vi.fn(() => Promise.resolve())

function browser(able: boolean): void {
  Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: able })
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => full })
  Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exit })
  Object.defineProperty(document.documentElement, 'requestFullscreen', {
    configurable: true,
    value: request,
  })
}

/** 브라우저가 전체 화면을 켜거나 끈다 — 단추를 안 지나는 길(Esc)도 이것이다. */
async function turn(on: boolean): Promise<void> {
  full = on ? document.documentElement : null
  document.dispatchEvent(new Event('fullscreenchange'))
  await nextTick()
}

function button(): VueWrapper {
  const wrapper = mount(FullscreenButton, { global: { plugins: [i18n] } })
  mounted.push(wrapper)
  return wrapper
}

beforeEach(async () => {
  setActivePinia(createPinia())
  await resetDatabase()
  await setLocale('ko')
  full = null
  request.mockClear()
  exit.mockClear()
  browser(true)
})
afterEach(async () => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  for (const name of ['fullscreenEnabled', 'fullscreenElement', 'exitFullscreen'])
    Reflect.deleteProperty(document, name)
  Reflect.deleteProperty(document.documentElement, 'requestFullscreen')
  await resetDatabase()
})

describe('전체 화면 단추', () => {
  it('누르면 켜고, 켜져 있으면 끝낸다. 이름은 글자가 아니라 aria-label이다', async () => {
    const wrapper = button()
    const name = () => wrapper.find('button').attributes('aria-label')
    expect([name(), wrapper.text()]).toEqual([t('shell.fullscreen'), ''])
    expect(wrapper.find('button').attributes('title')).toBe(name())
    // 휴대폰 폭에는 안 선다.
    expect(wrapper.find('button').classes()).toContain('max-md:hidden')
    await wrapper.find('button').trigger('click')
    expect([request.mock.calls.length, exit.mock.calls.length]).toEqual([1, 0])
    await turn(true)
    expect(name()).toBe(t('shell.fullscreenExit'))
    await wrapper.find('button').trigger('click')
    expect([request.mock.calls.length, exit.mock.calls.length]).toEqual([1, 1])
  })

  it('Esc로 끝내도 이름이 되돌아온다', async () => {
    const wrapper = button()
    await turn(true)
    await turn(false)
    expect(wrapper.find('button').attributes('aria-label')).toBe(t('shell.fullscreen'))
  })

  it('거절돼도 던지지 않고 그대로다', async () => {
    request.mockImplementationOnce(() => Promise.reject(new TypeError('denied')))
    const wrapper = button()
    await wrapper.find('button').trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(wrapper.find('button').attributes('aria-label')).toBe(t('shell.fullscreen'))
  })

  it('못 쓰는 기기에는 안 선다', () => {
    browser(false)
    expect(button().find('button').exists()).toBe(false)
  })
})

describe('툴바의 오른쪽', () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: { render: () => null } }],
  })
  const parts = [WizardSwitch, FlowButton, ExportButton, FullscreenButton]

  function order(): string[] {
    const wrapper = shallowMount(AppToolbar, { global: { plugins: [i18n, router] } })
    mounted.push(wrapper)
    const right = wrapper.find('header > div').element
    return [...right.children].map((one) => one.tagName.toLowerCase())
  }
  const tag = (one: { __name?: string | undefined }): string =>
    `${(one.__name ?? '').replace(/(?!^)([A-Z])/g, '-$1').toLowerCase()}-stub`

  it('마법사, 흐름도, 저장, 전체 화면의 순서이고 프로젝트가 없으면 전체 화면만이다', async () => {
    expect(order()).toEqual([tag(FullscreenButton)])
    await useProjectStore().save(await surveyProject(true))
    expect(order()).toEqual(parts.map(tag))
  })

  it('누르는 단추 셋은 테두리가 있고 켜고 끄는 스위치는 없다', async () => {
    await useProjectStore().save(await surveyProject(true))
    const classes = (one: Component, name: string, props = {}): string[] => {
      const wrapper = mount(one, { props, global: { plugins: [i18n, router] } })
      mounted.push(wrapper)
      return wrapper
        .findAll('button')
        .find((b) => (b.attributes('aria-label') ?? b.text()) === t(name))!
        .classes()
    }
    for (const [one, name] of [
      [FlowButton, 'flow.title'],
      [ExportButton, 'project.export'],
      [FullscreenButton, 'shell.fullscreen'],
    ] as const)
      expect(classes(one, name), name).toContain('border-line')
    expect(classes(WizardSwitch, 'wizard.name')).toContain('border-transparent')
    expect(classes(WizardSwitch, 'wizard.name')).not.toContain('border-line')
    expect(classes(WizardSwitch, 'wizard.name', { home: true })).toContain('border-line')
  })

  it('상태 표시줄의 스위치는 글자 없이 그림과 이름표만 갖고, 켜진 동안 마우스를 올려도 꺼진 색이 안 덮인다', async () => {
    const wrapper = mount(WizardSwitch, {
      props: { bar: true },
      global: { plugins: [i18n, router] },
    })
    mounted.push(wrapper)
    const one = wrapper.find('button')
    expect([one.text(), one.attributes('aria-label'), one.attributes('title')]).toEqual([
      '',
      t('wizard.name'),
      t('wizard.name'),
    ])
    const off = ['hover:text-ink', 'hover:bg-surface-sunken']
    expect(one.classes()).toEqual(expect.arrayContaining(off))
    await one.trigger('click')
    expect(one.classes()).toContain('bg-brand-soft')
    expect(one.classes().filter((name) => off.includes(name))).toEqual([])
    await one.trigger('click')
  })
})

describe('대시보드의 요약', () => {
  it('이름을 자르지 않는다 — 좁은 툴바에서 잘린 이름을 읽는 자리다', async () => {
    const file = await surveyProject(true)
    const wrapper = mount(ProjectSummary, {
      props: { file, withName: true },
      global: { plugins: [i18n] },
    })
    mounted.push(wrapper)
    const name = wrapper.find('h2')
    expect(name.text()).toBe(file.document.manifest.name)
    expect(name.classes()).not.toContain('truncate')
  })
})
