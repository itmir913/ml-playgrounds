/**
 * 목업 전용 — 대시보드 목업의 상태마다 **가짜 ProjectFile**을 만든다. 앱 코드가 아니다.
 *
 * 실제 흐름도(`components/flow/FlowCard.vue`)는 ProjectFile 하나만 받고 스토어를 안 본다. 그래서
 * 여기서 만든 파일을 그대로 넘기면 실제와 똑같이 그려진다. **프로젝트 스토어는 건드리지 않는다.**
 *
 * 뼈대는 새 프로젝트를 만드는 함수(`project/create.ts`의 `newProjectDocument`)이고, 채우는 값은
 * 테스트 픽스처(`tests/fixtures/project.ts`)의 모양을 따랐다 — 픽스처는 앱 tsconfig 밖이라 들이지 않았다.
 */
import { hashBytes } from '@/hash'
import { newProjectDocument, newProjectSeed } from '@/project/create'
import { IMAGE_DATA_DIR, IMAGE_UNLABELED, type ProjectFile } from '@/project/format'
import type { Experiment } from '@/project/schema'

export type FlowMockState = 'fresh' | 'early' | 'late' | 'done' | 'image' | 'big'

const enc = new TextEncoder()
const CSV = enc.encode(
  'sepal_length,sepal_width,petal_length,petal_width,species\n' +
    '5.1,3.5,1.4,0.2,setosa\n4.9,3.0,1.4,0.2,setosa\n7.0,3.2,4.7,1.4,versicolor\n' +
    '6.4,3.2,4.5,1.5,versicolor\n6.3,3.3,6.0,2.5,virginica\n5.8,2.7,5.1,1.9,virginica\n',
)
const FEATURES = ['sepal_length', 'sepal_width', 'petal_length', 'petal_width']

function base(dataType: 'tabular' | 'image'): ProjectFile {
  return {
    document: newProjectDocument({ name: 'mockup', locale: 'ko', dataType }, newProjectSeed()),
    models: new Map(),
    images: new Map(),
    attachments: new Map(),
    embeddings: new Map(),
  }
}

function experiment(file: ProjectFile): Experiment {
  const s = file.document.settings
  return {
    id: 'experiment-1',
    startedAt: '2026-08-04T10:30:00Z',
    settings: {
      taskType: 'classification',
      runtime: s.runtime,
      selectedAlgorithms: s.selectedAlgorithms.map((x) => ({ ...x, runtime: s.runtime })),
      data: {
        features: FEATURES,
        target: 'species',
        preprocessing: { missing: 'drop', scaling: 'none', categoricalEncoding: 'onehot' },
      },
      split: { ...s.split },
      trainIndices: [0, 2, 4],
      testIndices: [1, 3, 5],
    },
    preprocessor: { format: 'mlpx-preprocess-v1', path: 'model/preprocessor-experiment-1.json' },
    runs: [
      {
        id: 'run-1',
        algorithm: 'decision_tree',
        hyperparameters: { max_depth: null },
        computedBy: 'browser',
        trainedAt: '2026-08-04T10:30:04Z',
        status: 'done',
        metrics: { accuracy: 0.9333 },
        model: {
          format: 'mlpx-tree-v1',
          path: 'model/run-1.json',
          includesPreprocessing: false,
          sizeBytes: 1284,
        },
      },
    ],
  } as Experiment
}

function tabular(stage: 'fresh' | 'early' | 'late' | 'done'): ProjectFile {
  const file = base('tabular')
  if (stage === 'fresh') return file
  file.dataset = { bytes: CSV, hash: hashBytes(CSV) }
  const data = file.document.settings.data as Record<string, unknown>
  data.dataset = {
    path: 'dataset/data.csv',
    originalFileName: 'iris.csv',
    hasHeader: true,
    encoding: 'utf-8',
  }
  data.target = 'species'
  if (stage === 'early') return file
  data.features = [...FEATURES]
  file.document.manifest.taskType = 'classification'
  file.document.settings.selectedAlgorithms = [
    { algorithm: 'decision_tree' },
    { algorithm: 'knn' },
    { algorithm: 'random_forest' },
  ]
  file.document.runs.experiments = [experiment(file)]
  file.models.set('model/run-1.json', enc.encode('{"tree":[]}'))
  file.models.set('model/preprocessor-experiment-1.json', enc.encode('{"columns":[]}'))
  return file
}

/** 사진만 올린 이미지 프로젝트 — 범주 셋 + 미분류. 바이트는 형식만 맞춘 가짜다. */
function image(): ProjectFile {
  const file = base('image')
  const folders = ['cat', 'dog', 'rabbit', IMAGE_UNLABELED]
  folders.forEach((folder, i) => {
    for (let n = 0; n < 3; n += 1)
      file.images.set(
        `${IMAGE_DATA_DIR}${folder}/${'0'.repeat(63)}${i * 3 + n}.webp`,
        new Uint8Array([0]),
      )
  })
  return file
}

export function flowMockFile(state: FlowMockState): ProjectFile {
  if (state === 'image') return image()
  if (state === 'big') return tabular('late')
  return tabular(state)
}
