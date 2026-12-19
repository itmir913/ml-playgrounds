<script setup lang="ts">
/**
 * predict 단계. **여기는 고르기만 한다.**
 *
 * 실제 화면은 데이터 종류마다 다르다 — 표는 한 줄을 채우거나 파일을 올리고, 이미지는
 * 사진을 올리면 장수만큼 답이 나온다 (open-decisions.md "이미지 예측 화면"). 그래서
 * `data/kinds.ts` 등록부에서 판을 가져와 그린다.
 *
 * **`if (dataType === ...)`를 두지 않는다** (CLAUDE.md §2). 데이터 화면·전처리 화면과
 * 같은 모양이고, 음성이 들어오는 V6에서 이 파일은 안 바뀐다.
 */

import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import AppEmpty from '@/components/AppEmpty.vue'
import StepHeader from '@/components/StepHeader.vue'
import { dataKindFor, stepTextKey } from '@/data/kinds'
import { shownWizardStep } from '@/step-wizard'
import { useProjectStore } from '@/stores/project'

const { t } = useI18n()
const project = useProjectStore()

const kind = computed(() => dataKindFor(project.file?.document.manifest.dataType ?? ''))

/** 설명문도 종류가 준다 (architecture.md §8.10) — 표는 "표에 새 줄을 하나 넣으면"이다. */
const purpose = computed(() => stepTextKey(kind.value, 'predict', 'purpose'))
</script>

<template>
  <!-- `min-h-full`인 이유는 `views/data/TabularPanel.vue`에 적어 두었다. -->
  <div
    class="flex min-h-full flex-col gap-5 p-4 sm:p-5"
    :class="shownWizardStep === undefined ? '' : 'max-md:fill-shell'"
  >
    <!--
      **머리도 종류를 안다.** 설명문이 종류마다 갈리므로(`KIND_SPECIFIC_STEP_TEXT`)
      등록부에 줄이 없으면 부를 문장이 없다 - 밖에 두었더니 종류를 모르는 동안
      `steps.predict.purpose`라는 없는 열쇠를 불렀다.
    -->
    <template v-if="kind">
      <StepHeader :title="t('steps.predict.label')" :purpose="t(purpose)" stage="predict" />
      <component :is="kind.predictPanel" />
    </template>
    <AppEmpty v-else :reason="t('data.unsupportedKind')" :next="t('data.unsupportedKindNext')" />
  </div>
</template>
