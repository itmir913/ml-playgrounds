<script setup lang="ts">
/**
 * 목업 — 첫 화면 재구성안 (#52, 소유자 최종: 원본 구조 그대로, 시각만 유리 질감). 앱 코드가 아니다.
 *
 * 원본: views/WelcomeView.vue + components/ProjectPicker.vue. 구조·요소·순서·진입점은 원본 그대로다 —
 * 정체성 → [새 프로젝트][파일 불러오기][이 컴퓨터의 프로젝트(개수)] → 예시 데이터 → 맨 아래 규정 링크 셋.
 * 목록은 원본처럼 단추 → 대화상자(안쪽 스크롤). 0개면 단추가 없다. 대화상자 넷, 여는 중 잠금(단추 잠금만), 알림도 원본 그대로. 바꿨던 것은 redesign-candidates/dashboard-welcome/.
 * 값은 지어낸 것이다.
 */
import {
  cardTitle,
  fact,
  lead,
  note,
  pageTitle,
  showToasts,
  type ToastExample,
  dialogBox,
  inner,
  innerList,
  panel,
} from './looks'
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import './glass.css'

import AppButton from '@/components/AppButton.vue'
import AppChoices from '@/components/AppChoices.vue'
import AppField from '@/components/AppField.vue'
import AppPlainButton from '@/components/AppPlainButton.vue'
import { useFormat } from '@/composables/useFormat'
import { useUiLocale } from '@/composables/useUiLocale'
import { DATA_KINDS } from '@/data/kinds'
import { ACTION_ICONS } from '@/icons'
import { NOTICES_PATH, privacyPath } from '@/legal'
import { MAX_FILE_NAME_LENGTH } from '@/limits'
import { useWork } from '@/composables/useWork'
import { DEMO_DATASETS_URL, REPOSITORY_URL } from '@/links'
import GitHubMark from './GitHubMark'

const { t } = useI18n()
const format = useFormat()
const uiLocale = useUiLocale()
const privacyHref = computed(() => privacyPath(uiLocale.value))

/* ── 목업 상태 ── */
const counts = [0, 3, 12, 40]
const count = ref(3)
type Dialog = 'none' | 'create' | 'newer' | 'remove' | 'picker'
const dialogs: { id: Dialog; label: string }[] = [
  { id: 'none', label: '대화상자 없음' },
  { id: 'picker', label: '목록 대화상자' },
  { id: 'create', label: '새 프로젝트 창' },
  { id: 'newer', label: '더 새로운 판' },
  { id: 'remove', label: '삭제 확인' },
]
const dialog = ref<Dialog>('none')
const opening = ref(false)
const showFailures = ref(false)
/** 진행 중 잠금은 실제처럼 `useWork`에서만 나온다 — 목업의 [여는 중] 스위치가 일을 잡고 놓는다. */
const { lock: busyLock, start: startWork, retire } = useWork()
let openingJob: ReturnType<typeof startWork> | null = null
function toggleOpening(): void {
  opening.value = !opening.value
  if (opening.value) openingJob = startWork()
  else {
    openingJob?.done()
    openingJob = null
  }
}
onBeforeUnmount(retire)

const NAMES = [
  '붓꽃 분류하기',
  '타이타닉 생존 예측',
  '고양이와 강아지',
  '',
  '집값 회귀',
  '손글씨 숫자',
  '와인 품질',
  '펭귄 종 구분',
]
const projects = computed(() =>
  Array.from({ length: count.value }, (_, i) => ({
    id: `p${i}`,
    name: NAMES[i % NAMES.length] ?? '',
    readable: NAMES[i % NAMES.length] !== '',
    updatedAt: new Date(Date.UTC(2026, 11, 12 - i, 5, 20)).toISOString(),
    size: (((i * 37) % 90) + 1) * 1_000_000,
  })),
)
const removing = computed(
  () => projects.value[0] ?? { name: '붓꽃 분류하기', updatedAt: '2026-12-12T14:20:00' },
)

/* 새 프로젝트 대화상자 */
const name = ref('')
const dataType = ref<string>(DATA_KINDS[0]?.dataType ?? 'tabular')
const asksDataType = DATA_KINDS.length > 1
const dataTypeChoices = DATA_KINDS.map((k) => ({ id: k.dataType, label: t(k.labelKey) }))

/* 공통 모양 */
const seg = 'rounded-field px-3 py-1 font-bold'
const footLink =
  'grid min-h-11 min-w-11 place-items-center rounded-control px-3 py-1.5 text-brand transition-colors hover:bg-surface-sunken hover:text-brand-strong sm:min-h-0'
/**
 * 규정 링크 셋. 휴대폰 아이콘은 등록부(@/icons)의 `privacyLink`·`noticesLink`다.
 * 소스 코드 링크는 공식 GitHub mark(`GitHubMark.ts` — 출처·라이선스·상표 조건은 그 파일 머리).
 */
const legalLinks = computed(() => [
  { key: 'legal.privacy', href: privacyHref.value, icon: ACTION_ICONS.privacyLink },
  { key: 'legal.notices', href: NOTICES_PATH, icon: ACTION_ICONS.noticesLink },
  { key: 'legal.source', href: REPOSITORY_URL, icon: GitHubMark },
])
/** 첫 화면의 유리 판 하나 — 여백은 네 변이 같다. */
const dlg = `relative m-0 w-full max-w-2xl ${dialogBox}`

const toastExamples = computed<ToastExample[]>(() => [['caution', 'project.openModified']])
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <!-- 목업 전용 -->
    <div
      data-mock-strip
      class="mx-4 mt-4 flex shrink-0 flex-wrap items-center gap-2 rounded-field border border-dashed border-line-strong px-3 py-2 sm:mx-5"
    >
      <span class="font-bold text-ink-soft">첫 화면 재구성</span>
      <button
        v-for="c in counts"
        :key="c"
        type="button"
        :class="[seg, count === c ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
        @click="count = c"
      >
        프로젝트 {{ c }}개
      </button>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <button
        v-for="d in dialogs"
        :key="d.id"
        type="button"
        :class="[seg, dialog === d.id ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
        @click="dialog = d.id"
      >
        {{ d.label }}
      </button>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <button
        type="button"
        :class="[seg, opening ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
        @click="toggleOpening"
      >
        여는 중
      </button>
      <button
        type="button"
        :class="[seg, showFailures ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
        @click="showFailures = !showFailures"
      >
        실패 문장
      </button>
      <button type="button" :class="[seg, 'text-ink-soft']" @click="showToasts(toastExamples)">
        알림 예시
      </button>
    </div>

    <!--
      원본 WelcomeView 그대로: 정체성 → [새 프로젝트][파일 불러오기][이 컴퓨터의 프로젝트(개수)] → 예시 데이터,
      맨 아래 규정 링크. 바꾼 것은 시각뿐 — 유리 판 하나에 담고, 남는 높이(flex-1)의 가운데에 둔다. 판 안에 자라는
      목록이 없으므로 페이지 스크롤이 없다. 목록은 원본처럼 대화상자에서 안쪽 스크롤.
    -->
    <div class="flex flex-1 flex-col">
      <div class="flex flex-1 flex-col p-4 sm:p-6">
        <main class="flex min-h-0 flex-1 flex-col items-center justify-center gap-5">
          <section data-kind="panel" :class="[panel, 'w-full max-w-2xl items-center text-center']">
            <div>
              <h2 :class="pageTitle">{{ t('app.name') }}</h2>
              <!-- 소유자: 제목↔소개문↔단추 사이만 넓게(보이는 간격 24). 소개문의 반행간(약 5px)을 계산에 넣었다 -->
              <p :class="[lead, 'mt-4.5 pb-2 -mb-1 text-ink-soft break-keep']">
                {{ t('app.tagline') }}
              </p>
            </div>

            <!-- 세 단추는 같은 너비·같은 크기(lg) — 원본 max-w-sm 묶음 -->
            <div class="grid w-full max-w-sm gap-4">
              <AppButton size="lg" :lock="busyLock" class="w-full" @click="dialog = 'create'">
                <component :is="ACTION_ICONS.newProject" :size="20" aria-hidden="true" />{{
                  t('projects.new')
                }}
              </AppButton>
              <AppButton
                size="lg"
                variant="secondary"
                :lock="busyLock"
                class="w-full"
                @click="dialog = 'newer'"
              >
                <component :is="ACTION_ICONS.openFile" :size="20" aria-hidden="true" />{{
                  t('project.open')
                }}
              </AppButton>
              <!-- 원본 ProjectPicker 단추. 0개면 없다 -->
              <AppButton
                v-if="projects.length > 0"
                size="lg"
                variant="subtle"
                :lock="busyLock"
                class="w-full"
                @click="dialog = 'picker'"
              >
                <component :is="ACTION_ICONS.savedProjects" :size="20" aria-hidden="true" />
                {{ t('projects.saved') }}
                <span class="rounded-pill bg-surface px-2 py-0.5 text-ink-soft">{{
                  format.count(projects.length)
                }}</span>
              </AppButton>
            </div>

            <a
              :href="DEMO_DATASETS_URL"
              target="_blank"
              rel="noopener noreferrer"
              class="-mt-0.5 -mb-1 inline-flex items-center gap-2 rounded-control text-ink-soft transition-colors hover:text-brand hover:underline"
            >
              {{ t('datasets.demo')
              }}<component :is="ACTION_ICONS.externalLink" :size="18" aria-hidden="true" />
            </a>
          </section>
        </main>

        <footer
          class="mt-4 flex sm:mt-6 shrink-0 flex-wrap items-center justify-center gap-x-1 border-t border-line pt-3"
        >
          <!-- sm 미만은 아이콘(이름은 aria-label·title, 누름 대상 44px = md 단추 높이), sm 이상은 글자 -->
          <a
            v-for="l in legalLinks"
            :key="l.key"
            :href="l.href"
            target="_blank"
            rel="noopener noreferrer"
            :class="footLink"
            :aria-label="t(l.key)"
            :title="t(l.key)"
          >
            <component :is="l.icon" :size="22" aria-hidden="true" class="sm:hidden" />
            <span class="hidden sm:inline" aria-hidden="true">{{ t(l.key) }}</span>
          </a>
        </footer>
      </div>
    </div>

    <!-- ═══ 대화상자 ═══ -->
    <div
      v-if="dialog !== 'none'"
      class="fixed inset-0 z-50 flex items-center justify-center bg-surface-sunken p-4"
    >
      <dialog v-if="dialog === 'create'" open data-solid :class="dlg">
        <!-- 실제처럼 <form> — 이름 칸에서 Enter가 [만들기]다 -->
        <form class="flex flex-col gap-4" @submit.prevent="dialog = 'none'">
          <div>
            <h3 :class="[cardTitle, '-mt-px']">{{ t('projects.newTitle') }}</h3>
            <p :class="[note, 'mt-1 -mb-1 break-keep']">{{ t('projects.newDescription') }}</p>
          </div>
          <AppField :label="t('projects.name')" :hint="t('projects.nameHint')">
            <template #default="field">
              <input
                v-bind="field"
                v-model="name"
                type="text"
                :maxlength="MAX_FILE_NAME_LENGTH"
                autofocus
                class="w-full rounded-field border border-line-strong bg-surface px-3 py-2.5"
              />
            </template>
          </AppField>
          <p v-if="showFailures" role="alert" class="-mt-3 text-caution">
            {{ t('projects.nameRequired') }}
          </p>
          <p v-if="showFailures" role="alert" class="-mt-3 text-danger">
            {{ t('errors.SERVER_INTERNAL_ERROR') }}
          </p>
          <AppChoices
            v-if="asksDataType"
            :label="t('projects.dataType')"
            :hint="t('projects.dataTypeHint')"
            :items="dataTypeChoices"
            :selected="dataType"
            @pick="dataType = $event"
          />
          <div class="flex justify-end gap-3 pt-1">
            <AppButton variant="secondary" @click="dialog = 'none'">{{
              t('common.cancel')
            }}</AppButton>
            <AppButton type="submit" :lock="busyLock">{{ t('projects.create') }}</AppButton>
          </div>
        </form>
      </dialog>

      <dialog v-else-if="dialog === 'newer'" open data-solid :class="dlg">
        <div>
          <h3 :class="cardTitle">{{ t('project.openNewerTitle') }}</h3>
          <p :class="[note, 'mt-1 break-keep']">
            {{ t('project.openNewerBody', { name: removing.name }) }}
          </p>
        </div>
        <dl class="grid gap-3 sm:grid-cols-2">
          <div data-kind="fact" :class="fact">
            <dd>
              {{ t('project.openNewerFileAt', { at: format.dateTime('2026-12-05T10:00:00') }) }}
            </dd>
          </div>
          <div data-kind="fact" :class="fact">
            <dd>
              {{ t('project.openNewerLocalAt', { at: format.dateTime(removing.updatedAt) }) }}
            </dd>
          </div>
        </dl>
        <div class="flex flex-wrap justify-end gap-3">
          <AppButton variant="secondary" @click="dialog = 'none'">{{
            t('project.openNewerReplace')
          }}</AppButton>
          <AppButton @click="dialog = 'none'">{{ t('project.openNewerKeep') }}</AppButton>
        </div>
      </dialog>

      <dialog v-else-if="dialog === 'remove'" open data-solid :class="dlg">
        <div>
          <h3 :class="cardTitle">{{ t('projects.deleteTitle') }}</h3>
          <p :class="[note, 'mt-1 break-keep']">
            {{ t('projects.deleteDescription', { name: removing.name }) }}
          </p>
        </div>
        <p v-if="showFailures" role="alert" class="text-danger">
          {{ t('errors.SERVER_INTERNAL_ERROR') }}
        </p>
        <div class="flex justify-end gap-3">
          <AppButton variant="secondary" @click="dialog = 'none'">{{
            t('common.cancel')
          }}</AppButton>
          <AppButton variant="danger" @click="dialog = 'none'">{{
            t('projects.delete')
          }}</AppButton>
        </div>
      </dialog>
      <!-- 원본 ProjectPicker 팝오버(전체 목록) — 모달 대화상자가 아니라 main의 popover 겉모양(작업을 막지 않는다, APPROVED.md). 목록만 안쪽 스크롤 -->
      <div
        v-else-if="dialog === 'picker'"
        data-solid
        data-popover
        class="relative m-auto max-h-full w-19/20 max-w-2xl lg:max-w-3xl"
        :class="dialogBox"
      >
        <h3 :class="[cardTitle, 'shrink-0']">{{ t('projects.saved') }}</h3>
        <p :class="[note, 'shrink-0']">{{ t('projects.savedCount', projects.length) }}</p>
        <!-- 저장소가 준 순서(최신순) 그대로. md 이상 2열, 한 행의 두 칸은 grid가 같은 높이로 늘린다, 긴 이름은 줄바꿈(잘림 없음).
          auto-rows-fr은 쓰지 않는다 — 높이가 묶인 스크롤 상자에서 행을 짓눌러 줄이 겹쳤다 -->
        <ul class="grid min-h-0 content-start overflow-y-auto md:grid-cols-2" :class="innerList">
          <li
            v-for="p in projects"
            :key="p.id"
            data-kind="inner"
            :class="inner"
            class="hover:border-brand-line hover:bg-surface-sunken"
          >
            <div class="flex items-start gap-3">
              <AppPlainButton
                class="min-w-0 flex-1 text-left"
                :class="p.readable ? '' : 'text-ink-faint'"
                :lock="busyLock"
              >
                <span class="block font-bold break-keep">{{
                  p.readable ? p.name : t('projects.unreadable')
                }}</span>
                <span class="mt-1 block text-ink-faint">{{ format.dateTime(p.updatedAt) }}</span>
                <span class="block text-ink-faint">{{ format.bytes(p.size) }}</span>
              </AppPlainButton>
              <AppButton
                variant="ghost"
                :label="t('projects.delete')"
                :lock="busyLock"
                @click="dialog = 'remove'"
              >
                <component :is="ACTION_ICONS.remove" :size="18" aria-hidden="true" />
              </AppButton>
            </div>
          </li>
        </ul>
        <div class="flex shrink-0 justify-end">
          <AppButton variant="secondary" @click="dialog = 'none'">{{
            t('common.dismiss')
          }}</AppButton>
        </div>
      </div>
    </div>
  </div>
</template>
