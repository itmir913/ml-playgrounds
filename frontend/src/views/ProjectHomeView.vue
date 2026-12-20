<script setup lang="ts">
/**
 * 프로젝트 홈. **프로젝트를 열면 여기다.**
 *
 * 예전에는 데이터 단계로 곧장 튕겼는데, 그건 홈이 없어서 쓴 우회였다. 학생이 파일을
 * 열었을 때 보고 싶은 것은 "어디까지 했더라"이지 파일 업로드 칸이 아니다 —
 * 특히 **다음 차시에 파일을 열고 들어오는 경우**가 그렇다.
 *
 * **[이어서 하기]가 맨 위 오른쪽이고, 그 아래에서 두 열이 같은 높이에서 시작한다**
 * (architecture.md §8.9). 이어서 하기가 왼쪽 열 안에 있으면 오른쪽 요약이 그만큼 위로
 * 떠서 두 열의 머리가 어긋나고, 눈이 훑을 기준선이 없어진다.
 *
 * **두 열이다** (§8.10.1). 왼쪽은 지금 하는 일, 오른쪽은 그 일을 판단하는 데 필요한
 * 맥락이다. 전에는 카드 여섯 장을 격자로 깔았는데, 넓은 화면에서 카드가 위에 몰리고
 * 아래 3분의 2가 비었다. 그건 웹사이트 문법이지 작업실 문법이 아니다.
 *
 * `md` 미만에서는 한 열이다. 좁은 화면에서 두 열은 둘 다 못 읽게 만든다.
 *
 * **단계는 카드가 아니라 줄이다.** 카드는 저마다 테두리와 여백을 갖느라 여섯 개가
 * 화면을 다 먹는다. 여기서 학생이 하는 일은 훑는 것이므로 줄이 맞다.
 *
 * 여기 있는 것은 §8.7의 사실들을 단계별로 펼친 것뿐이다. 새 판단을 만들지 않는다.
 */

import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import AppButton from '@/components/AppButton.vue'
import AppPanel from '@/components/AppPanel.vue'
import FlowCard from '@/components/flow/FlowCard.vue'
import FlowGuard from '@/components/flow/FlowGuard.vue'
import ProjectSummary from '@/components/ProjectSummary.vue'
import StepActionBar from '@/components/StepActionBar.vue'
import StepFact from '@/components/StepFact.vue'
import StepFacts from '@/components/StepFacts.vue'
import StepHeader from '@/components/StepHeader.vue'
import WizardSwitch from '@/components/WizardSwitch.vue'
import { useFormat } from '@/composables/useFormat'
import { dataKindFor, lockedSentenceFor, stepTextKey } from '@/data/kinds'
import { STEP_ICONS } from '@/icons'
import {
  currentTask,
  currentTaskNumber,
  isStepDone,
  isStepUnlocked,
  stepBlockers,
  stepTasks,
  STEP_IDS,
  type StepId,
} from '@/router/steps'
import { runCountOf } from '@/project/facts'
import { needsSizeWarning } from '@/project/file-size'
import { totalBytes } from '@/project/storage'
import { useProjectStore } from '@/stores/project'

const { t } = useI18n()
const router = useRouter()
const format = useFormat()
const project = useProjectStore()

const now = computed(() => currentTask(project.facts, project.taskType, project.dataType))

/**
 * 이 프로젝트의 데이터 종류. **단계 설명문과 잠금 사유가 여기서 나온다** (§8.10).
 *
 * **`steps.${step}.purpose`를 직접 조립하면 안 된다.** 그 자리 셋(`data.purpose`·
 * `predict.purpose`·`train.locked`)은 종류가 갖고 `steps.*`에는 없다 — 손으로 조립한
 * 키는 로케일에 없는 것을 가리키고, **화면에는 키 문자열이 그대로 뜬다.** 실제로
 * 그렇게 떴다. 정적 키 검사는 따옴표 안의 키만 보므로 이 자리를 못 본다.
 */
const kind = computed(() => dataKindFor(project.dataType ?? ''))

const steps = computed(() =>
  STEP_IDS.map((step) => {
    const tasks = stepTasks(step, project.facts, project.taskType, project.dataType)
    const unlocked = isStepUnlocked(step, project.facts, project.taskType, project.dataType)
    const here = now.value?.step === step
    return {
      step,
      unlocked,
      tasks,
      done: isStepDone(step, project.facts, project.taskType, project.dataType),
      here,
      /**
       * 이 줄이 설명문을 다는가. **템플릿에서 조건을 조립하지 않는다** (§10).
       *
       * **여섯 줄이 모두 설명을 달면 훑을 수가 없다.** 그래서 지금 있는 줄에만 달았는데,
       * 그러면 **할 일이 없는 단계는 영영 아무 말도 안 한다** — 결과와 예측은 체크리스트가
       * 비어 있고(파생 사실뿐이라 학생이 체크할 것이 없다), 그래서 `currentTask`가 그 줄을
       * 고르는 일도 없다. 열리고 나면 이름과 버튼만 남은 빈 줄이 된다.
       *
       * **잠겨 있을 때는 사유가 그 자리를 채우므로** 설명까지 겹치지 않는다.
       */
      // **`dataKindFor`는 `undefined`를 돌려준다** (`data/kinds.ts`). `!== null`은 그것을
      // 통과시켜 가드가 아니었고, 종류를 모르는 순간(닫히는 중) 화면이 없는 대체 키
      // `steps.data.purpose`를 찾았다 (R21 C-1).
      explains: (here || (unlocked && tasks.length === 0)) && kind.value !== undefined,
    }
  }),
)

/**
 * 지금 할 일이 프로젝트 전체 할 일 중 몇 번째인가 — 할 일 카드 원 안의 숫자. 센 것은 등록부(`currentTaskNumber`)이고,
 * 못 찾을 때 둘러대는 값은 없다 — 카드는 `now`가 있을 때만 서므로 그때는 늘 숫자가 있다.
 */
const nowNumber = computed(
  () => currentTaskNumber(project.facts, project.taskType, project.dataType) ?? 0,
)

/**
 * 숫자 칸의 값. **`ProjectSummary`가 이미 계산하는 값과 같은 뜻이다** — 학습한 모델은 실패까지 센 모든 run,
 * 크기는 저장이 세는 `totalBytes`와 같은 함수다.
 */
const runCount = computed(() => runCountOf(project.file?.document.runs.experiments ?? []))
const projectBytes = computed(() => (project.file ? totalBytes(project.file) : 0))
const sizeWarned = computed(() => needsSizeWarning(projectBytes.value))

function go(step: StepId): void {
  void router.push({ name: step, params: { projectId: project.projectId } })
}
/** 잠긴 줄에 할 말. 막는 사실을 가리킨다 (V11 R5 B-10). */
function lockedText(step: StepId): string {
  // **판정도 번역도 여기서 하지 않는다** (`data/kinds.ts`의 `lockedSentenceFor`). 화면 둘이
  // 두 줄을 똑같이 복사해 갖고 있었고(2026-08-31 검증 감사 C-3), 셋째 화면은 번역을
  // 빠뜨려 키를 그대로 보였다(2026-09-03 R24 재검토 B-N1). 입구를 하나로 좁혔다.
  return lockedSentenceFor(
    kind.value,
    step,
    stepBlockers(step, project.facts, project.taskType, project.dataType),
    project.dataType,
    t,
  )
}
</script>

<template>
  <div class="flex min-h-full flex-col gap-5 p-4 sm:p-5">
    <!--
      머리 아래에 [이어서 하기]가 서는 할 일 카드다 (#52). 넓은 폭에서는 셸 아래에 붙고, 좁은 폭에서는 엄지 바에
      단추가 선다. 할 일이 남지 않았으면(`now === null`) 카드도 단추도 없다 — 대시보드는 '모두 마침'을 말하지 않는다.

      한 문장은 한 키다 (docs/i18n.md 규칙 3) - 조각으로 이으면 어순이 다른 언어에서 무너진다.
    -->
    <StepHeader :title="t('project.dashboard')" :purpose="t('project.homeLead')" />

    <!-- 처음 온 학생이 휴대폰에서 마법사를 찾는 자리다. 상태 표시줄의 그림만으로는 못 찾는다. -->
    <WizardSwitch home />

    <StepActionBar v-if="now !== null" :current="{ number: nowNumber, labelKey: now.labelKey }">
      <AppButton @click="go(now.step)">
        {{ t('project.resume', { task: t(now.labelKey) }) }}
      </AppButton>
    </StepActionBar>

    <!-- 숫자 칸은 요약(`ProjectSummary`)이 이미 계산하는 값만이다 — 새 판단을 만들지 않는다. -->
    <StepFacts v-if="project.file">
      <StepFact :label="t('meta.dataType')">
        {{ kind ? t(kind.labelKey) : t('meta.none') }}
      </StepFact>
      <StepFact :label="t('meta.runs')">{{ t('meta.countUnit', runCount) }}</StepFact>
      <StepFact :label="t('meta.size')" :class="sizeWarned ? 'font-bold text-caution' : ''">
        {{ format.bytes(projectBytes) }}
      </StepFact>
    </StepFacts>

    <!--
      단계는 카드다. 칸 수는 너비가 정한다: 넓은 화면에서 3열, 요약은 오른쪽 한 칸. 지금 하는 단계는 테두리가
      짙고, 잠긴 단계는 점선이다. **한 단계의 할 일은 ☑/☐로 늘어서고, 한 항목은 한 덩어리다** — 가운데서 줄이 갈리면
      "타깃(Target)" 과 "정하기"가 두 개처럼 읽힌다.

      **`break-keep`이 있어야 단계 이름이 한 덩어리다.** 한국어는 글자마다 줄바꿈 기회가 있어서(docs/i18n.md
      규칙 9) 기본값에서는 `전처리`가 `전처` / `리`로 갈린다.
    -->
    <div class="grid gap-5 xl:grid-cols-3">
      <ol class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:col-span-2">
        <li
          v-for="entry in steps"
          :key="entry.step"
          data-kind="choice"
          class="flex flex-col gap-2 rounded-panel border-2 bg-surface p-3 text-left ink-trim"
          :class="
            entry.here
              ? 'border-brand ring-2 ring-brand-line'
              : entry.unlocked
                ? 'border-line'
                : 'border-dashed border-line-strong'
          "
        >
          <div class="flex items-center gap-2 font-bold break-keep">
            <span
              class="grid size-9 shrink-0 place-items-center rounded-pill"
              :class="
                entry.done
                  ? 'bg-positive text-ink-invert'
                  : entry.here
                    ? 'bg-brand text-ink-invert'
                    : 'bg-surface-sunken text-ink-soft'
              "
              aria-hidden="true"
            >
              <component :is="STEP_ICONS[entry.step]" :size="18" />
            </span>
            {{ t(`steps.${entry.step}.label`) }}
          </div>
          <!--
            **설명문은 지금 있는 단계에만 붙인다** - 여섯 칸이 모두 설명을 달면 훑을 수가 없고, 각 단계의 설명은 그
            단계 화면의 머리가 이미 갖고 있다 (§8.9). **종류를 모르면 설명문이 없다** — `stepTextKey`가 `steps.{단계}.purpose`로
            떨어지는데 그 열쇠는 로케일에 없다.
          -->
          <p v-if="entry.explains" class="text-ink-soft break-keep">
            {{ t(stepTextKey(kind, entry.step, 'purpose')) }}
          </p>

          <!--
            **못 가는 이유는 이름 바로 아래, 설명문이 서는 자리다** (코드 소유자 결정). 전에는 [열기] 자리(카드 바닥)에
            굵게 서서, 옆 카드의 할 일과 높이가 어긋나고 위가 빈 카드가 됐다. 잠긴 카드는 바닥에 아무것도 없다.
          -->
          <p v-if="!entry.unlocked" class="text-ink-soft break-keep">
            {{ lockedText(entry.step) }}
          </p>

          <!-- **설명이 먼저, 할 일이 그 아래다** (코드 소유자 결정) — 이 단계가 무엇인지 읽고 나서 할 일을 본다. -->

          <!--
            할 일은 줄바꿈되며 늘어선다. **등록부가 준 키를 그대로 쓴다.** `tasks.{key}`를 조립하면 종류마다
            갈리는 문구(`tasks.image.*`)를 지나쳐, 이미지 프로젝트의 전처리 줄에 `타깃(Target) 선택하기`가
            떴다. 정적 키 검사는 조립한 키를 못 본다. 할 일이 없는 단계는 목록을 그리지 않는다.
          -->
          <ul v-if="entry.tasks.length > 0" class="flex min-w-0 flex-wrap gap-x-4 gap-y-1">
            <li
              v-for="task in entry.tasks"
              :key="task.key"
              class="whitespace-nowrap"
              :class="task.done ? 'text-ink-faint line-through' : 'text-ink-soft'"
            >
              <span aria-hidden="true">{{ task.done ? '☑' : '☐' }}</span>
              {{ t(task.labelKey) }}
            </li>
          </ul>
          <div v-if="entry.unlocked" class="mt-auto">
            <AppButton variant="secondary" class="w-full" @click="go(entry.step)">
              {{ t('project.openStep') }}
            </AppButton>
          </div>
        </li>
      </ol>

      <!-- 이게 무슨 프로젝트인지 -->
      <aside v-if="project.file" class="min-w-0">
        <AppPanel :title="t('meta.title')">
          <ProjectSummary :file="project.file" with-name />
        </AppPanel>
      </aside>
    </div>

    <!--
      **맨 아래의 전체 너비 카드다** (§8.22). 프로젝트 전체를 보는 자리라 그림이 가장 자연스럽게 맞는다. 다른
      단계에는 두지 않는다 — 툴바의 단추가 어느 단계에서나 같은 창을 연다. 받은 폭이 그림보다 좁으면 카드가
      그림 대신 열기 단추를 둔다(줄여 그리지 않는다).
    -->
    <FlowGuard v-if="project.file" :key="project.projectId ?? ''">
      <FlowCard :file="project.file" />
    </FlowGuard>
  </div>
</template>
