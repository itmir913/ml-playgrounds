// @vitest-environment jsdom
/**
 * **마법사 모드가 빠진 화면이 없는가** (`open-decisions.md` 125).
 *
 * 목록을 손으로 적지 않는다 — 라우터의 라우트, `STEP_IDS`, `DATA_KINDS`를 그대로 돈다. 단계나 데이터 종류를 더하면
 * 등록부(`wizard-steps.ts`, `data/kinds.ts`의 `wizardSteps`)에서 컴파일이 깨지고, 등록만 하고 화면을 안 이으면 여기서 운다.
 */

import 'fake-indexeddb/auto'

import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h, type Component } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

vi.mock('../src/ml/worker/spawn', () => ({
  spawnTrainingWorker: () => ({
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    postMessage() {},
    terminate() {},
  }),
}))

vi.mock('../src/data/image/room', () => ({ imageRoomShortfall: async () => null }))

import { DATA_KINDS, dataKindFor } from '../src/data/kinds'
import { hashBytes } from '../src/hash'
import { i18n, setLocale } from '../src/i18n'
import type { ProjectFile } from '../src/project/format'
import { newProjectDocument } from '../src/project/create'
import { addImages } from '../src/project/images'
import { DATA_TYPES, type DataType } from '../src/project/schema'
import { closeStorage } from '../src/project/storage'
import { router as appRouter } from '../src/router'
import { ROUTE_INSPECT, ROUTE_PROJECT_HOME, ROUTE_PROJECTS } from '../src/router/names'
import { withTaskType } from '../src/project/settings'
import { factLabelKey, isStepId, STEP_IDS, type FactKey, type StepId } from '../src/router/steps'
import { goToWizardStep, setWizard, shownWizard } from '../src/step-wizard'
import { useProjectStore } from '../src/stores/project'
import { COMMON_WIZARD_STEPS, wizardStepsFor, type WizardStepSpec } from '../src/wizard-steps'
import { resetDatabase } from './fixtures/database'
import {
  dropEvent,
  imagePredictProject,
  stubDialogElement,
  withUsableModel,
} from './fixtures/image-workers'
import { emptyProjectFile } from './fixtures/project'
import { irisProject, trainedIrisProject } from './fixtures/trained'

/**
 * 마법사가 없는 화면. **모델을 만드는 순서에 들지 않는 것만 여기 온다.** 라우트를 더했는데 여기에도 `STEP_IDS`에도 없으면
 * 아래 검사가 멈춘다 — 순서에 드는 화면이면 `STEP_IDS`와 등록부에 적는다.
 */
const OUTSIDE: readonly string[] = [ROUTE_PROJECTS, ROUTE_INSPECT, ROUTE_PROJECT_HOME]

const t = (key: string): string => i18n.global.t(key)
const t2 = (fact: FactKey): string => factLabelKey(fact, 'tabular')
const mounted: VueWrapper[] = []

const NOW = '2026-12-20T00:00:00.000Z'

function emptyImageProject(): ProjectFile {
  const document = newProjectDocument(
    { name: '개와 고양이', locale: 'ko', dataType: 'image' },
    { projectId: '550e8400-e29b-41d4-a716-446655440000', createdAt: NOW, randomState: 42 },
  )
  return { ...emptyProjectFile(), document }
}

/** 범주에 사진이 들어 있고, 예측할 사진과 모델이 있다. */
function readyImageProject(): ProjectFile {
  const bytes = new TextEncoder().encode('학습할 사진')
  return addImages(
    withUsableModel(imagePredictProject(['예측할 사진'])),
    [{ hash: hashBytes(bytes), bytes, category: '개' }],
    { canonicalSize: 224, now: NOW, role: 'data', format: 'webp' },
  ).project
}

/** 같은 실험을 하나 더 붙인다. 하나뿐이면 실험 기록 스텝이 없다. */
function twice(file: ProjectFile): ProjectFile {
  const { runs } = file.document
  const first = runs.experiments[0]!
  const experiments = [first, { ...first, id: `${first.id}-again` }]
  return { ...file, document: { ...file.document, runs: { ...runs, experiments } } }
}

/** 종류마다의 빈 프로젝트와 예측까지 갈 수 있는 프로젝트. **`Record`라 종류를 더하면 여기도 채워야 한다.** */
const PROJECTS: Readonly<
  Record<DataType, { empty: () => ProjectFile; ready: () => Promise<ProjectFile> }>
> = {
  tabular: {
    empty: () => emptyProjectFile(),
    ready: async () => twice(await trainedIrisProject(['knn'])),
  },
  image: { empty: emptyImageProject, ready: () => Promise.resolve(twice(readyImageProject())) },
}

async function settle(): Promise<void> {
  await vi.dynamicImportSettled()
  for (let round = 0; round < 4; round += 1) {
    await flushPromises()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

/** 실제 라우터가 그 단계에 세우는 화면을 띄운다. */
async function open(stage: StepId, project: ProjectFile): Promise<VueWrapper> {
  await useProjectStore().save(project)
  const record = appRouter.getRoutes().find((one) => one.name === stage)
  const lazy = record?.components?.['default'] as () => Promise<{ default: Component }>
  const { default: screen } = await lazy()
  const local = createRouter({
    history: createMemoryHistory(),
    routes: STEP_IDS.map((name) => ({ path: `/${name}/:projectId`, name, component: screen })),
  })
  await local.push(`/${stage}/${project.document.manifest.projectId}`)
  const wrapper = mount(
    { render: () => h(RouterView) },
    { global: { plugins: [i18n, local] }, attachTo: document.body },
  )
  mounted.push(wrapper)
  // 판은 지연 로딩이다. 원래 화면에서는 머리가, 마법사에서는 바닥 줄이 마지막에 선다.
  await vi.waitFor(() => expect(wrapper.text().length).toBeGreaterThan(0), { timeout: 10_000 })
  await settle()
  return wrapper
}

const bars = (wrapper: VueWrapper): number => wrapper.findAll('[data-kind="wizard-bar"]').length

/** 지금 보이는 본문의 조각들(글과 누르는 것) — 머리와 바닥 줄, 요약 칸을 뺀 것. */
function body(wrapper: VueWrapper): string[] {
  const root = wrapper.element.parentElement!.cloneNode(true) as HTMLElement
  // 화면의 머리만이다 — 본문의 카드에도 머리가 있다.
  root.querySelector('header')?.remove()
  for (const one of root.querySelectorAll(
    'dialog, dl, script, [hidden], [data-kind="wizard-bar"], [data-kind="more-row"], [style*="display: none"]',
  ))
    one.remove()
  const pieces: string[] = []
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (texts.nextNode()) {
    const text = (texts.currentNode.textContent ?? '').trim()
    if (text !== '') pieces.push(text)
  }
  for (const one of root.querySelectorAll('button, input:not([type="file"]), select, img'))
    pieces.push(`${one.tagName}#${one.getAttribute('aria-label') ?? one.id}`)
  return pieces
}

/**
 * 화면이 지금 가진 스텝을 차례로 넘기며 저마다 바닥 줄 하나와 제 본문이 서는지 본다. **다른 스텝에 없는 것이 하나도 없으면 등록만 하고
 * 화면에 안 이은 스텝이다** — 결과처럼 늘 서는 줄이 있는 화면은 본문이 비지 않는다.
 */
async function walk(wrapper: VueWrapper): Promise<readonly string[]> {
  await vi.waitFor(() => expect(bars(wrapper)).toBe(1))
  const wizard = shownWizard.value!
  const seen: string[][] = []
  for (const key of wizard.steps) {
    wizard.go(key)
    await settle()
    expect(bars(wrapper), key).toBe(1)
    if (wizard.steps.length > 1) expect(wrapper.find('header h2').text()).toBe(t(key))
    seen.push(body(wrapper))
  }
  const idle = wizard.steps.filter(
    (_, at) =>
      !seen[at]!.some((one) => !seen.some((other, index) => index !== at && other.includes(one))),
  )
  expect(idle, 'registered but the screen shows nothing for it').toEqual([])
  expect(new Set(seen.map((one) => one.join())).size, 'two steps show the same body').toBe(
    seen.length,
  )
  return wizard.steps
}

beforeEach(async () => {
  setActivePinia(createPinia())
  closeStorage()
  await resetDatabase()
  stubDialogElement()
  Element.prototype.scrollIntoView = function noop(): void {}
  document.elementFromPoint = () => null
  URL.createObjectURL = () => 'blob:x'
  URL.revokeObjectURL = () => {}
  await setLocale('ko')
  setWizard(true)
  for (const screen of STEP_IDS) goToWizardStep(screen, null, undefined)
})

afterEach(async () => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.innerHTML = ''
  window.localStorage.clear()
  closeStorage()
  await resetDatabase()
})

describe('라우트와 등록부', () => {
  it('모든 라우트가 마법사의 단계이거나, 순서 밖이라고 적혀 있다', () => {
    const names = appRouter
      .getRoutes()
      .filter((one) => one.redirect === undefined)
      .map((one) => String(one.name))
    const undecided = names.filter((name) => !isStepId(name) && !OUTSIDE.includes(name))
    expect(undecided, 'decide whether these routes belong to the wizard').toEqual([])
    expect(STEP_IDS.filter((one) => !names.includes(one))).toEqual([])
  })

  it('모든 데이터 종류가 등록되어 있고, 단계마다 스텝과 실제로 있는 문구를 갖는다', () => {
    expect(DATA_KINDS.map((one) => one.dataType).sort()).toEqual([...DATA_TYPES].sort())
    for (const kind of DATA_KINDS) {
      for (const stage of STEP_IDS) {
        const steps = wizardStepsFor(stage, kind)
        expect(steps.length, `${kind.dataType}/${stage}`).toBeGreaterThan(0)
        expect(new Set(steps.map((one) => one.key)).size).toBe(steps.length)
        for (const one of steps) {
          expect(i18n.global.te(one.key), one.key).toBe(true)
          if (one.hint !== null) expect(i18n.global.te(one.hint), one.hint).toBe(true)
        }
      }
    }
  })
})

const CASES = DATA_TYPES.flatMap((dataType) => STEP_IDS.map((stage) => [dataType, stage] as const))

describe.each(CASES)('%s · %s', (dataType, stage) => {
  it('아무것도 없는 프로젝트에서도 바닥 줄이 하나 선다', async () => {
    const wrapper = await open(stage, PROJECTS[dataType].empty())
    await vi.waitFor(() => expect(bars(wrapper)).toBe(1))
    expect(wrapper.findAll('button[data-turn]').length).toBeGreaterThan(0)
  })

  it('다 된 프로젝트에서 등록한 스텝이 차례로 서고, 저마다 다른 것을 보인다', async () => {
    const project = await PROJECTS[dataType].ready()
    const wrapper = await open(stage, project)
    const declared = wizardStepsFor(stage, dataKindFor(dataType), useProjectStore().taskType)
    expect(await walk(wrapper)).toEqual(declared.map((one) => one.key))
  })

  it('끄면 바닥 줄도 이전·다음도 없다', async () => {
    setWizard(false)
    const wrapper = await open(stage, await PROJECTS[dataType].ready())
    expect(bars(wrapper)).toBe(0)
    expect(wrapper.find('button[data-turn]').exists()).toBe(false)
  })
})

describe('유형과 도중의 상태', () => {
  it.each(['regression', 'clustering'] as const)('%s도 모든 단계에서 선다', async (taskType) => {
    const file = twice(await trainedIrisProject(['knn']))
    const project = { ...file, document: withTaskType(file.document, taskType, NOW) }
    for (const stage of STEP_IDS) {
      const wrapper = await open(stage, project)
      const steps = await walk(wrapper)
      if (stage === 'preprocess')
        expect(steps.includes(t2('targetChosen'))).toBe(taskType !== 'clustering')
      wrapper.unmount()
    }
  })

  it('데이터만 있고 모델이 없는 예측에도 바닥 줄이 있다', async () => {
    await walk(await open('predict', await irisProject(['knn'])))
  })

  it('표를 고르는 중에도 바닥 줄이 있다', async () => {
    const wrapper = await open('data', PROJECTS.tabular.empty())
    const file = new File(['키,몸무게\n170,65\n180,70\n'], 'new.csv')
    wrapper.find('div').element.dispatchEvent(dropEvent([file]))
    await vi.waitFor(() => expect(wrapper.text()).toContain(t('data.tabular.use')))
    expect(await walk(wrapper)).toHaveLength(1)
  })

  it('읽은 사진을 확인하는 중이면 사진 스텝으로 데려가고 바닥 줄이 있다', async () => {
    const wrapper = await open('data', PROJECTS.image.empty())
    await vi.waitFor(() => expect(bars(wrapper)).toBe(1))
    const file = new File([new Uint8Array([1, 2, 3])], 'cat.jpg', { type: 'image/jpeg' })
    wrapper.find('div').element.dispatchEvent(dropEvent([file]))
    await vi.waitFor(() => expect(wrapper.text()).toContain(t('data.image.use')))
    expect(wrapper.find('header h2').text()).toBe(t('tasks.image.datasetReady'))
    expect(bars(wrapper)).toBe(1)
  })

  it.each([
    ['preprocess', dataKindFor('tabular')!.wizardSteps.preprocess],
    ['results', COMMON_WIZARD_STEPS.results],
  ] as const)('%s에 등록만 하고 화면에 안 이은 스텝이 잡힌다', async (stage, declared) => {
    const steps = declared as WizardStepSpec[]
    steps.push({ key: 'data.tabular.inspector', hint: null })
    try {
      const wrapper = await open(stage, await PROJECTS.tabular.ready())
      await expect(walk(wrapper)).rejects.toThrow('shows nothing for it')
    } finally {
      steps.pop()
    }
  })
})

describe('사진', () => {
  it('예측할 사진이 없는 답 스텝은 앞 스텝으로 보내고 [예측하기]를 안 세운다', async () => {
    const wrapper = await open('predict', withUsableModel(imagePredictProject([])))
    shownWizard.value!.go('predict.answerTitle')
    await settle()
    expect(wrapper.text()).toContain(t('wizard.addPhotosFirst'))
    expect(wrapper.findAll('button').map((one) => one.text())).not.toContain(t('predict.run'))
  })

  it('새 프로젝트는 범주부터이고 [범주 만들기]가 하나다', async () => {
    const wrapper = await open('data', PROJECTS.image.empty())
    await vi.waitFor(() => expect(bars(wrapper)).toBe(1))
    expect(wrapper.find('header h2').text()).toBe(t('tasks.image.targetChosen'))
    const make = wrapper
      .findAll('button')
      .filter((one) => one.text() === t('data.image.newCategory'))
    expect(make).toHaveLength(1)
  })
})
