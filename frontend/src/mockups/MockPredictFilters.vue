<script setup lang="ts">
/**
 * 목업 — 예측 필터 (#52). 앱 코드가 아니다. 규칙은 main views/predict/PredictFilters.vue 그대로:
 * 축은 배열이고, **선택지가 하나뿐인 축은 안 그린다**, 그릴 축이 없으면 통째로 안 그린다,
 * 셈은 그려진 첫 축 옆. 바뀐 것은 배치뿐(APPROVED.md "예측 필터": md 이상 제목과 칩 한 줄).
 * 표·이미지 두 경로(PredictMockup)가 이 한 부품을 쓴다.
 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import AppButton from '@/components/AppButton.vue'
import { cardTitle, panel } from './looks'

const props = defineProps<{
  experiments: readonly number[]
  algorithms: readonly string[]
  /** 보이는 모델 수 문장(실제 `predict.filterCount`). */
  count: string
}>()
const onExp = defineModel<Set<number>>('onExp', { required: true })
const onAlg = defineModel<Set<string>>('onAlg', { required: true })

const { t } = useI18n()

interface Axis {
  id: 'experiment' | 'algorithm'
  label: string
  options: { id: string; label: string; on: boolean }[]
  allOn: boolean
}
const axes = computed<Axis[]>(() => [
  {
    id: 'experiment',
    label: t('predict.filterExperiments'),
    options: props.experiments.map((e) => ({
      id: String(e),
      label: t('results.experimentName', { index: e }),
      on: onExp.value.has(e),
    })),
    allOn: onExp.value.size === props.experiments.length,
  },
  {
    id: 'algorithm',
    label: t('predict.filterAlgorithms'),
    options: props.algorithms.map((a) => ({
      id: a,
      label: t(`algorithms.${a}`),
      on: onAlg.value.has(a),
    })),
    allOn: onAlg.value.size === props.algorithms.length,
  },
])
/** 하나뿐이면 안 그린다 — 끌 수 있는 것이 하나뿐인 필터는 누르면 화면이 비는 버튼이다(main). */
const shown = computed(() => axes.value.filter((axis) => axis.options.length > 1))

function flip<T>(s: Set<T>, v: T): Set<T> {
  const n = new Set(s)
  if (n.has(v)) n.delete(v)
  else n.add(v)
  return n
}
function toggle(axis: Axis, id: string): void {
  if (axis.id === 'experiment') onExp.value = flip(onExp.value, Number(id))
  else onAlg.value = flip(onAlg.value, id)
}
function toggleAll(axis: Axis): void {
  if (axis.id === 'experiment') onExp.value = axis.allOn ? new Set() : new Set(props.experiments)
  else onAlg.value = axis.allOn ? new Set() : new Set(props.algorithms)
}
// 칩·[전체 해제]·제목이 한 줄에서 같은 높이(AppButton)로 서고 줄마다 세로 가운데
const chip = 'min-h-11.5 rounded-field border px-3 font-medium'
</script>

<template>
  <section v-if="shown.length > 0" data-kind="panel" :class="panel">
    <div
      v-for="(axis, index) in shown"
      :key="axis.id"
      class="flex flex-wrap items-center gap-x-3 gap-y-2"
      :class="index > 0 ? 'border-t border-dashed border-line-strong pt-4' : ''"
    >
      <h3 :class="[cardTitle, 'text-ink-soft', index === 0 ? '-mt-px' : '']">{{ axis.label }}</h3>
      <p v-if="index === 0" class="tabular-nums text-ink-soft">{{ count }}</p>
      <AppButton variant="ghost" class="-my-2" @click="toggleAll(axis)">{{
        axis.allOn ? t('common.clearAll') : t('common.selectAll')
      }}</AppButton>
      <!-- 좁은 화면은 칩을 제목 아래 줄로, md~ 는 제목과 한 줄(APPROVED.md 예측 필터) -->
      <div class="flex basis-full flex-wrap items-center gap-x-3 gap-y-2 md:contents">
        <button
          v-for="o in axis.options"
          :key="o.id"
          type="button"
          :aria-pressed="o.on"
          :class="[
            chip,
            o.on ? 'border-brand bg-brand-soft text-brand' : 'border-line text-ink-soft',
          ]"
          @click="toggle(axis, o.id)"
        >
          {{ o.label }}
        </button>
      </div>
    </div>
  </section>
</template>
