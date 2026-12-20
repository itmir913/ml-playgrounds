// @vitest-environment jsdom
/**
 * **동작 바가 폭과 단계에 따라 어디에 그려지는가** (`open-decisions.md` 59·123, architecture.md §8.13.1).
 *
 * `ui-rules.spec.ts`의 *"동작 바는 lg 이상에서 위에 붙고, …"*는 템플릿 표기를 센다. 여기서는 바를 실제로
 * 띄워 단추가 어느 상자에 서는지, 같은 단추가 두 벌 서지 않는지를 본다. 폭은 `matchMedia`를 흉내 낸다 —
 * jsdom은 레이아웃을 안 하므로 붙어 보이는지, 겹치는지는 사람 확인이다.
 */

import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, onBeforeUnmount, onMounted } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import StepActionBar from '../src/components/StepActionBar.vue'
import { i18n, setLocale } from '../src/i18n'
import type { StepId } from '../src/router/steps'
import { useProjectStore } from '../src/stores/project'
import { projectFile } from './fixtures/project'

let wide = true
const listeners = new Set<() => void>()

/** 폭을 바꾸고 매체 질의의 감시자를 깨운다. */
async function resize(next: boolean): Promise<void> {
  wide = next
  for (const listener of listeners) listener()
  await nextTick()
}

const SLOTS = {
  default: '<button data-probe="fill">채우기</button>',
  end: '<button data-probe="end">결론</button>',
  more: '<button data-probe="more">거들기</button>',
  below: '<p data-probe="status">상태</p>',
}

function bar(step?: StepId, slots: Record<string, string> = SLOTS) {
  return mount(StepActionBar, {
    props: step === undefined ? {} : { step },
    slots,
    global: { plugins: [i18n] },
    attachTo: document.body,
  })
}

/** 문자열이 아닌 슬롯 — 감싼 화면이 그대로 넘긴다. */
const slots = {
  default: () => h('button', { 'data-probe': 'fill' }),
  end: () => h('button', { 'data-probe': 'end' }),
  below: () => h('p', { 'data-probe': 'status' }),
}
const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/', component: { render: () => null } }],
})

type Bar = ReturnType<typeof bar>

/** 그 단추가 선 상자의 종류. 두 벌이면 던진다. */
function home(wrapper: Bar, probe: string): string {
  const found = wrapper.findAll(`[data-probe="${probe}"]`)
  expect(found, `${probe} drawn ${found.length} times`).toHaveLength(1)
  return found[0]!.element.closest('[data-kind]')?.getAttribute('data-kind') ?? 'none'
}

const rootVar = (name: string): string => document.documentElement.style.getPropertyValue(name)

beforeEach(async () => {
  setActivePinia(createPinia())
  await setLocale('ko')
  wide = true
  listeners.clear()
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return wide
    },
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('할 일이 없는 화면', () => {
  it('넓으면 단추 줄 하나에 전부 선다 — more, 채우기, 결론의 순서다', () => {
    const wrapper = bar()
    for (const probe of ['fill', 'end', 'more', 'status']) {
      expect(home(wrapper, probe)).toBe('action-row')
    }
    expect(wrapper.findAll('button').map((one) => one.attributes('data-probe'))).toEqual([
      'more',
      'fill',
      'end',
    ])
    expect(wrapper.find('[data-kind="thumb-bar"]').exists()).toBe(false)
    expect(wrapper.find('[data-kind="task-card"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('좁으면 채우기와 결론은 엄지 바에, more는 본문에, 상태는 엄지 바의 아래 행에 선다', () => {
    wide = false
    const wrapper = bar()
    expect(home(wrapper, 'fill')).toBe('thumb-bar')
    expect(home(wrapper, 'end')).toBe('thumb-bar')
    expect(home(wrapper, 'status')).toBe('thumb-bar')
    expect(home(wrapper, 'more')).toBe('more-row')
    const actions = wrapper.find('[data-thumb-actions]')
    expect(actions.findAll('button').map((one) => one.attributes('data-probe'))).toEqual([
      'fill',
      'end',
    ])
    expect(actions.find('[data-probe="status"]').exists()).toBe(false)
    expect(wrapper.find('[data-kind="action-row"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('단추가 없으면 엄지 바의 단추 칸에 아무것도 없다 — CSS가 바를 걷는 조건이다', () => {
    wide = false
    const wrapper = bar(undefined, {})
    const actions = wrapper.find('[data-thumb-actions]')
    expect(actions.element.children).toHaveLength(0)
    expect(actions.element.textContent).toBe('')
    expect(wrapper.find('[data-kind="more-row"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('단추 없이 상태만 있으면 바가 남는다 — 단추 칸은 비고 상태 줄이 차 있다', () => {
    wide = false
    const wrapper = bar(undefined, { below: SLOTS.below })
    expect(wrapper.find('[data-thumb-actions]').element.children).toHaveLength(0)
    expect(home(wrapper, 'status')).toBe('thumb-bar')
    // 걷는 규칙(`thumb-bar`)은 이 줄이 차 있는지를 본다 — ui-rules.spec.ts가 CSS를 문다.
    const below = wrapper.find('[data-bar-below]')
    expect(wrapper.findAll('[data-bar-below]')).toHaveLength(1)
    expect(below.element.children.length).toBeGreaterThan(0)
    wrapper.unmount()
  })

  it('할 일이 없는 단계는 step을 줘도 카드가 없다', () => {
    useProjectStore().file = projectFile()
    const wrapper = bar('results')
    expect(wrapper.find('[data-kind="task-card"]').exists()).toBe(false)
    expect(home(wrapper, 'end')).toBe('action-row')
    wrapper.unmount()
  })
})

describe('할 일이 있는 단계', () => {
  beforeEach(() => {
    useProjectStore().file = projectFile()
  })

  it('넓으면 단추와 상태가 카드 안에 선다', () => {
    const wrapper = bar('preprocess')
    for (const probe of ['fill', 'end', 'more', 'status']) {
      expect(home(wrapper, probe)).toBe('task-card')
    }
    expect(wrapper.find('[data-kind="action-row"]').exists()).toBe(false)
    expect(wrapper.find('[data-kind="thumb-bar"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('좁으면 카드에는 단추가 없고 엄지 바에 선다', () => {
    wide = false
    const wrapper = bar('preprocess')
    expect(wrapper.findAll('[data-kind="task-card"]')).toHaveLength(1)
    expect(wrapper.find('[data-kind="task-card"] button').exists()).toBe(false)
    expect(home(wrapper, 'end')).toBe('thumb-bar')
    expect(home(wrapper, 'status')).toBe('thumb-bar')
    expect(home(wrapper, 'more')).toBe('more-row')
    wrapper.unmount()
  })

  it('폭이 바뀌면 단추가 옮겨 서고, 여전히 한 벌이다', async () => {
    const wrapper = bar('preprocess')
    await resize(false)
    expect(home(wrapper, 'end')).toBe('thumb-bar')
    await resize(true)
    expect(home(wrapper, 'end')).toBe('task-card')
    wrapper.unmount()
    expect(listeners.size, 'media listener left behind').toBe(0)
  })
})

describe('슬롯은 폭을 넘어도 다시 마운트되지 않는다', () => {
  /** 다시 마운트되면 `AppButton`의 지역 진행 상태·포커스·열린 팝오버가 사라진다. */
  it('lg 경계를 오가도 슬롯 컴포넌트는 한 번만 마운트된다', async () => {
    const mounted = vi.fn()
    const unmounted = vi.fn()
    const Probe = defineComponent({
      props: { name: { type: String, required: true } },
      setup(props) {
        onMounted(() => mounted(props.name))
        onBeforeUnmount(() => unmounted(props.name))
        return () => h('button', { 'data-probe': props.name }, props.name)
      },
    })
    const wrapper = mount(StepActionBar, {
      slots: {
        default: () => h(Probe, { name: 'fill' }),
        end: () => h(Probe, { name: 'end' }),
        more: () => h(Probe, { name: 'more' }),
        below: () => h(Probe, { name: 'status' }),
      },
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    await nextTick()
    expect(mounted).toHaveBeenCalledTimes(4)
    await resize(false)
    await resize(true)
    await resize(false)
    expect(mounted).toHaveBeenCalledTimes(4)
    expect(unmounted).not.toHaveBeenCalled()
    for (const probe of ['fill', 'end', 'more', 'status']) home(wrapper, probe)
    wrapper.unmount()
  })
})

describe('갱신은 이미 선 상자를 옮기지 않는다', () => {
  /** 카드 없는 넓은 줄은 below 자리가 첫 자식이다. 길이 견줌이 틀려 상자를 다시 붙이면 포커스·도는 표시가 끊긴다. */
  it('below가 있는 카드 없는 넓은 폭에서 갱신해도 단추 상자가 옮겨지지 않는다', async () => {
    await resize(true)
    const wrapper = bar()
    await nextTick()
    const button = wrapper.find('[data-probe="fill"]').element as HTMLElement
    const holder = button.closest('[data-slot-holder]')!
    const parent = holder.parentElement
    expect(wrapper.find('[data-bar-below] [data-probe="status"]').text()).toBe('상태')
    button.focus()
    const moves = vi.fn()
    const watcher = new MutationObserver(moves)
    watcher.observe(document.body, { childList: true, subtree: true })
    wrapper.vm.$forceUpdate()
    await nextTick()
    await nextTick()
    watcher.disconnect()
    expect(moves).not.toHaveBeenCalled()
    expect(holder.parentElement).toBe(parent)
    expect(document.activeElement).toBe(button)
    wrapper.unmount()
  })
})

describe('폭을 넘을 때 포커스', () => {
  /** 브라우저는 노드를 옮기면 포커스를 놓는다. 상자를 옮긴 뒤 돌려줘야 키보드 사용자가 길을 잃지 않는다. */
  it('포커스가 있던 단추는 lg 경계를 넘어도 포커스를 지킨다', async () => {
    await resize(true)
    const wrapper = bar()
    await nextTick()
    const button = wrapper.find('[data-probe="fill"]').element as HTMLElement
    button.focus()
    expect(document.activeElement).toBe(button)
    await resize(false)
    expect(wrapper.find('[data-probe="fill"]').element).toBe(button)
    expect(document.activeElement).toBe(button)
    await resize(true)
    expect(document.activeElement).toBe(button)
    wrapper.unmount()
  })
})

describe('마법사의 바닥 줄', () => {
  const wizard = {
    screen: 'train',
    steps: ['tasks.algorithmsChosen', 'tasks.trainingDone'],
    step: 1,
    at: 'tasks.trainingDone',
    hint: undefined,
    shows: () => true,
    go: () => {},
    turn: () => {},
  } as const

  /** 좁은 칸과 넓은 칸이 이름을 나눠 쓰면, 줄일 때 나중에 지워지는 쪽이 새 자리를 지운다. */
  it('lg 경계를 오가도 말과 단추가 바닥 줄에 남는다', async () => {
    const wrapper = mount(
      { render: () => h('div', [h(StepActionBar, { wizard, endIsNext: true }, slots)]) },
      { global: { plugins: [i18n, router] }, attachTo: document.body },
    )
    await nextTick()
    await nextTick()
    const homes = (): (string | undefined)[] =>
      ['status', 'fill', 'end'].map((probe) => {
        const found = document.querySelectorAll(`[data-probe="${probe}"]`)
        expect(found, probe).toHaveLength(1)
        return found[0]!.closest('[data-kind]')?.getAttribute('data-kind') ?? undefined
      })
    const all = ['wizard-bar', 'wizard-bar', 'wizard-bar']
    expect(homes()).toEqual(all)
    for (const next of [false, true, false]) {
      await resize(next)
      await nextTick()
      expect(homes(), next ? 'wide' : 'narrow').toEqual(all)
    }
    wrapper.unmount()
  })
})

describe('덮는 높이', () => {
  /** 안 치우면 그 값이 문서에 남아 다음 화면의 도착 지점이 없는 바를 비켜선다. */
  it('내놓고, 떠날 때 치운다', () => {
    const wrapper = bar()
    expect(rootVar('--step-bar-height'), 'top height not published').not.toBe('')
    expect(rootVar('--thumb-bar-h'), 'bottom height not published').not.toBe('')
    wrapper.unmount()
    expect(rootVar('--step-bar-height'), 'top height left behind').toBe('')
    expect(rootVar('--thumb-bar-h'), 'bottom height left behind').toBe('')
  })

  it('좁은 폭에서는 위를 덮지 않는다', async () => {
    useProjectStore().file = projectFile()
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(80)
    const wrapper = bar('preprocess')
    expect(rootVar('--step-bar-height')).toBe('80px')
    expect(rootVar('--thumb-bar-h')).toBe('0px')
    await resize(false)
    await nextTick()
    expect(rootVar('--step-bar-height')).toBe('0px')
    expect(rootVar('--thumb-bar-h')).toBe('80px')
    wrapper.unmount()
    height.mockRestore()
  })
})
