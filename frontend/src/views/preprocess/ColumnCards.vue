<script setup lang="ts">
/**
 * 마법사에서 타깃 **또는** 특성을 고르는 열 카드 (`open-decisions.md` 125). 원래 화면의 표(`ColumnPicker`)는 둘을 한
 * 줄에서 고르지만, 처음 온 학생에게는 작은 두 열이 무엇을 묻는지 안 보인다 — 한 번에 하나만 묻고 카드 전체가 눌린다.
 *
 * **라디오와 체크박스를 감추지 않는다.** 하나 고름과 여러 개 고름을 가르는 유일한 표시다. 판정은 표와 같은 함수다
 * (`ml/selection.ts`). 타깃인 열은 특성 쪽에서 지우지 않고 잠근다 — 사라지면 왜 없는지 모른다.
 */
import { computed, ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'

import AppButton from '@/components/AppButton.vue'
import AppInput from '@/components/AppInput.vue'
import { useFormat } from '@/composables/useFormat'
import { WIZARD_COLUMN_SEARCH_FROM } from '@/limits'
import { isLocked, lockFor, type Lock } from '@/locks'
import { columnBlocks, columnNote, type ColumnPlan } from '@/ml/selection'

const props = defineProps<{
  plan: ColumnPlan
  /** 지금 고르는 것. */
  asking: 'target' | 'feature'
  /** 과제 유형이 타깃에 요구하는 것 (`ColumnPicker`와 같다). */
  targetRule?: 'TARGET_NOT_NUMERIC' | undefined
  /** 타깃 칸의 잠금. 유형을 고르기 전이다 (`ColumnPicker`와 같다). */
  targetLock?: Lock | undefined
}>()

const emit = defineEmits<{
  pickTarget: [name: string]
  toggleFeature: [name: string, on: boolean]
  setAllFeatures: [on: boolean]
}>()

const { t } = useI18n()
const format = useFormat()
const id = useId()

type Column = ColumnPlan['columns'][number]

const search = ref('')
const searchable = computed(() => props.plan.columns.length >= WIZARD_COLUMN_SEARCH_FROM)
const columns = computed(() => {
  const wanted = searchable.value ? search.value.trim().toLowerCase() : ''
  return props.plan.columns.filter((one) => one.summary.name.toLowerCase().includes(wanted))
})

function noteOf(column: Column): string | null {
  if (props.asking === 'feature' && column.role === 'target')
    return t('preprocess.tabular.roleTarget')
  const note = columnNote(column, props.asking)
  if (note === null) return null
  if (note.param === 'feature') return t(note.key, { feature: column.summary.name })
  if (note.param === 'target') return t(note.key, { target: column.summary.name })
  return t(note.key)
}

function toneOf(column: Column): string {
  if (props.asking === 'feature' && column.role === 'target') return 'font-bold text-ink-soft'
  return columnBlocks(column, props.asking) ? 'text-danger' : 'text-caution'
}

/** 카드의 모양(`pick-columns`). 잠긴 카드는 누를 수 있게 보이지 않는다. */
function pickOf(column: Column): 'target' | 'open' {
  const locked = props.asking === 'feature' ? column.role === 'target' : isLocked(props.targetLock)
  return locked ? 'target' : 'open'
}

function onFeature(name: string, event: Event): void {
  emit('toggleFeature', name, (event.target as HTMLInputElement).checked)
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <p class="text-ink-soft">{{ t(`columnHelp.${props.asking}`) }}</p>
    <!-- 유형이 요구하는 것은 카드 위에 선다. 열이 많으면 아래는 안 읽힌다. -->
    <p v-if="props.asking === 'target' && props.targetRule" class="text-ink-soft">
      {{ t(`preprocess.tabular.targetRule.${props.targetRule}`) }}
    </p>

    <p v-if="props.asking === 'target' && isLocked(props.targetLock)" class="text-caution">
      {{ t('tasks.lockedBy', { task: t('tasks.taskTypeChosen') }) }}
    </p>

    <label v-if="searchable" class="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span class="font-bold text-ink-soft">{{ t('wizard.columnSearch') }}</span>
      <input
        v-model="search"
        type="search"
        class="min-h-11 w-full max-w-md rounded-field border border-line-strong bg-surface px-3"
      />
    </label>
    <div v-if="props.asking === 'feature'" class="flex flex-wrap items-center gap-2">
      <AppButton variant="secondary" @click="emit('setAllFeatures', true)">
        {{ t('preprocess.tabular.selectAll') }}
      </AppButton>
      <AppButton variant="secondary" @click="emit('setAllFeatures', false)">
        {{ t('preprocess.tabular.clearAll') }}
      </AppButton>
    </div>

    <p v-if="columns.length === 0" role="status" class="text-ink-soft">
      {{ t('wizard.columnSearchEmpty') }}
    </p>
    <div
      data-kind="column-cards"
      class="pick-columns"
      :role="props.asking === 'target' ? 'radiogroup' : 'group'"
      :aria-label="t(props.asking === 'target' ? 'tasks.targetChosen' : 'tasks.featuresChosen')"
    >
      <label
        v-for="(column, index) in columns"
        :key="column.summary.name"
        :data-pick="pickOf(column)"
        class="flex min-w-0 cursor-pointer flex-col gap-1"
      >
        <span class="flex items-start gap-3">
          <AppInput
            v-if="props.asking === 'target'"
            type="radio"
            :lock="props.targetLock"
            :name="`${id}-target`"
            class="mt-0.5 size-5 shrink-0 accent-brand"
            :checked="column.role === 'target'"
            :aria-label="column.summary.name"
            :aria-describedby="noteOf(column) ? `${id}-${index}` : undefined"
            @change="emit('pickTarget', column.summary.name)"
          />
          <AppInput
            v-else
            type="checkbox"
            class="mt-0.5 size-5 shrink-0 accent-brand"
            :checked="column.featureChosen && column.role !== 'target'"
            :lock="lockFor('featureRole', { column })"
            :aria-label="column.summary.name"
            :aria-describedby="noteOf(column) ? `${id}-${index}` : undefined"
            @change="onFeature(column.summary.name, $event)"
          />
          <span class="min-w-0 text-lg leading-tight font-bold wrap-anywhere text-ink">
            {{ column.summary.name }}
          </span>
        </span>
        <span class="text-ink-soft">{{ t(`columnKind.${column.summary.kind}`) }}</span>
        <span class="flex justify-between gap-3 text-ink-soft">
          <span>{{ t('data.tabular.unique') }}</span>
          <span class="tabular-nums">{{ format.count(column.summary.unique) }}</span>
        </span>
        <span class="flex justify-between gap-3 text-ink-soft">
          <span>{{ t('data.tabular.missing') }}</span>
          <span class="tabular-nums">{{ format.count(column.summary.missing) }}</span>
        </span>
        <span v-if="noteOf(column)" :id="`${id}-${index}`" :class="toneOf(column)">
          {{ noteOf(column) }}
        </span>
      </label>
    </div>
  </div>
</template>
