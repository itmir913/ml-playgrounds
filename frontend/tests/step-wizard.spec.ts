// @vitest-environment jsdom
/**
 * **마법사 모드** (`open-decisions.md` 125) — 켜면 [다음]만 눌러 데이터에서 예측까지 가고, 끄면 원래 화면이다.
 *
 * 스텝의 제목은 목록(`useStepWizard`의 둘째 인자, 전처리는 `data/kinds.ts`의 `prepSteps`)에, 카드는 화면에 있어
 * **둘이 갈릴 수 있다.** 그래서 화면을 실제로 띄워 스텝마다 그 제목의 카드가 서는지 본다. 폭마다 스위치가 어디에
 * 보이는지는 jsdom이 못 잰다 — 사람 확인이다.
 */

import 'fake-indexeddb/auto'

import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, type Component } from 'vue'
import { createMemoryHistory, createRouter, RouterView, type Router } from 'vue-router'

vi.mock('../src/ml/worker/spawn', () => ({
  spawnTrainingWorker: () => ({
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    postMessage() {},
    terminate() {},
  }),
}))

import WizardSwitch from '../src/components/WizardSwitch.vue'
import { imageEntryPath } from '../src/data/image/canonical'
import { CANONICAL_FORMATS } from '../src/data/image/formats'
import { dataKindFor } from '../src/data/kinds'
import { hashBytes } from '../src/hash'
import { i18n, setLocale } from '../src/i18n'
import { DEFAULT_BACKBONE_ID } from '../src/ml/backbones'
import { readFlag } from '../src/prefs'
import { WIZARD_NEXT_SETTLE_MS } from '../src/limits'
import { IMAGE_DATA_DIR, type ProjectFile } from '../src/project/format'
import { closeStorage } from '../src/project/storage'
import { STEP_IDS } from '../src/router/steps'
import { goToWizardStep, setWizard, wizardStepOf } from '../src/step-wizard'
import { useProjectStore } from '../src/stores/project'
import TabularPanel from '../src/views/data/TabularPanel.vue'
import PortfolioView from '../src/views/PortfolioView.vue'
import PredictView from '../src/views/PredictView.vue'
import PreprocessView from '../src/views/PreprocessView.vue'
import ResultsView from '../src/views/ResultsView.vue'
import TrainView from '../src/views/TrainView.vue'
import { resetDatabase } from './fixtures/database'
import { stubDialogElement } from './fixtures/image-workers'
import { withFeatures } from '@/project/settings'
import { surveyProject } from './fixtures/prep-kind'
import { emptyProjectFile } from './fixtures/project'
import { trainedIrisProject } from './fixtures/trained'

const PREP_STEPS = dataKindFor('tabular')!.prepSteps
const PREVIEW = 'preprocess.previewTitle'
const t = (key: string, params: Record<string, unknown> = {}): string => i18n.global.t(key, params)
const mounted: VueWrapper[] = []
let opened: Router | null = null
/** 지금 주소의 단계. 띄운 화면 그대로면 undefined다. */
const stage = (): unknown => opened?.currentRoute.value.name

async function settle(): Promise<void> {
  for (let round = 0; round < 4; round += 1) {
    await flushPromises()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

const Host = defineComponent({
  render: () => [h(WizardSwitch), h(RouterView)],
})

/** 화면 하나와 스위치를 함께 띄운다. 판은 지연 로딩이라 카드가 설 때까지 기다린다. */
async function open(
  component: Component,
  project: ProjectFile,
  props: Record<string, unknown> = {},
): Promise<VueWrapper> {
  await useProjectStore().save(project)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component, props },
      ...STEP_IDS.map((name) => ({
        path: `/${name}/:projectId`,
        name,
        component: { render: () => null },
      })),
    ],
  })
  await router.push('/')
  opened = router
  const wrapper = mount(Host, { global: { plugins: [i18n, router] }, attachTo: document.body })
  mounted.push(wrapper)
  await vi.waitFor(
    () =>
      expect(
        wrapper.findAll(
          component === PreprocessView
            ? '[data-kind="panel"]'
            : component === PredictView
              ? '[data-kind="wizard-bar"], [data-kind="action-row"]'
              : 'h2, h3, p',
        ).length,
      ).toBeGreaterThan(0),
    { timeout: 10_000 },
  )
  await settle()
  return wrapper
}

const switchOf = (wrapper: VueWrapper) => wrapper.findComponent(WizardSwitch).find('button')
const currentStep = (wrapper: VueWrapper): string | undefined =>
  wrapper.find('nav [aria-current="step"]').exists()
    ? wrapper.find('nav [aria-current="step"]').attributes('aria-label')
    : undefined

/** 지금 보이는 제목들. `v-show`로 감춘 것과 닫힌 대화상자는 뺀다. */
function titles(wrapper: VueWrapper): string[] {
  return wrapper
    .findAll('h2, h3, summary')
    .filter((one) => one.element.closest('dialog') === null && one.isVisible())
    .map((one) => one.text())
}
const has = (wrapper: VueWrapper, key: string): boolean => titles(wrapper).includes(t(key))

/** 전처리의 제목 — 마법사에서는 화면 머리가 세운 스텝 이름부터다. */
function cards(wrapper: VueWrapper): string[] {
  return wrapper
    .findAll('h2')
    .filter((one) => one.element.closest('dialog') === null)
    .map((one) => one.text())
}

/** 동작 자리의 이전·다음. 표의 쪽 넘기기도 낱말이 같아 자리로 가른다. */
function turnButton(wrapper: VueWrapper, key: string) {
  const found = wrapper.findAll('button[data-turn]').filter((one) => one.text() === t(key))
  expect(found, `${key} drawn ${found.length} times`).toHaveLength(1)
  return found[0]!
}
const next = (wrapper: VueWrapper): Promise<void> =>
  turnButton(wrapper, 'common.nextPage').trigger('click')
const shut = (wrapper: VueWrapper, key: string): boolean =>
  (turnButton(wrapper, key).element as HTMLButtonElement).disabled

function press(wrapper: VueWrapper, key: string): Promise<void> {
  const found = wrapper.findAll('button').filter((one) => one.text() === t(key))
  expect(found, `${key} drawn ${found.length} times`).toHaveLength(1)
  return found[0]!.trigger('click')
}

/** 사진 한 장이 든 사진 프로젝트. */
function photoProject(): ProjectFile {
  const base = emptyProjectFile()
  const bytes = new TextEncoder().encode('사진')
  return {
    ...base,
    document: {
      ...base.document,
      manifest: { ...base.document.manifest, dataType: 'image' },
      settings: {
        ...base.document.settings,
        data: {
          dataset: { path: IMAGE_DATA_DIR, canonicalSize: 224, format: 'webp', quality: 0.65 },
          categories: ['개'],
          backboneId: DEFAULT_BACKBONE_ID,
        },
      },
    },
    images: new Map([
      [imageEntryPath('data', hashBytes(bytes), '개', CANONICAL_FORMATS.webp), bytes],
    ]),
  }
}

beforeEach(async () => {
  setActivePinia(createPinia())
  closeStorage()
  await resetDatabase()
  stubDialogElement()
  Element.prototype.scrollIntoView = function noop(): void {}
  document.elementFromPoint = () => null
  await setLocale('ko')
  setWizard(false)
  for (const screen of STEP_IDS) goToWizardStep(screen, null, 0)
})

afterEach(async () => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.innerHTML = ''
  window.localStorage.clear()
  closeStorage()
  await resetDatabase()
})

describe('전처리', () => {
  it('꺼져 있으면 카드가 전부 서고 이전·다음이 없다', async () => {
    const wrapper = await open(PreprocessView, await surveyProject(true))
    const shown = cards(wrapper)
    expect([...PREP_STEPS, PREVIEW].map((one) => t(one)).every((one) => shown.includes(one))).toBe(
      true,
    )
    expect(currentStep(wrapper)).toBeUndefined()
    expect(wrapper.text()).not.toContain(t('common.nextPage'))
    expect(wrapper.findAll(`ul[aria-label="${t('tasks.title')}"]`)).toHaveLength(1)
  })

  it('스텝마다 그 제목의 카드가 선다 — 미리보기는 데이터 전처리와 요약에 함께 선다', async () => {
    setWizard(true)
    const wrapper = await open(PreprocessView, await surveyProject(true))
    const withPreview = ['preprocess.tabular.cleaningTitle', 'preprocess.summaryTitle']
    for (const [index, key] of PREP_STEPS.entries()) {
      const known = [...PREP_STEPS, PREVIEW].map((one) => t(one))
      const expected = withPreview.includes(key) ? [key, PREVIEW] : [key]
      expect(
        cards(wrapper).filter((one) => known.includes(one)),
        `step ${index + 1}`,
      ).toEqual(expected.map((one) => t(one)))
      expect(currentStep(wrapper)).toBe(t(key))
      if (index < PREP_STEPS.length - 1) await next(wrapper)
    }
  })

  it('번호를 누르면 그 스텝으로 가고, 끝에서는 이웃한 단계로 이어진다', async () => {
    setWizard(true)
    const file = await surveyProject(true)
    const { projectId } = file.document.manifest
    const wrapper = await open(PreprocessView, file)
    await wrapper.find(`nav button[aria-label="${t(PREP_STEPS[4]!)}"]`).trigger('click')
    expect(cards(wrapper)[0]).toBe(t(PREP_STEPS[4]!))
    expect(stage()).toBeUndefined()
    await next(wrapper)
    await settle()
    expect(stage()).toBe('train')
    expect(wizardStepOf('train', projectId)).toBe(0)
  })

  it('첫 스텝의 [이전]은 앞 단계의 마지막 스텝이다', async () => {
    setWizard(true)
    const file = await surveyProject(true)
    const wrapper = await open(PreprocessView, file)
    await turnButton(wrapper, 'common.prevPage').trigger('click')
    await settle()
    expect(stage()).toBe('data')
    expect(currentStep(await open(TabularPanel, file, { accept: '.csv' }))).toBe(
      t('data.tabular.previewTitle'),
    )
  })

  it('다음 단계가 잠겼으면 마지막 [다음]이 잠기고 남은 할 일이 선다', async () => {
    setWizard(true)
    const ready = await surveyProject(true)
    const bare: ProjectFile = {
      ...ready,
      document: withFeatures(ready.document, [], '2026-12-19T00:00:00.000Z'),
    }
    const wrapper = await open(PreprocessView, bare)
    const bar = wrapper.find('[data-kind="wizard-bar"]')
    expect(bar.text()).toContain(t('tasks.title'))
    expect(shut(wrapper, 'common.nextPage')).toBe(false)
    await wrapper.find(`nav button[aria-label="${t(PREP_STEPS[4]!)}"]`).trigger('click')
    expect(shut(wrapper, 'common.nextPage')).toBe(true)
  })

  it('누른 단추가 잠기면 초점이 지금 스텝으로 간다', async () => {
    setWizard(true)
    const file = await surveyProject(true)
    goToWizardStep('data', file.document.manifest.projectId, 1)
    const wrapper = await open(TabularPanel, file, { accept: '.csv' })
    ;(turnButton(wrapper, 'common.prevPage').element as HTMLElement).focus()
    await turnButton(wrapper, 'common.prevPage').trigger('click')
    await settle()
    expect(shut(wrapper, 'common.prevPage')).toBe(true)
    expect(document.activeElement?.getAttribute('aria-label')).toBe(t('data.tabular.inspector'))
  })

  it('고를 것이 남은 채로 들어오면 첫 스텝에서 열리고, 다 골랐으면 보던 스텝이다', async () => {
    setWizard(true)
    const ready = await surveyProject(true)
    goToWizardStep('preprocess', ready.document.manifest.projectId, 3)
    expect(currentStep(await open(PreprocessView, ready))).toBe(t(PREP_STEPS[3]!))

    const bare: ProjectFile = {
      ...ready,
      document: withFeatures(ready.document, [], '2026-12-19T00:00:00.000Z'),
    }
    goToWizardStep('preprocess', bare.document.manifest.projectId, 3)
    const wrapper = await open(PreprocessView, bare)
    expect(currentStep(wrapper)).toBe(t(PREP_STEPS[0]!))
    await next(wrapper)
    expect(currentStep(wrapper)).toBe(t(PREP_STEPS[1]!))
  })

  it('초점이 없던 사람에게 초점을 만들지 않고, 번호 줄의 초점은 지금 번호를 따라간다', async () => {
    setWizard(true)
    const wrapper = await open(PreprocessView, await surveyProject(true))
    expect(document.activeElement).toBe(document.body)
    await next(wrapper)
    await settle()
    expect(document.activeElement).toBe(document.body)

    wrapper.find<HTMLElement>('nav [aria-current="step"]').element.focus()
    await next(wrapper)
    await settle()
    expect(document.activeElement?.getAttribute('aria-current')).toBe('step')
  })

  it('켜져 있는 동안 ☑/☐ 줄도 할 일 카드도 없고 바닥 줄 하나다', async () => {
    setWizard(true)
    const wrapper = await open(PreprocessView, await surveyProject(true))
    expect(wrapper.find(`ul[aria-label="${t('tasks.title')}"]`).exists()).toBe(false)
    expect(wrapper.find('[data-kind="task-card"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-kind="wizard-bar"]')).toHaveLength(1)
  })

  it('스텝을 넘겨도 고른 설정이 남는다', async () => {
    setWizard(true)
    const file = await surveyProject(true)
    goToWizardStep('preprocess', file.document.manifest.projectId, 3)
    const wrapper = await open(PreprocessView, file)
    const label = wrapper.findAll('label').find((one) => one.text() === t('scalingMethod.minmax'))!
    await label.find('input').trigger('change')
    await next(wrapper)
    expect(wrapper.findAll('[data-kind="panel"]')[0]!.text()).toContain(t('scalingMethod.minmax'))
  })
})

describe('데이터', () => {
  it('꺼져 있으면 요약과 미리보기가 함께 서고, 켜면 하나씩이다', async () => {
    const wrapper = await open(TabularPanel, await surveyProject(true), { accept: '.csv' })
    const both = (): boolean[] => [
      has(wrapper, 'data.tabular.inspector'),
      has(wrapper, 'data.tabular.previewTitle'),
    ]
    expect(both()).toEqual([true, true])
    await switchOf(wrapper).trigger('click')
    expect(both()).toEqual([true, false])
    await next(wrapper)
    expect(both()).toEqual([false, true])
    expect(currentStep(wrapper)).toBe(t('data.tabular.previewTitle'))
  })

  it('데이터가 없어도 순서의 첫 자리다 — 불러올 때까지 [다음]이 잠기고 할 일이 선다', async () => {
    setWizard(true)
    const wrapper = await open(TabularPanel, emptyProjectFile(), { accept: '.csv' })
    expect(wrapper.text()).toContain(t('data.tabular.emptyReason'))
    expect(wrapper.find('[data-kind="wizard-steps"]').exists()).toBe(false)
    expect(wrapper.find('[data-kind="wizard-bar"]').text()).toContain(t('tasks.datasetReady'))
    expect([shut(wrapper, 'common.prevPage'), shut(wrapper, 'common.nextPage')]).toEqual([
      true,
      true,
    ])
  })
})

describe('학습', () => {
  it('고르는 카드와 추가한 모델이 하나씩 서고, 추가한 수는 고르는 카드에서도 보인다', async () => {
    setWizard(true)
    const wrapper = await open(TrainView, await trainedIrisProject(['knn']))
    const both = (): boolean[] => [
      has(wrapper, 'train.modelsTitle'),
      has(wrapper, 'train.chosenTitle'),
    ]
    expect(both()).toEqual([true, false])
    const count = wrapper.findAll('[role="status"]').map((one) => one.text())
    expect(count.some((one) => /1/.test(one))).toBe(true)
    await next(wrapper)
    expect(both()).toEqual([false, true])
  })

  it('학습을 시작하면 추가한 모델로 간다 — 도는 동안 그 목록이 상태판이다', async () => {
    setWizard(true)
    const wrapper = await open(TrainView, await trainedIrisProject(['knn']))
    expect(currentStep(wrapper)).toBe(t('train.modelsTitle'))
    // 고르는 스텝에는 [학습하기]가 없다. 거기서 할 일은 [다음]이다.
    expect(wrapper.text()).not.toContain(t('train.start'))
    await next(wrapper)
    await press(wrapper, 'train.start')
    await vi.waitFor(() => expect(currentStep(wrapper)).toBe(t('train.chosenTitle')))
    // 연달아 누르던 자리(맨 끝)에 [멈추기]나 [다음]이 들어서지 않는다.
    const last = wrapper.findAll('[data-kind="wizard-bar"] button').at(-1)!
    expect([t('train.start'), t('train.seeResults')]).toContain(last.text())
  })

  it('학습을 마치면 [다음]이 [결과 보기]가 되어 결과의 첫 스텝으로 간다', async () => {
    setWizard(true)
    const file = await trainedIrisProject(['knn'])
    const { projectId } = file.document.manifest
    goToWizardStep('results', projectId, 2)
    const wrapper = await open(TrainView, file)
    await next(wrapper)
    // 맨 오른쪽이 앞으로 가는 단추다. 다시 하는 [학습하기]는 그 왼쪽의 보조다.
    expect(wrapper.findAll('[data-kind="wizard-bar"] button').map((one) => one.text())).toEqual(
      ['common.prevPage', 'train.start', 'train.seeResults'].map((key) => t(key)),
    )
    await press(wrapper, 'train.seeResults')
    await settle()
    expect(stage()).toBe('results')
    expect(wizardStepOf('results', projectId)).toBe(0)
  })
})

describe('결과', () => {
  it('실험을 누르면 점수로, 점수 표의 모델을 누르면 그 모델로 간다', async () => {
    setWizard(true)
    const wrapper = await open(ResultsView, await trainedIrisProject(['knn', 'decision_tree']))
    const at = (): boolean[] =>
      ['results.experimentTitle', 'results.scoreTitle'].map((key) => has(wrapper, key))
    const detail = (): boolean => wrapper.find('.scroll-below-shell').exists()

    expect([...at(), detail()]).toEqual([true, false, false])
    const record = wrapper.find<HTMLElement>('details button')
    record.element.focus()
    await record.trigger('click')
    expect([...at(), detail()]).toEqual([false, true, false])
    // 누른 실험 줄은 감춰졌다. 초점이 지금 번호로 온다.
    await settle()
    expect(document.activeElement?.getAttribute('aria-label')).toBe(t('results.scoreTitle'))
    // 키보드로 서는 자리는 모델 이름이고, 클릭은 줄로 올라간다.
    await wrapper.findAll('tbody tr')[1]!.find('button').trigger('click')
    expect([...at(), detail()]).toEqual([false, false, true])
    expect(currentStep(wrapper)).toBe(t('results.model'))

    // 돌아와도 고른 모델이 남아 있다.
    await turnButton(wrapper, 'common.prevPage').trigger('click')
    expect(wrapper.findAll('tbody tr')[1]!.classes()).toContain('bg-brand-soft')
  })

  it('마법사의 펼침이 원래 화면의 실험 기록 설정을 덮지 않는다', async () => {
    setWizard(true)
    const wrapper = await open(ResultsView, await trainedIrisProject(['knn']))
    const details = wrapper.find('details')
    ;(details.element as HTMLDetailsElement).open = false
    await details.trigger('toggle')
    expect(readFlag('resultsHistoryOpen', true)).toBe(true)
    // 머리글을 눌러도 안 접힌다 — 그 스텝의 카드가 이것 하나다.
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    wrapper.find('summary').element.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)
    await switchOf(wrapper).trigger('click')
    const plain = new MouseEvent('click', { bubbles: true, cancelable: true })
    wrapper.find('summary').element.dispatchEvent(plain)
    expect(plain.defaultPrevented).toBe(false)
  })

  it('학습한 적이 없으면 넘길 것이 없다', async () => {
    setWizard(true)
    await useProjectStore().save(await surveyProject(true))
    const wrapper = mount(ResultsView, { global: { plugins: [i18n] } })
    mounted.push(wrapper)
    expect(wrapper.text()).toContain(t('results.emptyReason'))
    expect(wrapper.text()).not.toContain(t('common.nextPage'))
  })
})

describe('예측', () => {
  it('입력과 답이 하나씩 서고, [예측하기]를 누르면 답으로 간다', async () => {
    setWizard(true)
    const wrapper = await open(PredictView, await trainedIrisProject(['knn']))
    const both = (): boolean[] => [
      has(wrapper, 'predict.tabular.inputTitle'),
      has(wrapper, 'predict.answerTitle'),
    ]
    expect(both()).toEqual([true, false])
    // [예측하기]가 다음 스텝으로 데려간다. [다음]을 함께 두면 예측 없이 빈 답으로 간다.
    expect(wrapper.findAll('button[data-turn]')).toHaveLength(1)
    // 빈 칸뿐이면 답을 낼 모델이 없다. 고칠 자리에 남는다.
    await press(wrapper, 'predict.run')
    await settle()
    expect(both()).toEqual([true, false])
    for (const field of wrapper.findAll('input[type="number"]')) await field.setValue('1')
    await press(wrapper, 'predict.run')
    await settle()
    expect(both()).toEqual([false, true])
    // 두 번 누른 것의 둘째가 같은 자리에 선 [다음]에 떨어진다. 답을 못 본 채 넘어가지 않는다.
    await next(wrapper)
    await settle()
    expect(stage()).toBeUndefined()
    await new Promise((resolve) => setTimeout(resolve, WIZARD_NEXT_SETTLE_MS))
    await next(wrapper)
    await settle()
    expect(stage()).toBe('portfolio')
    // 입력 칸이 안 보이면 그 칸을 채우고 비우는 단추도 없다.
    expect(wrapper.text()).not.toContain(t('predict.tabular.clear'))
  })

  it('파일로 예측하면 나누지 않고, 파일을 고를 때까지 [다음]이 없다', async () => {
    setWizard(true)
    const wrapper = await open(PredictView, await trainedIrisProject(['knn']))
    await wrapper.findAll('input[name="predict-input-mode"]')[1]!.trigger('change')
    await settle()
    expect(wrapper.find('[data-kind="wizard-steps"]').exists()).toBe(false)
    expect(wrapper.findAll('input[name="predict-input-mode"]')).toHaveLength(2)
    expect(wrapper.findAll('[data-kind="wizard-bar"] button').map((one) => one.text())).toEqual(
      ['common.prevPage', 'data.tabular.choose'].map((key) => t(key)),
    )
  })
})

describe('지금 스텝', () => {
  it('같은 프로젝트면 남고, 다른 프로젝트면 처음부터고, 화면끼리 섞이지 않는다', () => {
    goToWizardStep('train', 'a', 1)
    expect(wizardStepOf('train', 'a')).toBe(1)
    expect(wizardStepOf('train', 'b')).toBe(0)
    expect(wizardStepOf('data', 'a')).toBe(0)
  })
})

describe('스위치', () => {
  it('이름이 하나이고, 누르면 모든 화면에 걸려 이 기기에 남는다', async () => {
    const wrapper = await open(PreprocessView, await surveyProject(true))
    const button = switchOf(wrapper)
    expect(button.text()).toBe('마법사 모드')
    expect(button.attributes('aria-pressed')).toBe('false')
    await button.trigger('click')
    expect(button.attributes('aria-pressed')).toBe('true')
    expect(readFlag('wizard', false)).toBe(true)
    const other = await open(TabularPanel, await surveyProject(true), { accept: '.csv' })
    expect(other.find('[data-kind="wizard-bar"]').exists()).toBe(true)
    await button.trigger('click')
    expect(readFlag('wizard', true)).toBe(false)
  })

  it('켜면 스텝의 이름이 화면 제목이 되고, 단계의 이름은 작은 줄로 물러난다', async () => {
    const wrapper = await open(PreprocessView, await surveyProject(true))
    const heading = () => wrapper.find('header h2').text()
    const framed = () => wrapper.find('[data-kind="panel"]').classes().includes('rounded-card')
    expect([heading(), framed()]).toEqual([t('steps.preprocess.label'), true])
    await switchOf(wrapper).trigger('click')
    expect([heading(), framed()]).toEqual([t(PREP_STEPS[0]!), false])
    const header = wrapper.find('header')
    expect(header.text()).toContain(t('steps.preprocess.label'))
    expect(header.find('[data-kind="wizard-steps"]').exists()).toBe(true)
  })

  it('포트폴리오는 순서의 끝이다 — [이전]만 있다', async () => {
    setWizard(true)
    const wrapper = await open(PortfolioView, await trainedIrisProject(['knn']))
    expect(wrapper.findAll('button[data-turn]')).toHaveLength(1)
    await turnButton(wrapper, 'common.prevPage').trigger('click')
    await settle()
    expect(stage()).toBe('predict')
  })

  it('사진은 카드를 나누지 않지만 순서는 끊기지 않는다', async () => {
    setWizard(true)
    const prep = await open(PreprocessView, photoProject())
    expect(useProjectStore().facts.datasetReady, 'the photos are read').toBe(true)
    expect(prep.find('[data-kind="wizard-steps"]').exists()).toBe(false)
    await turnButton(prep, 'common.prevPage').trigger('click')
    await settle()
    expect(stage()).toBe('data')
    const predict = await open(PredictView, photoProject())
    expect(predict.find('[data-kind="wizard-steps"]').exists()).toBe(false)
    // 예측하기 전에는 맨 오른쪽이 [예측하기]다.
    expect(predict.findAll('[data-kind="wizard-bar"] button').at(-1)!.text()).toBe(t('predict.run'))
    expect(predict.findAll('button[data-turn]')).toHaveLength(1)
  })
})

describe('고른 적이 없을 때', () => {
  afterEach(() => vi.resetModules())

  it('꺼져 있다', async () => {
    window.localStorage.clear()
    vi.resetModules()
    const fresh = await import('../src/step-wizard')
    expect(fresh.wizardOn()).toBe(false)
  })
})
