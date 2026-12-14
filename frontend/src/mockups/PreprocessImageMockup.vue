<script setup lang="ts">
/**
 * 목업 — 이미지 전처리 단계 (#52). 앱 코드가 아니다. 개발 서버에서만 라우트가 선다.
 *
 * 옮긴 것: views/preprocess/ImagePrepPanel·ImagePrepContext, 그리고 그 판에 끼는
 * PreprocessView의 분할 비율·난수 씨앗 자리. 문구는 실제 로케일 키, 값은 지어낸 것이다.
 * 사진 전처리에는 할 일이 없다(main `ImagePrepPanel` — 할 일 목록에 안 올린다). 그래서 할 일 카드도 없다.
 * 실제 화면에 다음 단계로 가는 단추가 없으므로 결론 단추도 두지 않는다(단계 이동은 셸의 단계 바가 한다).
 */
import {
  fact,
  panel,
  empty,
  drop,
  dashedIdle,
  showToasts,
  type ToastExample,
  cardTitle,
  dialogBox,
  inner,
  factValue,
} from './looks'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import './glass.css'

import AppButton from '@/components/AppButton.vue'
import AppInput from '@/components/AppInput.vue'
import { lockFor } from '@/locks'
import { stratifyBlockFor } from '@/ml/selection'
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
  categories.flatMap((c) =>
    Array.from({ length: lonelyRabbit.value && c.name === '토끼' ? 1 : c.count }, () => c.name),
  ),
)
const splitNow = computed(() => ({
  method: state.value === 'holdout' ? ('holdout' as const) : ('provided' as const),
  testSize: ratio.value / 100,
}))
const taskTypeNow = computed(() =>
  state.value === 'clustering' ? ('clustering' as const) : ('classification' as const),
)
const stratifyLock = computed(() =>
  lockFor('stratifyImage', {
    taskType: taskTypeNow.value,
    labels: labels.value,
    nSamples: undefined,
    split: splitNow.value,
  }),
)
const stratifyReason = computed(() => {
  const block = stratifyBlockFor(taskTypeNow.value, labels.value, undefined, splitNow.value)
  return block === null ? null : t(`client.${block.code}`, block.params ?? {})
})
const seed = ref(2938743733)
/** 층화 칸은 잠길 수 있는 입력이라 바꾼 뒤 DOM을 저장된 값에 맞춰 되돌린다(`ui-rules` 잠기는 입력). */
function onStratify(event: Event): void {
  stratify.value = !stratify.value
  ;(event.target as HTMLInputElement).checked = stratify.value
}
const experimentCount = 3

const seg = 'rounded-field px-3 py-1 font-bold'
const dialog = `fixed inset-0 z-50 m-auto w-11/12 max-w-lg ${dialogBox}`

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
    <div
      data-mock-strip
      class="mx-4 mt-4 flex flex-wrap items-center gap-2 rounded-field border border-dashed border-line-strong px-3 py-2 sm:mx-5"
    >
      <span class="font-bold text-ink-soft">이미지 전처리</span>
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
      <button
        type="button"
        :class="[seg, noCategories ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
        @click="noCategories = !noCategories"
      >
        범주 없음
      </button>
      <button
        type="button"
        :class="[seg, reading ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
        @click="reading = !reading"
      >
        읽는 중
      </button>
      <button
        type="button"
        :class="[seg, lonelyRabbit ? 'bg-brand-soft text-brand' : 'text-ink-soft']"
        @click="lonelyRabbit = !lonelyRabbit"
      >
        층화 잠금
      </button>
      <button type="button" :class="[seg, 'text-ink-soft']" @click="attaching = true">
        추가 확인
      </button>
      <button type="button" :class="[seg, 'text-ink-soft']" @click="showToasts(toastExamples)">
        알림 예시
      </button>
      <span class="mx-1 h-6 w-px bg-line-strong" aria-hidden="true" />
      <!-- 전부 켬: 이 화면에서 동시에 켤 수 있는 조건부(문구·경고·잠김 이유·배지·진행 막대 등)를 다 켠다. 배타적인 분기는 가장 긴 쪽 -->
      <button
        type="button"
        :class="[seg, 'text-ink-soft']"
        @click="
          () => {
            noCategories = true
            reading = true
            lonelyRabbit = true
          }
        "
      >
        전부 켬
      </button>
    </div>

    <div v-if="state === 'unsupported'" class="flex flex-col gap-5 p-4 sm:p-5">
      <div data-kind="empty" :class="[empty, dashedIdle]">
        <div>
          <p class="font-bold">{{ t('data.unsupportedKind') }}</p>
          <p class="max-w-prose text-ink-soft">{{ t('data.unsupportedKindNext') }}</p>
        </div>
      </div>
    </div>

    <MockStepFrame
      v-else
      :title="t('steps.preprocess.label')"
      :purpose="t('steps.preprocess.image.purpose')"
    >
      <!-- ② 숫자 칸 — ImagePrepContext의 사진·범주(main 머리 문맥과 같은 둘) -->
      <template #facts>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('meta.image.photos') }}</dt>
          <dd :class="factValue">{{ t('meta.image.countUnit', photos) }}</dd>
        </div>
        <div data-kind="fact" :class="fact">
          <dt class="text-ink-soft">{{ t('meta.image.categories') }}</dt>
          <dd :class="factValue">{{ t('meta.countUnit', categories.length) }}</dd>
        </div>
      </template>

      <!-- ③ 테스트 데이터 -->
      <section data-kind="panel" :class="panel">
        <div class="break-keep">
          <h3 :class="cardTitle">{{ t('preprocess.testDataTitle') }}</h3>
          <p class="mt-1 text-ink-soft">
            {{
              t(
                state === 'clustering'
                  ? 'preprocess.testDataClustering'
                  : 'preprocess.testDataLead',
              )
            }}
          </p>
        </div>

        <!-- 양자택일 — main처럼 진짜 라디오(name="image-test-data-choice"). 각 갈래의 딸림 내용은 그 라디오 바로 아래다. 군집화면 갈래가 없다 -->
        <div
          v-if="state !== 'clustering'"
          class="-mt-1 flex flex-col gap-3"
          :class="state === 'holdout' ? '-mb-1' : ''"
        >
          <label class="flex cursor-pointer items-start gap-2 break-keep">
            <input
              type="radio"
              name="image-test-data-choice"
              class="mt-1 size-4 shrink-0 accent-brand"
              :checked="state === 'holdout'"
              @change="state === 'providedLoaded' ? (removing = true) : (state = 'holdout')"
            />
            <span class="flex flex-col">
              <span class="font-bold">{{ t('preprocess.testDataHoldout') }}</span>
              <span class="text-ink-soft">{{ t('preprocess.testDataImageHoldoutNote') }}</span>
            </span>
          </label>

          <!-- ① 분할: 비율·층화 -->
          <div
            v-if="state === 'holdout'"
            data-kind="inner"
            :class="inner"
            class="ml-6 bg-surface-sunken"
          >
            <!-- 나눌 비율 — 실제 PreprocessView #split-ratio 그대로(두 목업 같은 마크업). 글로 시작해 위 반행간 상쇄 -->
            <div class="-mt-1">
              <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h4 class="font-bold text-ink-soft">{{ t('preprocess.testSize') }}</h4>
                <output class="font-bold tabular-nums">{{ ratio }}%</output>
              </div>
              <input
                v-model.number="ratio"
                type="range"
                min="5"
                max="50"
                step="5"
                class="mt-1.5 w-full max-w-lg accent-brand"
                :aria-label="t('preprocess.testSize')"
              />
              <p class="mt-1 text-ink-soft">{{ t('preprocess.testSizeNote') }}</p>
            </div>
            <div :class="stratifyReason ? '' : '-mb-1'">
              <label class="flex cursor-pointer items-center gap-2">
                <AppInput
                  type="checkbox"
                  class="size-4 shrink-0 accent-brand"
                  :checked="stratify"
                  :lock="stratifyLock"
                  @change="onStratify"
                />
                <span class="font-bold">{{ t('preprocess.stratify') }}</span>
              </label>
              <!-- 이유 없이 회색이면 고장으로 보인다(ImagePrepPanel 그대로) -->
              <p v-if="stratifyReason" class="mt-1 ml-6 text-caution">{{ stratifyReason }}</p>
            </div>
          </div>

          <!-- -mt-2: 글 → 글은 gap + 두 반행간(4 + 4)이라 라디오 사이가 20으로 보였다 — 분할 상자가 사이에 서지 않을 때 보이는 간격 12 -->
          <label
            class="flex cursor-pointer items-start gap-2 break-keep"
            :class="state === 'holdout' ? '' : '-mt-2'"
          >
            <input
              type="radio"
              name="image-test-data-choice"
              class="mt-1 size-4 shrink-0 accent-brand"
              :checked="state !== 'holdout'"
              @change="state = 'provided'"
            />
            <span class="flex flex-col">
              <span class="font-bold">{{ t('preprocess.testDataImageProvided') }}</span>
              <span class="text-ink-soft">{{ t('preprocess.testDataImageProvidedNote') }}</span>
            </span>
          </label>

          <!-- ② 별도 사진: 올리기 전 -->
          <div v-if="state === 'provided'" class="-mt-2 ml-6 flex flex-col gap-3 pt-1">
            <p v-if="noCategories" class="text-caution">
              {{ t(`client.${'TEST_IMAGES_NEED_CATEGORIES'}`) }}
            </p>
            <div
              data-kind="drop"
              :class="[
                drop,
                'transition-colors',
                dragging ? 'border-brand bg-brand-soft' : dashedIdle,
              ]"
              @dragover.prevent="dragging = true"
              @dragleave="dragging = false"
              @drop.prevent="
                () => {
                  dragging = false
                  attaching = true
                }
              "
            >
              <div>
                <p class="font-bold">{{ t('preprocess.testImagesDrop') }}</p>
                <p class="mt-1 text-ink-soft">{{ t('preprocess.testImagesDropNote') }}</p>
              </div>
              <div class="flex flex-wrap justify-center gap-2">
                <AppButton variant="secondary" @click="attaching = true">{{
                  t('preprocess.testImagesAddFolder')
                }}</AppButton>
                <AppButton variant="secondary" @click="attaching = true">{{
                  t('preprocess.testImagesAdd')
                }}</AppButton>
                <AppButton v-if="reading" variant="secondary" @click="reading = false">{{
                  t('common.cancel')
                }}</AppButton>
              </div>
            </div>
          </div>

          <!-- ③ 별도 사진: 올림 -->
          <div
            v-else-if="state === 'providedLoaded'"
            class="-mt-1 ml-6 flex flex-col items-start gap-3"
          >
            <p class="-my-1 text-ink-soft">
              {{ t('preprocess.testImagesUsing', { count: testPhotos }) }}
            </p>
            <AppButton variant="secondary" @click="removing = true">{{
              t('preprocess.testImagesRemove')
            }}</AppButton>
          </div>
        </div>

        <!-- ④ 군집화인데 사진이 올라와 있음 -->
        <div v-else class="flex flex-col gap-2 break-keep">
          <h4 class="font-bold">{{ t('preprocess.testImagesTitle') }}</h4>
          <p class="text-ink-soft">{{ t('preprocess.testImagesClustering') }}</p>
          <AppButton variant="secondary" class="self-start" @click="removing = true">{{
            t('preprocess.testImagesRemove')
          }}</AppButton>
        </div>

        <!-- 난수 씨앗 — 실제 PreprocessView 공유 블록 그대로(두 목업 같은 마크업). 값은 읽기 전용, 바꾸는 길은 [새로 만들기] → 확인창.
             글로 시작해 위 반행간을 상쇄한다(보이는 간격, 소유자 결정) -->
        <div class="-mt-1">
          <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h4 class="font-bold text-ink-soft">{{ t('preprocess.randomState') }}</h4>
            <span class="tabular-nums">{{ seed }}</span>
          </div>
          <p class="mt-1 text-ink-soft">{{ t('preprocess.randomStateNote') }}</p>
          <AppButton class="mt-2" variant="secondary" @click="reseeding = true">{{
            t('preprocess.reseed')
          }}</AppButton>
        </div>
      </section>
    </MockStepFrame>

    <dialog v-if="attaching" open :class="dialog" data-solid>
      <h3 :class="cardTitle">{{ t('preprocess.testImagesAttachTitle') }}</h3>
      <p class="text-ink-soft">{{ t('preprocess.testDataAttachDescription', experimentCount) }}</p>
      <div class="flex justify-end gap-2">
        <AppButton variant="secondary" @click="attaching = false">{{
          t('common.cancel')
        }}</AppButton>
        <AppButton
          variant="danger"
          @click="
            () => {
              attaching = false
              state = 'providedLoaded'
            }
          "
          >{{ t('preprocess.testImagesAttachConfirm') }}</AppButton
        >
      </div>
    </dialog>
    <dialog v-if="removing" open :class="dialog" data-solid>
      <h3 :class="cardTitle">{{ t('preprocess.testImagesRemoveTitle') }}</h3>
      <p class="text-ink-soft">{{ t('preprocess.testDataRemoveDescription', experimentCount) }}</p>
      <div class="flex justify-end gap-2">
        <AppButton variant="secondary" @click="removing = false">{{
          t('common.cancel')
        }}</AppButton>
        <AppButton
          variant="danger"
          @click="
            () => {
              removing = false
              state = 'holdout'
            }
          "
          >{{ t('preprocess.testImagesRemoveConfirm') }}</AppButton
        >
      </div>
    </dialog>
    <dialog v-if="reseeding" open :class="dialog" data-solid>
      <h3 :class="cardTitle">{{ t('preprocess.reseedTitle') }}</h3>
      <p class="text-ink-soft">{{ t('preprocess.reseedDescription') }}</p>
      <div class="flex justify-end gap-2">
        <AppButton variant="secondary" @click="reseeding = false">{{
          t('common.cancel')
        }}</AppButton>
        <AppButton
          variant="danger"
          @click="
            () => {
              reseeding = false
              seed = Math.floor(Math.random() * 4e9)
            }
          "
          >{{ t('preprocess.reseedConfirm') }}</AppButton
        >
      </div>
    </dialog>
  </div>
</template>
