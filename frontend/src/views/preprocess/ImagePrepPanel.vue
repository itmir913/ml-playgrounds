<script setup lang="ts">
/**
 * **이미지 데이터**의 전처리 작업 공간. 표의 `TabularPrepPanel.vue`에 해당한다.
 *
 * **여기가 표보다 훨씬 짧은 것이 정상이다.** 표가 갖는 것 대부분(타깃·특성 고르기,
 * 결측치, 인코딩, 스케일링)이 이미지에는 **하나도 해당하지 않는다** — 라벨은 데이터
 * 화면에서 폴더로 붙었고, 특성은 백본이 만든다.
 *
 * **비율·씨앗은 슬롯으로 온다** (architecture.md §9.1.1) — `settings.split`이라 모든
 * 종류에 공통이다. 층화만 여기 있는 이유는 **잠기는지와 왜 잠기는지가 이 종류의 라벨
 * 분포에 달려 있어서**다 (§9.1.2). 표는 타깃 열에서, 여기는 범주에서 라벨을 뽑아
 * **같은 함수**에 넘긴다.
 */

import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'

import AppButton from '@/components/AppButton.vue'
import AppDialog from '@/components/AppDialog.vue'
import AppInput from '@/components/AppInput.vue'
import AppPanel from '@/components/AppPanel.vue'
import { canonicalizeImages } from '@/data/image/client'
import { spawnCanonicalizeWorker } from '@/data/image/spawn'
import { scoresWithTestImages, testSetBlockFor, testZipBlockFor } from '@/data/image/test-set'
import {
  IMAGE_ACCEPT,
  readImageFiles,
  readImageZip,
  type UploadItem,
  ZIP_EXTENSION,
} from '@/data/image/upload'
import { ClientError, isClientError } from '@/errors'
import { useUiLocale } from '@/composables/useUiLocale'
import { backboneFor } from '@/ml/backbones'
import { useRadioGroupGuard } from '@/composables/useRadioGroupGuard'
import { useWork, type Job } from '@/composables/useWork'
import { lockFor } from '@/locks'
import { splitsData, stratifyBlockFor } from '@/ml/selection'
import { readFileBytes } from '@/project/download'
import { IMAGE_UNLABELED } from '@/project/format'
import { dataSettings } from '@/project/schema'
import { imageRoomShortfall } from '@/data/image/room'
import {
  applyTestImages,
  clearTestImages,
  imageCategories,
  imageOverflow,
  readImages,
  requireRoomForPhotos,
  trainedCategories,
} from '@/project/images'
import { withSplit } from '@/project/settings'
import { wizardTitle } from '@/step-wizard'
import { useProjectStore } from '@/stores/project'
import { useToastStore } from '@/stores/toasts'

/** 마법사의 지금 스텝. 이 판이 서는 스텝은 하나라 안 가른다 — 화면이 모든 판에 같은 것을 준다. */
defineProps<{ step?: string | undefined }>()

const { t } = useI18n()

/** 압축 파일 이름을 되살릴 때 쓰는 언어 (`data/zip-names.ts`). */
const uiLocale = useUiLocale()
const project = useProjectStore()
const toasts = useToastStore()

const settings = computed(() => project.file?.document.settings ?? null)

/**
 * 층화 판정에 넘길 라벨.
 *
 * **라벨 없는 사진은 안 센다.** 분류에서 그 사진들은 학습에 안 들어가고, 그건 표에서
 * 타깃이 빈 행이 `usableRows`에서 빠지는 것과 같다 (open-decisions.md "이미지
 * 프로젝트의 데이터 화면"). 함께 세면 화면은 멀쩡한데 [학습하기]가 거부한다.
 */
const labels = computed(() =>
  readImages(project.file)
    .map((entry) => entry.category)
    .filter((category) => category !== IMAGE_UNLABELED),
)

/** **판정은 화면 밖에 있다** — 표와 같은 함수다 (`ml/selection.ts`). */
const stratifyBlockNow = computed(() => {
  const current = settings.value
  if (!current) return null
  return stratifyBlockFor(project.taskType, labels.value, current.nSamples, current.split)
})

const stratifyReason = computed(() => {
  const block = stratifyBlockNow.value
  return block === null ? null : t(`client.${block.code}`, block.params ?? {})
})

/**
 * 체크박스의 잠금. **등록부의 `stratifyImage` 칸이 같은 재료로 `stratifyBlockFor`를 부른다**
 * (`@/locks`, 결정문 55·65). 뽑기만 층화하는 경우는 잠그지 않는다(`ml/selection.ts`의 `stratifyLocked`).
 */
const stratifyLock = computed(() => {
  const current = settings.value
  if (!current) return undefined
  return lockFor('stratifyImage', {
    taskType: project.taskType,
    labels: labels.value,
    nSamples: current.nSamples,
    split: current.split,
  })
})

/**
 * 이 프로젝트의 범주(빈 범주 포함). **압축 파일 이름 풀기의 대조(`expect`)에만 쓴다** — 올라온 테스트 사진을 대조하는 목록은 아래
 * `testScoredBy`다(결정 106 개정).
 *
 * **`imageCategories`가 유일한 출처다.** 범주는 폴더가 갖고 목록과 순서는 `settings`가
 * 갖는데, 둘이 갈리면 폴더가 이긴다 (`open-decisions.md` "범주는 폴더가 갖고, 목록과
 * 순서는 settings가 갖는다"). 그 병합이 `imageCategories`다.
 *
 * **여기서 `settings`만 보면 있는 범주를 "모르는 범주"라 부른다.** 학생이 그 말대로
 * 그 범주를 빼면 통과하는데, 그러면 **그 범주가 하나도 없는 테스트셋으로 채점한다** -
 * 이 자리의 잠금이 막으려던 바로 그 상태다. 게다가 데이터 화면에서 그 이름을 새로
 * 만들려 하면 이미 있다고 막혀서 빠져나갈 길이 없다 (2026-08-30 R12 감사 A-2).
 */
const categories = computed(() => imageCategories(project.file))

/**
 * **테스트 사진이 맞춰야 하는 범주 — 훈련 사진이 든 범주다** (open-decisions.md 106 개정, 0.34.2 diff 감사 B-1). 학습 입구
 * (`ml/training-source.ts`)가 같은 함수로 다시 견주므로, 여기서 빈 범주까지 든 위 목록과 견주면 빈 범주의 폴더를 요구하고 받은 뒤
 * 학습에서 거절당했다. 압축 파일 이름 풀기의 대조(`expect`)는 위 목록 그대로다 — 이름을 맞혀 보는 데는 빈 범주 이름도 증거다.
 */
const testScoredBy = computed(() => trainedCategories(project.file))

/** 이미 올라온 테스트용 사진. 있으면 올리는 자리 대신 지우는 자리가 선다. */
const testPhotos = computed(() => readImages(project.file, 'test').length)

/**
 * 테스트 데이터를 올린 사진이 대고 있는가. **표와 같은 갈림이다** —
 * `TabularPrepPanel`은 `testChoice === 'holdout'`일 때만 비율과 층화를 보여준다.
 *
 * 사진이 있으면 **나눌 것이 없어서 그 둘이 아무 일도 안 한다.** 남겨 두면 학생은
 * 돌려 놓은 비율이 채점에 쓰인다고 읽는다.
 */
const usingProvidedTest = computed(() => testPhotos.value > 0)

/**
 * 올린 사진이 실제로 채점에 쓰이는가. **판정은 화면 밖이다** (`data/image/test-set.ts`) —
 * 화면에서 과제 유형을 직접 비교하지 않는다 (architecture.md §8.10).
 */
const scored = computed(() => scoresWithTestImages(project.taskType))

/**
 * 비율로 나누는 일이 **실제로 일어나는가.** 손잡이(비율·층화)를 보일지가 이 하나로 갈린다.
 *
 * 갈래가 둘인데 이유는 하나다 — 사진을 따로 올렸으면 그걸로 채점하고, 군집화면 아예
 * 안 나눈다(`architecture.md` §3.6). 둘 다 **나눌 것이 없어서 비율과 층화가 아무 일도
 * 안 한다.** 조건에 앞엣것만 있어서 군집화에서는 손잡이가 켜진 채 거짓말을 하고 있었다.
 */
const splitsByRatio = computed(() => splitsData(project.taskType) && testChoice.value === 'holdout')

/**
 * 화면이 지금 보여주는 선택. **커밋 전 임시 선택이 실제 값을 덮는다** —
 * `TabularPrepPanel`이 쓰는 그 방식이다.
 *
 * "②를 골랐지만 아직 안 올림"은 파일에 없는 상태다. 그건 사진을 실제로 구워 앉혀야
 * 생긴다. 그 사이를 이 값이 메운다.
 *
 * **한때 이 판은 라디오를 안 뒀다.** 사진을 올리는 것이 곧 선택이라는 이유였는데,
 * 그러면 **같은 질문을 표와 이미지가 다른 문법으로 묻는다** (2026-08-29, 코드 소유자).
 * 걱정했던 "중간 상태"는 표가 이미 이 방식으로 풀어 두었다.
 */
const manualTestChoice = ref<'holdout' | 'provided' | null>(null)
const testChoice = computed<'holdout' | 'provided'>(
  () => manualTestChoice.value ?? (usingProvidedTest.value ? 'provided' : 'holdout'),
)

/** "①"/"②" 라디오 그룹의 되돌리기 (`architecture.md` §8.15). */
const testChoiceRadios = useRadioGroupGuard<'holdout' | 'provided'>()

/** 지울 실험 수. 되돌릴 때 무엇이 사라지는지 학생에게 말해야 한다. */
const experimentCount = computed(() => project.file?.document.runs.experiments.length ?? 0)

/** 확인 모달이 떠 있는가. */
const testRemoving = ref(false)
const testAttaching = ref(false)

/**
 * 물어보는 동안 들고 있는 사진들. **확인을 받으면 이것을 굽는다.**
 *
 * 굽기 전에 묻는 이유는 `takeTest`의 머리말과 같다 — 굽고 나서 거절당하면 학생은
 * 기다린 시간을 통째로 버린다.
 */
const pendingTest = ref<readonly UploadItem[] | null>(null)

/**
 * "①"을 고른다. **올려 둔 사진이 있으면 그것을 지우는 일이다** — 실험까지 함께
 * 사라지므로 먼저 묻는다. 표가 같은 자리에서 같은 것을 묻는다.
 *
 * **취소하면 그룹을 직접 되돌린다** (`architecture.md` §8.15) — 확인을 거치는 동안
 * `testChoice`는 그대로 `'provided'`라 Vue가 다시 그려도 라디오의 `checked`를 안 써 준다.
 */
function chooseHoldout(): void {
  if (usingProvidedTest.value) {
    testChoiceRadios.resync('provided')
    void requestRemoveTest()
  } else {
    manualTestChoice.value = 'holdout'
  }
}

/** "②"를 고른다. **아직 아무 일도 하지 않는다** — 올리는 자리를 펼칠 뿐이다. */
function chooseProvided(): void {
  manualTestChoice.value = 'provided'
}

/**
 * 올리기 요청. **지울 실험이 있으면 먼저 물어본다** — 표가 같은 자리에서 같은 것을
 * 묻는다 (`TabularPrepPanel`의 `requestApplyTest`).
 *
 * 전에는 여기만 안 묻고 올린 뒤에 "지웠습니다"라고 알렸다. 같은 판의 [지우기]는
 * 묻는데 [올리기]는 안 묻는 상태였다 (2026-08-29 전 경로 감사).
 */
async function requestTakeTest(items: readonly UploadItem[]): Promise<void> {
  if (items.length === 0) return
  // **거절이 확인 창보다 먼저다** (`open-decisions.md` 65 ⑤). 받을 수 없는 사진이면
  // "실험이 지워집니다"를 묻는 것부터 헛일이다 — 학생은 확인을 누른 뒤에야 거절을 읽었다.
  // 판정은 굽기(`takeTest`)가 다시 보는 것과 같은 `testZipBlockFor` 하나다.
  if (refusedTest(items)) return
  if (experimentCount.value > 0) {
    pendingTest.value = items
    testAttaching.value = true
    return
  }
  await takeTest(items)
}

/** 취소. **들고 있던 것을 놓는다** — 사진 파일을 계속 붙들고 있을 이유가 없다. */
function cancelTakeTest(): void {
  testAttaching.value = false
  pendingTest.value = null
}

/** 확인을 받았다. 들고 있던 것을 굽는다. */
async function confirmTakeTest(): Promise<void> {
  const items = pendingTest.value
  if (!items) return
  testAttaching.value = false
  pendingTest.value = null
  await takeTest(items)
}

/** 되돌리기 요청. 지울 실험이 있으면 먼저 물어본다. */
async function requestRemoveTest(): Promise<void> {
  if (experimentCount.value > 0) {
    testRemoving.value = true
    return
  }
  await removeTest()
}

/**
 * 받은 사진을 쓸 수 없으면 **이유를 알리고 참을 돌려준다.** 올리기 요청(`requestTakeTest`)과
 * 굽기(`takeTest`)가 같은 판정(`testZipBlockFor`)으로 거절한다 — 확인 창을 사이에 두고 범주가
 * 바뀔 수 있어 굽기 앞에서 한 번 더 본다.
 */
function refusedTest(items: readonly UploadItem[]): boolean {
  const block = testZipBlockFor(
    testScoredBy.value,
    items.map((item) => item.category),
  )
  if (block === null) return false
  toasts.push('caution', `client.${block.code}`, block.params ?? {})
  return true
}

/**
 * 범주가 서기 전의 안내. **판정은 화면 밖에 있다** (`data/image/test-set.ts`) — 규칙은
 * `open-decisions.md` "테스트용 zip (`split.method = 'provided'`)"이 갖는다.
 *
 * **버튼을 잠그지 않는다** (`open-decisions.md` 65 ⑤). 누르면 같은 판정으로 알리고(`pickTest`),
 * 끌어다 놓으면 올리기 요청이 거절한다(`refusedTest`) — 잠금과 거절을 따로 두면 언젠가 갈린다
 * (결정문 60). 이 문장은 고르기 전에 미리 말해 주는 것뿐이다.
 */
const testBlock = computed(() => testSetBlockFor(testScoredBy.value))

const testReason = computed(() => {
  const block = testBlock.value
  return block === null ? null : t(`client.${block.code}`, block.params ?? {})
})

/** 지금 이 화면에서 도는 일들 (architecture.md §8.10.4). */
/** 진행 중의 잠금(`lock`)은 굽거나 읽거나 떼는 동안이다 (결정문 65 ③). */
const { busy, lock: busyLock, start, alive, retire } = useWork()

// **떠나면 굽던 것을 끊고 끝났다고 표시한다.** 이미지 판들이 전부 같은 규칙이다.
onBeforeUnmount(retire)

/**
 * 지금 테스트 사진을 받는 일. **[취소]가 이것을 끊는다** (architecture.md §8.10.4, 코드 소유자
 * 결정 11). 읽기부터 굽기가 끝날 때까지 서고, 저장을 시작하면 내린다 — 그 뒤로는 끊을 것이 없다.
 * 확인 창을 기다리는 동안에는 없다(창의 [취소]가 그 일을 한다). `image-prep-cancel.spec.ts`가 문다.
 */
const testJob = shallowRef<Job | null>(null)

/** [취소]. 받는 일을 끊는다 — 끊긴 일은 조용히 돌아가고 아무것도 안 앉는다. */
function cancelTest(): void {
  testJob.value?.cancel()
}

/**
 * 테스트용 사진을 받는다.
 *
 * **범주를 먼저 대조하고 그다음에 굽는다.** 굽고 나서 거절하면 학생은 기다린 시간을
 * 통째로 버린다 — 장수·자리 상한을 굽기 전에 묻는 것과 같은 이유다.
 */
async function takeTest(items: readonly UploadItem[]): Promise<void> {
  const file = project.file
  if (!file || items.length === 0) return
  // **거절은 입구(`readTest`)가 한다.** 여기서 `busy`를 보면 **읽기가 자기 자신을
  // 막는다** — 읽는 것도 도는 일이 된 뒤로(R23 C-2) 이 함수는 언제나 바쁜 채로 불린다.
  // 부르는 둘은 전부 그 앞에서 걸러진다: `readTest`는 입구에서 거절하고,
  // `confirmTakeTest`는 대화상자가 닫힌 뒤라 그때는 도는 것이 없다.
  const job = start({ warnsOnUnload: true })
  // **[취소]는 이제 이 일을 끊는다.** 읽은 일(`readTest`)은 이 함수가 끝나기를 기다릴 뿐이다.
  testJob.value = job
  /**
   * **굽기를 시작한 프로젝트** (`stores/project.ts`의 `claim`). 프로젝트를 옮기면 `App.vue`의
   * 화면 키가 이 판을 새로 띄워 굽기를 끊는다(`project-switch-remount.spec.ts`). 이것은 그 키가
   * 못 덮는 틈 — 파일이 바뀐 뒤 판이 내려가기 전 — 에 끝난 굽기를 막는다. 옮긴 뒤에 앉히면
   * 테스트 사진이 다른 프로젝트에 붙고 그 실험을 지운다(`applyTestImages`).
   * `image-prep-fail.spec.ts`의 *"switching project while test photos bake"*가 문다.
   * **읽기 구간(`readTest`)과 확인 창(`pendingTest`)은 이것이 아니라 키가 지킨다.**
   */
  const ours = project.claim()
  try {
    if (refusedTest(items)) return

    const backbone = backboneFor(dataSettings('image', file.document.settings).backboneId)
    if (!backbone) throw new ClientError('BACKBONE_UNAVAILABLE')

    const overflow = imageOverflow(file, items.length, 'test')
    if (overflow) throw new ClientError('IMAGE_TOO_MANY_PHOTOS', { ...overflow })
    // 상한을 꺼도 안 꺼지는 끝 — `.mlpx` 한 파일의 엔트리 수다 (project/images.ts).
    requireRoomForPhotos(file, items.length)

    const shortfall = await imageRoomShortfall(file, items.length, backbone)
    if (shortfall) throw new ClientError('IMAGE_PHOTOS_EXCEED_STORAGE', { ...shortfall })
    // **읽거나 자리를 묻는 동안 [취소]가 눌렸으면 굽지 않는다** — 그 구간에는 끊을 손잡이가 없다.
    if (job.cancelled()) return

    // **손잡이를 버리지 않는다.** 버리면 학생이 굽는 도중에 다른 단계로 갔을 때 아무도
    // 안 듣는 워커가 계속 돈다 — 저사양 교실 PC가 기준이다 (R21, §8.10.4).
    const baking = canonicalizeImages(
      items.map((item) => item.file),
      { createWorker: spawnCanonicalizeWorker, size: backbone.canonicalSize },
    )
    job.hold(baking)
    const baked = await baking.result
    if (!ours()) return
    // **여기서부터는 끊을 것이 없다** — [취소]를 내린다. 저장 중에 선 [취소]는 눌러도 사진이 앉는다.
    if (testJob.value === job) testJob.value = null

    /**
     * **한 장도 못 구웠으면 저장하지 않는다** (2026-09-28 감사 A-1). 여기서 `applyTestImages`에
     * 닿으면 실험을 지우고 사진 없는 참조를 남겨, 완성된 프로젝트가 내보내기도 다시 열기도
     * 못 하게 됐다. 성공 알림 대신 건너뛴 것만 말한다. 무는 검사: `image-prep-fail.spec.ts`의
     * *"테스트 사진이 전부 건너뛰면 저장하지 않는다"*.
     */
    if (baked.images.length === 0) {
      toasts.push('caution', 'data.image.skipped', { count: baked.skipped.length })
      return
    }

    const byPath = new Map(items.map((item) => [item.path, item.category]))
    // **굽는 동안 파일이 달라졌을 수 있다** — 지금 파일에 얹는다 (architecture.md §8.10.3).
    let counts = { added: 0, droppedExperiments: 0 }
    await project.save((live) => {
      const applied = applyTestImages(
        live,
        baked.images.map((image) => ({
          hash: image.hash,
          bytes: image.bytes,
          category: byPath.get(image.sourceName) ?? IMAGE_UNLABELED,
        })),
        {
          canonicalSize: backbone.canonicalSize,
          now: new Date().toISOString(),
          format: baked.format,
        },
      )
      counts = { added: applied.added, droppedExperiments: applied.droppedExperiments }
      return applied.project
    })

    toasts.push('success', 'preprocess.testImagesAdded', { count: counts.added })
    // **조용히 지우지 않는다.** 테스트 데이터가 바뀌면 그 위의 점수는 다른 것을 잰 값이다.
    if (counts.droppedExperiments > 0) {
      toasts.push('caution', 'preprocess.testImagesDropped', {
        count: counts.droppedExperiments,
      })
    }
    if (baked.skipped.length > 0) {
      toasts.push('caution', 'data.image.skipped', { count: baked.skipped.length })
    }
  } catch (error) {
    // **끊은 것은 실패가 아니다.** 굽는 중에 학생이 다른 단계로 가면 `cancelAll()`이
    // 워커를 끊고 그 거절이 여기로 온다 — 학생이 스스로 한 일이라 알릴 것이 없고,
    // 게다가 그 알림은 다음 화면에서 **"학습을 멈췄습니다"**라고 말한다(굽기는 학습이
    // 아니고, 여기는 학습 화면도 아니다). 이미지 판 넷이 같은 자리를 이렇게 다룬다.
    if (isClientError(error) && error.code === 'JOB_CANCELLED') return
    toasts.pushError(error)
  } finally {
    if (testJob.value === job) testJob.value = null
    job.done()
  }
}

/**
 * 들어온 파일을 읽어 넘긴다. **입구가 셋이어도 읽는 자리는 하나다** — 압축 파일 고르기,
 * 폴더 고르기, 끌어다 놓기가 전부 여기로 온다.
 */
async function readTest(files: readonly File[]): Promise<void> {
  if (files.length === 0) return

  // **거절하되 말한다** (architecture.md §8.10.4). 여기는 확인 판이 없어 받은 즉시
  // 굽는데 정본 워커를 둘 띄우는 것은 저사양 교실 PC라는 기준에 안 맞는다.
  // **거절은 입구인 여기서 한다** — 굽기 함수 안에서 보면 읽기가 자기 자신을 막는다.
  if (busy.value) {
    toasts.push('caution', 'preprocess.testImagesWhileBusy')
    return
  }

  // **읽는 것도 도는 일이다** (architecture.md §8.10.4, R22 C-3의 결정). 그 결정이
  // 데이터 화면 둘에만 적용돼 있었다 — 여기서는 큰 zip을 읽는 내내 드롭존이 초대색이고
  // 버튼이 열려 있어, 두 번 놓으면 `pendingTest`가 말없이 덮였다 (2026-09-02 R23 C-2).
  const job = start()
  testJob.value = job
  try {
    const single = files[0]
    // **압축 파일과 사진 파일을 같은 함수가 가른다** (`data/image/upload.ts`의 IMAGE_ACCEPT).
    const reading =
      files.length === 1 && single && single.name.toLowerCase().endsWith(ZIP_EXTENSION)
        ? await readImageZip(
            await readFileBytes(single),
            { labels: 'inferred' },
            {
              locale: uiLocale.value,
              // **여기서는 추측이 0이다.** 채점하려면 어차피 범주가 정확히 같아야 하므로
              // (`test-set.ts`), 그 목록이 곧 어느 인코딩인지의 증거다.
              expect: categories.value,
            },
          )
        : readImageFiles(files, { labels: 'inferred' })
    // **읽는 동안 떠났으면 여기서 멈춘다.** 읽기 구간에는 맡길 손잡이가 없어
    // `retire()`가 끊을 것이 없다 — 이 줄이 없으면 죽은 화면이 워커를 열어 **지금 열린
    // 파일에** 테스트 사진을 얹는다 (2026-09-02 R23 B-2).
    // 읽는 동안 누른 [취소]도 여기서 멈춘다 — 확인 창을 띄우지도 않는다.
    if (!alive() || job.cancelled()) return
    // 사진이 아니라 건너뛴 것은 세기 전에 빠졌다 — 몇 개인지 말한다 (open-decisions.md 108).
    if (reading.notImages > 0) {
      toasts.push('caution', 'data.image.notImages', { count: reading.notImages })
    }
    await requestTakeTest(reading.items)
  } catch (error) {
    toasts.pushError(error)
  } finally {
    if (testJob.value === job) testJob.value = null
    job.done()
  }
}

function onTestPick(event: Event): void {
  const input = event.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  // 같은 것을 다시 고를 수 있어야 한다. 값을 비우지 않으면 change가 다시 안 뜬다.
  input.value = ''
  void readTest(files)
}

/** 끌어다 놓는 중인가. 데이터 화면의 드롭존과 같은 표시다. */
const dragging = ref(false)

/**
 * 지금 놓으면 받는가. **받을 수 없는 동안에는 색을 안 바꾼다** — 바꾸면 받겠다고
 * 말해 놓고 거절하는 것이라, 학생은 놓은 뒤에야 안 받았음을 안다. 예측 화면의
 * 드롭존과 같은 규칙이다 (2026-09-02 R22 B-2).
 */
const inviting = computed(() => dragging.value && !busy.value)

const zipInput = ref<HTMLInputElement | null>(null)
const folderInput = ref<HTMLInputElement | null>(null)

/**
 * **고르는 입구가 둘인 이유는 폴더가 필수여서다.** 범주는 폴더 이름에서 나오므로
 * (`data/image/upload.ts`의 `categoryOf`) 사진을 낱개로 고르면 전부 범주 없음이 되어
 * `TEST_IMAGES_UNLABELED`로 거절당한다 — 학생이 고를 수 있는 길만 남긴다.
 *
 * 데이터 화면의 [사진 추가] 메뉴가 [사진 선택]과 [폴더 선택]을 가르는 것과 같은 갈림이고
 * (`data/image/sources.ts`), 여기서는 낱개 자리에 압축 파일이 선다. 이 화면은 그 메뉴를 쓰지 않는다
 * (open-decisions.md 67 결정 3).
 */
function pick(input: HTMLInputElement | null): void {
  input?.click()
}

/**
 * 테스트 사진 단추. **범주가 서기 전이면 파일을 고르게 하지 않고 이유를 알린다** — 고르고 나서
 * 거절당하면 학생은 고르는 시간을 버린다. 판정은 올리기 요청과 같은 줄이다(`testZipBlockFor`의 첫 줄).
 */
function pickTest(input: HTMLInputElement | null): void {
  const block = testBlock.value
  if (block !== null) {
    toasts.push('caution', `client.${block.code}`, block.params ?? {})
    return
  }
  pick(input)
}

/** 떨어뜨린 것. 압축 파일 하나이거나, 폴더째 끌어온 사진들이다. */
function onTestDrop(event: DragEvent): void {
  dragging.value = false
  void readTest([...(event.dataTransfer?.files ?? [])])
}

/**
 * 테스트용 사진을 전부 떼고 분할로 되돌린다.
 *
 * **실패를 삼키지 않는다.** 여기만 `try`가 없어서, 저장이 실패하면 아무것도 안 뜨는
 * 채로 경고창이 열려 있었다 — 표 쪽 셋과 같은 모양으로 맞춘다 (전 경로 감사).
 */
async function removeTest(): Promise<void> {
  const file = project.file
  if (!file) return

  const job = start()
  try {
    await project.save((live) => clearTestImages(live, new Date().toISOString()))
    manualTestChoice.value = 'holdout'
  } catch (error) {
    toasts.pushError(error)
  } finally {
    job.done()
    // **창은 성공하든 실패하든 닫는다.** 이유는 `TabularPrepPanel`의 `applyTest`와 같다.
    testRemoving.value = false
  }
}

/**
 * 체크박스는 **DOM을 파일 값으로 다시 쓴다** (architecture.md §8.15.1). 눌린 것이
 * 곧 값이 아니라, 값이 바뀐 결과가 눌린 상태다.
 */
function onStratify(event: Event): void {
  const input = event.target as HTMLInputElement
  const file = project.file
  if (file) {
    project.update((live) => ({
      ...live,
      document: withSplit(
        live.document,
        { stratify: !live.document.settings.split.stratify },
        new Date().toISOString(),
      ),
    }))
  }
  input.checked = project.file?.document.settings.split.stratify ?? false
}
</script>

<template>
  <div v-if="settings" class="flex flex-col gap-5">
    <!--
      **테스트 데이터를 어디서 받나는 종류별이다** (architecture.md §9.1.1).
      표는 라디오로 갈래를 묻지만 여기는 안 묻는다 — **사진을 올리면 그것이 곧 선택이고,
      지우면 분할로 돌아온다.** 라디오를 두면 "②를 골랐지만 아직 안 올림"이라는 상태가
      하나 더 생기는데, 사진에는 표의 미리보기·머리글 같은 중간 단계가 없다.

      **할 일 목록에는 안 올린다** (open-decisions.md "이미지 전처리의 할 일은 없다,
      그리고 테스트용 zip이 와도 안 생긴다"). 테스트 데이터는 언제나 선택이라 언제나 체크된
      항목이 되고, 그건 학생에게 아무것도 안 알려 준다.
    -->
    <AppPanel flow>
      <h2 v-if="wizardTitle === undefined" class="text-xl leading-tight font-bold">
        {{ t('preprocess.testDataTitle') }}
      </h2>
      <!--
        **머리말이 상태를 따라간다.** 군집화는 나누지 않으므로(architecture.md §3.6)
        "점수는 이 데이터로 매깁니다"가 그 자리에서 거짓이 된다.
      -->
      <p class="mt-1 text-ink-soft">
        {{
          t(
            splitsData(project.taskType)
              ? 'preprocess.testDataLead'
              : 'preprocess.testDataClustering',
          )
        }}
      </p>

      <!--
        **양자택일이고 라디오로 묻는다** — 표와 같은 문법이다 (`TabularPrepPanel`).

        한때 여기는 안 물었다. 사진을 올리는 것이 곧 선택이고 지우면 분할로 돌아오니
        라디오가 군더더기라는 이유였는데, **그러면 같은 질문을 두 종류가 다른 문법으로
        묻는다** (2026-08-29, 코드 소유자). 걱정했던 "②를 골랐지만 아직 안 올림"이라는
        중간 상태는 표가 이미 `manualTestChoice`로 풀어 두었다.

        **군집화면 이 갈래 자체가 없다** — 나누지 않으므로 어느 쪽도 뜻이 없고, 그
        사실은 위 머리말이 말한다.
      -->
      <div
        v-if="scored"
        class="mt-3 flex flex-col gap-4"
        :class="wizardTitle === undefined ? '' : 'lg:grid lg:grid-cols-2 lg:gap-x-4'"
      >
        <div :class="wizardTitle === undefined ? '' : 'contents'">
          <label class="flex cursor-pointer items-start gap-2">
            <input
              :ref="testChoiceRadios.register('holdout')"
              type="radio"
              name="image-test-data-choice"
              class="mt-1 size-4 shrink-0 accent-brand"
              :checked="testChoice === 'holdout'"
              @change="chooseHoldout"
            />
            <span class="flex flex-col">
              <span class="font-bold">{{ t('preprocess.testDataHoldout') }}</span>
              <span class="text-ink-faint">{{ t('preprocess.testDataImageHoldoutNote') }}</span>
            </span>
          </label>

          <div
            v-if="splitsByRatio"
            class="mt-3 flex flex-col gap-4"
            :class="wizardTitle === undefined ? 'ml-6' : 'order-1 lg:col-span-2'"
          >
            <slot name="split-ratio" />

            <div>
              <label class="flex cursor-pointer items-center gap-2">
                <AppInput
                  type="checkbox"
                  class="size-4 shrink-0 accent-brand"
                  :checked="settings.split.stratify"
                  :lock="stratifyLock"
                  @change="onStratify"
                />
                <span class="font-bold">{{ t('preprocess.stratify') }}</span>
              </label>
              <!-- 이유 없이 회색이면 고장으로 보인다. 켜진 채 잠겨도 학습은 무시한다 (결정문 55). -->
              <p v-if="stratifyReason" class="mt-1 ml-6 text-caution">{{ stratifyReason }}</p>
            </div>
          </div>
        </div>

        <div :class="wizardTitle === undefined ? '' : 'contents'">
          <label class="flex cursor-pointer items-start gap-2">
            <input
              :ref="testChoiceRadios.register('provided')"
              type="radio"
              name="image-test-data-choice"
              class="mt-1 size-4 shrink-0 accent-brand"
              :checked="testChoice === 'provided'"
              @change="chooseProvided"
            />
            <span class="flex flex-col">
              <span class="font-bold">{{ t('preprocess.testDataImageProvided') }}</span>
              <span class="text-ink-faint">{{ t('preprocess.testDataImageProvidedNote') }}</span>
            </span>
          </label>

          <div
            v-if="testChoice === 'provided'"
            class="mt-3"
            :class="wizardTitle === undefined ? 'ml-6' : 'order-1 lg:col-span-2'"
          >
            <template v-if="testPhotos > 0">
              <p class="text-ink-soft">
                {{ t('preprocess.testImagesUsing', { count: testPhotos }) }}
              </p>
              <!-- **되돌리는 것도 먼저 묻는다** — 실험이 함께 사라진다. -->
              <AppButton variant="secondary" class="mt-3" :action="requestRemoveTest">
                {{ t('preprocess.testImagesRemove') }}
              </AppButton>
            </template>

            <template v-else>
              <!--
                **고르기 전에 미리 말한다** (architecture.md §9.4). 범주가 서기 전에는
                대조할 목록이 없어서 어떤 사진도 판정할 수 없다. 버튼은 잠그지 않는다 —
                누르면 같은 판정으로 알린다(`pickTest`).
              -->
              <p v-if="testReason" class="text-caution">{{ testReason }}</p>

              <!--
                **데이터 화면과 같은 드롭존이다** (`views/data/ImagePanel.vue`). 파일
                입력을 날것으로 두면 브라우저마다 다른 회색 버튼이 나오고, 학생이 이미
                데이터 화면에서 익힌 "끌어다 놓으면 된다"가 여기서만 안 통한다.
              -->
              <div
                class="mt-3 grid place-items-center gap-3 rounded-panel border-2 border-dashed px-4 py-6 text-center transition-colors"
                :class="inviting ? 'border-brand bg-brand-soft' : 'border-line-strong bg-surface'"
                @dragover.prevent="dragging = true"
                @dragleave="dragging = false"
                @drop.prevent="onTestDrop"
              >
                <div>
                  <p class="font-bold">{{ t('preprocess.testImagesDrop') }}</p>
                  <p class="mt-1 text-ink-soft">{{ t('preprocess.testImagesDropNote') }}</p>
                </div>
                <div class="flex flex-wrap justify-center gap-2">
                  <AppButton variant="secondary" :lock="busyLock" @click="pickTest(folderInput)">
                    {{ t('preprocess.testImagesAddFolder') }}
                  </AppButton>
                  <AppButton variant="secondary" :lock="busyLock" @click="pickTest(zipInput)">
                    {{ t('preprocess.testImagesAdd') }}
                  </AppButton>
                  <!--
                    **받는 동안만 선다** (§8.10.4, 코드 소유자 결정 11). 깨진 사진에 워커가 붙들려도
                    떠나지 않고 물릴 수 있다. 이름은 데이터 화면의 굽기 [취소]와 같다.
                  -->
                  <AppButton v-if="testJob" variant="secondary" @click="cancelTest">
                    {{ t('common.cancel') }}
                  </AppButton>
                </div>
              </div>

              <input
                ref="zipInput"
                type="file"
                class="hidden"
                :accept="ZIP_EXTENSION"
                @change="onTestPick"
              />
              <!--
                **폴더째 고르는 입구를 따로 둔다** — 데이터 화면과 같은 이유다. 같은
                input에 `webkitdirectory`를 걸면 파일 하나만 고르는 길이 사라진다.
              -->
              <input
                ref="folderInput"
                type="file"
                webkitdirectory
                class="hidden"
                :accept="IMAGE_ACCEPT"
                @change="onTestPick"
              />
            </template>
          </div>
        </div>
      </div>

      <!--
        **군집화인데 사진이 올라와 있으면 지울 길이 있어야 한다.** 위 갈래가 통째로
        사라지므로, 여기가 없으면 학생은 안 쓰이는 사진을 안은 채 뺄 방법이 없다
        (R11 감사 B-3이 "권유하지 않는다"로 정한 것은 **없을 때** 이야기다).
      -->
      <div v-else-if="testPhotos > 0" class="mt-3">
        <h3 class="font-bold">{{ t('preprocess.testImagesTitle') }}</h3>
        <p class="mt-1 text-ink-soft">{{ t('preprocess.testImagesClustering') }}</p>
        <AppButton variant="secondary" class="mt-3" :action="requestRemoveTest">
          {{ t('preprocess.testImagesRemove') }}
        </AppButton>
      </div>

      <div
        class="mt-4"
        :class="wizardTitle === undefined ? '' : 'lg:grid lg:grid-cols-2 lg:gap-x-4'"
      >
        <slot />
      </div>
    </AppPanel>
  </div>

  <!--
    **올릴 때도 실험이 함께 사라진다.** 전에는 이 자리만 안 묻고 올린 뒤에 알렸다 —
    같은 판의 [지우기]는 묻는데 [올리기]는 안 묻는 상태였다(전 경로 감사). 설명문은
    표와 같은 것을 쓴다(`preprocess.testDataAttachDescription`) — 사라지는 것도
    사라지는 이유도 종류를 안 가린다.
  -->
  <AppDialog
    :open="testAttaching"
    :title="t('preprocess.testImagesAttachTitle')"
    :description="t('preprocess.testDataAttachDescription', experimentCount)"
    @close="cancelTakeTest"
  >
    <template #actions>
      <AppButton variant="secondary" @click="cancelTakeTest">
        {{ t('common.cancel') }}
      </AppButton>
      <AppButton variant="danger" :lock="busyLock" :action="confirmTakeTest">
        {{ t('preprocess.testImagesAttachConfirm') }}
      </AppButton>
    </template>
  </AppDialog>

  <!--
    **되돌리면 실험이 함께 사라진다.** 표가 같은 자리에서 같은 것을 묻는다
    (`TabularPrepPanel`의 `testDataRemoveTitle`). 라디오로 바꾸면서 필요해졌다 —
    예전에는 `테스트용 사진 지우기`라는 이름 붙은 버튼이 유일한 길이었지만, 이제는
    ①을 누르는 것이 곧 지우는 일이다.
  -->
  <AppDialog
    :open="testRemoving"
    :title="t('preprocess.testImagesRemoveTitle')"
    :description="t('preprocess.testDataRemoveDescription', experimentCount)"
    @close="testRemoving = false"
  >
    <template #actions>
      <AppButton variant="secondary" @click="testRemoving = false">
        {{ t('common.cancel') }}
      </AppButton>
      <AppButton variant="danger" :lock="busyLock" :action="removeTest">
        {{ t('preprocess.testImagesRemoveConfirm') }}
      </AppButton>
    </template>
  </AppDialog>
</template>
