<script setup lang="ts">
/**
 * 작업실을 열었을 때의 가운데. **홈 페이지가 아니다** (architecture.md §8.6) —
 * 껍데기는 이미 떠 있고 여기는 그 안의 내용일 뿐이다.
 *
 * 할 일은 둘뿐이다 — 새로 만들거나, 있던 것을 열거나. 최근 프로젝트는 그 아래
 * 딸린 것이다.
 *
 * **문서 전체를 열지 않는다.** 목록에 필요한 것은 요약뿐이고, 여기서 문서를 열면
 * 프로젝트 수만큼 데이터셋 바이트가 메모리로 올라온다 (storage.ts의 ProjectSummary).
 *
 * 새로 만든 프로젝트는 **표가 없는 상태**로 저장되고 데이터 단계에서 시작한다
 * (open-decisions.md "데이터 없는 프로젝트는 정상 상태다").
 */

import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import AppButton from '@/components/AppButton.vue'
import AppChoices from '@/components/AppChoices.vue'
import AppDialog from '@/components/AppDialog.vue'
import AppField from '@/components/AppField.vue'
import GitHubMark from '@/components/GitHubMark'
import ProjectPicker from '@/components/ProjectPicker.vue'
import { DATA_KINDS, DEFAULT_DATA_TYPE } from '@/data/kinds'
import { ROUTE_PROJECT_HOME } from '@/router/names'
import { ACTION_ICONS } from '@/icons'
import { useUiLocale } from '@/composables/useUiLocale'
import { NOTICES_PATH, privacyPath } from '@/legal'
import { REPOSITORY_URL } from '@/links'
import { DEMO_DATASETS_URL } from '@/links'
import { SHORT_URL } from '@/links'
import { MAX_FILE_NAME_LENGTH } from '@/limits'
import { newProjectDocument, newProjectSeed } from '@/project/create'
import type { DataType } from '@/project/schema'
import { readFileBytes } from '@/project/download'
import { MLPX_ACCEPT, readProject } from '@/project/format'
import { asksBeforeReplacing, type LocalVersion } from '@/project/replace'
import {
  deleteProject,
  listProjects,
  readLocalVersion,
  saveProject,
  type ProjectSummary,
} from '@/project/storage'
import { claimTabLock, releaseTabLock, withTabLock } from '@/project/tab-lock'
import { useFormat } from '@/composables/useFormat'
import { useWork } from '@/composables/useWork'
import { toMessage } from '@/errors'
import { useGate } from '@/locks'
import { useToastStore } from '@/stores/toasts'

const { t, locale } = useI18n()
const router = useRouter()
const toasts = useToastStore()
const format = useFormat()

/**
 * 지금 언어의 개인정보 처리방침. **지원하는 언어로 좁혀서 만든다**(`useUiLocale`) -
 * 없는 언어의 주소를 만들면 학생이 404를 보고, 그것은 링크가 없는 것보다 나쁘다.
 */
const uiLocale = useUiLocale()
const privacyHref = computed(() => privacyPath(uiLocale.value))
/** 칠판에 적는 그대로 — 학생이 치지 않는 `https://`는 뗀다. */
const shortUrlLabel = SHORT_URL.replace(/^https:\/\//, '')

const summaries = ref<ProjectSummary[]>([])

/**
 * 첫 목록 읽기가 끝났는가. **한 번만 뒤집힌다.**
 *
 * 이 화면은 세로 가운데 정렬이라, 목록이 IndexedDB에서 늦게 도착해 아래에 붙으면
 * **블록이 자라면서 가운데가 다시 잡히고 전체가 위로 튄다.** 학생 눈에는 화면이 한 번
 * 흔들리는 것으로 보인다. 그래서 첫 읽기 전에는 아무것도 안 그리고, 도착한 뒤 최종
 * 자리에 한 번에 그린다.
 *
 * **두 번째부터는 안 비운다.** 지우기·가져오기 뒤의 갱신에서도 화면이 사라졌다
 * 나타나면 그게 더 나쁘다.
 */
const ready = ref(false)
/** 지금 이 화면에서 도는 일들 (architecture.md §8.10.4). */
/** 일을 들면 떠날 때 끝났다고 표시한다 (`useWork`의 `retire`). */
const { busy, lock: busyLock, start, retire } = useWork()

onBeforeUnmount(retire)

const creating = ref(false)
const name = ref('')
const dataType = ref<DataType>(DEFAULT_DATA_TYPE)

/**
 * 종류를 묻는가. **선택지가 하나면 묻지 않는다**
 * (open-decisions.md "데이터 종류는 프로젝트를 만들 때 고르고, 그 뒤로 안 바뀐다").
 *
 * 아무것도 보기 전에 받는 질문이라 값이 하나뿐일 때까지 물으면 순수한 소음이다.
 * 숫자를 적지 않는 이유는 판이 늘거나 줄 때 이 자리가 따라 움직이지 않게 하기 위해서다.
 */
const asksDataType = computed(() => DATA_KINDS.length > 1)

/**
 * 고를 수 있는 종류들. **전부 켜져 있다** — 목록 자체가 "판이 있는 것"이라
 * 꺼질 이유가 없다. 꺼진 칸이 생기는 것은 사유를 댈 수 있는 축에서다 (AppChoices).
 */
const dataTypeChoices = computed(() =>
  DATA_KINDS.map((kind) => ({ id: kind.dataType, label: t(kind.labelKey) })),
)

/** 고른 칸의 id를 종류로 되돌린다. 등록부에 없는 id는 온 적이 없다 — 목록이 거기서 났다. */
function pickDataType(id: string): void {
  const kind = DATA_KINDS.find((one) => one.dataType === id)
  if (kind !== undefined) dataType.value = kind.dataType
}
const removing = ref<ProjectSummary | null>(null)

/**
 * 프로젝트 목록. **지우기 확인창을 닫은 뒤 다시 열어 주려고** 잡아 둔다.
 *
 * 확인창이 열리면 목록(popover)은 브라우저가 닫는다. 그대로 두면 지운 사람은 결과를
 * 확인하러, 취소한 사람은 보던 자리로 돌아가려고 **버튼을 한 번 더 눌러야 한다.**
 */
const picker = ref<InstanceType<typeof ProjectPicker> | null>(null)

/** 확인창을 닫고 목록을 되돌린다. 확인창이 화면에서 사라진 뒤라야 열린다. */
function closeRemove(): void {
  removing.value = null
  void nextTick(() => picker.value?.open())
}
const openInput = ref<HTMLInputElement | null>(null)

/**
 * `create()`의 거절. **등록된 칸(`@/locks`의 `projectName`)이 판정한다** (결정문 65).
 * 전에는 `create()`가 말없이 `return`했고, 이름 칸에서 Enter를 누르면(`@submit.prevent`) 잠금을
 * 건너 그 조용한 길로 갔다. `welcome-fail.spec.ts`의 *"decision 65: creating with an empty name"*이 문다.
 *
 * **[만들기]는 이름으로 잠그지 않는다** (결정문 65 "구조 뒤 감사에서 더한 것") — 회색인데 눌러도
 * 조용했다. 누르면 창 안에 이유 문장이 선다. 잠금은 진행 중(`busyLock`)뿐이다.
 */
const { reasons: nameReasons, refuse: refuseName } = useGate('projectName', () => ({
  name: name.value,
}))

/**
 * **창 안에서 말한다** (결정문 65 "모달 창 안의 거절"). 알림은 모달 창의 최상위 층 뒤에 그려져
 * 배경막에 덮인다 — 창이 열린 채로 남는 실패(이름이 없다·저장소가 거절했다)를 알림으로 띄우면
 * 학생은 이유를 못 본다.
 *
 * - `createRefused` 이름 때문에 거절했는가. **사유가 풀리면 걷힌다**(이름을 채우면 `nameReasons`가 빈다).
 * - `createFailure` 저장이 실패한 이유. 다시 누르거나 창을 새로 열면 걷힌다.
 */
const createRefused = ref(false)
const showNameRefusal = computed(() => createRefused.value && nameReasons.value.length > 0)
const createFailure = ref<{ key: string; params: Record<string, unknown> } | null>(null)

/** 지우기 확인 창의 실패. 창을 새로 열면 걷힌다 — 위와 같은 이유로 창 안에서 말한다. */
const removeFailure = ref<{ key: string; params: Record<string, unknown> } | null>(null)

/** 목록의 [삭제]. 확인 창을 새로 연다 — 지난번의 실패 문장은 남기지 않는다. */
function askRemove(summary: ProjectSummary): void {
  removeFailure.value = null
  removing.value = summary
}

async function refresh(): Promise<void> {
  try {
    summaries.value = await listProjects()
  } catch (error) {
    toasts.pushError(error)
  } finally {
    // 실패해도 뒤집는다 - 못 읽은 것과 아직 안 읽은 것은 다르고, 못 읽었어도
    // [새 프로젝트]와 [파일 불러오기]는 여전히 할 수 있어야 한다.
    ready.value = true
  }
}

function openCreate(): void {
  name.value = ''
  // 지난번에 고른 것이 남아 있으면 학생이 안 본 채로 만들어진다. 매번 처음으로 돌린다.
  dataType.value = DEFAULT_DATA_TYPE
  // 지난번의 거절과 실패도 같다 — 창을 새로 열면 비어 있다.
  createRefused.value = false
  createFailure.value = null
  creating.value = true
}

/**
 * 연 프로젝트로 넘어간다. **도착할 때까지 기다린다** (2026-09-19, 사용자).
 *
 * 기다리는 이유는 **알림 때문**이다. 라우터가 이동을 시작할 때 떠 있던 알림을 도착 뒤에
 * 걷으므로(`router/index.ts`의 수위선), 이동 전에 민 알림은 **뜨자마자 사라진다.**
 */
async function openProject(projectId: string): Promise<void> {
  await router.push({ name: ROUTE_PROJECT_HOME, params: { projectId } })
}

async function create(): Promise<void> {
  // 도는 중이면 두 번 누른 것이다 — 진행 중 잠금과 같은 뜻이라 말하지 않는다.
  if (busy.value) return
  if (refuseName().length > 0) {
    createRefused.value = true
    return
  }
  createFailure.value = null
  const job = start()
  try {
    // **과제 유형은 여기서 정하지 않는다.** 표를 보기도 전에 분류인지 회귀인지 아는
    // 학생은 없다. 무엇을 예측할지 고르는 전처리 화면이 그 판단이 서는 자리다
    // (mlpx-spec.md §0.1 - 자동으로 판정하지 않고 학생이 고른다).
    const document = newProjectDocument(
      { name: name.value.trim(), locale: locale.value, dataType: dataType.value },
      newProjectSeed(),
    )
    await saveProject({
      document,
      models: new Map(),
      images: new Map(),
      attachments: new Map(),
      embeddings: new Map(),
    })
    creating.value = false
    openProject(document.manifest.projectId)
  } catch (error) {
    // 창이 열린 채로 남는다 — 알림은 그 뒤에 덮이므로 창 안에서 말한다.
    createFailure.value = toMessage(error)
  } finally {
    job.done()
  }
}

/**
 * 덮기 전에 묻는 창의 답. 창을 닫으면(Esc·바깥) `cancel`, 창이 뜬 채 화면이 내려가면(뒤로 가기
 * 따위로 다른 데로 갔다) `left`다. **둘은 자물쇠에서 갈린다** — 아래 `openFile`.
 */
type ReplaceChoice = 'keep' | 'replace' | 'cancel' | 'left'

/**
 * 덮기 전에 묻는 창의 내용 (open-decisions.md 75). **이름과 수정 시각뿐이다** — 학번·이름은
 * 보이지 않는다(코드 소유자 결정). 답을 기다리는 동안만 값이 있다.
 */
const replacing = ref<{
  name: string
  localAt: string
  fileAt: string
  answer: (choice: ReplaceChoice) => void
} | null>(null)

function askReplace(local: LocalVersion | null, fileUpdatedAt: string): Promise<ReplaceChoice> {
  return new Promise((resolve) => {
    replacing.value = {
      name: local?.name ?? '',
      // 시각은 그릴 때 편다 — 창이 열린 채 언어를 바꿔도 따라온다(`useFormat`).
      localAt: local?.updatedAt ?? '',
      fileAt: fileUpdatedAt,
      answer: resolve,
    }
  })
}

/** 창의 답을 넘기고 닫는다. **한 번만 넘긴다** — 닫힘(`close`)이 단추 뒤에 한 번 더 온다. */
function answerReplace(choice: ReplaceChoice): void {
  const pending = replacing.value
  replacing.value = null
  pending?.answer(choice)
}

// 창이 열린 채 화면이 내려가면(다른 데로 갔다) `left`로 답한다 — 안 그러면 `openFile`이 영영
// 기다린다. **자물쇠는 놓지 않는다**: 화면을 옮긴 이동이 이미 라우터 가드를 지났고, 가드가 프로젝트
// 밖이면 `close()`로 놓았고 프로젝트면 `open()`이 그것의 자물쇠로 바꿔 쥐었다. 여기서 전역
// `releaseTabLock()`을 부르면 **방금 연 프로젝트의 자물쇠가 풀린다**(2026-09-29 P 검토 A-1).
// 무는 검사: `open-older-file.spec.ts`의 *"창이 뜬 채 화면을 떠나면"*.
onBeforeUnmount(() => answerReplace('left'))

/**
 * `.mlpx`를 열어 이 브라우저에 들인다.
 *
 * **컴퓨터실 PC는 전원을 끄면 디스크가 되돌아간다.** 다음 차시에 학생이 하는 첫
 * 동작이 이것이고, 그래서 새 프로젝트 옆에 나란히 둔다.
 *
 * 같은 projectId가 이미 있으면 덮어쓴다 - 같은 프로젝트를 다시 가져온 것이므로
 * 새로 만드는 것이 아니라 최신으로 맞추는 것이 맞다. **다만 이 컴퓨터의 판이 더 새거나 파일로
 * 안 나간 편집이 있으면 먼저 묻는다** (open-decisions.md 75) — 전에는 옛 파일이 더 새 작업을
 * 묻지 않고 덮었다. 선택지는 둘뿐이고 어느 쪽이든 **id는 그대로다**(mlpx-spec.md §6.3).
 *
 * **그래서 쓰기 전에 잠금을 묻는다** (2026-09-04 R27 A-1). 덮어쓰기이므로 이 경로가
 * 정확히 두 탭 잠금이 막으려던 그 저장이다 - 다른 탭이 그 프로젝트로 실험을 세 번
 * 돌려 두었으면 여기서 그것이 사라진다. **거절이 덮어쓴 뒤에 오면 늦다.**
 *
 * 잡은 것은 놓지 않고 편집 화면으로 넘긴다 - 라우터가 곧 부르는 `open`이 같은 잠금을
 * 지름길로 통과한다.
 *
 * **넘기기 전에 실패하면 놓는다** (2026-09-28 감사 C, C-3). 저장이 거절되면 학생은 목록에
 * 남는데, 잡은 자물쇠가 그대로면 **아무도 안 여는 프로젝트를 이 탭이 쥔 채**라 다른 탭이
 * 그것을 열면 *"다른 탭에서 열려 있습니다"*가 떴다. **잡기 전의 실패에서는 놓지 않는다** —
 * `claimTabLock`은 거절당하면 쥐던 것을 그대로 두므로(`tab-lock.ts`의 `acquireOne`), 거기서
 * 놓으면 이 탭이 쥔 다른 자물쇠를 버린다. `welcome-fail.spec.ts`의
 * *"가져오기가 실패하면 잡은 자물쇠만 놓는다"*가 문다.
 */
async function openFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const picked = input.files?.[0]
  // 같은 파일을 다시 고를 수 있어야 한다.
  input.value = ''
  if (!picked || busy.value) return

  const job = start()
  /** 잡았는데 아직 라우터에 넘기지 않았는가. 넘긴 뒤로는 스토어의 `open`·`close`가 맡는다. */
  let holding = false
  try {
    const { project: opened, integrity } = await readProject(await readFileBytes(picked))
    const projectId = opened.document.manifest.projectId
    await claimTabLock(projectId)
    holding = true
    /**
     * **이 컴퓨터의 판이 더 새거나 파일로 안 나간 편집이 있으면 덮기 전에 묻는다**
     * (open-decisions.md 75). 판을 못 읽으면(`null`) 묻지 않고 덮는다 — 그것이 복구 길이다.
     * 잠금을 잡은 **뒤에** 읽는다 — 묻는 사이 다른 탭이 그 판을 고치지 못한다.
     */
    const local = await readLocalVersion(projectId).catch(() => null)
    const choice = asksBeforeReplacing(local, opened.document.manifest.updatedAt)
      ? await askReplace(local, opened.document.manifest.updatedAt)
      : 'replace'
    if (choice === 'cancel' || choice === 'left') {
      // 아무것도 안 쓴다. 창을 닫았으면(`cancel`) 목록에 남으므로 잡은 자물쇠를 놓는다(아래
      // `catch`와 같은 규칙). 화면을 떠났으면(`left`) 자물쇠는 이미 라우터가 놓았거나 바꿔 쥐었다 —
      // 여기서 놓으면 새로 연 프로젝트의 것을 푼다(위 `onBeforeUnmount`).
      holding = false
      if (choice === 'cancel') releaseTabLock()
      return
    }
    // [이 컴퓨터의 것 열기]는 파일을 버린다 — 쓰지 않고 이 컴퓨터의 판으로 연다. **id는 그대로다.**
    if (choice === 'replace') await saveProject(opened, { imported: true })
    holding = false
    await openProject(projectId)
    // 고쳐졌다고 열어 주지 않을 이유는 없다. 다만 말은 해 준다 (mlpx-spec.md §7.3).
    // **파일로 바꿨을 때만이다** — 버린 파일의 사정은 연 판과 무관하다.
    //
    // **도착한 뒤에 민다** (2026-09-19, 사용자가 잡았다). 이동 전에 밀면 라우터가
    // **뜨자마자 걷어 간다** — 떠나는 화면의 알림을 걷는 수위선 아래에 들기 때문이다
    // (`router/index.ts`). 학생이 본 것은 "떴다가 곧바로 사라지는 경고"였다.
    //
    // **어조를 올려도 안 고쳐진다.** 걷는 쪽은 어조를 안 본다 — 자리의 문제다.
    if (choice === 'replace' && integrity.status === 'MODIFIED') {
      toasts.push('caution', 'project.openModified')
    }
  } catch (error) {
    if (holding) releaseTabLock()
    toasts.pushError(error)
  } finally {
    job.done()
  }
}

/**
 * 프로젝트를 지운다.
 *
 * **다른 탭이 편집 중인 것은 못 지운다** (2026-09-04 R27 B-1). 지워도 그 탭의 다음
 * 자동 저장이 `put`으로 되살리므로, 학생이 보는 것은 "지웠는데 목록에 다시 있다"이거나
 * 그 탭이 저장을 안 하면 "저 탭에서 하던 것이 사라졌다"이고 어느 쪽인지는 타이밍이
 * 정한다. **둘 다 학생에게 설명할 수 없는 화면이다.**
 *
 * 잡은 것은 `withTabLock`이 곧바로 놓는다 - 없어진 프로젝트를 쥐고 있을 이유가 없다.
 */
async function remove(): Promise<void> {
  const target = removing.value
  if (!target || busy.value) return
  removeFailure.value = null
  const job = start()
  try {
    await withTabLock(target.projectId, () => deleteProject(target.projectId))
    await refresh()
    closeRemove()
  } catch (error) {
    // 확인 창이 열린 채로 남는다 — 알림은 그 뒤에 덮이므로 창 안에서 말한다.
    removeFailure.value = toMessage(error)
  } finally {
    job.done()
  }
}

// 프로젝트를 놓아주는 것은 라우터가 한다(router/index.ts). 화면의 생명주기에
// 맡기면 순서가 어긋났을 때 열어 둔 프로젝트가 그대로 남는다.
onMounted(refresh)
</script>

<template>
  <!--
    **화면 가운데에 둘만 놓는다.** 컴퓨터실 PC는 다음 차시에 리셋되므로 여기서
    학생이 하는 첫 동작은 대개 "파일 열기"다. 그 상황에서 빈 목록과 "아직 없습니다"는
    순수한 소음이다.

    저장된 것이 있을 때만 아래에 조용히 붙는다 - 가정 PC에서는 남아 있고, 그때는
    이어서 하는 것이 필요하다.

    **폭은 소개 문장이 두 줄에 드는 데서 정했다.** `max-w-xl`(576px)에서는 영어와 일본어가
    세 줄로 꺾였고 한국어만 두 줄이었다 — `max-w-2xl`(672px)에서 셋 다 두 줄이다(2026-10-06,
    크롬 실측). 단추와 목록은 아래 `max-w-sm`이 따로 묶으므로 이 폭에 안 끌려간다. 사람 확인.

    **제목·소개·단추·링크 사이는 한 간격이다**(코드 소유자). 소개의 `mt-6`과 이 열의 `gap-6`이 같은
    값이어야 한다 — 전에는 12px·32px·32px라 제목과 소개만 붙어 보였다.
  -->
  <div class="flex min-h-full flex-col p-4 sm:p-6">
    <div v-if="ready" class="mx-auto flex w-full flex-1 flex-col items-center justify-center gap-5">
      <section
        data-welcome-intro
        class="flex w-full max-w-2xl flex-col items-center gap-4 text-center ink-trim"
      >
        <div>
          <h2 class="text-2xl leading-tight font-bold tracking-tight">{{ t('app.name') }}</h2>
          <p class="mt-4.5 -mb-1 pb-2 text-lg leading-relaxed text-ink-soft break-keep">
            {{ t('app.tagline') }}
          </p>
        </div>

        <!--
        둘의 너비를 맞춘다. 나란한 두 선택지의 크기가 다르면 하나가 더 옳아 보인다.

        **폭은 가장 긴 이름표가 정한다.** 여기 들어가는 것은 짧은 동사가 아니라
        "이 컴퓨터의 프로젝트" 같은 구절이고, 영어는 같은 뜻이 30% 정도 길다
        (`i18n.md` 규칙 7). `max-w-xs`에서는 그것이 두 줄로 접혀 **한국어와 영어의
        단추 높이가 달랐다.**

        **한 판의 여백만 줄이지 않는다.** 높이는 맞출 수 있어도 세로로 붙은 판들의
        안쪽 여백이 하나만 좁아지고, `size="lg"`가 뜻하는 것이 흐려진다.

        **좁은 화면에서는 이것으로 안 풀린다** — 화면이 이 폭보다 좁으면 상한이
        걸리지 않는다. 거기서는 접히는 것을 감수한다.
      -->
        <div class="grid w-full max-w-sm gap-4">
          <AppButton size="lg" :lock="busyLock" class="w-full" @click="openCreate">
            <component :is="ACTION_ICONS.newProject" :size="20" aria-hidden="true" />
            {{ t('projects.new') }}
          </AppButton>
          <AppButton
            size="lg"
            variant="secondary"
            :lock="busyLock"
            class="w-full"
            @click="openInput?.click()"
          >
            <component :is="ACTION_ICONS.openFile" :size="20" aria-hidden="true" />
            {{ t('project.open') }}
          </AppButton>

          <ProjectPicker
            v-if="summaries.length > 0"
            ref="picker"
            :summaries="summaries"
            :lock="busyLock"
            @open="openProject"
            @remove="askRemove"
          />
        </div>

        <!--
        **올릴 데이터가 없는 학생이 막히는 자리다.** [새 프로젝트]를 누르면 곧바로
        파일을 올리라는 화면인데, 수업에 쓸 표나 사진을 아직 안 가진 학생은 거기서
        할 수 있는 일이 없다.

        **단추 아래이지 푸터가 아니다.** 아래 둘은 규정이고 성격이 다르며, 흐린
        글씨라 눈에 안 들어온다. 네 번째 단추도 아니다 — 예시를 받는 것은 주 동작이
        아니라 **그것을 하러 가기 전의 준비**다.

        **프로젝트를 만들 때 이미 표인지 이미지인지 정한다.** 그러므로 고르기 전에
        무엇이 있는지 볼 수 있어야 하고, 그 자리는 여기뿐이다.

        근거는 `open-decisions.md` "예시 데이터셋은 바깥에 있고, 앱은 주소만 갖는다".
      -->
        <a
          :href="DEMO_DATASETS_URL"
          target="_blank"
          rel="noopener noreferrer"
          class="-mt-0.5 -mb-1 inline-flex items-center gap-2 rounded-control text-ink-soft transition-colors hover:text-brand hover:underline"
        >
          {{ t('datasets.demo') }}
          <component :is="ACTION_ICONS.externalLink" :size="18" aria-hidden="true" />
        </a>
        <!-- 단축 주소는 글자 그대로 보인다 — 칠판에 적고 학생이 직접 치는 주소다 (`links.ts` SHORT_URL). -->
        <p class="-mt-1 text-ink-soft">
          {{ t('app.shortLink') }}
          <a
            :href="SHORT_URL"
            target="_blank"
            rel="noopener noreferrer"
            class="rounded-control font-mono font-bold text-brand transition-colors hover:text-brand-strong hover:underline"
            >{{ shortUrlLabel }}</a
          >
        </p>
      </section>
      <input ref="openInput" type="file" :accept="MLPX_ACCEPT" class="hidden" @change="openFile" />

      <AppDialog
        :open="creating"
        :title="t('projects.newTitle')"
        :description="t('projects.newDescription')"
        @close="creating = false"
      >
        <form class="flex flex-col gap-6" @submit.prevent="create">
          <AppField :label="t('projects.name')" :hint="t('projects.nameHint')">
            <template #default="field">
              <input
                v-bind="field"
                v-model="name"
                type="text"
                :maxlength="MAX_FILE_NAME_LENGTH"
                autofocus
                class="w-full rounded-field border border-line-strong bg-surface px-3 py-2.5"
              />
            </template>
          </AppField>
          <!--
            **거절과 실패는 창 안에서 말한다** (결정문 65). 알림은 모달 창의 최상위 층 뒤에 덮인다.
            이름 줄은 이름을 채우면 저절로 걷힌다.
          -->
          <p v-if="showNameRefusal" role="alert" class="-mt-4 text-caution">
            {{ t('projects.nameRequired') }}
          </p>
          <p v-if="createFailure" role="alert" class="-mt-4 text-danger">
            {{ t(createFailure.key, createFailure.params) }}
          </p>

          <!--
            **이름 다음이다.** 종류가 첫 질문이면 아무것도 안 본 학생이 모르는 것부터
            받는다. 이름은 무엇을 물어보는지 알고 답할 수 있는 유일한 칸이다.
          -->
          <AppChoices
            v-if="asksDataType"
            :label="t('projects.dataType')"
            :hint="t('projects.dataTypeHint')"
            :items="dataTypeChoices"
            :selected="dataType"
            @pick="pickDataType"
          />
        </form>

        <template #actions>
          <AppButton variant="secondary" @click="creating = false">{{
            t('common.cancel')
          }}</AppButton>
          <AppButton :lock="busyLock" :action="create">{{ t('projects.create') }}</AppButton>
        </template>
      </AppDialog>

      <!--
        **덮기 전에 묻는다** (open-decisions.md 75). 선택지는 둘뿐이고 새 프로젝트로 여는 길은
        없다(mlpx-spec.md §6.3). 보이는 것은 이름과 두 수정 시각뿐이다 — 학번·이름은 안 보인다.
      -->
      <AppDialog
        :open="replacing !== null"
        :title="t('project.openNewerTitle')"
        :description="t('project.openNewerBody', { name: replacing?.name ?? '' })"
        @close="answerReplace('cancel')"
      >
        <!-- 목록은 아래 단추와 같은 순서다 — 파일이 먼저(왼쪽 보조 단추), 이 컴퓨터가 다음(오른쪽 주 단추). -->
        <ul class="flex list-outside list-disc flex-col gap-1.5 pl-5 text-ink-soft">
          <li>
            {{ t('project.openNewerFileAt', { at: format.dateTime(replacing?.fileAt ?? '') }) }}
          </li>
          <li>
            {{ t('project.openNewerLocalAt', { at: format.dateTime(replacing?.localAt ?? '') }) }}
          </li>
        </ul>
        <template #actions>
          <AppButton variant="secondary" @click="answerReplace('replace')">
            {{ t('project.openNewerReplace') }}
          </AppButton>
          <AppButton @click="answerReplace('keep')">{{ t('project.openNewerKeep') }}</AppButton>
        </template>
      </AppDialog>

      <AppDialog
        :open="removing !== null"
        :title="t('projects.deleteTitle')"
        :description="t('projects.deleteDescription', { name: removing?.name ?? '' })"
        @close="closeRemove"
      >
        <p v-if="removeFailure" role="alert" class="text-danger">
          {{ t(removeFailure.key, removeFailure.params) }}
        </p>
        <template #actions>
          <AppButton variant="secondary" @click="removing = null">{{
            t('common.cancel')
          }}</AppButton>
          <AppButton variant="danger" :action="remove">
            {{ t('projects.delete') }}
          </AppButton>
        </template>
      </AppDialog>
    </div>

    <!--
      **규정으로 나가는 유일한 문이다.** 고지는 산출물에 구워지는데 여기가 없으면
      앱 주소만 받은 사람은 도달할 길이 없다 — 랜딩 푸터는 다른 저장소의 페이지다
      (`open-decisions.md` "바깥에 내놓는 규정은 앱이 데리고 간다").

      **첫 화면에만 둔다.** 작업 중에 상시 보이면 셸이 넷을 넘는다
      (`architecture.md` §8.6). 아래에 붙이므로 가운데 정렬을 흔들지 않는다.

      **휴대폰에서 링크로 안 보였다** (2026-09-01, 코드 소유자). 표시가 `hover:underline`
      하나뿐이었는데 **휴대폰에는 hover가 없다** — 그러면 셋은 화면 아래 떠 있는 흐린
      글자일 뿐이고, 누를 수 있다는 것을 아무것도 말하지 않는다. **이 저장소가 이미
      진단해 둔 병이다**: `AppButton`의 ghost가 *"면도 테두리도 없어서 가만히 있을 때는
      버튼인 줄 모르고, hover로는 못 알린다"*는 이유로 **상시 밑줄**을 얻었다. 여기만
      그 규칙 밖에 있었다.

      **알리는 것은 색이다. 밑줄이 아니다** (2026-09-01, 두 번째 고침).

      처음에는 ghost처럼 상시 밑줄을 줬는데, **휴대폰에서는 셋이 세로로 쌓여 밑줄 세 줄이
      나란히 놓인다** — 잉크가 글자만큼 무거워져 푸터가 본문처럼 읽혔다. ghost가 밑줄을
      고른 이유는 **면도 테두리도 색도 없어서**였고, 여기는 색을 쓸 수 있다.

      **`brand`가 링크의 관습색이다.** 학생이 다른 데서 만나는 그 신호이고, hover 없이
      가만히 있을 때 말한다 — 그것이 애초에 고쳐야 했던 것이다.

      **안쪽 여백은 누를 자리를 만드는 것이다.** 맨 글자는 손가락에 24px짜리 과녁인데
      이 셋은 휴대폰에서 만나는 자리다. 세로는 좁게 준다 — 과녁은 가로로 넓다.

      **접히게 둔다. 쌓지 않는다.** 375px에서 둘이 한 줄에 서고 `GitHub`만 내려간다.
      세로로 셋을 쌓으면 목록처럼 보이고, 푸터가 차지할 높이가 아니다.
    -->
    <footer
      v-if="ready"
      class="mt-4 flex shrink-0 flex-wrap items-center justify-center gap-x-1 border-t border-line pt-3 sm:mt-6"
    >
      <!--
        **너비와 상관없이 아이콘이다** (소유자 결정 — #52에서는 sm 미만만 아이콘이었다). 글자보다 조용하고,
        이름은 `aria-label`·`title`이 말한다 — 모양만으로 말하지 않는다. 누르는 자리는 좁은 화면에서 `md` 단추 높이(44px)이고,
        sm부터는 36px다 — 푸터의 윗줄이 왼쪽 레일의 구분선과 같은 높이에 서는 값이다(글자 링크 시절의 높이).
        아이콘은 등록부(`ACTION_ICONS`)의 것이고, 소스 코드 링크만 공식 GitHub mark다(`components/GitHubMark.ts` —
        출처·라이선스·상표 조건은 그 파일 머리). **`GitHub` 로고는 GitHub로 가는 링크에만 쓴다.**
      -->
      <a
        :href="privacyHref"
        target="_blank"
        rel="noopener noreferrer"
        class="grid min-h-11 min-w-11 place-items-center rounded-control px-3 py-1.5 text-brand transition-colors hover:bg-surface-sunken hover:text-brand-strong sm:min-h-9"
        :aria-label="t('legal.privacy')"
        :title="t('legal.privacy')"
      >
        <component :is="ACTION_ICONS.privacyLink" :size="22" aria-hidden="true" />
      </a>
      <a
        :href="NOTICES_PATH"
        target="_blank"
        rel="noopener noreferrer"
        class="grid min-h-11 min-w-11 place-items-center rounded-control px-3 py-1.5 text-brand transition-colors hover:bg-surface-sunken hover:text-brand-strong sm:min-h-9"
        :aria-label="t('legal.notices')"
        :title="t('legal.notices')"
      >
        <component :is="ACTION_ICONS.noticesLink" :size="22" aria-hidden="true" />
      </a>
      <!--
        **이름이 `소스 코드`가 아닌 이유**는 바로 옆이 `오픈소스 라이선스`라서다. 두 링크의 목적지가
        정반대인데(남의 코드 고지 대 우리 코드) 낱말이 겹치면 같은 것으로 읽힌다. 그리고 밖으로 나가는 링크는
        **어디로 가는지**를 말해야 한다.
      -->
      <a
        :href="REPOSITORY_URL"
        target="_blank"
        rel="noopener noreferrer"
        class="grid min-h-11 min-w-11 place-items-center rounded-control px-3 py-1.5 text-brand transition-colors hover:bg-surface-sunken hover:text-brand-strong sm:min-h-9"
        :aria-label="t('legal.source')"
        :title="t('legal.source')"
      >
        <GitHubMark :size="22" aria-hidden="true" />
      </a>
    </footer>
  </div>
</template>
