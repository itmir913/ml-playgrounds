// @vitest-environment jsdom
/**
 * **마법사 모드** (`open-decisions.md` 125) — 켜면 [다음]만 눌러 데이터에서 예측까지 가고, 끄면 원래 화면이다.
 *
 * 스텝의 제목은 등록부(`wizard-steps.ts`, 종류마다 다른 것은 `data/kinds.ts`의 `wizardSteps`)에, 카드는 화면에
 * **둘이 갈릴 수 있다.** 그래서 화면을 실제로 띄워 스텝마다 그 제목의 카드가 서는지 본다. 폭마다 스위치가 어디에
 * 보이는지는 jsdom이 못 잰다 — 사람 확인이다.
 */

import 'fake-indexeddb/auto'

import { flushPromises, mount, shallowMount, type VueWrapper } from '@vue/test-utils'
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

import AppStatusBar from '../src/components/AppStatusBar.vue'
import AppToolbar from '../src/components/AppToolbar.vue'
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
import { focusWaits, goToWizardStep, setWizard, wizardStepOf } from '../src/step-wizard'
import { useProjectStore } from '../src/stores/project'
import TabularPanel from '../src/views/data/TabularPanel.vue'
import PortfolioView from '../src/views/PortfolioView.vue'
import PredictView from '../src/views/PredictView.vue'
import PreprocessView from '../src/views/PreprocessView.vue'
import ProjectHomeView from '../src/views/ProjectHomeView.vue'
import ResultsView from '../src/views/ResultsView.vue'
import ColumnPicker from '../src/views/preprocess/ColumnPicker.vue'
import TrainView from '../src/views/TrainView.vue'
import { resetDatabase } from './fixtures/database'
import { stubDialogElement } from './fixtures/image-workers'
import { tabularDataOf, type TaskType } from '@/project/schema'
import { wizardStepsFor } from '@/wizard-steps'
import {
  withFeatures,
  withHyperparameter,
  withPreprocessingReplaced,
  withSelectedAlgorithms,
  withTarget,
  withTaskType,
} from '@/project/settings'
import { surveyProject, tabularProjectFrom } from './fixtures/prep-kind'
import { emptyProjectFile } from './fixtures/project'
import { trainedIrisProject } from './fixtures/trained'

const prepSteps = (taskType?: TaskType): readonly string[] =>
  wizardStepsFor('preprocess', dataKindFor('tabular'), taskType).map((one) => one.key)
const PREP_STEPS = prepSteps()
const CLEANING = 'preprocess.tabular.cleaningTitle'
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
  // 유형 카드는 종류의 판보다 먼저 선다.
  await vi.dynamicImportSettled()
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
  for (const screen of STEP_IDS) goToWizardStep(screen, null, undefined)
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
    const whole = [
      'preprocess.tabular.columnsTitle',
      'train.taskTitle',
      'preprocess.tabular.sampleTitle',
      'preprocess.testDataTitle',
      CLEANING,
      'preprocess.summaryTitle',
      PREVIEW,
    ]
    expect(whole.map((one) => t(one)).filter((one) => !shown.includes(one))).toEqual([])
    // 타깃과 특성은 한 표에서 고른다. 열 카드는 마법사의 것이다.
    expect(wrapper.findAll('table input[type="radio"]').length).toBeGreaterThan(1)
    expect(wrapper.find('[data-kind="column-cards"]').exists()).toBe(false)
    expect(currentStep(wrapper)).toBeUndefined()
    expect(wrapper.text()).not.toContain(t('common.nextPage'))
    expect(wrapper.findAll(`ul[aria-label="${t('tasks.title')}"]`)).toHaveLength(1)
  })

  it('꺼진 화면에서도 유형을 고르기 전에는 타깃만 이유와 함께 잠긴다', async () => {
    const ready = await surveyProject(true)
    const manifest = { ...ready.document.manifest }
    delete manifest.taskType
    const wrapper = await open(PreprocessView, {
      ...ready,
      document: { ...ready.document, manifest },
    })
    const picker = wrapper.findComponent(ColumnPicker)
    const inputs = (type: string): boolean[] =>
      picker
        .findAll<HTMLInputElement>(`tbody input[type="${type}"]`)
        .map((one) => one.element.disabled)
    const reason = t('tasks.lockedBy', { task: t('tasks.taskTypeChosen') })
    expect(inputs('radio').length).toBeGreaterThan(1)
    expect(inputs('radio')).not.toContain(false)
    expect(inputs('checkbox')).toContain(false)
    expect(picker.text()).toContain(reason)
    // 잠금을 건너 불려도 안 바뀐다.
    const target = () => tabularDataOf(useProjectStore().file!.document)?.target
    const was = target()
    const names = picker
      .findAll('tbody input[type="radio"]')
      .map((one) => one.attributes('aria-label'))
    picker.vm.$emit(
      'pickTarget',
      names.find((one) => one !== was)!,
    )
    await settle()
    expect(target()).toBe(was)

    useProjectStore().update((live) => ({
      ...live,
      document: withTaskType(live.document, 'classification', '2026-12-20T00:00:00.000Z'),
    }))
    await settle()
    expect(inputs('radio')).not.toContain(true)
    expect(picker.text()).not.toContain(reason)
  })

  it('스텝마다 그 제목의 카드가 선다 — 미리보기는 데이터 전처리에 함께 선다', async () => {
    setWizard(true)
    const wrapper = await open(PreprocessView, await surveyProject(true))
    for (const [index, key] of PREP_STEPS.entries()) {
      const known = [...PREP_STEPS, PREVIEW].map((one) => t(one))
      const expected = [key]
      expect(
        cards(wrapper).filter((one) => known.includes(one)),
        `step ${index + 1}`,
      ).toEqual(expected.map((one) => t(one)))
      expect(currentStep(wrapper)).toBe(t(key))
      // 미리보기에 제목이 있어 정리하기 묶음에도 선다. 화면 제목의 아래라 한 단계 낮다.
      if (key === CLEANING) {
        const under = wrapper.findAll('[data-kind="panel"] h3').map((one) => one.text())
        expect(under).toEqual(expect.arrayContaining([t(CLEANING), t(PREVIEW)]))
      }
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
    expect(wizardStepOf('train', projectId)).toBeUndefined()
  })

  it('첫 스텝의 [이전]은 앞 단계의 마지막 스텝이다', async () => {
    setWizard(true)
    const file = await surveyProject(true)
    const wrapper = await open(PreprocessView, file)
    await turnButton(wrapper, 'common.prevPage').trigger('click')
    await settle()
    expect(stage()).toBe('data')
    expect(currentStep(await open(TabularPanel, file, { accept: '.csv' }))).toBe(
      t('data.tabular.inspector'),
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
    // 그 할 일의 스텝에서는 화면 제목이 이미 같은 말이다.
    expect(bar.text()).not.toContain(t('tasks.title'))
    expect(shut(wrapper, 'common.nextPage')).toBe(false)
    await wrapper.find(`nav button[aria-label="${t(PREP_STEPS[4]!)}"]`).trigger('click')
    expect(bar.text()).toContain(t('tasks.featuresChosen'))
    expect(shut(wrapper, 'common.nextPage')).toBe(true)
  })

  it('누른 단추가 잠기면 초점이 지금 스텝으로 간다', async () => {
    setWizard(true)
    const file = await surveyProject(true)
    goToWizardStep('data', file.document.manifest.projectId, 'data.tabular.inspector')
    const wrapper = await open(TabularPanel, file, { accept: '.csv' })
    ;(turnButton(wrapper, 'common.prevPage').element as HTMLElement).focus()
    await turnButton(wrapper, 'common.prevPage').trigger('click')
    await settle()
    expect(shut(wrapper, 'common.prevPage')).toBe(true)
    expect(document.activeElement?.getAttribute('aria-label')).toBe(t('data.tabular.previewTitle'))
  })

  it('고를 것이 남은 채로 들어오면 그 할 일의 스텝에서 열리고, 다 골랐으면 보던 스텝이다', async () => {
    setWizard(true)
    const ready = await surveyProject(true)
    goToWizardStep('preprocess', ready.document.manifest.projectId, PREP_STEPS[3])
    expect(currentStep(await open(PreprocessView, ready))).toBe(t(PREP_STEPS[3]!))

    const bare: ProjectFile = {
      ...ready,
      document: withFeatures(ready.document, [], '2026-12-19T00:00:00.000Z'),
    }
    goToWizardStep('preprocess', bare.document.manifest.projectId, PREP_STEPS[3])
    const wrapper = await open(PreprocessView, bare)
    // 타깃은 골랐고 특성이 남았다.
    expect(currentStep(wrapper)).toBe(t(PREP_STEPS[2]!))
    await next(wrapper)
    expect(currentStep(wrapper)).toBe(t(PREP_STEPS[3]!))
  })

  it('누른 [다음]이 결론으로 바뀌어 사라져도 초점이 지금 스텝으로 간다', async () => {
    setWizard(true)
    const wrapper = await open(TrainView, await surveyProject(true))
    ;(turnButton(wrapper, 'common.nextPage').element as HTMLElement).focus()
    await next(wrapper)
    await settle()
    expect(wrapper.findAll('button[data-turn]'), 'the next button is gone').toHaveLength(1)
    expect(currentStep(wrapper)).toBe(t('tasks.trainingDone'))
    expect(document.activeElement?.getAttribute('aria-label')).toBe(t('tasks.trainingDone'))
  })

  it('단계를 넘으면 초점이 새 화면의 지금 스텝으로 이어지고, 초점이 없었으면 안 만든다', async () => {
    setWizard(true)
    const file = await surveyProject(true)
    for (const held of [true, false]) {
      const wrapper = await open(PreprocessView, file)
      await wrapper.find(`nav button[aria-label="${t(CLEANING)}"]`).trigger('click')
      if (held) (turnButton(wrapper, 'common.nextPage').element as HTMLElement).focus()
      await next(wrapper)
      await settle()
      expect(stage()).toBe('train')
      wrapper.unmount()
      mounted.splice(mounted.indexOf(wrapper), 1)
      const train = await open(TrainView, file)
      const now = train.find('nav [aria-current="step"]').element
      expect(document.activeElement === now, held ? 'carried' : 'not made').toBe(held)
      goToWizardStep('train', file.document.manifest.projectId, undefined)
    }
  })

  it('이동이 막혔으면 넘길 초점도 없다', async () => {
    setWizard(true)
    const file = await surveyProject(true)
    const wrapper = await open(PreprocessView, file)
    await wrapper.find(`nav button[aria-label="${t(CLEANING)}"]`).trigger('click')
    opened!.beforeEach(() => false)
    ;(turnButton(wrapper, 'common.nextPage').element as HTMLElement).focus()
    await next(wrapper)
    await settle()
    expect(stage()).toBeUndefined()
    expect(focusWaits()).toBe(false)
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
    goToWizardStep('preprocess', file.document.manifest.projectId, CLEANING)
    const wrapper = await open(PreprocessView, file)
    const label = wrapper.findAll('label').find((one) => one.text() === t('scalingMethod.minmax'))!
    await label.find('input').trigger('change')
    await turnButton(wrapper, 'common.prevPage').trigger('click')
    await next(wrapper)
    const again = wrapper.findAll('label').find((one) => one.text() === t('scalingMethod.minmax'))!
    expect((again.find('input').element as HTMLInputElement).checked).toBe(true)
  })

  it('군집화에는 타깃 스텝이 없다 — 유형을 고르기 전에는 있다', () => {
    expect(prepSteps('clustering')).toEqual(
      PREP_STEPS.filter((one) => one !== 'tasks.targetChosen'),
    )
    expect(prepSteps('regression')).toEqual(PREP_STEPS)
    expect(PREP_STEPS.slice(0, 2)).toEqual(['tasks.taskTypeChosen', 'tasks.targetChosen'])
    expect(PREP_STEPS.length).toBeLessThanOrEqual(5)
  })

  it('유형 카드는 무엇을 하는지 말하고, 고르면 다음에 타깃이 열린다 — 군집화면 타깃이 없다', async () => {
    setWizard(true)
    const ready = await surveyProject(true)
    const manifest = { ...ready.document.manifest }
    delete manifest.taskType
    const document = withTarget(ready.document, undefined, '2026-12-20T00:00:00.000Z')
    const wrapper = await open(PreprocessView, { ...ready, document: { ...document, manifest } })
    const pick = (type: string) =>
      wrapper
        .findAll(`[role="group"][aria-label="${t('train.taskTitle')}"] button`)
        .find((one) => one.text().startsWith(t(`taskTypes.${type}`)))!
        .trigger('click')
    const inputs = () => wrapper.findAll<HTMLInputElement>('[data-kind="column-cards"] input')
    expect(currentStep(wrapper)).toBe(t('tasks.taskTypeChosen'))
    expect(wrapper.text()).toContain(t('wizard.taskType.classification'))

    // 건너뛰면 타깃만 이유와 함께 잠기고, 특성은 열려 있다.
    await next(wrapper)
    expect(inputs().every((one) => one.element.disabled)).toBe(true)
    expect(wrapper.text()).toContain(t('tasks.lockedBy', { task: t('tasks.taskTypeChosen') }))
    await inputs()[0]!.trigger('change')
    await settle()
    expect(useProjectStore().facts.targetChosen).toBe(false)
    await next(wrapper)
    expect(inputs().every((one) => !one.element.disabled)).toBe(true)
    // 데이터 양과 테스트 데이터도 타깃이 아니라 유형을 먼저 고르라고 한다.
    await next(wrapper)
    expect(wrapper.text()).not.toContain(t('preprocess.tabular.sampleNeedsTarget'))
    expect(wrapper.text()).not.toContain(t('preprocess.tabular.testDataNeedsTarget'))
    const first = t('tasks.lockedBy', { task: t('tasks.taskTypeChosen') })
    expect(wrapper.text().split(first)).toHaveLength(3)
    await turnButton(wrapper, 'common.prevPage').trigger('click')

    await turnButton(wrapper, 'common.prevPage').trigger('click')
    await turnButton(wrapper, 'common.prevPage').trigger('click')
    await pick('classification')
    await settle()
    expect(currentStep(wrapper)).toBe(t('tasks.taskTypeChosen'))
    await next(wrapper)
    expect(currentStep(wrapper)).toBe(t('tasks.targetChosen'))
    expect(inputs().every((one) => !one.element.disabled)).toBe(true)

    await turnButton(wrapper, 'common.prevPage').trigger('click')
    await pick('clustering')
    await settle()
    await next(wrapper)
    expect(currentStep(wrapper)).toBe(t('tasks.featuresChosen'))
    expect(inputs().every((one) => !one.element.disabled)).toBe(true)
  })

  it('타깃은 라디오 카드 하나이고, 눌러도 스텝이 안 넘어가며 [다음]은 타깃 없이도 열려 있다', async () => {
    setWizard(true)
    const ready = await surveyProject(true)
    const bare: ProjectFile = {
      ...ready,
      document: withTarget(ready.document, undefined, '2026-12-20T00:00:00.000Z'),
    }
    const wrapper = await open(PreprocessView, bare)
    expect(currentStep(wrapper)).toBe(t(PREP_STEPS[1]!))
    expect(shut(wrapper, 'common.nextPage')).toBe(false)
    const radios = wrapper.findAll('[data-kind="column-cards"] input')
    expect(new Set(radios.map((one) => one.attributes('type')))).toEqual(new Set(['radio']))
    expect(new Set(radios.map((one) => one.attributes('name'))).size).toBe(1)
    await radios[0]!.trigger('change')
    await settle()
    expect(useProjectStore().facts.targetChosen).toBe(true)
    expect(wrapper.find('[data-kind="wizard-bar"] [role="status"]').text()).toContain(
      radios[0]!.attributes('aria-label'),
    )
    expect(currentStep(wrapper)).toBe(t(PREP_STEPS[1]!))
  })

  it('특성 스텝에서 타깃인 열은 이유와 함께 잠긴 카드로 남고, 고른 수는 바닥 줄에 선다', async () => {
    setWizard(true)
    const file = await surveyProject(true)
    goToWizardStep('preprocess', file.document.manifest.projectId, PREP_STEPS[2])
    const wrapper = await open(PreprocessView, file)
    const boxes = wrapper.findAll('[data-kind="column-cards"] label')
    const shutCards = boxes.filter((one) => one.find('input').attributes('disabled') !== undefined)
    expect(shutCards).toHaveLength(1)
    expect(shutCards[0]!.text()).toContain(t('preprocess.tabular.roleTarget'))
    expect(wrapper.find('[data-kind="wizard-bar"] [role="status"]').text()).not.toBe('')
    await press(wrapper, 'preprocess.tabular.clearAll')
    await settle()
    expect(useProjectStore().facts.featuresChosen).toBe(false)
    expect(wrapper.find('[data-kind="wizard-bar"] [role="status"]').exists()).toBe(false)
  })

  it('열마다 바꾼 인코딩이 있으면 데이터 전처리 스텝이 말한다', async () => {
    setWizard(true)
    const rows = Array.from({ length: 20 }, (_, at) =>
      [at % 2 ? '음악' : '체육', at, at * 2].join(),
    )
    const csv = new TextEncoder().encode(['동아리,키,점수', ...rows].join('\n'))
    const file = await tabularProjectFrom(csv, '동아리.csv', {
      taskType: 'regression',
      target: '점수',
      features: ['동아리', '키'],
      preprocessing: { categoricalEncoding: 'onehot' },
    })
    const data = tabularDataOf(file.document)!
    const edited: ProjectFile = {
      ...file,
      document: withPreprocessingReplaced(
        file.document,
        {
          ...data.preprocessing,
          columns: { 동아리: { categoricalEncoding: 'ordinal' } },
        },
        '2026-12-20T00:00:00.000Z',
      ),
    }
    const line = t('preprocess.tabular.columnOverrides')
    goToWizardStep('preprocess', file.document.manifest.projectId, CLEANING)
    const count = i18n.global.t('preprocess.tabular.columnOverridesCount', 1)
    const plain = (await open(PreprocessView, file)).find('details')
    expect(plain.text()).toContain(line)
    expect(plain.text()).not.toContain(count)
    const wrapper = await open(PreprocessView, edited)
    expect(wrapper.find('details').text()).toContain(count)
    // 원래 화면의 열 표와 같은 창이 열린다.
    await wrapper.find('details button').trigger('click')
    await settle()
    expect(wrapper.find('dialog[open]').text()).toContain('동아리')
  })
})

describe('들썩임', () => {
  it('고른 방법의 설명은 안 고른 것까지 같은 칸에 겹쳐 두어 높이가 안 달라진다', async () => {
    setWizard(true)
    const file = await surveyProject(true)
    goToWizardStep('preprocess', file.document.manifest.projectId, CLEANING)
    const wrapper = await open(PreprocessView, file)
    const texts = wrapper.findAll('p.col-start-1')
    expect(texts.length).toBeGreaterThan(3)
    expect(texts.filter((one) => one.attributes('aria-hidden') === 'false')).toHaveLength(3)
    expect(texts.filter((one) => !one.classes('invisible'))).toHaveLength(3)
  })

  it('유형과 타깃이 안 맞는다는 말은 모델 카드 아래에 선다', async () => {
    setWizard(true)
    const file = await surveyProject(true)
    goToWizardStep('train', file.document.manifest.projectId, 'tasks.algorithmsChosen')
    const wrapper = await open(TrainView, {
      ...file,
      document: withTaskType(file.document, 'regression', '2026-12-20T00:00:00.000Z'),
    })
    const issue = wrapper.find('p.text-danger')
    expect(issue.exists()).toBe(true)
    expect(issue.classes()).toContain('order-1')
  })

  it('난수 씨앗은 마법사에 없고, 끄면 있다', async () => {
    setWizard(true)
    const wrapper = await open(PreprocessView, await surveyProject(true))
    await wrapper.find(`nav button[aria-label="${t(PREP_STEPS[3]!)}"]`).trigger('click')
    expect(wrapper.text()).not.toContain(t('preprocess.reseed'))
    await switchOf(wrapper).trigger('click')
    await settle()
    expect(wrapper.text()).toContain(t('preprocess.reseed'))
  })
})

describe('안내 문장', () => {
  it('본문이 할 일을 말하지 않는 스텝에만 제목 아래에 선다', async () => {
    setWizard(true)
    const wrapper = await open(PreprocessView, await surveyProject(true))
    const seen: (string | undefined)[] = []
    for (const key of PREP_STEPS) {
      await wrapper.find(`nav button[aria-label="${t(key)}"]`).trigger('click')
      const hint = wrapper.find('[data-kind="wizard-hint"]')
      seen.push(hint.exists() ? hint.text() : undefined)
    }
    expect(seen).toEqual([
      undefined,
      undefined,
      undefined,
      t('wizard.hint.rows'),
      t('wizard.hint.cleaning'),
    ])
    await switchOf(wrapper).trigger('click')
    await settle()
    expect(wrapper.find('[data-kind="wizard-hint"]').exists()).toBe(false)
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
    expect(both()).toEqual([false, true])
    await next(wrapper)
    expect(both()).toEqual([true, false])
    expect(currentStep(wrapper)).toBe(t('data.tabular.inspector'))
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
  /** 이름에 낱말이 든 모델 카드. */
  const card = (wrapper: VueWrapper, id: string) =>
    wrapper.findAll(`[role="group"][aria-label="${t('train.pickModel')}"] button`).find((one) =>
      one
        .text()
        .replace(/\s/g, '')
        .startsWith(t(`algorithms.${id}`).replace(/\s/g, '')),
    )!
  const barButtons = (wrapper: VueWrapper): string[] =>
    wrapper.findAll('[data-kind="wizard-bar"] button').map((one) => one.text())

  it('모델과 학습하기가 하나씩 서고, 지금 유형과 바꾸러 가는 길이 모델 위에 있다', async () => {
    setWizard(true)
    const file = await trainedIrisProject(['knn'])
    const { projectId } = file.document.manifest
    const wrapper = await open(TrainView, file)
    const group = (key: string): boolean => {
      const found = wrapper.find(`[role="group"][aria-label="${t(key)}"]`)
      return found.exists() && found.isVisible()
    }
    expect(group('train.taskTitle')).toBe(false)
    expect(group('train.pickModel')).toBe(true)
    expect(wrapper.text()).toContain(t('taskTypes.classification'))
    await next(wrapper)
    expect(group('train.pickModel')).toBe(false)
    expect(currentStep(wrapper)).toBe(t('tasks.trainingDone'))
    await turnButton(wrapper, 'common.prevPage').trigger('click')
    // 보던 스텝이 어디였든 유형 카드로 간다.
    goToWizardStep('preprocess', projectId, CLEANING)
    await press(wrapper, 'train.changeTaskType')
    await settle()
    expect(stage()).toBe('preprocess')
    expect(wizardStepOf('preprocess', projectId)).toBe('tasks.taskTypeChosen')
  })

  it('모델 카드를 누르면 추가, 다시 누르면 제거이고 [추가]는 없다', async () => {
    setWizard(true)
    const file = await trainedIrisProject(['knn'])
    const bare: ProjectFile = {
      ...file,
      document: withHyperparameter(
        withSelectedAlgorithms(file.document, [], '2026-12-20T00:00:00.000Z'),
        { algorithm: 'knn', runtime: 'mljs', name: 'n_neighbors' },
        3,
        '2026-12-20T00:00:00.000Z',
      ),
    }
    const saved = () => useProjectStore().file!.document.settings
    const wrapper = await open(TrainView, bare)
    // 유형은 골랐고 모델이 남았다.
    expect(currentStep(wrapper)).toBe(t('tasks.algorithmsChosen'))
    expect(card(wrapper, 'knn').attributes('aria-pressed')).toBe('false')
    expect(barButtons(wrapper)).toEqual(['common.prevPage', 'common.nextPage'].map((key) => t(key)))

    await card(wrapper, 'knn').trigger('click')
    await settle()
    expect(saved().selectedAlgorithms).toHaveLength(1)
    expect(card(wrapper, 'knn').attributes('aria-pressed')).toBe('true')
    expect(wrapper.find('[data-kind="wizard-bar"]').text()).toContain(
      i18n.global.t('train.modelSummary', 1),
    )
    await card(wrapper, 'knn').trigger('click')
    await settle()
    expect(saved().selectedAlgorithms).toHaveLength(0)
    expect(saved().hyperparameters).toEqual(bare.document.settings.hyperparameters)
    // 하나도 없어도 [다음]은 열려 있고, 학습하기가 이유와 함께 잠긴다.
    expect(shut(wrapper, 'common.nextPage')).toBe(false)
    await next(wrapper)
    expect(wrapper.find('[data-kind="wizard-bar"]').text()).toContain(t('train.nothingToTrain'))
  })

  it('같은 모델을 다른 학습 환경에서 누르면 한 줄 더 선다', async () => {
    setWizard(true)
    const file = await trainedIrisProject(['knn'])
    goToWizardStep('train', file.document.manifest.projectId, 'tasks.algorithmsChosen')
    const wrapper = await open(TrainView, file)
    const runtimes = wrapper.findAll(
      `[role="group"][aria-label="${t('train.pickRuntime')}"] button`,
    )
    const other = runtimes.find(
      (one) =>
        one.attributes('aria-pressed') === 'false' && one.attributes('aria-disabled') !== 'true',
    )!
    const before = card(wrapper, 'knn').text()
    await other.trigger('click')
    expect(card(wrapper, 'knn').attributes('aria-pressed')).toBe('false')
    // 앞의 환경으로 추가한 것이 풀린 것처럼 보이면 안 된다.
    // 카드에 붙이면 환경을 바꿀 때마다 카드의 높이가 달라지므로 맨 아래 한 줄이 말한다.
    expect(card(wrapper, 'knn').text()).toBe(before)
    const elsewhere = i18n.global.t('wizard.elsewhere', { models: t('algorithms.knn') })
    expect(wrapper.text()).toContain(elsewhere)
    await card(wrapper, 'knn').trigger('click')
    await settle()
    expect(wrapper.text()).not.toContain(elsewhere)
    const rows = useProjectStore().file!.document.settings.selectedAlgorithms
    expect(rows.map((one) => one.algorithm)).toEqual(['knn', 'knn'])
    expect(new Set(rows.map((one) => one.runtime)).size).toBe(2)
  })

  it('유형을 바꿔 추가한 모델이 전부 안 맞으면 추가했다고 하지 않는다', async () => {
    setWizard(true)
    const file = await trainedIrisProject(['knn'])
    const wrapper = await open(TrainView, {
      ...file,
      document: withTaskType(file.document, 'clustering', '2026-12-20T00:00:00.000Z'),
    })
    expect(currentStep(wrapper)).toBe(t('tasks.algorithmsChosen'))
    const bar = wrapper.find('[data-kind="wizard-bar"]').text()
    expect(bar).toContain(t('train.nothingTrainable'))
    expect(bar).not.toContain(i18n.global.t('train.modelSummary', 1))
  })

  it('바닥 줄은 DOM에서도 카드 뒤다 — Tab이 [다음]보다 카드를 먼저 만난다', async () => {
    setWizard(true)
    const wrapper = await open(TrainView, await trainedIrisProject(['knn']))
    const last = wrapper.findAll('main button, button').at(-1)!
    expect(last.attributes('data-turn')).toBeDefined()
    const bar = wrapper.find('[data-kind="wizard-bar"]').element
    expect(bar.parentElement!.lastElementChild).toBe(bar)
    // 끄면 할 일 카드가 제자리(내용 앞)로 돌아온다.
    await switchOf(wrapper).trigger('click')
    await settle()
    const task = wrapper.find('[data-kind="task-card"]').element
    const panel = wrapper.find('[data-kind="panel"]').element
    expect(task.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(wrapper.find('[data-kind="wizard-bar"]').exists()).toBe(false)
  })

  it('학습을 시작하면 마지막 스텝으로 간다 — 도는 동안 그 목록이 상태판이다', async () => {
    setWizard(true)
    const wrapper = await open(TrainView, await trainedIrisProject(['knn']))
    // 고르는 스텝에는 [학습하기]가 없다. 거기서 할 일은 [다음]이다.
    expect(barButtons(wrapper)).not.toContain(t('train.start'))
    await next(wrapper)
    await press(wrapper, 'train.start')
    await vi.waitFor(() => expect(currentStep(wrapper)).toBe(t('tasks.trainingDone')))
    // 연달아 누르던 자리(맨 끝)에 [멈추기]나 [다음]이 들어서지 않는다.
    expect([t('train.start'), t('train.seeResults')]).toContain(barButtons(wrapper).at(-1))
  })

  it('꺼져 있으면 [추가]가 그대로이고 카드를 누르는 것은 고르기만 한다', async () => {
    const wrapper = await open(TrainView, await trainedIrisProject(['knn']))
    await card(wrapper, 'decision_tree').trigger('click')
    expect(useProjectStore().file!.document.settings.selectedAlgorithms).toHaveLength(1)
    await press(wrapper, 'train.addModel')
    expect(useProjectStore().file!.document.settings.selectedAlgorithms).toHaveLength(2)
    expect(wrapper.text()).not.toContain(t('wizard.taskType.classification'))
  })

  it('학습을 마치면 [다음]이 [결과 보기]가 되어 결과의 첫 스텝으로 간다', async () => {
    setWizard(true)
    const file = await trainedIrisProject(['knn'])
    const { projectId } = file.document.manifest
    goToWizardStep('results', projectId, 'results.model')
    const wrapper = await open(TrainView, file)
    await next(wrapper)
    // 맨 오른쪽이 앞으로 가는 단추다. 다시 하는 [학습하기]는 그 왼쪽의 보조다.
    expect(wrapper.findAll('[data-kind="wizard-bar"] button').map((one) => one.text())).toEqual(
      ['common.prevPage', 'train.start', 'train.seeResults'].map((key) => t(key)),
    )
    await press(wrapper, 'train.seeResults')
    await settle()
    expect(stage()).toBe('results')
    expect(wizardStepOf('results', projectId)).toBeUndefined()
  })
})

describe('결과', () => {
  /** 같은 실험을 하나 더 붙인 프로젝트. */
  async function twice(models: Parameters<typeof trainedIrisProject>[0]): Promise<ProjectFile> {
    const file = await trainedIrisProject(models)
    const first = file.document.runs.experiments[0]!
    return {
      ...file,
      document: {
        ...file.document,
        runs: {
          ...file.document.runs,
          experiments: [first, { ...first, id: `${first.id}-again` }],
        },
      },
    }
  }

  it('실험이 하나면 바로 점수이고, 둘이면 실험 기록부터다', async () => {
    setWizard(true)
    const one = await open(ResultsView, await trainedIrisProject(['knn']))
    expect(currentStep(one)).toBe(t('results.scoreTitle'))
    expect(one.findAll('[data-kind="wizard-steps"] button')).toHaveLength(2)
    const two = await open(ResultsView, await twice(['knn']))
    expect(currentStep(two)).toBe(t('results.experimentTitle'))
  })

  it('실험을 누르면 점수로, 점수 표의 모델을 누르면 그 모델로 간다', async () => {
    setWizard(true)
    const wrapper = await open(ResultsView, await twice(['knn', 'decision_tree']))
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
    const wrapper = await open(ResultsView, await twice(['knn']))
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

  it('실험이 하나도 없어도 [이전]이 서고 [다음]은 잠긴다', async () => {
    setWizard(true)
    await useProjectStore().save(await surveyProject(true))
    const wrapper = await open(ResultsView, await surveyProject(true))
    expect(wrapper.text()).toContain(t('results.emptyReason'))
    expect(shut(wrapper, 'common.prevPage')).toBe(false)
    expect(shut(wrapper, 'common.nextPage')).toBe(true)
  })
})

describe('예측', () => {
  it('답이 지워지면 답 스텝에도 [예측하기]가 선다', async () => {
    setWizard(true)
    const file = await trainedIrisProject(['knn'])
    const wrapper = await open(PredictView, file)
    await wrapper.find(`nav button[aria-label="${t('predict.answerTitle')}"]`).trigger('click')
    await settle()
    const bar = wrapper.findAll('[data-kind="wizard-bar"] button').map((one) => one.text())
    expect(bar.at(-1)).toBe(t('predict.run'))
    expect(bar).not.toContain(t('common.nextPage'))

    // 답이 나오면 [다음]이 그 자리와 초점을 이어받는다.
    await wrapper
      .find(`nav button[aria-label="${t('predict.tabular.inputTitle')}"]`)
      .trigger('click')
    for (const field of wrapper.findAll('input[type="number"]')) await field.setValue('1')
    await wrapper.find(`nav button[aria-label="${t('predict.answerTitle')}"]`).trigger('click')
    await settle()
    const run = wrapper.findAll('[data-kind="wizard-bar"] button').at(-1)!
    ;(run.element as HTMLElement).focus()
    await run.trigger('click')
    await vi.waitFor(() =>
      expect(document.activeElement?.textContent?.trim()).toBe(t('common.nextPage')),
    )
  })

  it('화면이 떠 있는 채로 켜고 꺼도 단추가 제자리에 선다', async () => {
    const wrapper = await open(PredictView, await trainedIrisProject(['knn']))
    const inside = (kind: string): string[] =>
      wrapper.findAll(`[data-kind="${kind}"] button`).map((one) => one.text())
    const before = inside('action-row')
    expect(before).toContain(t('predict.run'))
    for (let round = 0; round < 2; round += 1) {
      await switchOf(wrapper).trigger('click')
      await settle()
      expect(inside('wizard-bar').at(0)).toBe(t('common.prevPage'))
      expect(inside('wizard-bar').at(-1)).toBe(t('predict.run'))
      await switchOf(wrapper).trigger('click')
      await settle()
      expect(inside('action-row')).toEqual(before)
    }
  })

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

  it('파일로 예측해도 스텝이 그대로이고, 파일을 고를 때까지 [다음]이 없다', async () => {
    setWizard(true)
    const wrapper = await open(PredictView, await trainedIrisProject(['knn']))
    await wrapper.findAll('input[name="predict-input-mode"]')[1]!.trigger('change')
    await settle()
    expect(currentStep(wrapper)).toBe(t('predict.tabular.inputTitle'))
    expect(wrapper.findAll('[data-kind="wizard-steps"] button')).toHaveLength(2)
    expect(wrapper.findAll('input[name="predict-input-mode"]')).toHaveLength(2)
    expect(wrapper.findAll('[data-kind="wizard-bar"] button').map((one) => one.text())).toEqual(
      ['common.prevPage', 'data.tabular.choose'].map((key) => t(key)),
    )
  })
})

describe('지금 스텝', () => {
  it('같은 프로젝트면 남고, 다른 프로젝트면 처음부터고, 화면끼리 섞이지 않는다', () => {
    goToWizardStep('train', 'a', 'tasks.trainingDone')
    expect(wizardStepOf('train', 'a')).toBe('tasks.trainingDone')
    expect(wizardStepOf('train', 'b')).toBeUndefined()
    expect(wizardStepOf('data', 'a')).toBeUndefined()
  })
})

describe('스위치', () => {
  it('툴바·상태 표시줄·대시보드에 하나씩 선다 — 빠지면 마법사로 들어갈 길이 없다', async () => {
    await useProjectStore().save(await surveyProject(true))
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: { render: () => null } }],
    })
    for (const component of [AppToolbar, AppStatusBar, ProjectHomeView]) {
      const wrapper = shallowMount(component, { global: { plugins: [i18n, router] } })
      mounted.push(wrapper)
      expect(wrapper.findAllComponents(WizardSwitch), component.__name ?? '').toHaveLength(1)
    }
  })

  it('켠 직후의 [다음]도 바로 듣는다 — 켠 것은 결론이 끝난 것이 아니다', async () => {
    const wrapper = await open(TrainView, await trainedIrisProject(['knn']))
    await switchOf(wrapper).trigger('click')
    const before = currentStep(wrapper)
    await next(wrapper)
    expect(currentStep(wrapper)).not.toBe(before)
  })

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

  it('사진의 전처리는 유형과 테스트 데이터이고, 예측은 스텝이 하나지만 순서가 끊기지 않는다', async () => {
    setWizard(true)
    const prep = await open(PreprocessView, photoProject())
    expect(useProjectStore().facts.datasetReady, 'the photos are read').toBe(true)
    expect(prep.findAll('[data-kind="wizard-steps"] button')).toHaveLength(2)
    expect(currentStep(prep)).toBe(t('tasks.taskTypeChosen'))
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
