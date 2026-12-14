<script setup lang="ts">
/**
 * 지금 양식에 없는 id에 붙어 있는 답 (mlpx-spec.md §8.4).
 *
 * **정상 경로로는 안 생긴다** - 문항을 지우면 답도 함께 지우고, 가져오기는 대체가
 * 아니다. 남이 손으로 고친 파일에서는 올 수 있고, 그때 조용히 감추면 그 파일을 준
 * 사람의 글이 없는 것이 된다.
 *
 * **완료 판정에는 안 센다** (§8.3). 여기 있는 것은 지금 양식의 문항이 아니다.
 */

import { useI18n } from 'vue-i18n'

import AppPanel from '@/components/AppPanel.vue'
import type { OrphanAnswer } from '@/project/portfolio'

defineProps<{ orphans: readonly OrphanAnswer[] }>()

const { t } = useI18n()
</script>

<template>
  <AppPanel :title="t('portfolio.orphanTitle')">
    <p class="text-ink-soft">{{ t('portfolio.orphanLead') }}</p>
    <p
      v-for="orphan in orphans"
      :key="orphan.id"
      class="max-w-prose leading-relaxed whitespace-pre-wrap"
    >
      {{ orphan.answer.trim() }}
    </p>
  </AppPanel>
</template>
