<script setup lang="ts">
/**
 * 목업 — 바뀐 설정 목록(#52). 앱 코드가 아니다. 실제 views/results/ChangeList.vue의 모양(list-outside 글머리표,
 * 항목 안 배지 줄, [변경된 설정] 팝오버). 결과와 점검 두 목업이 **이 한 부품**을 쓴다 — 두 화면이 갈리지 않게.
 * 값은 지어낸 것이다.
 */
import { useI18n } from 'vue-i18n'

import AppBadge from '@/components/AppBadge.vue'
import AppPopover from '@/components/AppPopover.vue'
import { ACTION_ICONS } from '@/icons'

const { t } = useI18n()
const linkBtn =
  'flex items-center gap-1 rounded-control py-2.5 text-brand underline decoration-dotted underline-offset-4 hover:text-brand-strong'
</script>

<template>
  <ul class="flex list-outside list-disc flex-col gap-3 pl-5 marker:text-ink-faint">
    <li>
      <div class="flex flex-wrap items-baseline gap-x-2 gap-y-1.5">
        <AppBadge>{{ t(`algorithms.${'decision_tree'}`) }}</AppBadge>
        <AppBadge>{{ t(`runtimes.${'mljs'}`) }}</AppBadge>
        <!-- 줄이 감겨도 글만 따로 마지막 줄에 서지 않게 마지막 배지와 한 덩어리로 묶는다 — 줄 끝이 늘 배지(면)라 항목 사이 보이는 간격이 같다 -->
        <span class="flex items-baseline gap-x-2">
          <AppBadge>{{ t('hyperparams.maxDepth') }}</AppBadge>
          <span class="font-bold tabular-nums">{{
            t('results.change', { from: '5', to: '10' })
          }}</span>
        </span>
      </div>
    </li>
    <li>
      <div class="flex flex-wrap items-baseline gap-x-2 gap-y-1.5">
        <AppBadge>{{ t('preprocess.tabular.scaling') }}</AppBadge>
        <span>{{
          t('results.change', { from: t('meta.none'), to: t('meta.countUnit', { count: 2 }) })
        }}</span>
      </div>
    </li>
    <li>
      <div class="flex flex-wrap items-baseline gap-x-2 gap-y-1.5">
        <AppBadge>{{ t('preprocess.tabular.columnOverrides') }}</AppBadge>
        <span>{{
          t('results.changedColumnsNamed', 1, { named: { count: 1, names: 'species' } })
        }}</span>
      </div>
    </li>
    <li>
      <div class="flex flex-wrap items-baseline gap-x-2 gap-y-1.5">
        <AppBadge>{{ t('preprocess.tabular.missing') }}</AppBadge>
        <span>{{ t('results.changedColumns', 3, { named: { count: 3 } }) }}</span>
        <AppPopover size="wide" side="top">
          <template #trigger="{ open }">
            <button type="button" :class="linkBtn" :aria-expanded="open">
              {{ t('results.whatChanged')
              }}<component :is="ACTION_ICONS.explainTerm" :size="16" aria-hidden="true" />
            </button>
          </template>
          <h4 class="font-bold">{{ t('preprocess.tabular.missing') }}</h4>
          <ul class="mt-2 flex flex-wrap gap-1.5">
            <li v-for="n in ['age', 'fare', 'deck']" :key="n">
              <AppBadge>{{ n }}</AppBadge>
            </li>
          </ul>
        </AppPopover>
      </div>
    </li>
    <li>
      <div class="flex flex-wrap items-baseline gap-x-2 gap-y-1.5">
        <AppBadge>{{ t('preprocess.tabular.roleFeature') }}</AppBadge>
        <span>{{
          t('results.change', {
            from: t('meta.countUnit', { count: 2 }),
            to: t('meta.countUnit', { count: 4 }),
          })
        }}</span>
        <AppPopover size="wide" side="top">
          <template #trigger="{ open }">
            <button type="button" :class="linkBtn" :aria-expanded="open">
              {{ t('results.whatChanged')
              }}<component :is="ACTION_ICONS.explainTerm" :size="16" aria-hidden="true" />
            </button>
          </template>
          <h4 class="font-bold text-ink">{{ t('preprocess.tabular.roleFeature') }}</h4>
          <p class="mt-2">
            <span class="font-bold text-ink">{{ t('results.membersAdded') }}</span>
          </p>
          <ul class="mt-1 flex flex-wrap gap-1.5">
            <li v-for="n in ['petal_length', 'petal_width']" :key="n">
              <AppBadge>{{ n }}</AppBadge>
            </li>
          </ul>
          <p class="mt-2">
            <span class="font-bold text-ink">{{ t('results.membersRemoved') }}</span>
          </p>
          <ul class="mt-1 flex flex-wrap gap-1.5">
            <li>
              <AppBadge>{{
                t('predict.modelName', {
                  algorithm: t('algorithms.knn'),
                  runtime: t('runtimes.mljs'),
                })
              }}</AppBadge>
            </li>
          </ul>
        </AppPopover>
      </div>
    </li>
    <li>
      <div class="flex flex-wrap items-baseline gap-x-2 gap-y-1.5">
        <AppBadge>{{ t('results.unknownChange', { path: 'settings.future.option' }) }}</AppBadge>
      </div>
    </li>
  </ul>
</template>
