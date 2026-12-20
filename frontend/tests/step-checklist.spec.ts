// @vitest-environment jsdom
/**
 * **할 일 카드의 완료 판정** (2026-09-02 R24 B-8). 카드는 `StepActionBar`가 `step`을 받아 그린다.
 *
 * `every`를 `some`으로 바꿔도 관문이 초록이었다. **여섯 화면이 전부 이 부품을 쓴다** —
 * 하나만 끝나도 "이 단계의 할 일을 모두 마쳤습니다"가 뜬다는 뜻이고, 학생은 안 한
 * 일을 한 것으로 알고 다음 화면으로 간다.
 *
 * **잠금과 같은 사실에서 나온다** — 체크는 다 됐는데 다음 단계가 잠겨 있으면 학생이
 * 고칠 방법이 없다. 그래서 이 스펙은 사실을 손으로 만들지 않고 **프로젝트 파일을
 * 세워** 스토어가 세게 한다.
 */
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'

import StepActionBar from '../src/components/StepActionBar.vue'
import { i18n, setLocale } from '../src/i18n'
import type { ProjectFile } from '../src/project/format'
import { useProjectStore } from '../src/stores/project'
import { projectFile } from './fixtures/project'

const ALL_DONE = '이 단계의 할 일을 모두 마쳤습니다.'

/** 타깃과 특성 중 무엇이 정해졌는지를 바꾼 표 프로젝트. */
function tabularWith({ features }: { features: string[] }): ProjectFile {
  const file = projectFile()
  return {
    ...file,
    document: {
      ...file.document,
      settings: { ...file.document.settings, data: { ...file.document.settings.data, features } },
    },
  }
}

function mountChecklist(file: ProjectFile) {
  useProjectStore().file = file
  return mount(StepActionBar, { props: { step: 'preprocess' }, global: { plugins: [i18n] } })
}

beforeEach(async () => {
  setActivePinia(createPinia())
  await setLocale('ko')
})

describe('R24 B-8: "all done" means all of them', () => {
  it('two of three done: the list stands and nothing says it is finished', () => {
    const wrapper = mountChecklist(tabularWith({ features: [] }))

    // 이름에는 대시보드 잠김 칸을 위한 폭 없는 공백이 있다(`locales.spec.ts` "잠김 이유는 끊을 자리…").
    const shown = wrapper.text().replaceAll('\u200b', '')
    expect(shown).toContain('기계학습 유형 선택하기')
    expect(shown).toContain('타깃(Target) 선택하기')
    expect(shown).toContain('특성(Feature) 선택하기')
    // 끝난 것 둘에 체크가 있고, 안 끝난 것 하나에 빈 칸이 있다.
    expect(wrapper.text()).toContain('☑')
    expect(wrapper.text()).toContain('☐')
    expect(wrapper.text()).not.toContain(ALL_DONE)
    // 카드의 문장과 원 안의 차례는 **안 끝난 첫 일**이다.
    const card = wrapper.find('[data-kind="task-card"]')
    expect(card.text().replaceAll('\u200b', '')).toContain('특성(Feature) 선택하기')
    expect(card.text()).not.toContain('타깃')
    expect(card.find('[aria-hidden="true"]').text()).toBe('3')
    expect(card.classes()).not.toContain('border-positive')
  })

  /** 목록이 유형의 카드 위에 있어, 한 줄이 빠지면 좁은 화면에서 누른 카드가 올라간다 (`open-decisions.md` 126). */
  it('clustering keeps the place of the dropped target, but not its words', () => {
    const base = tabularWith({ features: ['꽃받침'] })
    const { document } = base
    const wrapper = mountChecklist({
      ...base,
      document: { ...document, manifest: { ...document.manifest, taskType: 'clustering' } },
    })
    const [held, ...rest] = wrapper.findAll('li[aria-hidden="true"]')
    expect(rest).toHaveLength(0)
    expect(wrapper.find('ul').classes()).toContain('max-md:flex-col')
    expect(held!.classes()).toEqual(expect.arrayContaining(['invisible', 'md:hidden']))
    expect(wrapper.findAll('li:not([aria-hidden])')).toHaveLength(2)
  })

  it('all done: it says so', () => {
    const wrapper = mountChecklist(tabularWith({ features: ['꽃받침'] }))

    expect(wrapper.text()).not.toContain('☐')
    expect(wrapper.text()).toContain(ALL_DONE)
    const card = wrapper.find('[data-kind="task-card"]')
    expect(card.find('[aria-hidden="true"]').text()).toBe('✓')
    expect(card.classes()).toContain('border-positive')
    // 끝난 일은 목록에 남는다 - 무엇을 마쳤는지가 보인다.
    expect(wrapper.findAll('li')).toHaveLength(3)
  })
})
