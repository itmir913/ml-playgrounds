<script setup lang="ts">
/**
 * 목업 — 포트폴리오 화면의 새 디자인 (#52). 앱 코드가 아니다. 개발 서버에서만 라우트가 선다.
 *
 * **기존 화면의 항목을 하나도 빼지 않는다.** 원본: views/PortfolioView.vue + views/portfolio/**.
 *   동작 바(양식 가져오기 · 문항 추가 · 담긴 양 · 완성본 보기/이어서 작성) → 할 일 카드의 결론 단추와 작업판 머리
 *   목차(진행 막대 · 문항 줄 · 작성 표시) → 왼쪽 작업판
 *   문항 카드(위로/아래로 · 편집/수정 완료 · 삭제 · 제목/안내문 입력 · 답 칸 · 사진 카드 · 사진 첨부) → 오른쪽 작업판
 *   완성본(번호 · 미작성 표시 · 답 · 사진) · 이전 문항의 답 · 빈 상태 · 대화상자 둘 · 알림(가져옴/사진 건너뜀)
 * 값은 지어낸 것이다.
 */
import { fact, panel, empty, dashedIdle, cardTitle, cardHead, thumb, dialogBox, inner } from './looks'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import './glass.css'

import AppBadge from '@/components/AppBadge.vue'
import AppButton from '@/components/AppButton.vue'
import AppPopover from '@/components/AppPopover.vue'
import { ACTION_ICONS } from '@/icons'
import { NO_FACTS, stepTasks } from '@/router/steps'
import MockStepFrame from './MockStepFrame.vue'

const { t } = useI18n()


type State = 'empty' | 'writing' | 'preview' | 'orphans' | 'over'
const state = ref<State>('writing')
const states: { id: State; label: string }[] = [
  { id: 'empty', label: '① 양식 없음' },
  { id: 'writing', label: '② 작성 중' },
  { id: 'preview', label: '③ 완성본' },
  { id: 'orphans', label: '④ 이전 문항의 답' },
  { id: 'over', label: '⑤ 상한 넘음·해제' },
]
const preview = computed(() => state.value === 'preview')

const sections = ref([
  { id: 's1', title: t('portfolio.firstSection'), description: '- 어떤 **문제**를 풀었나요?\n- 어떤 데이터를 사용했나요?', answer: '붓꽃 데이터로 품종을 분류했습니다.\n  꽃잎 길이가 가장 중요했습니다.', photos: 2 },
  { id: 's2', title: '데이터를 어떻게 준비했나요', description: '결측값과 범주형 열을 어떻게 처리했는지 적으세요.', answer: '', photos: 0 },
  { id: 's3', title: '모델을 비교해 보니', description: undefined as string | undefined, answer: '의사결정트리가 정확도 0.93으로 가장 높았습니다.', photos: 1 },
  { id: 's4', title: t('portfolio.newSection'), description: undefined as string | undefined, answer: '', photos: 0 },
])
const done = computed(() => sections.value.filter((s) => s.answer.trim() !== '').length)
const total = computed(() => sections.value.length)
/** 포트폴리오 단계의 할 일 — 등록부(stepTasks)에서 온다. */
const portfolioTasks = computed(() => stepTasks('portfolio', { ...NO_FACTS, portfolioAnswered: state.value !== 'empty' && done.value === total.value }))
const active = ref('s2')
const editing = ref('s1')
const removing = ref(false)
const detaching = ref(false)
const toast = ref<'imported' | 'importedNone' | 'photoSkipped' | null>(null)

const sizeUsed = computed(() => (state.value === 'over' ? 21.4 : 6.2))
const sizeLimit = 20
const sizeOpen = ref(false)
const sizeOver = computed(() => !sizeOpen.value && sizeUsed.value > sizeLimit)
const sizeLabel = computed(() =>
  sizeOpen.value
    ? t('portfolio.sizeOpen', { used: sizeUsed.value })
    : t('portfolio.size', { used: sizeUsed.value, limit: sizeLimit }),
)
const templates = [
  { key: 'preset-ko', label: '기본 양식 (한국어)', lead: true },
  { key: 'preset-lab', label: '실험 보고서 양식', lead: false },
  { key: 'file', label: t('portfolio.source.file'), lead: false },
]
const orphans = ['예전 양식의 "느낀 점"에 적었던 글입니다.\n다음에는 신경망도 사용해 보고 싶습니다.']

const input = 'w-full rounded-field border border-line-strong bg-surface px-3 py-2'
const seg = 'rounded-field px-3 py-1 font-bold'
const dialog = `fixed inset-0 z-50 m-auto w-[min(32rem,90vw)] ${dialogBox}`
</script>

<template>
  <div class="flex min-h-full flex-col">
    <!-- 목업 전용 -->
    <div data-mock-strip class="mx-4 mt-4 flex flex-wrap items-center gap-2 rounded-field border border-dashed border-line-strong px-3 py-2 sm:mx-5">
      <span class="font-bold text-ink-soft">목업 상태</span>
      <button v-for="s in states" :key="s.id" type="button" :class="[seg, state === s.id ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="state = s.id">{{ s.label }}</button>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <button type="button" :class="[seg, 'text-ink-soft']" @click="removing = true">문항 삭제 창</button>
      <button type="button" :class="[seg, 'text-ink-soft']" @click="detaching = true">사진 삭제 창</button>
      <button type="button" :class="[seg, 'text-ink-soft']" @click="toast = toast ? null : 'imported'">알림</button>
      <button v-if="state === 'over'" type="button" :class="[seg, 'text-ink-soft']" @click="sizeOpen = !sizeOpen">상한 해제 {{ sizeOpen ? '켬' : '끔' }}</button>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <!-- 전부 켬: 이 화면에서 동시에 켤 수 있는 조건부(문구·경고·잠김 이유·배지·진행 막대 등)를 다 켠다. 배타적인 분기는 가장 긴 쪽 -->
      <button type="button" :class="[seg, 'text-ink-soft']" @click="toast = 'imported'">전부 켬</button>
    </div>

    <MockStepFrame
      :title="t('steps.portfolio.label')"
      :purpose="t('steps.portfolio.purpose')"
      :tasks="portfolioTasks"
      :task="state === 'empty' ? t('portfolio.startReason') : t('portfolio.progress', { done, total })"
    >
      <template #actions>
        <template v-if="state === 'empty'">
          <AppPopover>
              <template #trigger>
                <AppButton variant="secondary" :label="t('portfolio.import')">
                  <component :is="ACTION_ICONS.importForm" :size="18" aria-hidden="true" />{{ t('portfolio.import') }}
                </AppButton>
              </template>
              <template #default="{ close }">
                <p class="mb-3 font-bold">{{ t('portfolio.import') }}</p>
                <div class="flex flex-col gap-2">
                  <AppButton v-for="row in templates" :key="row.key" :variant="row.lead ? 'primary' : 'secondary'" @click="close(); toast = 'imported'">{{ row.label }}</AppButton>
                </div>
              </template>
            </AppPopover>
          <AppButton @click="state = 'writing'">{{ t('portfolio.startEmpty') }}</AppButton>
        </template>
        <!-- 결론은 primary — 완성본 보기 ↔ 이어서 작성 -->
        <AppButton v-else @click="state = preview ? 'writing' : 'preview'">
          {{ preview ? t('portfolio.write') : t('portfolio.preview') }}
        </AppButton>
      </template>

      <!-- ② 한눈 요약: 진행 · 사진 · 담긴 양 -->
      <template v-if="state !== 'empty'" #facts>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('portfolio.contents') }}</dt>
          <dd class="text-2xl font-bold tabular-nums">{{ t('portfolio.progressCount', { done, total }) }}</dd>
        </div>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('portfolio.unanswered') }}</dt>
          <dd class="text-2xl font-bold tabular-nums" :class="total - done > 0 ? 'text-caution' : 'text-positive'">{{ total - done }}</dd>
        </div>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('portfolio.addPhoto') }}</dt>
          <dd class="text-2xl font-bold tabular-nums">{{ sections.reduce((n, s) => n + s.photos, 0) }}</dd>
        </div>
        <!-- 담긴 양(SizeMeter) — 막대가 먼저, 글은 뒤 -->
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft break-keep">{{ sizeLabel }}</dt>
          <dd class="mt-2">
            <div class="h-2 w-full overflow-hidden rounded-pill bg-surface" role="progressbar" :aria-label="sizeLabel">
              <div class="h-full rounded-pill" :class="sizeOver ? 'bg-danger' : 'bg-brand'" :style="{ width: sizeOpen ? '30%' : `${Math.min(100, (sizeUsed / sizeLimit) * 100)}%` }" />
            </div>
          </dd>
        </div>
      </template>

      <!-- ① 양식 없음 -->
      <div v-if="state === 'empty'" data-kind="empty" :class="[empty, dashedIdle]">
        <component :is="ACTION_ICONS.importForm" :size="40" class="text-ink-faint" aria-hidden="true" />
        <p class="font-bold">{{ t('portfolio.startReason') }}</p>
        <p class="text-ink-soft">{{ t('portfolio.startNext') }}</p>
      </div>

      <!-- ③ 작업판: 목차(3) + 본체(7) -->
      <div v-else class="grid grid-cols-1 gap-5 lg:grid-cols-10">
        <!--
          목차 — 진행 막대 + 줄마다 작성 표시. 실제 SectionIndex처럼 판의 높이를 화면 안으로 묶고
          (`lg:fit-under-step-bar`, 좁은 화면은 `max-lg:max-h-48`) 목록만 안에서 스크롤한다 — 절이
          많아도 아래의 [문항 추가]·[양식 가져오기]가 화면 밖으로 밀리지 않는다.
        -->
        <nav class="self-start lg:sticky lg:top-4 lg:col-span-3 lg:fit-under-step-bar" data-kind="panel" :class="panel" data-solid>
          <div :class="cardHead">
            <h3 :class="cardTitle">{{ t('portfolio.contents') }}</h3>
            <span class="tabular-nums text-ink-soft">{{ t('portfolio.progressCount', { done, total }) }}</span>
          </div>
          <div class="h-2 w-full overflow-hidden rounded-pill bg-surface-sunken" role="progressbar" :aria-label="t('portfolio.progress', { done, total })">
            <div class="h-full rounded-pill bg-brand" :style="{ width: `${(done / total) * 100}%` }" />
          </div>
          <ol class="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto lg:scrollbar-none max-lg:max-h-48">
            <li v-for="(s, i) in sections" :key="s.id">
              <button
                type="button"
                class="flex w-full items-baseline gap-2 rounded-control border-l-2 px-2 py-1.5 text-left hover:bg-surface-sunken"
                :class="active === s.id ? 'border-brand bg-surface-sunken font-bold' : 'border-transparent'"
                @click="active = s.id"
              >
                <span class="text-ink-faint tabular-nums">{{ i + 1 }}</span>
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="truncate" :class="s.answer.trim() === '' ? 'text-ink-faint' : ''">{{ s.title }}</span>
                  <span v-if="preview && s.answer.trim() !== ''" class="truncate font-normal text-ink-faint">{{ s.answer.trim() }}</span>
                </span>
                <component :is="s.answer.trim() === '' ? ACTION_ICONS.unwritten : ACTION_ICONS.written" :size="16" class="shrink-0 self-center" :class="s.answer.trim() === '' ? 'text-ink-faint' : 'text-positive'" aria-hidden="true" />
                <span v-if="s.answer.trim() === ''" class="sr-only">{{ t('portfolio.unanswered') }}</span>
              </button>
            </li>
          </ol>
          <!-- 바에 있던 거드는 단추 둘 — 목차 아래 -->
          <div class="flex shrink-0 flex-wrap gap-2 border-t border-line pt-3">
            <AppButton variant="secondary" :label="t('portfolio.addSection')">
              <component :is="ACTION_ICONS.addSection" :size="18" aria-hidden="true" />{{ t('portfolio.addSection') }}
            </AppButton>
            <AppPopover>
              <template #trigger>
                <AppButton variant="secondary" :label="t('portfolio.import')">
                  <component :is="ACTION_ICONS.importForm" :size="18" aria-hidden="true" />{{ t('portfolio.import') }}
                </AppButton>
              </template>
              <template #default="{ close }">
                <p class="mb-3 font-bold">{{ t('portfolio.import') }}</p>
                <div class="flex flex-col gap-2">
                  <AppButton v-for="row in templates" :key="row.key" :variant="row.lead ? 'primary' : 'secondary'" @click="close(); toast = 'imported'">{{ row.label }}</AppButton>
                </div>
              </template>
            </AppPopover>
          </div>
        </nav>

        <div class="flex min-w-0 flex-col gap-5 lg:col-span-7">
          <!-- 완성본 -->
          <section v-if="preview" data-kind="panel" :class="panel">
            <article v-for="(s, i) in sections" :key="s.id" class="grid grid-cols-[3rem_1fr] gap-x-4 border-line py-5 first:pt-0 [&+&]:border-t">
              <span class="text-2xl font-extrabold text-ink-faint tabular-nums">{{ String(i + 1).padStart(2, '0') }}</span>
              <div class="min-w-0">
                <h3 :class="[cardTitle, 'break-keep']">{{ s.title }}</h3>
                <p v-if="s.answer.trim() === ''" class="mt-2 border-l-2 border-line pl-4 text-ink-faint">{{ t('portfolio.unanswered') }}</p>
                <p v-else class="mt-2 max-w-prose border-l-2 border-brand-line pl-4 leading-relaxed whitespace-pre-wrap">{{ s.answer.trim() }}</p>
                <ul v-if="s.photos" class="mt-3 flex flex-wrap gap-3">
                  <li v-for="p in s.photos" :key="p" data-kind="thumb" :class="thumb" class="h-32 w-44 bg-chart-2/20" role="img" :aria-label="t('portfolio.photoAlt')" />
                </ul>
              </div>
            </article>
          </section>

          <!-- 문항 카드(작성) -->
          <template v-else>
            <article
              v-for="(s, i) in sections"
              :key="s.id"
              class="group flex flex-col gap-4 rounded-card border bg-surface p-4 shadow-card sm:p-5"
              :class="active === s.id ? 'border-brand ring-2 ring-brand-line' : 'border-line'"
              @focusin="active = s.id"
            >
              <header class="flex flex-wrap items-center gap-3">
                <span class="inline-flex size-6 shrink-0 items-center justify-center rounded-control font-bold tabular-nums" :class="active === s.id ? 'bg-brand-soft text-brand' : 'bg-surface-sunken text-ink-soft'">{{ i + 1 }}</span>
                <h3 :class="[cardTitle, 'min-w-0 flex-1 basis-40 break-keep']">{{ s.title }}</h3>
                <AppBadge v-if="s.answer.trim() !== ''"><span class="text-positive">✓</span></AppBadge>
                <div class="ml-auto flex shrink-0 items-center gap-1">
                  <AppButton variant="ghost" :label="t('common.moveUp')"><component :is="ACTION_ICONS.moveUp" :size="18" aria-hidden="true" /></AppButton>
                  <AppButton variant="ghost" :label="t('common.moveDown')"><component :is="ACTION_ICONS.moveDown" :size="18" aria-hidden="true" /></AppButton>
                  <AppButton variant="ghost" :label="editing === s.id ? t('portfolio.editDone') : t('portfolio.editSection')" @click="editing = editing === s.id ? '' : s.id">
                    <component :is="editing === s.id ? ACTION_ICONS.editDone : ACTION_ICONS.editSection" :size="18" aria-hidden="true" />
                  </AppButton>
                  <AppButton variant="ghost" :label="t('portfolio.remove')" @click="removing = true"><component :is="ACTION_ICONS.remove" :size="18" aria-hidden="true" /></AppButton>
                </div>
              </header>
              <div v-if="editing === s.id" data-kind="inner" :class="inner" class="bg-surface-sunken">
                <label class="flex flex-col gap-1"><span class="font-bold">{{ t('portfolio.sectionTitle') }}</span><input type="text" :class="input" :value="s.title" /></label>
                <label class="flex flex-col gap-1"><span class="font-bold">{{ t('portfolio.sectionDescription') }}</span><textarea rows="3" :class="input" :value="s.description ?? ''" /></label>
              </div>
              <p v-else-if="s.description !== undefined" class="leading-relaxed whitespace-pre-line text-ink-soft">{{ s.description }}</p>
              <textarea v-model="s.answer" :placeholder="t('portfolio.answerHint')" class="min-h-16 w-full resize-none border-l-2 border-line bg-transparent py-1 pl-4 leading-relaxed focus:border-brand focus:outline-none" />
              <ul v-if="s.photos" class="flex flex-wrap gap-3">
                <li v-for="p in s.photos" :key="p" data-kind="thumb" :class="thumb" class="relative h-32 w-44 bg-chart-2/20" role="img" :aria-label="t('portfolio.photoAlt')">
                  <div class="absolute top-1 right-1">
                    <AppButton variant="secondary" :label="t('portfolio.removePhoto')" @click="detaching = true"><component :is="ACTION_ICONS.remove" :size="18" aria-hidden="true" /></AppButton>
                  </div>
                </li>
              </ul>
              <div>
                <AppButton variant="secondary"><component :is="ACTION_ICONS.addPhoto" :size="18" aria-hidden="true" />{{ t('portfolio.addPhoto') }}</AppButton>
              </div>
            </article>
          </template>

          <!-- 이전 문항의 답(OrphanAnswers) -->
          <section v-if="state === 'orphans'" data-kind="panel" :class="panel" class="border-caution/40">
            <h3 :class="cardTitle">{{ t('portfolio.orphanTitle') }}</h3>
            <p class="text-ink-soft">{{ t('portfolio.orphanLead') }}</p>
            <p v-for="(o, i) in orphans" :key="i" class="max-w-prose leading-relaxed whitespace-pre-wrap">{{ o }}</p>
          </section>
        </div>
      </div>
    </MockStepFrame>

    <!-- 알림(토스트) -->
    <div v-if="toast" data-kind="dialog" :class="dialogBox" class="fixed right-4 bottom-24 z-40 md:bottom-4" data-solid>
      <p>{{ t('portfolio.imported', { count: 3 }) }}</p>
      <p class="text-ink-soft">{{ t('portfolio.importedNone') }}</p>
      <p class="text-caution">{{ t('portfolio.photoSkipped', { count: 1 }) }}</p>
    </div>

    <dialog v-if="detaching" open :class="dialog" data-solid>
      <h3 :class="cardTitle">{{ t('portfolio.photoRemoveTitle') }}</h3>
      <p class="text-ink-soft">{{ t('portfolio.photoRemoveLead') }}</p>
      <div class="flex justify-end gap-3">
        <AppButton variant="secondary" @click="detaching = false">{{ t('common.cancel') }}</AppButton>
        <AppButton variant="danger" @click="detaching = false">{{ t('portfolio.removeConfirm') }}</AppButton>
      </div>
    </dialog>
    <dialog v-if="removing" open :class="dialog" data-solid>
      <h3 :class="cardTitle">{{ t('portfolio.removeTitle') }}</h3>
      <p class="text-ink-soft">{{ t('portfolio.removeLead') }}</p>
      <div class="flex justify-end gap-3">
        <AppButton variant="secondary" @click="removing = false">{{ t('common.cancel') }}</AppButton>
        <AppButton variant="danger" @click="removing = false">{{ t('portfolio.removeConfirm') }}</AppButton>
      </div>
    </dialog>
  </div>
</template>
