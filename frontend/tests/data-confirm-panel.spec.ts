// @vitest-environment jsdom
/**
 * **파일 확인 조작은 확인 판 안에 선다** (#52, `open-decisions.md` 123 — 목업의 데이터(표) 파일 확인 판).
 *
 * 파일 이름·시트·머리글 여부를 정하는 조작이 동작 바의 `more`가 아니라 본문의 판에 있어야 한다. 바에는
 * [취소]·[이 데이터 사용]만 서고(엄지 바는 주 단추만), 정하는 것과 확정하는 것이 한 화면에 있다.
 * 같은 판의 숫자 칸(`StepFact`)과 작업판(`AppPanel`)의 짜임도 여기서 문다.
 */
import 'fake-indexeddb/auto'

import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import AppPanel from '../src/components/AppPanel.vue'
import StepFact from '../src/components/StepFact.vue'
import StepFacts from '../src/components/StepFacts.vue'
import { i18n, setLocale } from '../src/i18n'
import { newProjectDocument } from '../src/project/create'
import type { ProjectFile } from '../src/project/format'
import { closeStorage } from '../src/project/storage'
import { useProjectStore } from '../src/stores/project'
import TabularPanel from '../src/views/data/TabularPanel.vue'
import { resetDatabase } from './fixtures/database'
import { dropEvent, stubDialogElement } from './fixtures/image-workers'

function emptyTabularProject(): ProjectFile {
  const document = newProjectDocument(
    { name: '표 프로젝트', locale: 'ko', dataType: 'tabular' },
    {
      projectId: '550e8400-e29b-41d4-a716-446655440000',
      createdAt: '2026-09-02T08:00:00.000Z',
      randomState: 42,
    },
  )
  return {
    document,
    models: new Map(),
    images: new Map(),
    attachments: new Map(),
    embeddings: new Map(),
  }
}

beforeEach(async () => {
  setActivePinia(createPinia())
  closeStorage()
  await resetDatabase()
  stubDialogElement()
  await setLocale('ko')
})

afterEach(async () => {
  closeStorage()
  await resetDatabase()
})

describe('데이터(표)의 파일 확인 판', () => {
  async function openFile() {
    await useProjectStore().save(emptyTabularProject())
    const wrapper = mount(TabularPanel, {
      props: { accept: '.csv' },
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    await flushPromises()
    wrapper
      .find('[class*="min-h-full"]')
      .element.dispatchEvent(dropEvent([new File(['키,몸무게\n170,65\n'], 'good.csv')]))
    await vi.waitFor(() => {
      if (!wrapper.text().includes('good.csv')) throw new Error('file has not been opened')
    })
    return wrapper
  }

  it('머리글 여부는 확인 판 안에 있고 동작 바에는 없다', async () => {
    const wrapper = await openFile()
    const label = i18n.global.t('data.tabular.hasHeader')
    const boxes = wrapper.findAll('input[type="checkbox"]')
    expect(boxes).toHaveLength(1)
    expect(boxes[0]!.element.closest('label')?.textContent).toContain(label)
    // 확인 판은 작업판이고, 파일 이름이 그 안에 선다.
    const panel = boxes[0]!.element.closest('[data-kind="panel"]')
    expect(panel, 'the header toggle is in a panel').not.toBeNull()
    expect(panel?.textContent).toContain('good.csv')
    // 동작 바(할 일 카드·단추 줄·엄지 바)에는 이 조작이 없다 — 단추만 있다.
    for (const kind of ['task-card', 'action-row', 'thumb-bar', 'more-row']) {
      for (const bar of wrapper.findAll(`[data-kind="${kind}"]`)) {
        expect(bar.find('input[type="checkbox"]').exists(), `${kind} holds the toggle`).toBe(false)
      }
    }
    const buttons = wrapper
      .findAll('[data-kind="task-card"] button, [data-kind="action-row"] button')
      .map((one) => one.text())
    expect(buttons).toEqual([i18n.global.t('common.cancel'), i18n.global.t('data.tabular.use')])
    wrapper.unmount()
  })

  it('머리글 체크를 끄면 안내 문장이 같은 판 안에 선다', async () => {
    const wrapper = await openFile()
    const note = i18n.global.t('data.tabular.noHeaderNote')
    expect(wrapper.text()).not.toContain(note)
    await wrapper.find('input[type="checkbox"]').setValue(false)
    const panel = wrapper.find('input[type="checkbox"]').element.closest('[data-kind="panel"]')
    expect(panel?.textContent).toContain(note)
    wrapper.unmount()
  })
})

describe('숫자 칸과 작업판', () => {
  it('숫자 칸은 이름(dt)과 값(dd)이고 긴 값은 title로 온전히 말한다', () => {
    const wrapper = mount(StepFacts, {
      slots: {
        default: ['<div data-probe="a"></div>'],
      },
    })
    expect(wrapper.element.tagName).toBe('DL')
    // 칸이 없으면 줄 자체가 비어 보이지 않게 숨는다(`:empty`는 jsdom이 안 그리므로 틀의 클래스를 문다).
    expect(wrapper.classes()).toContain('empty:hidden')
    wrapper.unmount()
    const fact = mount(StepFact, {
      props: { label: '파일 이름', title: 'iris-long-name.csv' },
      slots: { default: 'iris.csv' },
    })
    expect(fact.find('dt').text()).toBe('파일 이름')
    expect(fact.find('dd').text()).toBe('iris.csv')
    expect(fact.find('dd').attributes('title')).toBe('iris-long-name.csv')
    expect(fact.attributes('data-kind')).toBe('fact')
    fact.unmount()
  })

  it('작업판은 제목이 있으면 h3 하나를 그리고, 없으면 그리지 않는다', () => {
    const titled = mount(AppPanel, {
      props: { title: '데이터 요약' },
      slots: { default: '<p>본문</p>' },
    })
    expect(titled.findAll('h3')).toHaveLength(1)
    expect(titled.find('h3').text()).toBe('데이터 요약')
    expect(titled.attributes('data-kind')).toBe('panel')
    const bare = mount(AppPanel, { slots: { default: '<p>본문</p>' } })
    expect(bare.find('h3').exists()).toBe(false)
    titled.unmount()
    bare.unmount()
  })

  it('flow 작업판은 같은 틀을 주되 쌓는 간격을 주지 않는다', () => {
    const frame = 'rounded-card border border-line bg-surface p-4 shadow-card sm:p-5'
    const stacked = mount(AppPanel, { slots: { default: '<p>본문</p>' } })
    const flow = mount(AppPanel, { props: { flow: true }, slots: { default: '<p>본문</p>' } })
    for (const one of [stacked, flow]) {
      expect(one.attributes('data-kind')).toBe('panel')
      expect(one.attributes('class')).toContain(frame)
    }
    expect(stacked.classes()).toEqual(expect.arrayContaining(['flex', 'flex-col', 'gap-4']))
    expect(flow.classes()).not.toContain('gap-4')
    expect(flow.classes()).not.toContain('ink-trim')
    stacked.unmount()
    flow.unmount()
  })
})
