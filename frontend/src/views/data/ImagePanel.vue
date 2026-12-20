<script setup lang="ts">
/**
 * **이미지 데이터**의 작업 공간. 사진을 받고, 무엇이 들어왔는지 확인시키고, 정본으로
 * 굽고, 범주에 앉힌다. 표의 `TabularPanel.vue`에 해당한다.
 *
 * **범주가 주인공이다.** 표에서 표가 화면을 다 쓰는 것과 같은 자리이고, 여기서는
 * 범주 칸들이 세로로 늘어선다 — 학생이 하는 일이 "이 사진을 어느 칸에 넣을까"라서다.
 *
 * **유형(분류·군집)을 여기서 묻지 않는다** (open-decisions.md "이미지 프로젝트의 데이터
 * 화면"). 라벨을 붙이는 자리가 여기이고, 유형은 학습 화면에서 고른다 — 업로드에서 못
 * 박으면 군집으로 시작한 학생이 분류로 갈 때 사진을 다시 올려야 한다.
 *
 * **읽기·굽기·앉히기는 전부 이 파일 밖에 있다** — 압축 파일을 읽는 것은
 * `data/image/upload.ts`, 굽는 것은 워커(`data/image/client.ts`), 프로젝트에 앉히는 것은
 * `project/images.ts`다. 여기 있는 것은 순서와 화면뿐이다.
 */

import { computed, defineAsyncComponent, onBeforeUnmount, ref, shallowRef, toRaw, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { dataKindFor, stepTextKey } from '@/data/kinds'

import AppButton from '@/components/AppButton.vue'
import AppDialog from '@/components/AppDialog.vue'
import AppEmpty from '@/components/AppEmpty.vue'
import AppField from '@/components/AppField.vue'
import AppSelect from '@/components/AppSelect.vue'
import StepActionBar from '@/components/StepActionBar.vue'
import StepFact from '@/components/StepFact.vue'
import StepFacts from '@/components/StepFacts.vue'
import StepHeader from '@/components/StepHeader.vue'
import { canonicalizeImages } from '@/data/image/client'
import type { PickImages } from '@/data/image/sources'
import { useImageSources } from '@/composables/useImageSources'
import { useThumbnails } from '@/composables/useThumbnails'
import { usePasteImages } from '@/composables/usePasteImages'
import { clearIfHeld, latestOnly, useWork } from '@/composables/useWork'
import { spawnCanonicalizeWorker } from '@/data/image/spawn'
import {
  readImageFiles,
  readImageZip,
  summarizeUpload,
  type UploadItem,
  ZIP_EXTENSION,
} from '@/data/image/upload'
import { ClientError, isClientError } from '@/errors'
import { useUiLocale } from '@/composables/useUiLocale'
import { MAX_CATEGORY_NAME_LENGTH } from '@/limits'
import { useGate } from '@/locks'
import { backboneFor, type BackboneSpec } from '@/ml/backbones'
import { imageRoomShortfall } from '@/data/image/room'
import { readFileBytes } from '@/project/download'
import { IMAGE_UNLABELED, type ProjectFile } from '@/project/format'
import {
  addCategory,
  addImages,
  countByCategory,
  hashesBetween,
  imageCategories,
  imageOverflow,
  moveImages,
  readImages,
  removeCategory,
  removeImages,
  renameCategory,
  requireRoomForPhotos,
  testCountByCategory,
} from '@/project/images'
import { dataSettings } from '@/project/schema'
import { factLabelKey } from '@/router/steps'
import { useStepWizard } from '@/step-wizard'
import { useProjectStore, type ProjectRevision } from '@/stores/project'
import { useToastStore } from '@/stores/toasts'
import ImageGrid from './ImageGrid.vue'
import ImageSourceMenu from './ImageSourceMenu.vue'

/** 그리기 창. **처음 열 때 받는다** — 그리지 않는 학생은 이 청크를 안 받는다(`useImageSources`). */
const SketchDialog = defineAsyncComponent(() => import('./SketchDialog.vue'))

defineProps<{ accept: string }>()

const { t } = useI18n()

/** 압축 파일 이름을 되살릴 때 쓰는 언어 (`data/zip-names.ts`). 좁히기는 `useUiLocale` 하나다. */
const uiLocale = useUiLocale()

/**
 * 이 단계의 설명문. **등록부가 준다** (architecture.md §8.10) — `steps.data.purpose`를
 * 직접 읽으면 표를 두고 쓴 문장("어떤 열이 있는지")이 이미지 화면에도 뜬다.
 */
const dataPurpose = stepTextKey(dataKindFor('image'), 'data', 'purpose')
const project = useProjectStore()
const toasts = useToastStore()

/**
 * [사진 추가] 메뉴의 손 — 숨은 input 둘·그리기 창·그림 이름 발급기. **판 하나에 한 벌이고**, 툴바·빈
 * 상태·범주 칸마다 선 메뉴가 전부 이것을 받는다(`composables/useImageSources.ts`).
 */
const fileInput = ref<HTMLInputElement | null>(null)
const folderInput = ref<HTMLInputElement | null>(null)
const {
  context: sources,
  onPicked,
  sketchOpen,
  sketchMounted,
  nameSketch,
  onSketchDone,
} = useImageSources({ fileInput, folderInput })
const dragging = ref(false)

/**
 * 지금 이 화면에서 도는 일들 (architecture.md §8.10.4). **읽기와 굽기와 저장이 겹친다** —
 * 굽는 동안 학생이 사진을 더 놓을 수 있고, 그때 `busy`가 칸 하나면 먼저 끝난 읽기가
 * **굽는 중인 자물쇠를 연다** (R21 A-1).
 */
const { busy, lock: busyLock, progress, start, cancelAll, retire } = useWork()

/** 읽었지만 아직 안 구운 것. **확인시키기 전에는 프로젝트를 손대지 않는다.** */
const pending = ref<readonly UploadItem[] | null>(null)

/**
 * 지금 굽고 있는 묶음. **확인 판과 다른 칸이다.**
 *
 * 굽는 동안 학생이 새로 놓으면 `pending`은 **새 묶음**이 되는데(§8.10.4, R21 A-1),
 * 같은 줄의 진행 표시와 [취소]는 여전히 **도는 묶음**의 것이다. 칸이 하나면 화면이
 * 그 둘을 구별해 말할 수 없어 **판이 세는 수와 버튼이 하는 일이 어긋난다**
 * (2026-09-02 R22 C-1).
 *
 * **판을 일마다로 쪼개지는 않는다** — 겹치는 굽기는 `busy`가 막으므로 도는 것은 언제나
 * 하나다. 여기 필요한 것은 목록이 아니라 **무엇이 도는지 이름을 아는 것**이다.
 *
 * **그 "하나"는 일을 먼저 잡았을 때만 참이다.** `bake()`가 `busy`를 보고 나서 `start()`
 * 전에 `await`를 하면 그 사이가 `busy`가 거짓인 창이라, 굽기를 한 번 더 부르면 워커가
 * 둘 뜨고 [취소]는 판만 닫고 굽기를 못 막았다 (2026-09-02 R22 재감사 B-1′). 그래서
 * 이 칸은 **묻기 전에** 채우고, [취소]는 진행 표시가 아니라 이 칸으로 판정한다.
 */
const baking = ref<readonly UploadItem[] | null>(null)

/** 갈아끼우는 읽기마다 표를 낸다 — 겹치면 마지막 것만 판에 선다 (`readPicked`). */
const nextRead = latestOnly()

/** 골라 둔 사진들. 옮기기·지우기의 대상이다. */
const selected = ref(new Set<string>())

/**
 * shift+클릭이 어디서부터 셀지. **선택 집합과 같은 자리에 둔다** — 사진이 지워지거나
 * 다른 범주로 옮겨지면 함께 정리해야 하고(아래 `watch`), 그 정리가 두 군데로 갈리면
 * 없어진 사진을 기준으로 **조용히 엉뚱한 범위**가 나온다.
 *
 * 범주를 함께 든다. 범위는 같은 카드 안에서만이다 (open-decisions.md).
 */
const anchor = ref<{ category: string; hash: string } | null>(null)

const naming = ref<{ mode: 'create' | 'rename'; from: string; value: string } | null>(null)
const removingCategory = ref<string | null>(null)
const deleting = ref(false)

const entries = computed(() => readImages(project.file))
const categories = computed(() => imageCategories(project.file))
/** 범주마다 테스트용 사진 장수. 이름 창의 gate와 범주 지우기의 확인 창이 읽는다. */
const testCounts = computed(() => testCountByCategory(project.file))
const counts = computed(() => countByCategory(project.file))
const unlabeled = computed(() => entries.value.filter((one) => one.category === IMAGE_UNLABELED))

/**
 * 범주별 묶음은 사진을 한 번 돌아 짓는다 (R43-5 C-3). 템플릿이 범주 칸마다 `filter`를 부르면 렌더마다 범주 수 × 사진
 * 수였고, 고르기 클릭 한 번에도 새 배열이 되어 모든 칸이 다시 그려졌다.
 */
type Entry = (typeof entries.value)[number]
const NO_ENTRIES: readonly Entry[] = []
const byCategory = computed(() => {
  const groups = new Map<string, Entry[]>()
  for (const one of entries.value) {
    const group = groups.get(one.category)
    if (group) group.push(one)
    else groups.set(one.category, [one])
  }
  return groups
})

function entriesOf(category: string): readonly Entry[] {
  return byCategory.value.get(category) ?? NO_ENTRIES
}

/**
 * 해시 -> 썸네일 주소. **만들고 놓아주는 것은 `useThumbnails`가 한다** — 다섯 화면이
 * 같은 모양을 각자 들고 있었고, 여섯 번째가 놓아주기를 빠뜨리면 그 사진의 바이트가
 * 탭이 닫힐 때까지 남는다 (V11 R5 C-2).
 */
const { urls } = useThumbnails(entries)

/** 없어진 사진이 고른 채로 남으면 "3장 옮기기"가 거짓말이 된다. */
watch(
  entries,
  (current) => {
    const alive = new Set(current.map((one) => one.hash))
    selected.value = new Set([...selected.value].filter((hash) => alive.has(hash)))
    if (anchor.value && !alive.has(anchor.value.hash)) anchor.value = null
  },
  { immediate: true },
)

// **떠나면 굽던 것을 끊고 끝났다고 표시한다** (§8.10.4). `cancelAll`은 [취소]가 쓴다.
onBeforeUnmount(retire)

/**
 * [취소]. **굽는 중이면 굽기를 끊고, 아니면 확인 판을 비운다.**
 *
 * 끊으면 굽기의 `catch`가 자기가 든 묶음만 치운다 — 여기서 판까지 비우면 **그 사이에
 * 학생이 새로 놓은 것이 함께 날아간다** (§8.10.4).
 *
 * **굽는 중인지는 `baking`으로 판정한다.** 진행 표시는 워커의 첫 보고에서야 생기므로,
 * 자리를 묻는 동안 누른 [취소]가 그것을 보면 판만 접고 굽기는 그대로 시작한다
 * (R22 재감사 B-1′). 칸을 비우는 것이 곧 신호다 — `bake()`가 `await` 뒤에 그것을 본다.
 */
function cancelBaking(): void {
  if (baking.value) {
    baking.value = null
    cancelAll()
  } else pending.value = null
}

/**
 * 바가 지금 말하고 있는 묶음. **도는 것이 있으면 그것이다** — 진행 표시와 [취소]가
 * 그 묶음의 것이라, 판만 새 묶음을 세면 화면이 서로 다른 둘을 한 줄에서 말한다.
 */
const shownBatch = computed(() => baking.value ?? pending.value)

/**
 * 굽는 동안 새로 놓여 **차례를 기다리는** 묶음. 없으면 `null`이다.
 *
 * 이것이 있다는 것은 판에 선 것과 도는 것이 다르다는 뜻이고, 그때 화면은 둘을 **따로**
 * 말해야 한다 (2026-09-02 R22 C-1).
 */
const waiting = computed(() => {
  const held = baking.value
  const next = pending.value
  return held !== null && next !== null && next !== held ? next : null
})

/** 굽기 전에 보여줄 요약. **중첩 흡수가 조용히 틀릴 수 있는 유일한 자리다.** */
const summary = computed(() => (shownBatch.value ? summarizeUpload(shownBatch.value) : []))

function labelOf(category: string): string {
  return category === IMAGE_UNLABELED ? t('meta.image.unlabeled') : category
}

/** 이 프로젝트가 쓰는 백본. **자리를 묻는 데도 굽는 데도 같은 것이 필요하다.** */
function backboneOf(file: ProjectFile | null): BackboneSpec | undefined {
  if (!file) return undefined
  return backboneFor(dataSettings('image', file.document.settings).backboneId)
}

/** 압축 파일인가 사진인가. **학생에게 묻지 않는다** — 확장자가 이미 답을 갖고 있다. */
async function readPicked(
  files: readonly File[],
  into: string,
  /**
   * 확인 판에 이미 선 것이 있으면 **갈아끼우지 말고 뒤에 붙인다.**
   *
   * **붙여넣기와 그리기만 그렇다** (`open-decisions.md` "이미지 붙여넣기", 67 — 그린 그림도
   * 디스크에 없다, `data/image/sources.ts`의 `appends`). 놓은 파일은 디스크에
   * 남아 다시 놓을 수 있지만 **붙여넣은 스크린샷은 어디에도 없다** — 다시 찍어야 한다.
   * 클립보드는 한 번에 한 장이라 스무 장을 모으는 수업이 붙여넣기 스무 번이 되고, 그
   * 사이 한 번이라도 확인을 안 누르면 앞 장이 말없이 사라졌다 (R24 B-10).
   *
   * **갈리는 것은 규칙이 아니라 되돌릴 수 있는가다.**
   */
  { append = false }: { append?: boolean } = {},
): Promise<void> {
  if (files.length === 0) return
  // **굽는 중이어도 받는다.** 확인 판이 있는 화면이라 받아 두었다가 굽기가 끝난 뒤 그
  // 자리에 세우면 된다 — 돌려보내는 것보다 낫다 (§8.10.4). 잠금은 셈이 지키므로
  // 여기서 잡아도 굽는 중인 자물쇠가 열리지 않는다.
  const job = start()
  /**
   * **갈아끼우는 읽기가 겹치면 나중에 놓은 것이 선다** (`latestOnly`) — 큰 zip을 놓고 곧바로 사진
   * 몇 장을 놓으면 늦게 끝난 zip이 판을 덮었다. 붙여넣기는 표를 안 받는다 — 덧붙이는 것이라
   * 앞의 갈아끼우기를 낡게 하지 않는다. **거꾸로는 지키지 않는다:** 갈아끼우는 읽기가 늦게 끝나면
   * 그 사이 붙여넣은 것은 판에서 밀려난다 — 붙여넣기를 한 번 더 하면 된다(open-decisions.md 90).
   * 무는 검사: `table-read-race.spec.ts`의 *"붙여넣기는 앞의 읽기를 밀어내지 않는다"*(앞쪽만 — 밀려나는 쪽은
   * 무는 검사가 없고 감사가 재현했다, 사람 확인).
   */
  const current = append ? null : nextRead()
  const stale = (): boolean => current !== null && !current()
  try {
    const [only] = files
    // **구조가 있으면 구조가 이긴다.** 폴더나 zip이 라벨을 들고 있으면 그것이 답이고,
    // `into`는 구조가 없는 사진이 떨어질 자리다 (open-decisions.md "zip 읽기 규칙 다섯").
    const reading =
      files.length === 1 && only && only.name.toLowerCase().endsWith(ZIP_EXTENSION)
        ? await readImageZip(
            await readFileBytes(only),
            { labels: 'inferred', fallbackCategory: into, known: categories.value },
            {
              locale: uiLocale.value,
              // **이미 있는 범주가 대조표다.** 겹치면 그 인코딩이 답이라는 것이 증명된다.
              expect: categories.value,
            },
          )
        : readImageFiles(files, {
            labels: 'inferred',
            fallbackCategory: into,
            known: categories.value,
          })
    const items = reading.items
    // **굽기 전에 막는다** (project/images.ts의 imageOverflow). 여기서 걸러야 백본이
    // 안 돌고, 학생은 확인 판을 지나 기다린 뒤에 지우기부터 하는 일을 안 겪는다.
    const overflow = imageOverflow(project.file, items.length)
    if (overflow) throw new ClientError('IMAGE_TOO_MANY_PHOTOS', { ...overflow })
    // 상한을 꺼도 안 꺼지는 끝 — `.mlpx` 한 파일의 엔트리 수다 (project/images.ts).
    requireRoomForPhotos(project.file, items.length)

    // **자리도 같은 시점에 묻는다** (open-decisions.md "이미지가 들어갈 자리는 굽기
    // 전에 묻는다"). 장수와 다른 축이다 — 위는 이 앱이 정한 수이고 이건 그 기기의
    // 남은 자리다. 백본을 모르면 임베딩 몫을 못 세므로 그때는 묻지 않는다.
    const spec = backboneOf(project.file)
    if (spec) {
      const shortfall = await imageRoomShortfall(project.file, items.length, spec)
      if (shortfall) throw new ClientError('IMAGE_PHOTOS_EXCEED_STORAGE', { ...shortfall })
    }
    if (stale()) return
    // 사진이 아니라 건너뛴 것은 세기 전에 빠졌다 — 몇 개인지 말한다 (open-decisions.md 108).
    if (reading.notImages > 0) {
      toasts.push('caution', 'data.image.notImages', { count: reading.notImages })
    }
    pending.value = append && pending.value ? [...pending.value, ...items] : items
  } catch (error) {
    if (!stale()) toasts.pushError(error)
  } finally {
    job.done()
  }
}

/**
 * [사진 추가] 메뉴가 받은 것을 이 칸으로 읽는다. **드롭·붙여넣기가 쓰는 그 함수다** — 입력 방식이
 * 늘어도 길은 하나다(`data/image/sources.ts`). 덧붙일지는 줄이 정한다(`appends`).
 *
 * 메뉴마다 칸을 묶은 함수를 하나씩 준다 — 숨은 input이 하나여도 결과가 어느 칸으로 갈지 판에 따로
 * 들고 있지 않는다.
 */
function pickInto(category: string): PickImages {
  return (files, { appends }) => void readPicked(files, category, { append: appends })
}

/** 범주가 없는 자리(툴바·빈 상태)의 메뉴. 판에 떨어뜨린 것과 같이 라벨이 없다. */
const pickUnlabeled = pickInto(IMAGE_UNLABELED)

/** 판 전체에 떨어뜨린 것. **어느 칸도 아니므로 라벨이 없다.** */
function onDrop(event: DragEvent): void {
  dragging.value = false
  void readPicked([...(event.dataTransfer?.files ?? [])], IMAGE_UNLABELED)
}

// **붙여넣기는 놓기와 같은 일이다** (`open-decisions.md` "이미지 붙여넣기"). 범주를 묻는
// 모달을 두지 않는다 — 스무 장을 모으는 수업에서 모달이 스무 번 뜨고, 범주가 하나도
// 없을 때를 따로 정해야 한다. 여기로 오면 그 둘이 다 사라진다.
// **그리기 창이 떠 있는 동안은 받지 않는다** — 창 안에서 누른 Ctrl+V가 뒤의 판으로 새면 안 된다
// (`usePasteImages`의 `paused`, open-decisions.md 67).
usePasteImages(
  (files) => void readPicked(files, IMAGE_UNLABELED, { append: true }),
  () => sketchOpen.value,
)

/**
 * 확인한 것을 굽는다. **정본 크기는 백본이 정한다** — 224로 구운 정본은 260을 요구하는
 * 백본에 못 가므로, 그 값이 파일에도 함께 적힌다.
 */
async function bake(): Promise<void> {
  const items = pending.value
  const file = project.file
  if (!items || !file || busy.value) return

  const backbone = backboneOf(file)
  if (!backbone) {
    toasts.pushError(new ClientError('BACKBONE_UNAVAILABLE'))
    return
  }

  // **일을 먼저 잡는다.** 아래 자리 묻기가 `await`라, 이것이 뒤에 있으면 그 사이가
  // `busy`가 거짓인 창이 되어 굽기가 둘 뜨거나 [취소]가 굽기를 못 막는다
  // (2026-09-02 R22 재감사 B-1′). 거절 갈래마다 놓고 돌아간다.
  const job = start({ warnsOnUnload: true })
  /**
   * **굽기를 시작한 프로젝트** (`stores/project.ts`의 `claim`). 프로젝트를 옮기면 `App.vue`의
   * 화면 키가 이 판을 새로 띄워 굽기를 끊고 판의 묶음도 버린다(키는 판을 가리지 않는다 —
   * `project-switch-remount.spec.ts`는 이 판의 굽기 전 묶음과 다른 판의 굽는 중 전환을 잰다).
   * 이것은 그 키가 못 덮는 틈 — 파일이 바뀐 뒤 판이 내려가기 전 — 을 막는다. 옮겼으면 그
   * 묶음은 앞 프로젝트의 것이라 앉히지 않고 판에서도 접는다. 굽기 뒤의 확인은
   * `image-panel-drop.spec.ts`의 *"굽는 동안 다른 프로젝트로 옮기면"*이 문다. 굽기 전의
   * 확인은 사람 확인이다.
   */
  const ours = project.claim()
  /** 개정이 실제로 앉았는가. **아래 `finally`의 판정 근거다.** */
  let seated = false
  // **무엇이 도는지 화면이 알아야 한다.** 여기서부터 확인 판과 도는 묶음이 갈릴 수 있고,
  // [취소]가 이 칸을 비우는 것이 "굽지 마라"는 신호다.
  baking.value = items

  // **놓는 자리는 하나다.** 일을 잡은 뒤로는 갈래마다 손으로 놓지 않는다 — 자리 묻기가
  // `await`이고 **그것은 던질 수 있다**(`detectCanonicalFormat`은 2d 컨텍스트가 없거나
  // 구울 수 있는 형식이 하나도 없으면 던진다). 갈래 하나만 빠뜨리면 `busy`가 참인 채로
  // 굳어 **학생이 그 화면에서 아무것도 못 하게 된다** (2026-09-02 R22 재감사 뒤).
  try {
    // **상한을 여기서 다시 묻는다** (architecture.md §8.10.4). 받을 때 이미 물었지만,
    // **굽는 동안 놓은 묶음은 앞 묶음이 아직 파일에 안 앉은 수로 통과했다** — 둘 다 앉고
    // 나면 상한을 넘어 있다 (2026-09-02 R22 B-1). 일을 잡은 뒤라 겹쳐 굽는 것은 `busy`가
    // 막고, 여기 오는 시점이면 앞 묶음은 이미 앉아 있고, 워커를 돌리기 전이라 **거절이
    // 기다린 시간을 버리지 않는다.** R21이 둘째 묶음을 살리기 전까지는 아무도 이 자리에
    // 닿지 못했다.
    const overflow = imageOverflow(file, items.length)
    if (overflow) throw new ClientError('IMAGE_TOO_MANY_PHOTOS', { ...overflow })
    // 엔트리 수 한계도 같은 이유로 다시 묻는다. 무는 검사: `archive-entry-gates.spec.ts`의
    // *"굽는 동안 놓은 둘째 묶음은 굽기 직전에 막힌다"*.
    requireRoomForPhotos(file, items.length)

    const shortfall = await imageRoomShortfall(file, items.length, backbone)
    if (shortfall) throw new ClientError('IMAGE_PHOTOS_EXCEED_STORAGE', { ...shortfall })

    // **묻는 동안 [취소]가 눌렸으면 굽지 않는다.** 그 신호는 `baking`이 비어 있는
    // 것이다. 취소는 실패가 아니므로 던지지 않고 조용히 돌아간다.
    //
    // **판도 함께 접는다** (§8.10.4, 2026-09-02 R23 C-1). 그 전에는 이 창에서만 묶음이
    // 남고 워커가 도는 중에 취소하면 지워져 **같은 단추가 창마다 다른 결과를 냈다.**
    if (toRaw(baking.value) !== toRaw(items) || !ours()) {
      clearIfHeld(pending, items)
      return
    }

    job.report(0, items.length)
    const byPath = new Map(items.map((item) => [item.path, item.category]))
    const handle = canonicalizeImages(
      items.map((item) => item.file),
      {
        createWorker: spawnCanonicalizeWorker,
        size: backbone.canonicalSize,
        onProgress: (completed, total) => {
          job.report(completed, total)
        },
      },
    )
    job.hold(handle)

    const result = await handle.result
    if (!ours()) {
      clearIfHeld(pending, items)
      return
    }
    /**
     * **한 장도 못 구웠으면 저장하지 않는다** (2026-09-28 감사 A-1). 성공 알림 대신 건너뛴
     * 것만 말하고 **판을 남긴다** — `seated`가 거짓이라 아래 `finally`가 접지 않는다. 앉히면
     * 본체 없는 참조가 남아 내보내기와 다시 열기가 둘 다 막혔다. 무는 검사:
     * `image-panel-fail.spec.ts`의 *"전부 건너뛰면 저장하지 않고 판을 남긴다"*.
     */
    if (result.images.length === 0) {
      toasts.push('caution', 'data.image.skipped', { count: result.skipped.length })
      return
    }
    // **굽는 동안 파일이 달라졌을 수 있다** — 붙든 것이 아니라 지금 파일에 얹는다
    // (architecture.md §8.10.3). 셈은 얹은 결과에서 나오므로 여기서 받아 둔다.
    let counts = { added: 0, duplicates: 0 }
    await project.save((live) => {
      const applied = addImages(
        live,
        // 워커는 이름으로만 대답한다. 그 이름이 곧 압축 파일 안의 경로라 범주를 되찾는다.
        result.images.map((image) => ({
          hash: image.hash,
          bytes: image.bytes,
          category: byPath.get(image.sourceName) ?? IMAGE_UNLABELED,
        })),
        {
          canonicalSize: backbone.canonicalSize,
          now: new Date().toISOString(),
          format: result.format,
        },
      )
      counts = { added: applied.added, duplicates: applied.duplicates }
      // **여기까지 왔으면 앉는다.** 아래 `finally`가 이 표시로 판을 접을지 정한다.
      seated = true
      return applied.project
    })
    toasts.push('success', 'data.image.added', { count: counts.added })
    // **조용히 넘기지 않는다.** 40장을 올렸는데 12장만 늘어난 것을 학생은 고장으로 본다.
    if (counts.duplicates > 0) {
      toasts.push('info', 'data.image.duplicates', { count: counts.duplicates })
    }
    if (result.skipped.length > 0) {
      toasts.push('caution', 'data.image.skipped', { count: result.skipped.length })
    }
  } catch (error) {
    // **취소는 판을 접는다** (§8.10.4, R23 C-1). 학생이 누른 것이므로 실패로 말하지 않는다.
    if (isClientError(error) && error.code === 'JOB_CANCELLED') clearIfHeld(pending, items)
    else toasts.pushError(error)
  } finally {
    /**
     * **앉았을 때만 판을 접는다** (§8.10.4, 2026-09-02 R23 B-1). 저장이 쿼터로 거절돼도
     * 사진은 이미 앉아 있다 — 스토어가 `file.value`를 먼저 바꾼다. 반대로 워커가 죽거나
     * 상한에 걸리면 앉은 것이 없으니 묶음이 판에 남아야 **다시 누를 수 있다.**
     *
     * 표 화면 둘과 같은 모양이다 — **셋이 다르면 어느 쪽이 맞는지 다음 사람이 판단해야
     * 하고, 판단은 틀린다.**
     */
    if (seated) clearIfHeld(pending, items)
    // **내가 든 것만 놓는다.** 겹치는 굽기는 `busy`가 막지만, 같은 규율을 여기서도 쓴다.
    clearIfHeld(baking, items)
    job.done()
  }
}

async function save(next: ProjectRevision): Promise<void> {
  const job = start()
  try {
    // 받은 것을 그대로 넘기지만 **모양은 지킨다** — 화면의 쓰기는 언제나 함수다
    // (architecture.md §8.10.3, `ui-rules.spec.ts`의 "화면은 스토어에 함수로 쓴다").
    await project.save((live) => next(live))
  } catch (error) {
    toasts.pushError(error)
  } finally {
    job.done()
  }
}

/**
 * 한 장을 고르거나 풀고, shift를 함께 눌렀으면 **기준점부터 여기까지 전부 고른다.**
 *
 * **더하기만 한다** (open-decisions.md) — 갈아치우면 앞서 고른 것이 말없이 사라지는데
 * 되돌릴 단추가 없다. 기준점이 다른 카드에 있거나 없으면 보통 클릭으로 친다.
 */
function toggle(category: string, hash: string, extend: boolean): void {
  const from = anchor.value
  const next = new Set(selected.value)

  if (extend && from && from.category === category) {
    const range = hashesBetween(entriesOf(category), from.hash, hash)
    // 범위가 비면(기준점이 그새 사라졌다) 보통 클릭으로 떨어진다.
    if (range.length > 0) {
      for (const one of range) next.add(one)
      selected.value = next
      return
    }
  }

  if (!next.delete(hash)) next.add(hash)
  selected.value = next
  anchor.value = { category, hash }
}

function pickAll(category: string): void {
  const next = new Set(selected.value)
  const all = entriesOf(category)
  const everyPicked = all.every((entry) => next.has(entry.hash))
  for (const entry of all) {
    if (everyPicked) next.delete(entry.hash)
    else next.add(entry.hash)
  }
  selected.value = next
}

async function moveSelected(to: string): Promise<void> {
  const file = project.file
  if (!file || selected.value.size === 0) return
  const hashes = [...selected.value]
  await save((live) => moveImages(live, hashes, to, new Date().toISOString()))
  selected.value = new Set()
}

async function deleteSelected(): Promise<void> {
  const file = project.file
  if (!file) return
  const hashes = [...selected.value]
  await save((live) => removeImages(live, hashes, new Date().toISOString()))
  selected.value = new Set()
  deleting.value = false
}

/**
 * 이름 창의 `commitName`의 거절. **등록된 칸(`@/locks`의 `categoryName`)이 판정한다** (결정문 65).
 * 전에는 `commitName`이 말없이 `return`했고, 이름 칸에서 Enter를 누르면(`@submit.prevent`) 잠금을
 * 건너 그 조용한 길로 갔다. `image-panel-fail.spec.ts`의 *"decision 65: naming a category through
 * Enter"*가 문다.
 *
 * **[확정]은 이름으로 잠그지 않는다** (결정문 65 "구조 뒤 감사에서 더한 것") — 회색인데 눌러도
 * 조용했다. 누르면 창 안에 이유 문장이 선다. 잠금은 진행 중(`busyLock`)뿐이다.
 */
const { reasons: nameReasons, refuse: refuseName } = useGate('categoryName', () => ({
  mode: naming.value?.mode ?? 'create',
  from: naming.value?.from ?? '',
  value: naming.value?.value ?? '',
  categories: categories.value,
  testCategories: [...testCounts.value.keys()],
}))

/** 만들기와 이름 바꾸기가 같은 창이다 — 묻는 것이 이름 하나로 같다. 창 안에 늘 서는 문장이다. */
const nameTaken = computed(() => naming.value !== null && nameReasons.value.includes('nameTaken'))

/** 이름을 확정할 수 없는 이유 → 문장 키. **키를 조립하지 않는다.** */
const NAME_REFUSAL_KEYS = {
  nameRequired: 'data.image.nameRequired',
  nameInvalid: 'data.image.nameInvalid',
  nameTaken: 'data.image.nameTaken',
  nameTakenByTest: 'data.image.nameTakenByTest',
} as const

/**
 * **거절은 창 안에서 말한다** (결정문 65 "모달 창 안의 거절"). 알림은 모달 창의 최상위 층 뒤에
 * 그려져 배경막에 덮인다. **거절한 그 창의 그 사유가 그대로인 동안만** 보인다 — 이름을 고쳐 사유가
 * 바뀌면 걷히고, 창을 새로 열면(`naming`이 새 객체다) 비어 있다. `nameTaken`은 창 안에 늘 서는
 * 문장이 이미 말하므로 여기서 다시 말하지 않는다.
 */
const refusedName = shallowRef<{
  readonly draft: object
  readonly code: keyof typeof NAME_REFUSAL_KEYS
} | null>(null)
const shownNameRefusal = computed(() => {
  const refused = refusedName.value
  const draft = naming.value
  if (refused === null || draft === null || toRaw(draft) !== refused.draft) return null
  if (refused.code === 'nameTaken' || nameReasons.value[0] !== refused.code) return null
  return NAME_REFUSAL_KEYS[refused.code]
})

async function commitName(): Promise<void> {
  const draft = naming.value
  const file = project.file
  // 도는 중이면 두 번 누른 것이다 — 진행 중 잠금과 같은 뜻이라 말하지 않는다.
  if (!draft || !file || busy.value) return
  const code = refuseName()[0]
  if (code !== undefined) {
    refusedName.value = { draft: toRaw(draft), code }
    return
  }
  const name = draft.value.trim()
  /**
   * **이름 바꾸기가 파일에 적용됐는가** — `renameCategory`가 **돌아온 뒤** 선다(`bake`의 `seated`와 같은 모양). 저장이 쿼터로
   * 거절돼도 스토어는 새 값을 들고 있으므로 적용된 것이다. 함수가 던지면(gate를 지난 우리 버그) 안 선다. 무는 검사:
   * `image-panel-rename-pending.spec.ts`의 *"쿼터 거절"*·*"던지면"*.
   */
  let applied = false
  await save((live) => {
    if (draft.mode === 'create') return addCategory(live, name, new Date().toISOString())
    const renamed = renameCategory(live, draft.from, name, new Date().toISOString())
    applied = true
    return renamed
  })
  // **판에 선 묶음도 새 이름을 따라간다** (2026-09-23 R38 A-1). 묶음은 범주 이름을
  // 문자열로 들고 있어서, 안 옮기면 굽는 순간 `addImages`가 **지운 옛 이름을 되살려**
  // 사진을 거기 앉힌다 — 학습은 그것을 다른 클래스로 배운다.
  if (applied) {
    retagPending(draft.from, name)
    // shift+클릭의 기준점도 이름을 든다 — 안 옮기면 범위 선택이 보통 클릭으로 떨어진다
    // (R38 C-7, 해는 없지만 조용했다).
    if (anchor.value?.category === draft.from) anchor.value = { ...anchor.value, category: name }
  }
  naming.value = null
}

/**
 * 확인 판에 선 묶음의 범주 이름을 바꾼다. **이미 앉은 사진에 `renameCategory`·
 * `removeCategory`가 하는 일을 판에도 한다** — 판은 저장소 밖이라 그 둘이 못 본다.
 *
 * 굽는 중인 묶음(`baking`)은 안 건드린다 — 그동안은 `busy`라 이름 창과 삭제가 잠긴다.
 */
function retagPending(from: string, to: string): void {
  if (!pending.value) return
  pending.value = pending.value.map((item) =>
    item.category === from ? { ...item, category: to } : item,
  )
}

/**
 * 범주 지우기의 확인 창 문장. **그 범주에 테스트용 사진이 있으면 지워진다고 장수와 함께 말한다** (open-decisions.md 106 개정 2) —
 * 훈련 사진과 달리 되돌릴 수 없다.
 */
const removeCategoryDescription = computed(() => {
  const name = removingCategory.value ?? ''
  const count = testCounts.value.get(name) ?? 0
  return count > 0
    ? t('data.image.removeCategoryWithTestDescription', { count, name }, count)
    : t('data.image.removeCategoryDescription', { name })
})

async function commitRemoveCategory(): Promise<void> {
  const file = project.file
  const name = removingCategory.value
  if (!file || name === null) return
  await save((live) => removeCategory(live, name, new Date().toISOString()))
  // 지운 범주에 서 있던 판의 사진은 **라벨 없음**으로 — 이미 앉은 사진과 같은 규칙이다.
  retagPending(name, IMAGE_UNLABELED)
  removingCategory.value = null
}
/** 마법사 (`open-decisions.md` 125). 범주를 만든 뒤 사진을 추가한다. */
const PHOTO_STEP = factLabelKey('datasetReady', 'image')
const wizard = useStepWizard('data')
const part = computed(() =>
  wizard.step === undefined ? undefined : wizard.at === PHOTO_STEP ? 'photos' : 'category',
)
// 판이 어디서나 사진을 받으므로, 읽은 묶음을 확인하는 자리로 데려간다.
watch(shownBatch, (batch) => {
  if (batch !== null) wizard.go(PHOTO_STEP)
})
</script>

<template>
  <div
    class="flex min-h-full flex-col gap-5 p-4 sm:p-5"
    :class="wizard.step === undefined ? '' : 'max-md:fill-shell'"
    @dragover.prevent="dragging = true"
    @dragleave="dragging = false"
    @drop.prevent="onDrop"
  >
    <StepHeader :title="t('steps.data.label')" :purpose="t(dataPurpose)" />

    <!--
      **할 일 카드이자 동작 자리다** (§8.13.1 "동작 바는 화면들이 함께 쓴다"). 표 경로·학습·예측과
      같은 컴포넌트다.

      **판 전체의 동작이 여기 모인다** (§8.9). 머리에 있던 [사진 추가]가 내려와, 범주 카드의
      [여기에 사진 추가](그 범주로 들어간다)와 자리로 구별된다. 빈 상태와 같은 순서,
      같은 색이다 — 사진이 생겼다고 파란 버튼이 다른 것으로 옮겨 가면 학생은 화면이
      바뀐 줄 안다.

      **굽기 전에는 바가 읽은 결과를 든다** (open-decisions.md "zip 읽기 규칙 다섯").
      감싼 겹을 벗기는 판정은 구조만으로 답이 없는 자리이고, 이 줄이 그것을 시끄럽게
      만든다 — 표 경로가 시트와 머리글을 바에서 확인시키는 것과 같다.

      **아무것도 없을 때는 단추가 안 선다** (카드만 선다). 그때 동작의 유일한 출처는 화면 가운데 빈 상태다.
    -->
    <StepActionBar
      step="data"
      :wizard="wizard"
      :end-is-next="shownBatch !== null"
      :end-is-tool="!shownBatch"
    >
      <!--
        **단추는 한 사슬이다.** 읽은 묶음이 서 있으면 [취소]·[이 사진 사용]이고, 아니면 [범주 만들기]·[사진 추가]다
        — 둘이 한꺼번에 서지 않는다. main의 바깥 조건(`pending || entries || categories`)과 `shownBatch`를 한 사슬로 합쳤다.
      -->
      <template #end>
        <template v-if="shownBatch && (pending || entries.length > 0 || categories.length > 0)">
          <!--
            **이름은 하나다.** 굽는 중에는 이 단추가 도는 준비를 끊고 아닐 때는 확인 판을
            접지만, 그 차이를 **단추 이름으로 말하지 않는다** — 상태에 따라 글자가 바뀌는
            단추는 학생이 같은 자리를 다시 배워야 한다. 무엇이 도는지와 무엇이 기다리는지는
            **바 왼쪽 두 줄**이 이미 말하고 있다 (2026-09-02, 코드 소유자 판단).
          -->
          <AppButton variant="secondary" @click="cancelBaking">
            {{ t('common.cancel') }}
          </AppButton>
          <AppButton :lock="busyLock" :action="bake">{{ t('data.image.use') }}</AppButton>
        </template>
        <!-- 범주가 없는 동안에는 가운데의 단추가 유일한 출처다. -->
        <AppButton
          v-else-if="part === 'category' && categories.length > 0"
          variant="secondary"
          @click="naming = { mode: 'create', from: '', value: '' }"
        >
          {{ t('data.image.newCategory') }}
        </AppButton>
        <template
          v-else-if="
            part !== 'category' && !shownBatch && (entries.length > 0 || categories.length > 0)
          "
        >
          <AppButton
            v-if="part === undefined"
            @click="naming = { mode: 'create', from: '', value: '' }"
          >
            {{ t('data.image.newCategory') }}
          </AppButton>
          <!-- [사진 추가]·[폴더에서 추가] 둘이 메뉴 하나가 되었다(open-decisions.md 67 결정 1). -->
          <ImageSourceMenu
            :label="t('data.image.add')"
            :context="sources"
            :pick="pickUnlabeled"
            :lock="busyLock"
          />
        </template>
      </template>

      <!-- 읽은 묶음의 요약과 굽기 진행 — 상태 자리다. 좁은 폭에서는 엄지 바의 단추 아래 행이다. -->
      <template v-if="shownBatch" #below>
        <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <span class="font-bold">{{ t('data.image.readTitle', shownBatch.length) }}</span>
          <!--
            **판에 선 것과 도는 것이 갈리면 따로 말한다** (§8.10.4, R22 C-1). 굽는 동안
            새로 놓은 묶음은 이 줄이 되고, 위의 요약과 오른쪽 [취소]는 **도는 묶음**의
            것이다. 한 수만 보이면 학생은 [취소]가 방금 놓은 것을 물릴 줄 안다.
          -->
          <span v-if="waiting" class="text-ink-soft">
            {{ t('data.image.readWaiting', waiting.length) }}
          </span>
          <span v-if="progress" class="tabular-nums text-ink-soft">
            {{ t('meta.image.preparing', { done: progress.completed, total: progress.total }) }}
          </span>
        </div>
      </template>
    </StepActionBar>

    <!-- 범주별 개수는 본문의 몫이다 — 엄지 바에는 상태·진행 한 줄까지만 선다. -->
    <ul v-if="shownBatch" class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-1">
      <li v-for="one in summary" :key="one.category" class="flex items-baseline gap-1.5">
        <span class="max-w-40 truncate font-bold text-ink-soft" :title="labelOf(one.category)">
          {{ labelOf(one.category) }}
        </span>
        <!--
          **여기서 세는 것은 사진이 아니라 파일이다** — 굽기 전이라 사진인지 아직
          모른다(`data/image/upload.ts`). 그래서 `{count}장`이 아니라 `{count}개`다.
        -->
        <span class="tabular-nums">{{ t('meta.countUnit', one.count) }}</span>
      </li>
    </ul>

    <!-- 한눈 요약 — 사진 수, 범주 수(이전의 머리 맥락). 범주별 막대는 두지 않는다(범주 수에 따라 늘어난다). -->
    <StepFacts v-if="entries.length > 0">
      <StepFact :label="t('meta.image.photos')">
        {{ t('meta.image.countUnit', entries.length) }}
      </StepFact>
      <StepFact :label="t('meta.image.categories')">
        {{ t('meta.countUnit', categories.length) }}
      </StepFact>
    </StepFacts>

    <!-- 마법사에서는 제목 아래의 안내가 할 일을 말하므로 누를 것 하나만 선다. -->
    <div
      v-if="
        part === 'category'
          ? categories.length === 0
          : part === 'photos' && entries.length === 0 && categories.length === 0
      "
      class="grid min-h-64 place-items-center rounded-card border-2 border-dashed p-5 transition-colors"
      :class="dragging ? 'border-brand bg-brand-soft' : 'border-line-strong bg-surface'"
    >
      <AppButton
        v-if="part === 'category'"
        size="lg"
        @click="naming = { mode: 'create', from: '', value: '' }"
      >
        {{ t('data.image.newCategory') }}
      </AppButton>
      <ImageSourceMenu
        v-else
        size="lg"
        variant="primary"
        :label="t('data.image.add')"
        :context="sources"
        :pick="pickUnlabeled"
        :lock="busyLock"
      />
    </div>
    <div
      v-else-if="entries.length === 0 && categories.length === 0"
      class="grid min-h-96 flex-1 place-items-center rounded-card border-2 border-dashed transition-colors"
      :class="dragging ? 'border-brand bg-brand-soft' : 'border-line-strong bg-surface'"
    >
      <!--
        **첫 동작이 [범주 만들기]다** (open-decisions.md "범주를 먼저 만들고 그 칸에
        올린다"). 드롭존만 보이면 화면이 "일단 올려라"라고 말하는 셈인데, 학생이 하려는
        일은 "개와 고양이를 구분하는 것"이고 그건 범주를 세우는 데서 시작한다.

        사진 올리기를 없애지는 않는다 — 폴더나 zip이 이미 라벨을 들고 있는 경우가 있고,
        군집만 하려는 학생에게는 범주가 아예 필요 없다.
      -->
      <AppEmpty :reason="t('data.image.emptyReason')" :next="t('data.image.emptyNext')">
        <!-- 나란히 세우는 것도 너비를 맞추는 것도 `AppEmpty`가 한다. -->
        <AppButton size="lg" @click="naming = { mode: 'create', from: '', value: '' }">
          {{ t('data.image.newCategory') }}
        </AppButton>
        <ImageSourceMenu
          size="lg"
          :label="t('data.image.add')"
          :context="sources"
          :pick="pickUnlabeled"
          :lock="busyLock"
        />
      </AppEmpty>
    </div>

    <div v-else class="flex flex-1 flex-col gap-3">
      <!--
        **넓은 화면에서는 범주 칸이 두 줄로 선다** (architecture.md §8.10.1 "넓은 화면은
        세로로 늘리지 않는다"). 한 줄로 쌓으면 범주 셋만 있어도 아래 것을 보려고
        스크롤해야 하고, 사진을 옮기는 일은 **두 칸을 함께 보는 일**이다.

        **`items-start`가 있어야 한다.** 없으면 같은 행의 칸이 서로 높이를 맞추느라
        사진 세 장짜리 범주가 서른 장짜리만큼 늘어난다.

        **격자다.** 신문처럼 흘리면(`columns`) 읽는 차례가 세로가 되어 학생이 정렬해 둔
        범주 순서와 어긋난다 — 순서를 파일에 남기는 이유가 그것이다.

        **`lg` 아래에도 열 템플릿이 있어야 한다.** 없으면 암묵 열이 `auto`라, 범주 칸 머리의
        `truncate` 제목이 띄어쓰기 없는 긴 범주 이름의 폭을 최소 폭으로 내밀어 휴대폰 문서가
        옆으로 부푼다. `grid-cols-1`은 `minmax(0, 1fr)`이다. 사람 확인(브라우저).

        **칸은 늘어난다(격자의 기본 `stretch`).** 한 줄의 두 칸이 같은 높이로 서야 테두리가 나란하다 —
        `items-start`이면 사진이 적은 칸의 테두리가 사진 높이에서 끊긴다. 브라우저 실측으로 확인함(1280px, 8장·15장
        칸이 둘 다 388px).
      -->
      <div class="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <ImageGrid
          v-for="category in categories"
          :key="category"
          :label="category"
          :entries="entriesOf(category)"
          :part="part"
          :urls="urls"
          :selected="selected"
          :sources="sources"
          :pick="pickInto(category)"
          @toggle="(hash, extend) => toggle(category, hash, extend)"
          @pick-all="pickAll(category)"
          @rename="naming = { mode: 'rename', from: category, value: category }"
          @remove="removingCategory = category"
          @drop="readPicked($event, category)"
        />
      </div>

      <!--
        **범주가 아니라 상태다** (open-decisions.md). 그래서 맨 아래에 따로 서고 이름
        바꾸기·없애기가 없다. 사진이 하나도 없으면 아예 안 그린다 — 라벨을 다 붙인
        학생에게 빈 칸이 남아 있을 이유가 없다.
      -->
      <ImageGrid
        v-if="part !== 'category' && (counts.get(IMAGE_UNLABELED) ?? 0) > 0"
        :label="t('meta.image.unlabeled')"
        :entries="unlabeled"
        :urls="urls"
        :selected="selected"
        unlabeled
        :sources="sources"
        :pick="pickUnlabeled"
        @toggle="(hash, extend) => toggle(IMAGE_UNLABELED, hash, extend)"
        @pick-all="pickAll(IMAGE_UNLABELED)"
        @drop="readPicked($event, IMAGE_UNLABELED)"
      />
    </div>

    <!--
      **고른 것에 대한 조작은 한 줄에 모은다.** 범주마다 버튼을 두면 "어느 범주로
      옮길까"가 범주 수만큼의 버튼이 된다.

      **판의 맨 아래이고 `sticky`다.** 위쪽에 두면 나타날 때 아래 내용을 밀어내서 보고
      있던 자리가 흔들린다 — 흔들림을 만드는 것은 등장이 아니라 **흐름에 끼어드는
      것**이다. 흐름의 끝에 있으면 나타나도 페이지 끝이 늘어날 뿐이고, 스크롤 중에는
      아래에 붙어 따라오다가 끝까지 내리면 제자리로 돌아가 **마지막 사진 줄을 안 가린다.**

      **`fixed`가 아니다.** `AppShell`의 상태 표시줄이 `<main>` 밖에 따로 있어서
      `fixed`로 붙이면 그 위에 겹친다.
    -->
    <div
      v-if="selected.size > 0 && part !== 'category'"
      class="sticky z-10 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-panel border border-line-strong bg-surface px-4 py-2.5 shadow-card stick-above-thumb"
    >
      <!-- 마법사에서는 수가 제 줄에 선다 — 옆에 두면 고를 때마다 수의 폭만큼 나머지가 밀린다. -->
      <span class="font-bold" :class="part === undefined ? '' : 'basis-full'">
        {{ t('data.image.selected', selected.size) }}
      </span>
      <!--
        **목록 칸이 막대 폭을 넘지 않는다.** `<select>`는 가장 긴 선택지만큼 넓어지는데
        선택지가 학생의 범주 이름이라, 긴 이름 하나로 휴대폰 문서가 옆으로 부푼다. 줄은 막대
        폭에서 멈추고 목록 칸이 줄어든다(펼치면 이름은 온전히 보인다). 사람 확인(브라우저).
      -->
      <label class="flex max-w-full min-w-0 items-center gap-2">
        <span class="shrink-0 font-bold text-ink-soft">{{ t('data.image.moveTo') }}</span>
        <!-- 고른 것이 아니라 명령이다. 고른 상태로 남으면 다시 누를 수 없다 — 안내 줄은 부품이 잠근다. -->
        <AppSelect
          class="min-w-0 rounded-field border border-line-strong bg-surface px-2 py-1"
          :lock="busyLock"
          :placeholder="t('data.image.pickCategory')"
          @change="moveSelected(($event.target as HTMLSelectElement).value)"
        >
          <option v-for="category in categories" :key="category" :value="category">
            {{ category }}
          </option>
          <option :value="IMAGE_UNLABELED">{{ t('meta.image.unlabeled') }}</option>
        </AppSelect>
      </label>

      <div class="ml-auto flex gap-2">
        <AppButton variant="secondary" @click="selected = new Set()">
          {{ t('common.clearAll') }}
        </AppButton>
        <AppButton variant="danger" :lock="busyLock" @click="deleting = true">
          {{ t('data.image.deletePhotos') }}
        </AppButton>
      </div>
    </div>

    <!--
      [사진 추가] 메뉴의 [사진 선택]·[폴더 선택]이 여는 자리. **판에 하나씩이다** — 메뉴가 몇 개든
      같은 input을 연다(`useImageSources`). 닫으면 `cancel`이 와서 기다리던 메뉴가 풀린다.
    -->
    <input
      ref="fileInput"
      type="file"
      multiple
      :accept="accept"
      class="hidden"
      @change="onPicked"
      @cancel="onPicked"
    />
    <!--
      **폴더째 고르는 입구를 따로 둔다.** 같은 input에 `webkitdirectory`를 걸면 파일
      몇 장만 고르는 길이 없어진다. `accept`를 안 주는 이유는 폴더 고르기에서는 브라우저가
      그걸 무시하고, 대신 사진이 아닌 파일은 굽는 워커가 걸러 준다.
    -->
    <input
      ref="folderInput"
      type="file"
      webkitdirectory
      class="hidden"
      @change="onPicked"
      @cancel="onPicked"
    />

    <SketchDialog
      v-if="sketchMounted"
      :open="sketchOpen"
      :name-sketch="nameSketch"
      @done="onSketchDone"
    />

    <AppDialog
      :open="naming !== null"
      :title="naming?.mode === 'rename' ? t('data.image.renameTitle') : t('data.image.createTitle')"
      :description="t('data.image.nameDescription')"
      @close="naming = null"
    >
      <form v-if="naming" class="flex flex-col gap-3" @submit.prevent="commitName">
        <AppField :label="t('data.image.categoryName')" :hint="t('data.image.nameHint')">
          <template #default="field">
            <input
              v-bind="field"
              v-model="naming.value"
              type="text"
              :maxlength="MAX_CATEGORY_NAME_LENGTH"
              autofocus
              class="w-full rounded-field border border-line-strong bg-surface px-3 py-2.5"
            />
          </template>
        </AppField>
        <p v-if="nameTaken" role="status" class="text-caution">
          {{ t('data.image.nameTaken') }}
        </p>
        <p v-if="shownNameRefusal" role="alert" class="text-caution">{{ t(shownNameRefusal) }}</p>
      </form>

      <template #actions>
        <AppButton variant="secondary" @click="naming = null">{{ t('common.cancel') }}</AppButton>
        <!--
          **버튼이 자기가 할 일을 이름으로 말한다** — 이 저장소의 대화상자 규칙이다
          (`지우고 바꾸기`·`범주 없애기`). 창 하나가 둘을 겸하므로 제목과 같은 조건으로
          고른다.
        -->
        <AppButton :lock="busyLock" :action="commitName">
          {{
            t(naming?.mode === 'rename' ? 'data.image.renameConfirm' : 'data.image.createConfirm')
          }}
        </AppButton>
      </template>
    </AppDialog>

    <AppDialog
      :open="removingCategory !== null"
      :title="t('data.image.removeCategoryTitle')"
      :description="removeCategoryDescription"
      @close="removingCategory = null"
    >
      <template #actions>
        <AppButton variant="secondary" @click="removingCategory = null">
          {{ t('common.cancel') }}
        </AppButton>
        <AppButton variant="danger" :lock="busyLock" :action="commitRemoveCategory">
          {{ t('data.image.removeCategory') }}
        </AppButton>
      </template>
    </AppDialog>

    <AppDialog
      :open="deleting"
      :title="t('data.image.deleteTitle')"
      :description="t('data.image.deleteDescription', selected.size)"
      @close="deleting = false"
    >
      <template #actions>
        <AppButton variant="secondary" @click="deleting = false">{{
          t('common.cancel')
        }}</AppButton>
        <AppButton variant="danger" :lock="busyLock" :action="deleteSelected">
          {{ t('data.image.deletePhotos') }}
        </AppButton>
      </template>
    </AppDialog>
  </div>
</template>
