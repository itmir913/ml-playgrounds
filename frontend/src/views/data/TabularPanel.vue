<script setup lang="ts">
/**
 * **표 데이터**의 작업 공간. 파일을 올리고, 시트를 고르고, 미리 보고, 정본으로 확정한다.
 *
 * 데이터 종류마다 이런 판이 하나씩 있고 `data/kinds.ts`가 고른다. 이미지·음성이
 * 들어오는 V5에서 여기를 고치는 것이 아니라 **옆에 새 판을 하나 더 만든다**
 * (architecture.md §6).
 *
 * **표가 주인공이다** (architecture.md §8.9) — 가장 넓은 자리를 표가 갖는다. 그래서
 * `3xl`(1920px) 이상에서만 두 열로 갈리고, 그때도 요약은 제 하한(640px)만 갖는다.
 * **`3xl` 미만에서는 요약 → 미리보기 순으로 한 열에 서고 바깥이 스크롤한다** — 한때
 * `md`에서 갈랐는데 그 폭에서는 **두 판이 다 잘렸다** (2026-09-22에 재서 고쳤다,
 * §8.9의 표). `3xl`은 우리가 세운 분기점이다 (`styles/theme.css`).
 *
 * **판단은 전부 이 파일 밖에 있다** — 파싱과 인코딩 판정은 `data/`, 열 이름과 요약은
 * `data/columns.ts`, 프로젝트에 붙이는 것은 `project/dataset.ts`다.
 *
 * **확정 버튼을 누르기 전까지 프로젝트를 손대지 않는다.** 파일을 잘못 골랐을 때
 * 되돌릴 것이 없어야 한다.
 */

import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { useFormat } from '@/composables/useFormat'

import { dataKindFor, stepTextKey } from '@/data/kinds'

import AppBadge from '@/components/AppBadge.vue'
import AppButton from '@/components/AppButton.vue'
import AppDialog from '@/components/AppDialog.vue'
import AppEmpty from '@/components/AppEmpty.vue'
import AppTable from '@/components/AppTable.vue'
import StepActionBar from '@/components/StepActionBar.vue'
import StepHeader from '@/components/StepHeader.vue'
import { clearIfHeld, latestOnly, useWork } from '@/composables/useWork'
import { summarizeColumns, toDataset, type ColumnSummary } from '@/data/columns'
import {
  importTable,
  openTable,
  pageNote,
  PREVIEW_PROBE_ROWS,
  previewPage,
  previewTable,
  probeNote,
  type TableDocument,
} from '@/data/table'
import { useUiLocale } from '@/composables/useUiLocale'
import ChartDialog from './ChartDialog.vue'
import ColumnInspector from './ColumnInspector.vue'
import { TABLE_PREVIEW_ROW_COUNT } from '@/limits'
import { lockFor, turnPage } from '@/locks'
import { applyDataset, needsReplaceConfirm, readDataset, replaceLosses } from '@/project/dataset'
import { readFileBytes } from '@/project/download'
import { useProjectStore } from '@/stores/project'
import { useToastStore } from '@/stores/toasts'

defineProps<{ accept: string }>()

const { t } = useI18n()
const format = useFormat()

/** CSV 인코딩을 판정할 때 쓰는 언어 (`data/encoding.ts`의 `CODE_PAGE_BY_LOCALE`). 좁히기는 `useUiLocale` 하나다. */
const uiLocale = useUiLocale()

/**
 * 이 단계의 설명문. **등록부가 준다** (architecture.md §8.10) — `steps.data.purpose`를
 * 직접 읽으면 표를 두고 쓴 문장("어떤 열이 있는지")이 이미지 화면에도 뜬다.
 */
const dataPurpose = stepTextKey(dataKindFor('tabular'), 'data', 'purpose')
const project = useProjectStore()
const toasts = useToastStore()

const fileInput = ref<HTMLInputElement | null>(null)
const dragging = ref(false)

/**
 * 지금 이 화면에서 도는 일들 (architecture.md §8.10.4). **읽기와 확정이 겹친다** —
 * 확정하는 동안 판에 새 파일을 끌어다 놓을 수 있고, 그때 `busy`가 칸 하나면 먼저 끝난
 * 읽기가 **확정 중인 자물쇠를 연다.**
 */
/**
 * **일을 들면 떠날 때 끝났다고 표시한다** (`useWork`의 `retire`). 이 화면이 맡기는
 * 손잡이는 아직 없지만, **규칙의 기준은 손잡이가 아니라 일을 드는가**다 — 이름으로
 * 판정하던 그물이 이름을 바꾸는 사람을 못 막았다 (2026-09-18 R28-V V-U1).
 */
const { busy, lock: busyLock, start, retire } = useWork()

onBeforeUnmount(retire)

/**
 * 아직 확정하지 않은 파일. 확정하면 비운다.
 *
 * **미리보기(`sheets`)도 함께 든다 — 읽을 때 한 번 만든다** (`readFile`). CSV는 `openTable`이
 * 여는 순간 줄을 안 읽고 미리보기가 처음 읽는다. 그것을 `computed`에서 하면 앞줄의 따옴표가 안 닫힌
 * 파일이 **그리는 도중에** `DATASET_PARSE_FAILED`를 던졌고, 전역 오류 손잡이가 없어 배포판은 이 판을
 * 통째로 빈 주석으로 바꿨다 — 알림도, 다시 놓을 과녁도 없었다. 전역 처리기(`app-errors.ts`)가 선 뒤로는
 * 알림은 뜨지만 판은 여전히 빈다. 읽기의 `try` 안에서 만들면 같은 실패가 알림이 되고 판은 선다.
 * 무는 검사: `tabular-panel-preview-fail.spec.ts`.
 */
const opened = ref<{
  document: TableDocument
  fileName: string
  sheets: ReturnType<typeof previewTable>
} | null>(null)
const sheetName = ref<string | undefined>(undefined)
const hasHeader = ref(true)
const confirming = ref(false)
/** 읽기마다 표를 낸다 — 겹치면 마지막 것만 판에 선다 (`readFile`). */
const nextRead = latestOnly()

/**
 * 교체하면 함께 잃는 것. **판정은 화면 밖이다** (`project/dataset.ts`의 `replaceLosses`) —
 * 전에는 여기 `experimentCount > 0` 하나가 확인 조건이라 테스트·예측 파일이 말없이 사라졌다.
 */
const losses = computed(() => replaceLosses(project.file))

/**
 * 파일에서 읽어 온 줄. **그릴 것보다 한 줄 더 읽는다** (`PREVIEW_PROBE_ROWS`) —
 * 더 있는지를 그 한 줄이 답한다.
 */
const previewRows = computed(() => {
  const sheets = opened.value?.sheets
  if (!sheets) return []
  return sheets.find((sheet) => sheet.sheetName === sheetName.value)?.rows ?? sheets[0]?.rows ?? []
})

/** 확정된 데이터. 정본은 언제나 UTF-8 CSV라 인코딩을 판정할 필요가 없다. */
const saved = computed(() => {
  const reference = project.file?.document.settings.data.dataset
  const dataset = readDataset(project.file)
  if (!dataset || !reference) return null
  return { reference, dataset, columns: summarizeColumns(dataset) }
})

/**
 * 확정된 표에서 보고 있는 쪽 (open-decisions.md "118. 확정된 데이터 미리보기는 쪽으로 끊어
 * 전체를 보인다"). 확정 전에는 쓰지 않는다 — 그때는 훑어보기가 이긴다.
 */
const page = ref(0)

/**
 * **확정된 데이터가 바뀔 때만 첫 쪽으로 돌아간다.** 키는 정본 바이트를 든 `project.file.dataset`의
 * 정체다 — `readDataset`이 캐시 키로 쓰는 그 객체다. 저장 경로 중에서 새로 만드는 곳은 확정(`applyDataset`)뿐이고,
 * 프로젝트를 여는 길(`loadProject`·`readProject`)도 새 객체를 만들어 1쪽으로 간다 — 그것이 의도다.
 *
 * **`saved`도 `settings.data.dataset`도 키가 될 수 없다.** `saved`는 저장마다 새 객체이고,
 * `settings.data`는 목표·특성·전처리 저장이 zod를 거쳐 통째로 새로 만든다(`withTabularData`) —
 * 둘 중 무엇을 봐도 무관한 저장에 1쪽으로 튄다. 무는 검사: `tabular-panel-page.spec.ts`.
 */
watch(
  () => project.file?.dataset,
  () => {
    page.value = 0
  },
)

/** 확정된 표의 지금 쪽. 쪽 번호의 당김은 `data/table.ts`가 한다. */
const savedPage = computed(() => previewPage(saved.value?.dataset.rows.length ?? 0, page.value))

/** 지금 화면에 그릴 표. 파일을 고르는 중이면 그쪽이 이긴다. */
const shown = computed(() => {
  if (opened.value) {
    // **재려고 읽은 마지막 줄은 안 그린다.** 그리면 캡보다 한 줄 많은 표가 된다.
    const dataset = toDataset(previewRows.value.slice(0, TABLE_PREVIEW_ROW_COUNT), hasHeader.value)
    return { dataset, columns: summarizeColumns(dataset), draft: true }
  }
  if (saved.value) {
    // **DOM에는 한 쪽만 그린다** (결정 118). 5천 줄을 통째로 그리면 교실 PC가 멈춘다.
    const { dataset, columns } = saved.value
    const { start, end } = savedPage.value
    return {
      dataset: { columns: dataset.columns, rows: dataset.rows.slice(start, end) },
      columns,
      draft: false,
    }
  }
  return null
})

/**
 * 표 아래 한 줄. **확정 전과 뒤가 다른 말이다** (architecture.md §8.9).
 *
 * 확정 전에는 앞부분만 파싱했으므로 전체 행 수라는 값이 없다 — 말할 수 있는 것은
 * *여기까지만 읽었고 옆의 숫자는 이것을 센 값이다*뿐이다. 확정 뒤에야 *전체 중 어느
 * 범위를 그렸다*가 성립한다.
 *
 * **판정은 둘 다 화면 밖이다** (`data/table.ts`). 여기 `computed`에 두면 검사가 못
 * 잡고, 실제로 그래서 한 번 거짓말했다.
 */
const previewCaption = computed<{
  key: string
  params: Record<string, number>
  plural: number
} | null>(() => {
  if (opened.value) {
    const rows = shown.value?.dataset.rows.length ?? 0
    const count = probeNote(rows, previewRows.value.length)
    return count === 0
      ? null
      : { key: 'data.tabular.previewProbeNote', params: { count }, plural: count }
  }
  const note = pageNote(saved.value?.dataset.rows.length ?? 0, page.value)
  return note === null ? null : { key: 'data.tabular.pageNote', params: note, plural: note.total }
})

async function readFile(file: File): Promise<void> {
  // **확정 중이어도 읽는다.** 읽은 것은 판에 설 뿐 프로젝트를 안 건드린다 — 잠금은
  // 셈이 지키므로 여기서 잡아도 확정 중인 자물쇠가 열리지 않는다 (§8.10.4).
  const job = start()
  // **읽기가 겹치면 나중에 놓은 파일이 선다** (`latestOnly`). 먼저 놓은 큰 파일이 늦게 끝나도
  // 판을 덮지 않고, 그 파일의 실패도 말하지 않는다 — 학생은 이미 다른 파일로 넘어갔다.
  const current = nextRead()
  try {
    const bytes = await readFileBytes(file)
    const document = await openTable(bytes, file.name, { locale: uiLocale.value })
    // **여기서 읽는다 — 그리면서 읽지 않는다** (`opened`의 머리말). 던지면 아래 `catch`가 말한다.
    const sheets = previewTable(document, PREVIEW_PROBE_ROWS)
    if (!current()) return
    opened.value = { document, fileName: file.name, sheets }
    sheetName.value = document.sheetNames[0]
    hasHeader.value = true
  } catch (error) {
    if (current()) toasts.pushError(error)
  } finally {
    job.done()
  }
}

function onPick(event: Event): void {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  // 같은 파일을 다시 고를 수 있어야 한다. 값을 비우지 않으면 change가 다시 안 뜬다.
  input.value = ''
  if (file) void readFile(file)
}

function onDrop(event: DragEvent): void {
  dragging.value = false
  const file = event.dataTransfer?.files[0]
  if (file) void readFile(file)
}

/**
 * 확정 요청. **잃는 것이 하나라도 있으면 먼저 물어본다** — 실험·테스트 데이터·예측할 파일
 * (`needsReplaceConfirm`, mlpx-spec.md §4.3). 무는 검사: `tabular-replace.spec.ts`.
 *
 * 확인이 필요하면 물어보고 끝난다. 아닐 때는 **기다린다** - `AppButton`의 `action`이
 * 그동안 버튼을 꺼 둘 수 있어야 두 번 눌리지 않는다 (CLAUDE.md §4).
 */
async function requestApply(): Promise<void> {
  if (needsReplaceConfirm(losses.value)) {
    confirming.value = true
    return
  }
  await apply()
}

async function apply(): Promise<void> {
  const source = opened.value
  const file = project.file
  if (!source || !file || busy.value) return

  const job = start()
  /** 개정이 실제로 앉았는가. **아래 `finally`의 판정 근거다.** */
  let seated = false
  try {
    const imported = importTable(source.document, sheetName.value)
    // 읽는 동안 파일이 달라졌을 수 있다 — 지금 파일에 얹는다 (architecture.md §8.10.3).
    let dropped: readonly string[] = []
    // 개정 함수 안에서 채운다. 객체로 두는 이유는 `let x = null`이 콜백 밖에서 `null`로 좁혀져서다.
    const lost: { test: string | null; predict: string | null } = { test: null, predict: null }
    await project.save((live) => {
      const applied = applyDataset(live, imported, {
        fileName: source.fileName,
        hasHeader: hasHeader.value,
        now: new Date().toISOString(),
      })
      dropped = applied.droppedColumns
      lost.test = applied.droppedTestFile
      lost.predict = applied.droppedPredictFile
      // **여기까지 왔으면 앉는다.** 아래 `finally`가 이 표시로 판을 접을지 정한다.
      seated = true
      return applied.project
    })

    toasts.push('success', 'data.tabular.applied')
    if (dropped.length > 0) {
      // 조용히 사라지면 학생은 자기가 고른 열이 빠진 줄 모른다.
      toasts.push('caution', 'data.tabular.droppedColumns', {
        names: dropped.join(', '),
      })
    }
    // 테스트·예측 파일도 같다 — 확인 창을 지났어도 무엇을 다시 올릴지 이름으로 남긴다.
    if (lost.test !== null) {
      toasts.push('caution', 'data.tabular.droppedTest', { fileName: lost.test })
    }
    if (lost.predict !== null) {
      toasts.push('caution', 'data.tabular.droppedPredict', { fileName: lost.predict })
    }
  } catch (error) {
    toasts.pushError(error)
  } finally {
    /**
     * **앉았을 때만 판을 접는다** (architecture.md §8.10.4, 2026-09-02 R23 B-1).
     *
     * 갈래가 셋이다. **저장이 쿼터로 거절돼도 정본은 이미 앉아 있다** — 스토어는 쓰기가
     * 던져도 `file.value`를 먼저 바꾼다(`stores/project.ts`). 그때 판이 남으면 다시 눌러
     * 같은 일이 한 번 더 돌고 같은 알림은 `same()`이 합쳐 아무것도 안 바뀐 것처럼 보인다.
     *
     * **그렇다고 어느 길로 끝나든 접는 것은 아니다.** 개정 함수가 스스로 던지는 길이
     * 있고(열이 없는 파일·상한) 그때는 **아무것도 안 앉는다** — 판을 접으면 학생은 시트나
     * 머리글을 고칠 자리를 잃고 파일을 다시 고른다 (R23 재감사 B-1).
     *
     * **그래서 개정 함수 안에서 표시를 세운다.** `project.file`이 바뀌었는지로 재면
     * 자동 저장이나 다른 화면의 쓰기가 그 판정을 흔든다.
     */
    if (seated) clearIfHeld(opened, source)
    job.done()
    /**
     * **창은 성공하든 실패하든 닫는다.** 닫는 줄이 `try` 안에 있으면, 실패했을 때
     * "실험 N개가 사라집니다"라고 적힌 경고창이 열린 채로 남고 그 아래에 실패 토스트가
     * 뜬다 — 학생은 방금 무슨 일이 났는지 못 읽는다 (2026-08-29 전 경로 감사).
     */
    confirming.value = false
  }
}

function kindOf(column: ColumnSummary): string {
  return t(`columnKind.${column.kind}`)
}

/**
 * 그림으로 보고 있는 열. `null`이면 창이 닫혀 있다 (architecture.md §8.9.1).
 *
 * **확정된 정본에만 붙는다.** 고르는 중인 파일은 앞부분만 파싱한 것이라 그것으로 그린
 * 분포가 전체의 분포가 아니고, 그 사실은 숫자와 달리 **그림 옆에 안내를 달아 구할 수
 * 없다.** 그래서 `opened`가 있는 동안에는 손잡이 자체가 없다.
 */
const charting = ref<string | null>(null)

/**
 * 그림이 쓰는 씨앗. **프로젝트의 `split.randomState`를 그대로 따라간다** — 표본을 뽑는
 * 씨앗이 둘이면 같은 프로젝트가 화면마다 다른 표본을 그린다 (`ml/sample.ts`와 같은 규칙).
 */
const chartSeed = computed(() => project.file?.document.settings.split.randomState ?? 0)
</script>

<template>
  <!--
    **`min-h-full`이지 `h-full`이 아니다.** 화면이 낮으면 `h-full`은 남은 자리를
    0으로 나눠 주고, 그러면 표가 머리만 남긴 채 **잘리는데 스크롤도 안 생긴다** —
    작업 공간의 높이가 딱 맞아떨어져서 바깥(`AppShell`의 `<main>`)도 넘칠 것이 없다고
    본다. 최소 높이를 주면 낮은 화면에서는 바깥이 넘쳐서 그쪽이 스크롤한다.
  -->
  <div
    class="flex min-h-full flex-col gap-5 p-4 sm:p-5"
    @dragover.prevent="dragging = true"
    @dragleave="dragging = false"
    @drop.prevent="onDrop"
  >
    <StepHeader :title="t('steps.data.label')" :purpose="t(dataPurpose)">
      <template #context>
        <template v-if="saved">
          <!-- **`relative`는 아래 `sr-only`의 담는 상자다** (2026-09-22). -->
          <div class="relative flex gap-1.5">
            <dt class="sr-only">{{ t('data.tabular.fileName') }}</dt>
            <dd
              class="max-w-56 truncate font-bold text-ink"
              :title="
                typeof saved.reference.originalFileName === 'string'
                  ? saved.reference.originalFileName
                  : undefined
              "
            >
              {{ saved.reference.originalFileName }}
            </dd>
          </div>
          <div class="flex items-baseline gap-1.5">
            <dt>
              <AppBadge>{{ t('meta.tabular.rows') }}</AppBadge>
            </dt>
            <dd class="font-bold tabular-nums text-ink">
              {{ format.count(saved.dataset.rows.length) }}
            </dd>
          </div>
          <div class="flex items-baseline gap-1.5">
            <dt>
              <AppBadge>{{ t('meta.tabular.columns') }}</AppBadge>
            </dt>
            <dd class="font-bold tabular-nums text-ink">
              {{ format.count(saved.columns.length) }}
            </dd>
          </div>
          <div class="flex items-baseline gap-1.5">
            <dt>
              <AppBadge>{{ t('data.tabular.encoding') }}</AppBadge>
            </dt>
            <dd class="font-bold text-ink">
              {{ saved.reference.sourceEncoding ?? saved.reference.encoding }}
            </dd>
          </div>
        </template>
      </template>
    </StepHeader>

    <!--
      **할 일 카드이자 동작 자리다** (§8.13.1 "동작 바는 화면들이 함께
      쓴다"). 학습·예측 화면과 같은 컴포넌트다 — 네 화면이 같은 자리에서 같은 문법으로
      동작을 갖는다.

      **단추는 데이터가 있을 때만 선다** (카드는 늘 선다). 없을 때 이 동작의 유일한 출처는 화면 가운데 빈
      상태이고, 둘 다 두면 같은 동작의 버튼이 둘이 된다.

      **고르는 중에는 바가 그 파일을 든다** (예측 화면의 파일 모드와 같다). 확정 전의
      조작 줄을 따로 두면 눌러야 할 [이 데이터 사용]이 바 밖에 있게 된다.
    -->
    <StepActionBar step="data">
      <template v-if="opened" #more>
        <span class="max-w-64 truncate font-bold" :title="opened.fileName">{{
          opened.fileName
        }}</span>

        <label v-if="opened.document.sheetNames.length > 1" class="flex items-center gap-2">
          <span class="font-bold text-ink-soft">{{ t('data.tabular.sheet') }}</span>
          <select
            v-model="sheetName"
            class="rounded-field border border-line-strong bg-surface px-2 py-1"
          >
            <option v-for="name in opened.document.sheetNames" :key="name" :value="name">
              {{ name }}
            </option>
          </select>
        </label>

        <label class="flex cursor-pointer items-center gap-2">
          <input v-model="hasHeader" type="checkbox" class="size-4 shrink-0 accent-brand" />
          <span class="font-bold">{{ t('data.tabular.hasHeader') }}</span>
        </label>

        <span v-if="!hasHeader" class="text-ink-soft">{{ t('data.tabular.noHeaderNote') }}</span>
      </template>

      <!-- 단추는 한 사슬이다 — 고르는 중이면 [취소]·[이 데이터 사용], 아니면 [데이터 교체]. 한꺼번에 서지 않는다. -->
      <template #end>
        <template v-if="opened">
          <AppButton variant="secondary" @click="opened = null">
            {{ t('common.cancel') }}
          </AppButton>
          <AppButton :lock="busyLock" :action="requestApply">{{ t('data.tabular.use') }}</AppButton>
        </template>
        <AppButton
          v-else-if="saved"
          variant="secondary"
          :lock="busyLock"
          @click="fileInput?.click()"
        >
          {{ busy ? t('data.tabular.reading') : t('data.tabular.change') }}
        </AppButton>
      </template>
    </StepActionBar>

    <!--
      **두 열로 갈리는 폭은 `3xl`(1920px)이다** (architecture.md §8.9, 2026-09-22). 한때 `md`였는데
      그 폭에서는 두 판이 **다 잘렸다** — 요약은 약 560px이 하한인데 275px을 받았고,
      미리보기는 12열 중 일곱만 보였다. 잰 표가 §8.9에 있다.

      **`3xl` 미만에서는 두 판이 자기 높이만큼 서고 바깥(`<main>`)이 스크롤한다.**
      세로를 다투지 않으므로 검사기를 접을 이유가 없다. `3xl` 이상에서만 지금까지처럼
      남은 세로를 나눠 갖고 각자 구른다.
    -->
    <div class="flex flex-col gap-5 3xl:min-h-96 3xl:flex-1 3xl:flex-row">
      <!--
        **요약이 DOM에서 먼저다** (§8.9). `3xl` 미만에서 읽는 순서가 요약 → 미리보기이고,
        이 화면의 문장("어떤 열이 있는지 확인합니다")에 답하는 것이 요약이다. `3xl`에서만
        `order-last`로 오른쪽에 선다 — 그때는 둘이 나란히 보이므로 보는 순서와 읽는
        순서가 갈려도 잃는 것이 없다.

        **넓은 화면에서 요약은 제 하한만 갖고 나머지를 표에 준다** (§8.9 "표가 주인공이다").
        반씩 나누면 1920에서도 표가 851px밖에 못 받아 12열이 안 들어갔는데, 요약을
        묶으면 1161px을 받아 전부 들어간다. **요약은 더 받아도 쓸 데가 없다** — 칸 넷이
        늘어날 뿐이다.

        **640px이고 그 안의 표가 원하는 것은 581px이다.** 차이가 카드 여백(좌우 16px)과
        테두리다 — 처음에 576으로 잡았다가 **요약이 21px 잘렸다**(2026-09-22 실측).
        `min-w-0`이 있어서 잘려도 화면은 멀쩡해 보인다.

        **이 문단의 수는 사람 확인이다.** jsdom에는 배치가 없어 폭을 무는 검사를 못
        세운다 — 열 수가 많은 표를 넣고 브라우저에서 재는 것이 유일한 길이고, 그렇게
        쟀다(`docs/rule-coverage.md`).
      -->
      <aside
        v-if="shown"
        class="flex min-w-0 flex-col gap-3 rounded-panel border border-line bg-surface p-4 3xl:order-last 3xl:min-h-0 3xl:w-160 3xl:shrink-0"
      >
        <h3 class="leading-tight font-bold text-ink-soft">{{ t('data.tabular.inspector') }}</h3>
        <div class="flex flex-col 3xl:min-h-0 3xl:flex-1">
          <ColumnInspector
            :columns="shown.columns"
            :visualizable="!shown.draft"
            @visualize="charting = $event"
          />
        </div>
      </aside>

      <!--
        **표도 카드에 담는다** (§8.9, 2026-08-13). 전처리가 같은 성질의 표를 이미 카드에
        담고 있어서 두 화면의 뼈대가 갈려 있었다. 표는 `AppTable`이 스스로 스크롤
        상자라 카드가 더 가두는 것이 없다 - 치르는 값은 여백만큼의 폭이다.

        **데이터가 없을 때는 카드가 없다.** 그 자리는 파일을 떨어뜨리는 과녁이고,
        과녁을 카드 안에 넣으면 떨어뜨릴 자리가 그만큼 줄어든다.
      -->
      <section
        v-if="shown"
        class="flex min-w-0 flex-col gap-3 rounded-panel border border-line bg-surface p-4 3xl:min-h-0 3xl:flex-1"
      >
        <!--
          **제목의 줄 높이를 조인다.** 기본 줄 상자는 글자보다 위아래로 4px씩 넓어서,
          카드 위 여백이 16px인데 20px처럼 보인다 - 아래는 표의 테두리가 딱 떨어지므로
          위만 길어 보인다 (2026-08-13).
        -->
        <h3 class="leading-tight font-bold text-ink-soft">
          {{ t('data.tabular.previewTitle') }}
        </h3>

        <AppTable class="3xl:min-h-0 3xl:flex-1">
          <thead class="sticky top-0 z-10">
            <tr>
              <!--
                학생의 열 이름은 줄을 바꾼다 - 이유는 `results/panels/ClusterResultPanel.vue`의
                요약 표 머리에 있다.
              -->
              <th
                v-for="column in shown.columns"
                :key="column.name"
                class="align-bottom whitespace-normal"
              >
                <span class="block text-ink">{{ column.name }}</span>
                <span class="block font-normal">{{ kindOf(column) }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, index) in shown.dataset.rows" :key="index">
              <td v-for="(cell, cellIndex) in row" :key="cellIndex">{{ cell }}</td>
            </tr>
          </tbody>
        </AppTable>

        <!--
          **쪽 넘김은 군집 구성원 표와 같은 문법이다** (결정 118). 확정된 표에만 서고, 한 쪽뿐이면
          못 누르는 단추 둘을 두지 않는다.
        -->
        <div
          v-if="!shown.draft && savedPage.pages > 1"
          class="flex items-center justify-between gap-4"
        >
          <AppButton
            variant="secondary"
            :lock="lockFor('pageFirst', { page: savedPage.page })"
            @click="page = turnPage(savedPage.page, -1, savedPage.pages)"
          >
            {{ t('common.prevPage') }}
          </AppButton>
          <p class="tabular-nums text-ink-soft">
            {{ format.count(savedPage.page + 1) }} / {{ format.count(savedPage.pages) }}
          </p>
          <AppButton
            variant="secondary"
            :lock="lockFor('pageLast', { page: savedPage.page, pages: savedPage.pages })"
            @click="page = turnPage(savedPage.page, 1, savedPage.pages)"
          >
            {{ t('common.nextPage') }}
          </AppButton>
        </div>
      </section>

      <!-- **과녁은 스스로 높이를 갖는다.** `3xl` 미만에서는 늘려 줄 부모가 없다. -->
      <div
        v-else
        class="grid min-h-64 place-items-center rounded-panel border-2 border-dashed transition-colors 3xl:min-h-0 3xl:flex-1"
        :class="dragging ? 'border-brand bg-brand-soft' : 'border-line-strong bg-surface'"
      >
        <AppEmpty :reason="t('data.tabular.emptyReason')" :next="t('data.tabular.dropHint')">
          <AppButton size="lg" :lock="busyLock" @click="fileInput?.click()">
            {{ busy ? t('data.tabular.reading') : t('data.tabular.choose') }}
          </AppButton>
        </AppEmpty>
      </div>
    </div>

    <!--
      **자른 경우에만 말한다.** 한 번에 다 보이는 표에 범위를 적으면 할 말이 없는 문장이다.
      어느 문장인지는 `previewCaption`이 고른다 — 확정 전과 뒤가 다른 말이다.
    -->
    <p v-if="previewCaption" class="shrink-0 text-base text-ink-faint">
      {{ t(previewCaption.key, previewCaption.params, previewCaption.plural) }}
    </p>

    <!--
      **그림은 표를 밀어내지 않는다** (§8.9.1). 표와 검사기가 이미 두 열을 채우고 있어
      셋째 칸이 들어갈 자리가 없고, 세로로 펴면 §8.10.1을 데이터 화면에서만 어기게 된다.
    -->
    <ChartDialog
      v-if="saved && charting !== null"
      open
      kind="tabular"
      :dataset="saved.dataset"
      :columns="saved.columns"
      :column="charting"
      :random-state="chartSeed"
      @close="charting = null"
    />

    <input ref="fileInput" type="file" :accept="accept" class="hidden" @change="onPick" />

    <AppDialog
      :open="confirming"
      :title="t('data.tabular.replaceTitle')"
      @close="confirming = false"
    >
      <!-- 잃는 것마다 한 문장이다 (docs/i18n.md 규칙 3). 셋 중 있는 것만 선다. -->
      <ul class="flex list-disc flex-col gap-1.5 pl-5 leading-relaxed text-ink-soft">
        <li v-if="losses.experiments > 0">
          {{ t('data.tabular.replaceDescription', losses.experiments) }}
        </li>
        <li v-if="losses.testFile !== null">
          {{ t('data.tabular.replaceDropsTest', { fileName: losses.testFile }) }}
        </li>
        <li v-if="losses.predictFile !== null">
          {{ t('data.tabular.replaceDropsPredict', { fileName: losses.predictFile }) }}
        </li>
      </ul>
      <template #actions>
        <AppButton variant="secondary" @click="confirming = false">{{
          t('common.cancel')
        }}</AppButton>
        <AppButton variant="danger" :lock="busyLock" :action="apply">
          {{ t('data.tabular.replaceConfirm') }}
        </AppButton>
      </template>
    </AppDialog>
  </div>
</template>
