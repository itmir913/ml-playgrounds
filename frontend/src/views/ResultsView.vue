<script setup lang="ts">
/**
 * results 단계. **순위표가 아니라 변경 이력이다** (architecture.md §8.9, §8.13).
 *
 * 왼쪽이 실험 목록, 오른쪽이 고른 실험의 속이다. 왼쪽이 지금 하는 일이고 오른쪽이
 * 그 판단의 맥락이다 (§8.10.1).
 *
 * **직전 실험은 파일 순서에서 나온다.** `experiment.changed`가 학습 시점에 견준 상대가
 * 바로 앞 실험이므로, 화면이 다른 짝을 고르면 경로와 값이 어긋난다.
 */

import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import AppButton from '@/components/AppButton.vue'
import AppDialog from '@/components/AppDialog.vue'
import AppEmpty from '@/components/AppEmpty.vue'
import AppPanel from '@/components/AppPanel.vue'
import StepActionBar from '@/components/StepActionBar.vue'
import StepFact from '@/components/StepFact.vue'
import StepFacts from '@/components/StepFacts.vue'
import StepHeader from '@/components/StepHeader.vue'
import { experimentPreprocessor, type Preprocessor } from '@/ml/preprocess'
import { doneRuns, experimentOrder } from '@/ml/results'
import { readFlag, writeFlag } from '@/prefs'
import { removeExperiment } from '@/project/attach'
import { readDataset } from '@/project/dataset'
import { runCountOf } from '@/project/facts'
import { useStepWizard } from '@/step-wizard'
import { useProjectStore } from '@/stores/project'
import { useToastStore } from '@/stores/toasts'
import ExperimentDetail from './results/ExperimentDetail.vue'
import ExperimentList from './results/ExperimentList.vue'

const { t } = useI18n()
const project = useProjectStore()

const experiments = computed(() => project.file?.document.runs.experiments ?? [])

/** 숫자 칸 '학습한 모델' — 점검 요약(`ProjectSummary`)과 같은 뜻: 실패 포함 모든 실험의 모든 run. */
const runCount = computed(() => runCountOf(experiments.value))

/**
 * 상세 패널 등록부가 보는 축 (`ml/metric-panels.ts`).
 *
 * 파일이 아직 없을 때 'tabular'로 두는 것은 화면이 그때 실험 목록 자리에 빈 상태를
 * 보여주기 때문이다 - 패널까지 내려가지 않는다.
 */
const dataType = computed(() => project.file?.document.manifest.dataType ?? 'tabular')

/** 고른 실험. 들어오면 가장 최근 것부터 본다 — 방금 학습한 것이 그것이다. */
const selected = ref<string | null>(null)

watch(
  experiments,
  (list) => {
    const exists = list.some((experiment) => experiment.id === selected.value)
    if (!exists) selected.value = list[list.length - 1]?.id ?? null
  },
  { immediate: true },
)

/**
 * 오른쪽 속의 DOM. **세로줄에서 실험을 고르면 여기로 스스로 스크롤한다** (§8.13).
 *
 * 좁은 화면에서는 두 열이 위아래로 접히므로 고른 결과가 화면 밖이고, 눌렀는데 아무 일도
 * 안 일어난 것처럼 보인다. `ExperimentDetail`이 모델 줄을 고를 때 하는 것과 같은 모양이다.
 */
const detailEl = ref<HTMLElement | null>(null)

function pick(id: string): void {
  selected.value = id
  if (wizard.step !== undefined) {
    wizard.go('results.scoreTitle')
    return
  }
  // 고른 실험이 그려진 뒤라야 그 높이로 스크롤한다.
  void nextTick(() => {
    detailEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}

const index = computed(() =>
  experiments.value.findIndex((experiment) => experiment.id === selected.value),
)
const current = computed(() => experiments.value[index.value])

/**
 * 마법사 (`open-decisions.md` 125). **고를 실험이 하나뿐이면 실험 기록 스텝이 없다** — 바로 점수다. 실험을 누르면 점수로, 점수 표의 모델을 누르면 그 모델로 간다. 점수가 나온 모델이
 * 없는 실험에는 마지막 스텝이 없다. 상세는 감추기만 한다(`v-show`) — 내리면 고른 모델이 첫 줄로 돌아간다.
 */
const wizard = useStepWizard('results', () => {
  // 하나뿐인 실험을 지운 자리에서도 [이전]으로 돌아갈 수 있어야 한다.
  if (!current.value) return ['steps.results.label']
  const first = [
    ...(experiments.value.length > 1 ? ['results.experimentTitle'] : []),
    'results.scoreTitle',
  ]
  return doneRuns(current.value).length > 0 ? [...first, 'results.model'] : first
})
/** 상세에 무엇을 세울까. 마법사가 아니면 전부다. */
const detailPart = computed(() =>
  wizard.step === undefined ? undefined : wizard.at === 'results.model' ? 'run' : 'scores',
)
/** 실험 기록이 펼쳐져 있는가. **마법사에서는 늘 펼쳐져 있다** — 그 스텝의 카드가 이것 하나라 접으면 빈 화면이다. */
const expanded = computed(() => historyOpen.value || wizard.step !== undefined)

/** 마법사에서는 머리글을 눌러도 안 접힌다. 접히면 끈 뒤의 원래 화면이 접힌 채 두 칸으로 선다. */
function onHistoryHead(event: Event): void {
  if (wizard.step !== undefined) event.preventDefault()
}
/** 기록이 왼쪽 칸에 펼쳐져 있는가. 마법사에서는 한 장씩이라 칸을 나누지 않는다. */
const beside = computed(() => historyOpen.value && wizard.step === undefined)
/** 번호는 목록·상세·예측 판이 같아야 한다 (ml/results.ts의 experimentOrder). */
const order = computed(() => experimentOrder(experiments.value))
const previous = computed(() => (index.value > 0 ? experiments.value[index.value - 1] : undefined))

/**
 * 상세 패널의 재료 (`ml/metric-panels.ts`의 `PanelInput`). **파일을 아는 것은 이 화면
 * 하나이고, 아래는 받은 것을 나르기만 한다.**
 *
 * `readDataset`은 정본 바이트에 파싱 결과를 매달아 두므로(`project/dataset.ts`) 학습을
 * 거쳐 온 정상 경로에서는 여기서 다시 파싱하지 않는다.
 */
const dataset = computed(() => readDataset(project.file))

/**
 * 고른 실험의 전처리기. **읽고 검증하는 것은 `experimentPreprocessor`가 한다** — 같은
 * 열 줄을 세 화면이 각자 들고 있었다.
 *
 * **고른 실험 것만 읽는다.** 패널이 보는 것은 그 실험 하나이고, 실험이 스물이면 스무
 * 벌을 미리 읽을 이유가 없다.
 */
const preprocessor = computed<Preprocessor | null>(() => {
  const experiment = current.value
  const models = project.file?.models
  return experiment && models ? experimentPreprocessor(experiment, models) : null
})

/**
 * `실험 기록`이 펼쳐져 있는가 (8.13.3). **기본은 펼침**이고, 화면 크기마다 다르게 두지
 * 않는다 - 같은 학생이 교실 PC와 휴대폰에서 다른 화면을 보면 교사가 둘을 따로 설명해야
 * 한다. 고른 뒤 스스로 접지도 않는다.
 */
const historyOpen = ref(readFlag('resultsHistoryOpen', true))

/**
 * `<details>`가 스스로 여닫으므로 **DOM이 먼저 바뀌고 우리가 따라간다.** 눌러서 바뀐
 * 것만 남기면 되고, `:open`을 되돌릴 일은 없다.
 */
function onHistoryToggle(event: Event): void {
  // 마법사에서는 늘 펴고 시작한다. 그 펼침이 원래 화면의 설정을 덮지 않게 한다.
  if (wizard.step !== undefined) return
  const next = (event.target as HTMLDetailsElement).open
  if (next === historyOpen.value) return
  historyOpen.value = next
  writeFlag('resultsHistoryOpen', next)
}

/**
 * 지울 실험의 id. 확인 창이 열려 있는 동안만 값이 있다 (open-decisions.md 66 — 되돌릴 수 없으므로
 * 확인을 거친다).
 *
 * **학습과 겹치지 않는다.** 학습은 학습 화면이 돌리고, 도중에 떠나면 묻고 멈춘 뒤 끝난 것을 앉히고
 * 저장까지 마쳐야 경로가 옮겨진다 — `train-leave-keeps.spec.ts`의 *"나가면 끝난 모델이 남는다"*가 문다.
 * 앉힐 때도 지금 파일에 덧붙이므로(`project.update((live) => …)`) 지운 실험이 되살아날 길이 없다 —
 * 이 줄은 무는 검사 없음, 사람 확인. 그래서 이 화면에 잠금이 없다(결정 66).
 *
 * **이 화면의 고른 실험(`selected`)은 지운 id를 쥘 수 있다** — 위 감시가 목록에 없는 id를 가장 최근 것으로 옮긴다.
 * 무는 검사: `results-screen.spec.ts`의 *"deleting the picked experiment moves to the newest one"*.
 *
 * **다른 화면에는 지운 id를 쥔 상태가 없다.** 예측 필터와 판, 재현 대조(`ReproducePanel`, 점검 화면)의 상태는
 * 그 화면의 것이라 이 화면에 있는 동안 내려가 있고, 다시 뜨면 지금 파일에서 새로 세운다 — 무는 검사
 * 없음, 사람 확인. 마지막 번호가 다시 쓰여도 새 모델이 앉고 새 필터에 켜지는 것은
 * `remove-experiment.spec.ts`의 *"마지막 번호가 다시 쓰여도 옛 모델과 옛 필터 상태를 물려받지 않는다"*가 문다.
 *
 * **저장이 실패해도 반쯤 지운 상태는 없다.** `save`는 쓰기 전에 화면의 값을 바꾸므로(`stores/project.ts`의
 * `save`) 화면에서는 이미 지워졌고, 알림이 실패를 말하며, `dirty`가 남아 다음 자동 저장이나 `flush`가
 * 다시 쓴다. IndexedDB는 한 트랜잭션으로 쓰므로(`project/storage.ts`의 `saveProject`) 옛 값 아니면 새 값이다.
 * 지운 직후 값에 고아가 없고 왕복이 무결성을 통과하는 것은 `remove-experiment.spec.ts`의
 * *"세 실험의 처음·가운데·끝을 지우면 …"*과 *"지우고 쓴 파일을 다시 열면 …"*이 문다.
 */
const deleting = ref<string | null>(null)
const toasts = useToastStore()

/** 고른 실험을 지운다. **즉시 저장한다** — 되돌릴 수 없는 큰 변경은 `save`다 (`stores/project.ts`). */
async function deleteExperiment(): Promise<void> {
  const id = deleting.value
  if (id === null) return
  try {
    await project.save((live) => removeExperiment(live, id, new Date().toISOString()))
  } catch (error) {
    toasts.pushError(error)
  } finally {
    deleting.value = null
  }
}

/** 모델 경로 → 바이트. 어느 run의 것을 꺼낼지는 `ExperimentDetail`이 정한다. */
const models = computed<ReadonlyMap<string, Uint8Array>>(
  () => project.file?.models ?? new Map<string, Uint8Array>(),
)
</script>

<template>
  <!-- `min-h-full`인 이유는 `views/data/TabularPanel.vue`에 적어 두었다. -->
  <div
    class="flex min-h-full flex-col gap-5 p-4 sm:p-5"
    :class="wizard.step === undefined ? '' : 'max-md:fill-shell'"
  >
    <StepHeader :title="t('steps.results.label')" :purpose="t('steps.results.purpose')" />

    <StepActionBar v-if="wizard.step !== undefined" :wizard="wizard" />

    <!--
      **숫자 칸은 프로젝트 전체 값 둘이다** (#52, APPROVED.md). 점수 칸은 없다 — 실험마다 지표가 갈린다(분류·군집).
      이 단계에는 할 일 카드도 동작 바도 없다(main처럼 누를 단추가 없다) — 마법사의 이전·다음만 예외다.
    -->
    <!-- 마법사에서는 숫자 칸이 카드 아래로 간다 — 첫 화면에 그 스텝의 카드가 보여야 한다. -->
    <StepFacts
      v-if="experiments.length > 0 && !wizard.step"
      :class="wizard.step === undefined ? '' : 'order-1'"
    >
      <StepFact :label="t('results.experiment')">
        {{ t('results.experimentCount', experiments.length) }}
      </StepFact>
      <StepFact :label="t('meta.runs')">{{ t('meta.countUnit', runCount) }}</StepFact>
    </StepFacts>

    <!--
      **레일이 이미 잠그지만 빈 상태는 여전히 필요하다** — 남의 파일을 열면 학습 기록이
      없는 채로 여기 도달할 수 있다. 왜 비었는지와 무엇을 하면 열리는지를 함께 준다 (§8.9).
    -->
    <div v-if="experiments.length === 0" class="grid min-h-0 flex-1 place-items-center">
      <AppEmpty :reason="t('results.emptyReason')" :next="t('results.emptyNext')" />
    </div>

    <!--
      **접으면 상세가 전폭이 된다** (8.13.3). 넓은 화면에서는 왼쪽 3분의 1이 상세로 넘어가고, 좁은 화면에서는
      기록이 위 한 줄로 접힌다. 요구는 다르지만 **같은 규칙의 두 모양**이라 설명이 하나다. 두 칸은 점선이 아니라
      각자 판이다(#52) — 한 열로 접히면 세로선이 뜻을 잃던 문제도 판이 갈라 준다.

      **`<details>`인 이유는 키보드가 공짜로 따라오기 때문이다.** 키보드 지원은 배포 뒤로 미뤄 둔 항목이고, 이 앱에는
      이미 선례가 둘 있다 (`data/TabularPanel.vue`의 좁은 화면 열 정보, `ExperimentDetail.vue`의 실패한 run).
    -->
    <div
      v-else
      class="flex flex-col gap-5"
      :class="beside ? 'lg:grid lg:grid-cols-3 lg:items-start' : ''"
    >
      <!-- 펼친 실험 기록은 넓은 폭에서 붙는다(위 간격은 할 일 카드와 같다). 접으면 붙지 않는다(소유자 실측 결정). -->
      <AppPanel
        v-show="wizard.step === undefined || wizard.at === 'results.experimentTitle'"
        :class="beside ? 'lg:col-span-1 lg:sticky lg:z-10 lg:stick-task-card' : ''"
      >
        <details :open="expanded" @toggle="onHistoryToggle">
          <!--
            **접혔을 때 무엇을 보고 있는지를 이 줄이 말한다** (8.13.3). 접었다는 표시만 남기면 좁은 화면에서 상세만
            남고, 그것이 몇 번째 실험의 것인지 확인할 길이 화면에서 사라진다. 펼쳐져 있으면 아래 목록이 이미
            말하므로 붙이지 않는다.
          -->
          <summary
            class="font-bold text-ink-soft"
            :class="[
              expanded ? '-mt-1' : '-my-1',
              wizard.step === undefined ? 'cursor-pointer' : 'hidden',
            ]"
            @click="onHistoryHead"
          >
            {{ t('results.experimentTitle') }}
            <span v-if="!expanded && current" class="ml-1 text-ink">
              {{ t('results.experimentName', { index: order.get(current.id) ?? 0 }) }}
            </span>
          </summary>
          <div
            :class="
              wizard.step === undefined ? 'mt-3 max-h-dvh overflow-y-auto lg:stick-fit-list' : ''
            "
          >
            <ExperimentList :experiments="experiments" :selected="selected" @pick="pick" />
          </div>
        </details>
      </AppPanel>

      <AppPanel
        v-show="wizard.at !== 'results.experimentTitle'"
        class="min-w-0"
        :class="beside ? 'lg:col-span-2' : ''"
      >
        <!-- 스크롤 도착 지점에 여백을 남긴다 (ExperimentDetail.vue 주석). -->
        <div ref="detailEl" class="scroll-below-shell-in-panel">
          <ExperimentDetail
            v-if="current && project.file"
            :experiment="current"
            :order="order.get(current.id) ?? 0"
            :previous="previous"
            :data-type="dataType"
            :dataset="dataset"
            :preprocessor="preprocessor"
            :models="models"
            :file="project.file"
            :part="detailPart"
            @open-run="wizard.go('results.model')"
          >
            <!-- 지우기는 이 화면만 채운다 — 점검 화면도 `ExperimentDetail`을 쓰지만 읽기 전용이다. -->
            <template #actions>
              <AppButton variant="secondary" @click="deleting = current.id">
                {{ t('results.deleteExperiment') }}
              </AppButton>
            </template>
          </ExperimentDetail>
        </div>
      </AppPanel>
    </div>

    <AppDialog
      :open="deleting !== null"
      :title="t('results.deleteTitle')"
      :description="t('results.deleteLead')"
      @close="deleting = null"
    >
      <template #actions>
        <AppButton variant="secondary" @click="deleting = null">{{ t('common.cancel') }}</AppButton>
        <AppButton variant="danger" :action="deleteExperiment">{{
          t('results.deleteConfirm')
        }}</AppButton>
      </template>
    </AppDialog>
  </div>
</template>
