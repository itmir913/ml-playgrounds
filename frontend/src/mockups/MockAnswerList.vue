<script setup lang="ts">
/**
 * 목업 — 예측 답 목록 (#52). 앱 코드가 아니다. 실제 views/predict/AnswerList.vue의 마크업을 따르고,
 * 표·이미지 두 경로(PredictMockup)가 **이 한 부품**을 쓴다 — 갈림표(제목·안내·접는 단추·칩 한 줄),
 * 카드 격자(@container), 카드 색(`cardTone(rank)`), 범주별 확률 막대, 못 쓰는 모델(흐리게 + 사유), 실패, 기다림.
 */
import { useI18n } from 'vue-i18n'

import AppPopover from '@/components/AppPopover.vue'
import { ACTION_ICONS } from '@/icons'
import { cardTone, tallyTone } from '@/views/predict/answer-tones'
import { answerCard, answerGrid, thumb, factValue } from './looks'
import type { MockModel } from './predictModels'
import type { Prediction } from '@/ml/metrics'
import type { AnswerCount } from '@/ml/predict'

const props = defineProps<{
  models: MockModel[]
  /** 답 → 등수(같은 답 = 같은 색). null이면 갈리지 않았다(무채색). */
  ranks: ReadonlyMap<Prediction, number> | null
  /** 갈림표(많이 나온 답부터). 비면 갈림표 제목·칩이 서지 않고 접는 단추만 선다. */
  tally: readonly AnswerCount[]
  /** 아직 답이 없는 카드의 문장(표·이미지가 다르다). */
  waiting: string
  /** 답을 아직 안 낸 상태(카드마다 기다림 문장). */
  pending?: boolean
  cardsShown?: boolean
  /** 군집 답에 증거 팝오버가 붙는다(이미지). */
  evidence?: boolean
  /** 목업 전용: 못 쓰는 사유를 바꿔 보는 값(표). 없으면 모델의 사유. */
  omission?: string
}>()

const { t } = useI18n()

function rankOf(m: MockModel): number | null {
  return props.ranks?.get(m.answer) ?? null
}
</script>

<template>
  <section class="@container flex flex-col gap-5" :aria-label="t('predict.answerTitle')">
    <section v-if="tally.length > 0 || $slots.fold" class="flex flex-col gap-1.5 break-keep">
      <template v-if="tally.length > 0">
        <h4 class="font-bold">{{ t('predict.tallyTitle') }}</h4>
        <p class="text-ink-soft">{{ t('predict.tallyLead') }}</p>
      </template>
      <div class="flex flex-wrap items-start gap-2">
        <slot name="fold" />
        <ul v-if="tally.length > 0" class="flex flex-wrap gap-2">
          <li
            v-for="e in tally"
            :key="String(e.value)"
            class="flex items-baseline gap-2 rounded-field border px-3 py-1.5"
            :class="tallyTone(e.value, ranks)"
          >
            <span class="font-bold tabular-nums">{{ e.value }}</span>
            <span class="text-ink-soft">{{ t('meta.countUnit', { count: e.count }) }}</span>
          </li>
        </ul>
      </div>
    </section>

    <ul v-show="cardsShown !== false" :class="answerGrid">
      <li
        v-for="m in models"
        :key="m.id"
        data-kind="answer"
        :class="[
          answerCard,
          cardTone(m.omitted || m.failed ? null : rankOf(m)),
          m.omitted ? 'opacity-60' : '',
        ]"
      >
        <div class="flex flex-col gap-1">
          <p class="-mt-1 font-bold">{{ t(`algorithms.${m.algorithm}`) }}</p>
          <p class="text-ink-soft">{{ t(m.runtime) }}</p>
          <AppPopover side="top">
            <template #trigger="{ open }">
              <button
                type="button"
                :aria-expanded="open"
                class="flex items-center gap-1 rounded-control text-ink-soft transition-colors hover:text-ink"
              >
                {{ t('results.experimentName', { index: m.exp }) }}
                <component :is="ACTION_ICONS.explainTerm" :size="16" aria-hidden="true" />
              </button>
            </template>
            <h5 class="font-bold text-ink">{{ t('results.paramTitle') }}</h5>
            <p v-if="m.params.length === 0" class="mt-2 text-ink-soft">{{ t('train.noTuning') }}</p>
            <dl v-else class="mt-2 flex flex-col gap-1.5">
              <div
                v-for="p in m.params"
                :key="p.label"
                class="flex items-baseline justify-between gap-4"
              >
                <dt class="text-ink-soft">{{ p.label }}</dt>
                <dd class="font-bold tabular-nums">{{ p.value }}</dd>
              </div>
            </dl>
          </AppPopover>
          <div
            v-if="m.answer && !pending && !m.omitted && !m.failed"
            class="flex items-center gap-1.5"
          >
            <AppPopover v-if="evidence && m.clustering" side="top" size="photos">
              <template #trigger="{ open }">
                <button
                  type="button"
                  :aria-expanded="open"
                  :aria-label="t('predict.clusterEvidenceOpen', { answer: m.answer })"
                  :class="factValue"
                  class="rounded-control text-brand-strong underline decoration-dotted decoration-1 underline-offset-4 transition-colors hover:text-brand"
                >
                  {{ m.answer }}
                </button>
              </template>
              <div class="flex flex-col gap-2">
                <h5 class="font-bold">
                  {{ t('predict.clusterEvidenceTitle', { name: m.answer }) }}
                </h5>
                <p class="text-ink-soft break-keep">{{ t('predict.clusterEvidenceNote') }}</p>
                <p class="text-ink-soft">{{ t('predict.clusterEvidenceLoading') }}</p>
                <ul class="grid grid-cols-3 gap-1.5">
                  <li
                    v-for="i in 9"
                    :key="i"
                    data-kind="thumb"
                    :class="thumb"
                    class="aspect-square bg-surface-sunken"
                    role="img"
                    :aria-label="t('results.image.trainingPhoto')"
                  />
                </ul>
              </div>
            </AppPopover>
            <p v-else :class="factValue" class="text-brand-strong">{{ m.answer }}</p>
          </div>
        </div>
        <section
          v-if="m.probs.length > 0 && !pending && !m.omitted && !m.failed"
          class="mt-3 flex flex-col gap-2"
        >
          <h5 class="-mb-1 text-ink-soft">{{ t('predict.probability') }}</h5>
          <ul class="flex flex-col gap-2">
            <li v-for="b in m.probs" :key="b.name" class="flex flex-col gap-1">
              <div class="flex items-baseline justify-between gap-2">
                <span
                  class="truncate"
                  :class="b.name === m.answer ? 'font-bold' : 'text-ink-soft'"
                  >{{ b.name }}</span
                >
                <span
                  class="shrink-0 tabular-nums"
                  :class="b.name === m.answer ? 'font-bold' : 'text-ink-soft'"
                  >{{ Math.round(b.p * 100) }}%</span
                >
              </div>
              <div
                class="h-2 w-full overflow-hidden rounded-pill border border-line-strong bg-surface-sunken"
              >
                <div
                  class="h-full rounded-pill"
                  :class="b.name === m.answer ? 'bg-brand' : 'bg-brand-line'"
                  :style="{ width: `${b.p * 100}%` }"
                />
              </div>
            </li>
          </ul>
        </section>
        <p v-if="m.unseen && !pending" class="mt-1 -mb-1 font-medium text-caution break-keep">
          {{ t('predict.tabular.unseenNote', { columns: m.unseen.join(', ') }) }}
        </p>
        <p v-if="m.omitted" class="mt-1 -mb-1 text-ink-soft break-keep">
          {{ t(`modelOmission.${omission ?? m.omitted}`) }}
        </p>
        <p v-else-if="m.failed" class="mt-1 -mb-1 font-medium text-danger break-keep">
          {{ m.failed }}
        </p>
        <p v-else-if="pending || m.pending" class="mt-1 -mb-1 text-ink-faint break-keep">
          {{ waiting }}
        </p>
      </li>
    </ul>
    <slot name="detail" />
  </section>
</template>
