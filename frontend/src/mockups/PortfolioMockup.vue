<script setup lang="ts">
/**
 * 목업 — 포트폴리오 화면의 새 디자인 (#52). 앱 코드가 아니다. 개발 서버에서만 라우트가 선다.
 *
 * 할 일 카드와 숫자 칸이 없다 — 진행은 목차 한 곳에서만 말한다(APPROVED.md "2026-12-14 새벽",
 * main `SectionIndex`). 단추는 main 동작 바 그대로 틀의 `#actions`(좁은 폭은 엄지 바).
 * 목차·완성본·이전 문항의 답·양식 메뉴·안내문은 main 부품을 그대로 쓴다. 문항 카드만 유리 질감으로 다시 그렸다.
 * main에 없던 개선안은 `redesign-candidates/inspect-portfolio/`에 보관했다.
 *
 * 원본: views/PortfolioView.vue + views/portfolio/**. 값은 지어낸 것이다.
 */
import { cardTitle, thumb, dialogBox, inner } from './looks'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useFormat } from '@/composables/useFormat'

import './glass.css'

import AppButton from '@/components/AppButton.vue'
import AppEmpty from '@/components/AppEmpty.vue'
import { ACTION_ICONS } from '@/icons'
import { lockFor } from '@/locks'
import GuidanceText from '@/views/portfolio/GuidanceText.vue'
import OrphanAnswers from '@/views/portfolio/OrphanAnswers.vue'
import PortfolioPreview from '@/views/portfolio/PortfolioPreview.vue'
import SectionIndex from '@/views/portfolio/SectionIndex.vue'
import SizeMeter from '@/views/portfolio/SizeMeter.vue'
import TemplateSourceMenu from '@/views/portfolio/TemplateSourceMenu.vue'
import MockStepFrame from './MockStepFrame.vue'

const { t } = useI18n()
const format = useFormat()

type State = 'empty' | 'writing' | 'preview' | 'orphans' | 'over'
const state = ref<State>('writing')
const states: { id: State; label: string }[] = [
  { id: 'empty', label: '① 양식 없음' },
  { id: 'writing', label: '② 작성 중' },
  { id: 'preview', label: '③ 완성본' },
  { id: 'orphans', label: '④ 이전 문항의 답' },
  { id: 'over', label: '⑤ 상한 넘음' },
]
const preview = computed(() => state.value === 'preview')

const sections = ref([
  {
    id: 's1',
    title: t('portfolio.firstSection'),
    description: '- 어떤 **문제**를 풀었나요?\n- 어떤 데이터를 사용했나요?' as string | undefined,
    answer: '붓꽃 데이터로 품종을 분류했습니다.\n  꽃잎 길이가 가장 중요했습니다.',
    photos: 2,
  },
  {
    id: 's2',
    title: '데이터를 어떻게 준비했나요',
    description: '결측값과 범주형 열을 어떻게 처리했는지 적으세요.' as string | undefined,
    answer: '',
    photos: 0,
  },
  {
    id: 's3',
    title: '모델을 비교해 보니',
    description: undefined as string | undefined,
    answer: '의사결정트리가 정확도 0.93으로 가장 높았습니다.',
    photos: 1,
  },
  {
    id: 's4',
    title: t('portfolio.newSection'),
    description: undefined as string | undefined,
    answer: '',
    photos: 0,
  },
])
const active = ref('s2')
const editing = ref('s1')
const removing = ref(false)
const detaching = ref(false)
const toast = ref(false)

/** 담긴 양은 main SizeMeter가 그린다(바이트). 상한 넘음 상태는 상한보다 많이 담는다. */
const sizeLimit = 20 * 1024 * 1024
const sizeUsed = computed(() => (state.value === 'over' ? 21.4 : 6.2) * 1024 * 1024)

/** 사진 자리 — 형식만 맞춘 빈 그림. 실제는 첨부 바이트의 object URL이다. */
const PHOTO =
  'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="176" height="128"/%3E'
function photosFor(id: string): { path: string; url: string }[] {
  const n = sections.value.find((s) => s.id === id)?.photos ?? 0
  return Array.from({ length: n }, (_, i) => ({ path: `portfolio/${id}-${i}.webp`, url: PHOTO }))
}
function anchorId(id: string): string {
  return `mock-portfolio-${id}`
}
const orphans = computed(() =>
  state.value === 'orphans'
    ? [
        {
          id: 'feeling',
          answer:
            '예전 양식의 "느낀 점"에 적었던 글입니다.\n다음에는 신경망도 사용해 보고 싶습니다.',
        },
      ]
    : [],
)
/** 양식 메뉴는 main 부품이 등록부 순서대로 그린다. 목업에서는 파일 고르기를 하지 않는다. */
const pickFile = (): Promise<File | null> => Promise.resolve(null)

const input = 'w-full rounded-field border border-line-strong bg-surface px-3 py-2'
const seg = 'rounded-field px-3 py-1 font-bold'
const dialog = `fixed inset-0 z-50 m-auto w-11/12 max-w-lg ${dialogBox}`
</script>

<template>
  <div class="flex min-h-full flex-col">
    <!-- 목업 전용 -->
    <div
      data-mock-strip
      class="mx-4 mt-4 flex flex-wrap items-center gap-2 rounded-field border border-dashed border-line-strong px-3 py-2 sm:mx-5"
    >
      <span class="font-bold text-ink-soft">목업 상태</span>
      <button
        v-for="s in states"
        :key="s.id"
        type="button"
        :class="[seg, state === s.id ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
        @click="state = s.id"
      >
        {{ s.label }}
      </button>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <button type="button" :class="[seg, 'text-ink-soft']" @click="removing = true">
        문항 삭제 창
      </button>
      <button type="button" :class="[seg, 'text-ink-soft']" @click="detaching = true">
        사진 삭제 창
      </button>
      <button type="button" :class="[seg, 'text-ink-soft']" @click="toast = !toast">알림</button>
    </div>

    <MockStepFrame :title="t('steps.portfolio.label')" :purpose="t('steps.portfolio.purpose')">
      <!-- main 동작 바: 왼쪽은 누를 것(양식 가져오기·문항 추가), 끝은 담긴 양과 결론 -->
      <template v-if="state !== 'empty'" #actions>
        <TemplateSourceMenu compact :pick-file="pickFile" @pick="toast = true" />
        <AppButton variant="secondary" :label="t('portfolio.addSection')">
          <component :is="ACTION_ICONS.addSection" :size="18" aria-hidden="true" />
          <span class="max-md:hidden">{{ t('portfolio.addSection') }}</span>
        </AppButton>
        <SizeMeter class="max-md:hidden" :used="sizeUsed" :limit="sizeLimit" />
        <AppButton @click="state = preview ? 'writing' : 'preview'">
          {{ preview ? t('portfolio.write') : t('portfolio.preview') }}
        </AppButton>
      </template>

      <!-- ① 양식 없음 — main처럼 입구 둘이 빈 상태 안에 선다 -->
      <div v-if="state === 'empty'" data-kind="empty">
        <AppEmpty :reason="t('portfolio.startReason')" :next="t('portfolio.startNext')">
          <AppButton size="lg" @click="state = 'writing'">{{
            t('portfolio.startEmpty')
          }}</AppButton>
          <TemplateSourceMenu
            size="lg"
            :pick-file="pickFile"
            @pick="
              () => {
                state = 'writing'
                toast = true
              }
            "
          />
        </AppEmpty>
      </div>

      <!-- ③ 작업판: 목차(3) + 본체(7) -->
      <div v-else class="grid grid-cols-1 gap-5 lg:grid-cols-10">
        <!-- 목차 — main SectionIndex 그대로. 진행을 말하는 자리는 여기 하나다 -->
        <div class="self-start bg-surface lg:sticky lg:col-span-3 stick-under-task" data-solid>
          <SectionIndex
            :sections="sections"
            :active="active"
            :outline="preview"
            @pick="active = $event"
          />
        </div>

        <div class="flex min-w-0 flex-col gap-5 lg:col-span-7">
          <!-- 완성본 — main PortfolioPreview 그대로 -->
          <PortfolioPreview
            v-if="preview"
            :sections="sections"
            :orphans="orphans"
            :anchor-id="anchorId"
            :photos-of="photosFor"
          />

          <!-- 문항 카드(작성) -->
          <template v-else>
            <article
              v-for="(s, i) in sections"
              :id="anchorId(s.id)"
              :key="s.id"
              class="group flex flex-col gap-4 rounded-card border bg-surface p-4 shadow-card sm:p-5"
              :class="active === s.id ? 'border-brand ring-2 ring-brand-line' : 'border-line'"
              @focusin="active = s.id"
            >
              <header class="flex flex-wrap items-center gap-3 card-head">
                <span
                  class="inline-flex size-6 shrink-0 items-center justify-center rounded-control font-bold tabular-nums"
                  :class="
                    active === s.id ? 'bg-brand-soft text-brand' : 'bg-surface-sunken text-ink-soft'
                  "
                  >{{ format.count(i + 1) }}</span
                >
                <h3 :class="[cardTitle, 'min-w-0 flex-1 basis-40 break-keep']">{{ s.title }}</h3>
                <!-- main SectionCard: 도구는 손이 닿을 때만(tools-on-demand), 끝 줄에서는 위/아래가 잠긴다 -->
                <div
                  class="ml-auto flex shrink-0 items-center gap-1 tools-on-demand group-hover:opacity-100 group-focus-within:opacity-100"
                >
                  <AppButton
                    variant="ghost"
                    :label="t('common.moveUp')"
                    :lock="lockFor('listTop', { index: i })"
                    ><component :is="ACTION_ICONS.moveUp" :size="18" aria-hidden="true"
                  /></AppButton>
                  <AppButton
                    variant="ghost"
                    :label="t('common.moveDown')"
                    :lock="lockFor('listBottom', { index: i, count: sections.length })"
                    ><component :is="ACTION_ICONS.moveDown" :size="18" aria-hidden="true"
                  /></AppButton>
                  <AppButton
                    variant="ghost"
                    :label="editing === s.id ? t('portfolio.editDone') : t('portfolio.editSection')"
                    @click="editing = editing === s.id ? '' : s.id"
                  >
                    <component
                      :is="editing === s.id ? ACTION_ICONS.editDone : ACTION_ICONS.editSection"
                      :size="18"
                      aria-hidden="true"
                    />
                  </AppButton>
                  <AppButton variant="ghost" :label="t('portfolio.remove')" @click="removing = true"
                    ><component :is="ACTION_ICONS.remove" :size="18" aria-hidden="true"
                  /></AppButton>
                </div>
              </header>
              <div
                v-if="editing === s.id"
                data-kind="inner"
                :class="inner"
                class="bg-surface-sunken"
              >
                <label class="-mt-1 flex flex-col gap-1"
                  ><span class="font-bold">{{ t('portfolio.sectionTitle') }}</span
                  ><input type="text" :class="input" :value="s.title"
                /></label>
                <label class="flex flex-col gap-1"
                  ><span class="font-bold">{{ t('portfolio.sectionDescription') }}</span
                  ><textarea rows="3" :class="input" :value="s.description ?? ''" />
                </label>
              </div>
              <!-- 안내문은 읽는 것이다. 마크다운 살균은 main GuidanceText 한 곳에서 -->
              <GuidanceText
                v-else-if="s.description !== undefined"
                class="-mt-1 -mb-1.5"
                :markdown="s.description"
              />
              <textarea
                v-model="s.answer"
                :placeholder="t('portfolio.answerHint')"
                class="min-h-16 w-full resize-none border-l-2 border-line bg-transparent py-1 pl-4 focus:border-brand focus:outline-none"
              />
              <ul v-if="s.photos" class="mt-1 flex flex-wrap gap-3">
                <li
                  v-for="p in s.photos"
                  :key="p"
                  data-kind="thumb"
                  :class="thumb"
                  class="relative h-32 w-44 bg-chart-2/20"
                  role="img"
                  :aria-label="t('portfolio.photoAlt')"
                >
                  <div class="absolute top-1 right-1">
                    <AppButton
                      variant="secondary"
                      :label="t('portfolio.removePhoto')"
                      @click="detaching = true"
                      ><component :is="ACTION_ICONS.remove" :size="18" aria-hidden="true"
                    /></AppButton>
                  </div>
                </li>
              </ul>
              <div>
                <AppButton variant="secondary"
                  ><component :is="ACTION_ICONS.addPhoto" :size="18" aria-hidden="true" />{{
                    t('portfolio.addPhoto')
                  }}</AppButton
                >
              </div>
            </article>

            <!-- 이전 문항의 답 — main OrphanAnswers 그대로 -->
            <OrphanAnswers v-if="orphans.length > 0" :orphans="orphans" />
          </template>
        </div>
      </div>
    </MockStepFrame>

    <!-- 알림(토스트): 실제 AppToast 자리. 엄지 바 높이(--thumb-bar-h, 틀이 알린다)만큼 올린다 -->
    <div
      v-if="toast"
      class="fixed right-0 left-0 z-50 flex flex-col items-center p-4 toast-stack sm:left-auto sm:w-full sm:max-w-lg sm:items-end sm:p-6"
      style="bottom: calc(var(--overlay-bottom) + var(--thumb-bar-h, 0px))"
    >
      <div data-kind="dialog" :class="dialogBox" class="w-full max-w-md" data-solid>
        <div>
          <p>{{ t('portfolio.imported', { count: 3 }) }}</p>
          <p class="text-ink-soft">{{ t('portfolio.importedNone') }}</p>
          <p class="text-caution">{{ t('portfolio.photoSkipped', { count: 1 }) }}</p>
        </div>
      </div>
    </div>

    <dialog v-if="detaching" open :class="dialog" data-solid>
      <h3 :class="cardTitle">{{ t('portfolio.photoRemoveTitle') }}</h3>
      <p class="text-ink-soft">{{ t('portfolio.photoRemoveLead') }}</p>
      <div class="flex justify-end gap-3">
        <AppButton variant="secondary" @click="detaching = false">{{
          t('common.cancel')
        }}</AppButton>
        <AppButton variant="danger" @click="detaching = false">{{
          t('portfolio.removeConfirm')
        }}</AppButton>
      </div>
    </dialog>
    <dialog v-if="removing" open :class="dialog" data-solid>
      <h3 :class="cardTitle">{{ t('portfolio.removeTitle') }}</h3>
      <p class="text-ink-soft">{{ t('portfolio.removeLead') }}</p>
      <div class="flex justify-end gap-3">
        <AppButton variant="secondary" @click="removing = false">{{
          t('common.cancel')
        }}</AppButton>
        <AppButton variant="danger" @click="removing = false">{{
          t('portfolio.removeConfirm')
        }}</AppButton>
      </div>
    </dialog>
  </div>
</template>
