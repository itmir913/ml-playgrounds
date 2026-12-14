<script setup lang="ts">
/**
 * 목업 모음 (#52). 앱 코드가 아니다 — 개발 서버에서만 라우트가 선다.
 * 화면마다 목업 파일이 따로 있고, 여기는 고르기만 한다. 고른 화면은 주소의 ?screen= 에 남는다.
 */
import { computed, defineAsyncComponent, onBeforeUnmount, type Component } from 'vue'

import './glass.css'
import './layout-probe'

/** 유리 질감은 목업의 기본이자 유일한 모양이다(소유자 결정) — 끄는 단추는 없다. 목업을 떠날 때만 뗀다. */
document.documentElement.dataset.glass = ''
onBeforeUnmount(() => document.documentElement.removeAttribute('data-glass'))
import { useRoute, useRouter } from 'vue-router'

const SCREENS: { id: string; label: string; load: () => Promise<Component> }[] = [
  { id: 'welcome', label: '첫 화면', load: () => import('./WelcomeMockup.vue') },
  { id: 'dashboard', label: '대시보드', load: () => import('./DashboardMockup.vue') },
  { id: 'steps', label: '데이터, 전처리, 학습 (표)', load: () => import('./StepsMockup.vue') },
  { id: 'data-image', label: '데이터 (사진)', load: () => import('./DataImageMockup.vue') },
  {
    id: 'preprocess-image',
    label: '전처리 (사진)',
    load: () => import('./PreprocessImageMockup.vue'),
  },
  { id: 'train-image', label: '학습 (사진)', load: () => import('./TrainImageMockup.vue') },
  { id: 'results', label: '결과', load: () => import('./ResultsMockup.vue') },
  { id: 'predict', label: '예측', load: () => import('./PredictMockup.vue') },
  { id: 'portfolio', label: '포트폴리오', load: () => import('./PortfolioMockup.vue') },
  { id: 'inspect', label: '점검', load: () => import('./InspectMockup.vue') },
]
const views = Object.fromEntries(SCREENS.map((s) => [s.id, defineAsyncComponent(s.load)]))

const route = useRoute()
const router = useRouter()
const current = computed(() => {
  const q = route.query.screen
  return typeof q === 'string' && q in views ? q : 'steps'
})
function pick(id: string): void {
  void router.replace({ query: { ...route.query, screen: id } })
}
</script>

<template>
  <div class="flex min-h-full flex-col">
    <nav
      class="mx-4 mt-4 flex flex-wrap gap-1 rounded-field border border-dashed border-line-strong p-1 sm:mx-5"
      aria-label="목업 화면"
    >
      <button
        v-for="s in SCREENS"
        :key="s.id"
        type="button"
        class="rounded-field px-3 py-1 font-bold"
        :class="
          current === s.id ? 'bg-brand text-ink-invert' : 'text-ink-soft hover:bg-surface-sunken'
        "
        @click="pick(s.id)"
      >
        {{ s.label }}
      </button>
    </nav>
    <component :is="views[current]" :key="current" />
  </div>
</template>
