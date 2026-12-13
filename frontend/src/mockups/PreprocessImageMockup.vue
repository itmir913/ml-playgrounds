<script setup lang="ts">
/**
 * 목업 — 이미지 전처리 단계 (#52). 앱 코드가 아니다. 개발 서버에서만 라우트가 선다.
 *
 * 옮긴 것: views/preprocess/ImagePrepPanel·ImagePrepContext, 그리고 그 판에 끼는
 * PreprocessView의 분할 비율·난수 씨앗 자리. 문구는 실제 로케일 키, 값은 지어낸 것이다.
 * 할 일은 실제 등록부(`stepTasks('preprocess', …, 'image')`)를 가짜 사실로 부른다 — 범주가 있으면 끝난다.
 * 실제 화면에 다음 단계로 가는 단추가 없으므로 결론 단추도 두지 않는다(단계 이동은 셸의 단계 바가 한다).
 */
import { fact, panel, empty, drop, dashedIdle, choice, on, off, showToasts, type ToastExample, cardTitle, dialogBox, inner } from './looks'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import './glass.css'

import AppButton from '@/components/AppButton.vue'
import AppInput from '@/components/AppInput.vue'
import { lockFor } from '@/locks'
import { stratifyBlockFor } from '@/ml/selection'
import { NO_FACTS, stepTasks } from '@/router/steps'
import MockStepFrame from './MockStepFrame.vue'

const { t } = useI18n()


type State = 'holdout' | 'provided' | 'providedLoaded' | 'clustering' | 'unsupported'
const state = ref<State>('holdout')
const states: { id: State; label: string }[] = [
  { id: 'holdout', label: '① 분할' },
  { id: 'provided', label: '② 별도 사진(올리기 전)' },
  { id: 'providedLoaded', label: '③ 별도 사진(올림)' },
  { id: 'clustering', label: '④ 군집화' },
  { id: 'unsupported', label: '⑤ 지원 안 함' },
]
const noCategories = ref(false)
const reading = ref(false)
const dragging = ref(false)
const attaching = ref(false)
const removing = ref(false)
const reseeding = ref(false)

const categories = [
  { name: '고양이', count: 24, fill: 'fill-chart-1', soft: 'bg-chart-1-soft' },
  { name: '강아지', count: 18, fill: 'fill-chart-2', soft: 'bg-chart-2-soft' },
  { name: '토끼', count: 12, fill: 'fill-chart-3', soft: 'bg-chart-3-soft' },
]
const photos = categories.reduce((s, c) => s + c.count, 0)
const testPhotos = 15
const ratio = ref(20)
const stratify = ref(true)
/** 목업 전용: 토끼를 1장으로 줄여 층화가 잠기는 모습을 본다. */
const lonelyRabbit = ref(false)

/**
 * 층화 잠금 — 실제 ImagePrepPanel처럼 등록부(`lockFor('stratifyImage')`)와 같은 판정
 * (`stratifyBlockFor`)으로 잠그고, 이유는 `client.<code>` 문장으로 보인다.
 */
const labels = computed(() =>
  categories.flatMap((c) => Array.from({ length: lonelyRabbit.value && c.name === '토끼' ? 1 : c.count }, () => c.name)),
)
const splitNow = computed(() => ({ method: state.value === 'holdout' ? ('holdout' as const) : ('provided' as const), testSize: ratio.value / 100 }))
const taskTypeNow = computed(() => (state.value === 'clustering' ? ('clustering' as const) : ('classification' as const)))
const stratifyLock = computed(() =>
  lockFor('stratifyImage', { taskType: taskTypeNow.value, labels: labels.value, nSamples: undefined, split: splitNow.value }),
)
const stratifyReason = computed(() => {
  const block = stratifyBlockFor(taskTypeNow.value, labels.value, undefined, splitNow.value)
  return block === null ? null : t(`client.${block.code}`, block.params ?? {})
})
const seed = ref(2938743733)
const experimentCount = 3

const tasks = computed(() =>
  stepTasks(
    'preprocess',
    { ...NO_FACTS, datasetReady: true, targetChosen: !noCategories.value, featuresChosen: true },
    state.value === 'clustering' ? 'clustering' : 'classification',
    'image',
  ),
)

const testCount = computed(() => (state.value === 'holdout' ? Math.round((photos * ratio.value) / 100) : state.value === 'clustering' ? 0 : testPhotos))
const trainCount = computed(() => (state.value === 'holdout' ? photos - testCount.value : photos))

const seg = 'rounded-field px-3 py-1 font-bold'
const dialog = `fixed inset-0 z-50 m-auto w-[min(32rem,90vw)] ${dialogBox}`

/* ── 알림 예시 — 실제 화면이 `toasts.push`로 띄우는 인자 그대로, 셸의 진짜 AppToast가 그린다 ── */
const toastExamples: ToastExample[] = [
  ['success', 'preprocess.testImagesAdded', { count: 15 }],
  ['caution', 'preprocess.testImagesDropped', { count: experimentCount }],
  ['caution', 'data.image.skipped', { count: 1 }],
  ['caution', 'data.image.notImages', { count: 2 }],
  ['caution', 'preprocess.testImagesWhileBusy'],
]
</script>

<template>
  <div class="flex min-h-full flex-col">
    <!-- 목업 전용: 상태 전환 -->
    <div data-mock-strip class="mx-4 mt-4 flex flex-wrap items-center gap-2 rounded-field border border-dashed border-line-strong px-3 py-2 sm:mx-5">
      <span class="font-bold text-ink-soft">이미지 전처리</span>
      <button v-for="s in states" :key="s.id" type="button" :class="[seg, state === s.id ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="state = s.id">{{ s.label }}</button>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <button type="button" :class="[seg, noCategories ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="noCategories = !noCategories">범주 없음</button>
      <button type="button" :class="[seg, reading ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="reading = !reading">읽는 중</button>
      <button type="button" :class="[seg, lonelyRabbit ? 'bg-brand-soft text-brand' : 'text-ink-soft']" @click="lonelyRabbit = !lonelyRabbit">층화 잠금</button>
      <button type="button" :class="[seg, 'text-ink-soft']" @click="attaching = true">추가 확인</button>
      <button type="button" :class="[seg, 'text-ink-soft']" @click="showToasts(toastExamples)">알림 예시</button>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <!-- 전부 켬: 이 화면에서 동시에 켤 수 있는 조건부(문구·경고·잠김 이유·배지·진행 막대 등)를 다 켠다. 배타적인 분기는 가장 긴 쪽 -->
      <button type="button" :class="[seg, 'text-ink-soft']" @click="noCategories = true; reading = true; lonelyRabbit = true">전부 켬</button>
    </div>

    <div v-if="state === 'unsupported'" class="flex flex-col gap-5 p-4 sm:p-5">
      <div data-kind="empty" :class="[empty, dashedIdle]">
      <p class="font-bold">{{ t('data.unsupportedKind') }}</p>
      <p class="max-w-prose text-ink-soft">{{ t('data.unsupportedKindNext') }}</p>
    </div>
    </div>

    <MockStepFrame
      v-else
      :title="t('steps.preprocess.label')"
      :purpose="t('steps.preprocess.image.purpose')"
      :tasks="tasks"
    >

      <!-- ② 숫자 칸 — ImagePrepContext의 사진·범주 + 나뉜 결과 -->
      <template #facts>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('meta.image.photos') }}</dt>
          <dd class="text-2xl font-bold tabular-nums">{{ t('meta.image.countUnit', photos) }}</dd>
        </div>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('meta.image.categories') }}</dt>
          <dd class="text-2xl font-bold tabular-nums">{{ t('meta.countUnit', categories.length) }}</dd>
        </div>
        <!-- 글 대신 그림: 훈련/테스트로 나뉜 막대 -->
        <div data-kind="fact" :class="fact" class="col-span-2">
          <dt class="text-ink-soft">{{ t('preprocess.testDataTitle') }}</dt>
          <dd class="mt-2 flex h-6 overflow-hidden rounded-field" aria-hidden="true">
            <span class="bg-chart-2" :style="{ flex: trainCount }" />
            <span v-if="testCount" class="bg-chart-5" :style="{ flex: testCount }" />
          </dd>
          <dd class="mt-2 flex justify-between tabular-nums">
            <span>{{ t('meta.image.countUnit', trainCount) }}</span>
            <span v-if="testCount">{{ t('meta.image.countUnit', testCount) }}</span>
          </dd>
        </div>
      </template>

      <!-- ③ 테스트 데이터 -->
      <section data-kind="panel" :class="panel">
        <div class="break-keep">
          <h3 :class="cardTitle">{{ t('preprocess.testDataTitle') }}</h3>
          <p class="mt-1 text-ink-soft">{{ t(state === 'clustering' ? 'preprocess.testDataClustering' : 'preprocess.testDataLead') }}</p>
        </div>

        <!-- 양자택일 — 고르는 카드 둘 -->
        <div v-if="state !== 'clustering'" class="grid gap-3 md:grid-cols-2" role="radiogroup">
          <button type="button" role="radio" :aria-checked="state === 'holdout'" data-kind="choice" :class="[choice, state === 'holdout' ? on : off]" class="break-keep" @click="state === 'providedLoaded' ? (removing = true) : (state = 'holdout')">
            <svg viewBox="0 0 60 16" class="h-5 w-16" aria-hidden="true"><rect width="46" height="16" rx="2" class="fill-chart-2" /><rect x="48" width="12" height="16" rx="2" class="fill-chart-5" /></svg>
            <span class="font-bold">{{ t('preprocess.testDataHoldout') }}</span>
            <span class="text-ink-faint">{{ t('preprocess.testDataImageHoldoutNote') }}</span>
          </button>
          <button type="button" role="radio" :aria-checked="state !== 'holdout'" data-kind="choice" :class="[choice, state !== 'holdout' ? on : off]" class="break-keep" @click="state === 'holdout' && (state = 'provided')">
            <svg viewBox="0 0 60 16" class="h-5 w-16" aria-hidden="true"><rect width="60" height="16" rx="2" class="fill-chart-2" /></svg>
            <span class="font-bold">{{ t('preprocess.testDataImageProvided') }}</span>
            <span class="text-ink-faint">{{ t('preprocess.testDataImageProvidedNote') }}</span>
          </button>
        </div>

        <!-- ① 분할: 비율·층화 -->
        <div v-if="state === 'holdout'" data-kind="inner" :class="inner" class="bg-surface-sunken">
          <label class="flex flex-wrap items-center gap-3">
            <span class="font-bold">{{ t('preprocess.testSize') }}</span>
            <input v-model.number="ratio" type="range" min="5" max="50" step="5" class="grow accent-brand" />
            <span class="w-12 text-right font-bold tabular-nums">{{ ratio }}%</span>
          </label>
          <p class="text-ink-soft break-keep">{{ t('preprocess.testSizeNote') }}</p>
          <div>
            <label class="flex cursor-pointer items-center gap-2">
              <AppInput type="checkbox" class="size-4 shrink-0 accent-brand" :checked="stratify" :lock="stratifyLock" @change="stratify = !stratify" />
              <span class="font-bold">{{ t('preprocess.stratify') }}</span>
            </label>
            <!-- 이유 없이 회색이면 고장으로 보인다(ImagePrepPanel 그대로) -->
            <p v-if="stratifyReason" class="mt-1 ml-6 text-caution">{{ stratifyReason }}</p>
          </div>
          <!-- 범주별 나뉨을 그림으로. 범주가 많아도 판을 밀어내지 않게 높이를 묶고 굴린다. -->
          <ul class="grid max-h-60 gap-1 overflow-y-auto">
            <li v-for="c in categories" :key="c.name" class="flex items-center gap-2">
              <span class="w-14 truncate text-ink-soft">{{ c.name }}</span>
              <span class="flex h-3 grow overflow-hidden rounded-full" aria-hidden="true">
                <span class="bg-chart-2" :style="{ flex: c.count - Math.round((c.count * ratio) / 100) }" />
                <span class="bg-chart-5" :style="{ flex: Math.round((c.count * ratio) / 100) }" />
              </span>
            </li>
          </ul>
        </div>

        <!-- ② 별도 사진: 올리기 전 -->
        <div v-else-if="state === 'provided'" class="flex flex-col gap-3">
          <p v-if="noCategories" class="text-caution">{{ t(`client.${'TEST_IMAGES_NEED_CATEGORIES'}`) }}</p>
          <div
            data-kind="drop" :class="[drop, 'transition-colors', dragging ? 'border-brand bg-brand-soft' : dashedIdle]"
            @dragover.prevent="dragging = true"
            @dragleave="dragging = false"
            @drop.prevent="dragging = false; attaching = true"
          >
            <!-- 폴더 이름 = 범주 이름을 그림으로 -->
            <div class="flex flex-wrap justify-center gap-3" aria-hidden="true">
              <span v-for="c in categories" :key="c.name" class="flex flex-col items-center gap-1">
                <svg viewBox="0 0 40 32" class="h-8 w-10"><path d="M2 6h14l4 4h18v20H2z" :class="c.fill" /></svg>
                <span class="text-ink-soft">{{ c.name }}</span>
              </span>
            </div>
            <div>
              <p class="font-bold">{{ t('preprocess.testImagesDrop') }}</p>
              <p class="mt-1 text-ink-soft">{{ t('preprocess.testImagesDropNote') }}</p>
            </div>
            <div class="flex flex-wrap justify-center gap-2">
              <AppButton variant="secondary" @click="attaching = true">{{ t('preprocess.testImagesAddFolder') }}</AppButton>
              <AppButton variant="secondary" @click="attaching = true">{{ t('preprocess.testImagesAdd') }}</AppButton>
              <AppButton v-if="reading" variant="secondary" @click="reading = false">{{ t('common.cancel') }}</AppButton>
            </div>
          </div>
        </div>

        <!-- ③ 별도 사진: 올림 -->
        <div v-else-if="state === 'providedLoaded'" class="flex flex-wrap items-center gap-3">
          <div class="flex min-w-0 items-center gap-3"><span class="flex shrink-0 gap-1" aria-hidden="true"><span v-for="c in categories" :key="c.name" class="size-6 rounded-sm" :class="c.soft" /></span>
          <p class="text-ink-soft">{{ t('preprocess.testImagesUsing', { count: testPhotos }) }}</p></div>
          <AppButton variant="secondary" class="ml-auto" @click="removing = true">{{ t('preprocess.testImagesRemove') }}</AppButton>
        </div>

        <!-- ④ 군집화인데 사진이 올라와 있음 -->
        <div v-else class="flex flex-col gap-2 break-keep">
          <h4 class="font-bold">{{ t('preprocess.testImagesTitle') }}</h4>
          <p class="text-ink-soft">{{ t('preprocess.testImagesClustering') }}</p>
          <AppButton variant="secondary" class="self-start" @click="removing = true">{{ t('preprocess.testImagesRemove') }}</AppButton>
        </div>
      </section>

      <!--
        ④ 세부 — 난수 씨앗. 실제(PreprocessView)처럼 **펼쳐 둔 자리에 읽기 전용 값**이고, 바꾸는 길은
        [새로 만들기] → 확인창 하나다. 손으로 고쳐 넣는 칸은 없다.
      -->
      <template #details>
        <section data-kind="panel" :class="panel">
          <div class="flex flex-wrap items-start gap-x-4 gap-y-2">
            <h3 :class="cardTitle">{{ t('preprocess.randomState') }}</h3>
            <!-- 값을 그림으로: 씨앗 한 알 + 숫자 -->
            <span class="flex items-center gap-2 rounded-field bg-surface-sunken px-3 py-1">
              <svg viewBox="0 0 16 16" class="size-4" aria-hidden="true"><ellipse cx="8" cy="9" rx="4.5" ry="6" class="fill-chart-3" /><path d="M8 3v12" class="stroke-surface" stroke-width="1.2" /></svg>
              <span class="font-bold tabular-nums">{{ seed }}</span>
            </span>
            <AppButton variant="secondary" class="ml-auto" @click="reseeding = true">{{ t('preprocess.reseed') }}</AppButton>
          </div>
          <p class="text-ink-soft break-keep">{{ t('preprocess.randomStateNote') }}</p>
        </section>
      </template>
    </MockStepFrame>

    <dialog v-if="attaching" open :class="dialog" data-solid>
      <h3 :class="cardTitle">{{ t('preprocess.testImagesAttachTitle') }}</h3>
      <p class="text-ink-soft">{{ t('preprocess.testDataAttachDescription', experimentCount) }}</p>
      <div class="flex justify-end gap-2">
        <AppButton variant="secondary" @click="attaching = false">{{ t('common.cancel') }}</AppButton>
        <AppButton variant="danger" @click="attaching = false; state = 'providedLoaded'">{{ t('preprocess.testImagesAttachConfirm') }}</AppButton>
      </div>
    </dialog>
    <dialog v-if="removing" open :class="dialog" data-solid>
      <h3 :class="cardTitle">{{ t('preprocess.testImagesRemoveTitle') }}</h3>
      <p class="text-ink-soft">{{ t('preprocess.testDataRemoveDescription', experimentCount) }}</p>
      <div class="flex justify-end gap-2">
        <AppButton variant="secondary" @click="removing = false">{{ t('common.cancel') }}</AppButton>
        <AppButton variant="danger" @click="removing = false; state = 'holdout'">{{ t('preprocess.testImagesRemoveConfirm') }}</AppButton>
      </div>
    </dialog>
    <dialog v-if="reseeding" open :class="dialog" data-solid>
      <h3 :class="cardTitle">{{ t('preprocess.reseedTitle') }}</h3>
      <p class="text-ink-soft">{{ t('preprocess.reseedDescription') }}</p>
      <div class="flex justify-end gap-2">
        <AppButton variant="secondary" @click="reseeding = false">{{ t('common.cancel') }}</AppButton>
        <AppButton variant="danger" @click="reseeding = false; seed = Math.floor(Math.random() * 4e9)">{{ t('preprocess.reseedConfirm') }}</AppButton>
      </div>
    </dialog>

  </div>
</template>
