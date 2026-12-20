<script setup lang="ts">
/**
 * 추가한 모델들. **(모델, 실행 방법) 쌍으로 쌓인다** (mlpx-spec.md §3).
 *
 * 체크박스 목록이 아닌 이유는 **같은 모델을 실행 방법만 바꿔 여러 번 담을 수 있어야
 * 하기 때문이다.** "순수 JS 결정 트리 + scikit-learn 결정 트리"를 한 실험에 나란히 놓고
 * 숫자가 왜 다른지 보는 것이 이 도구가 줄 수 있는 가장 좋은 수업 장면인데, 체크박스로는
 * 그 줄이 하나밖에 안 생긴다.
 *
 * **손잡이 서술은 `ml/hyperparams.ts`에서 온다.** 엔진 본체를 거치지 않는다 — 그러면
 * ml.js가 통째로 첫 화면 번들에 딸려 온다(`engines/mljs-params.ts`). 그리고 서술은
 * **줄마다의 실행 방법**으로 찾는다. ml.js는 `maxDepth`, sklearn은 `max_depth`라
 * 어휘가 다르므로 줄이 다르면 손잡이도 다르다.
 *
 * **학습이 도는 동안에는 이 목록이 상태판이 된다** (§8.17). 줄마다 대기·학습 중·완료·실패를
 * 보인다 — 끝난 개수만으로는 **어느 모델이 오래 걸리는지 알 수 없고**, 그러면 학생이 모델을
 * 하나씩 빼 가며 범인을 찾게 된다. 상태는 워커가 말한 것만 쓴다(`ml/training-status.ts`).
 */

import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import AppBadge from '@/components/AppBadge.vue'
import AppButton from '@/components/AppButton.vue'
import AppField from '@/components/AppField.vue'
import AppInput from '@/components/AppInput.vue'
import AppPanel from '@/components/AppPanel.vue'
import { lockReasons, type Lock, type LockReason } from '@/locks'
import { outOfRange, parametersFor, type HyperparameterSpec } from '@/ml/hyperparams'
import type { ChosenModel } from '@/ml/selection'
import { elapsedOf, type Elapsed, type Estimate } from '@/ml/estimate'
import type { ModelStatus } from '@/ml/training-status'
import type { Settings } from '@/project/schema'
import { wizardTitle } from '@/step-wizard'

const props = defineProps<{
  chosen: readonly ChosenModel[]
  values: Settings['hyperparameters']
  /**
   * 줄마다의 상태. **자리가 `chosen`과 같다.** 학습이 안 돌면 비어 있고, 그때는 아무
   * 줄에도 상태가 안 붙는다.
   */
  statuses: readonly (ModelStatus | null)[]
  /**
   * 줄마다의 잠금. **자리가 `chosen`과 같다** (`@/locks`의 `chosenModel` → `ml/selection.ts`의
   * `chosenModelBlocks`). 유형을 바꿔도 줄을 지우지 않고 여기서 잠근다
   * (`open-decisions.md` 55 *"끄지 않고 잠근다"*). **이유는 잠금이 든다** — 이 부품이 이유를 따로
   * 받으면 잠금과 문장이 갈릴 자리가 생긴다(결정문 65의 감사가 찾은 옆길이 이 자리였다).
   */
  locks: readonly Lock<LockReason<'chosenModel'>>[]
  /**
   * 줄마다의 학습 예상 시간. **자리가 `chosen`과 같다** (`ml/estimate.ts`).
   *
   * 누르기 **전에** 알아야 하는 값이라 결과 화면이 아니라 여기 있다. 학생이 알아야 하는
   * 것은 "몇 초인가"가 아니라 **"지금 눌러도 되는 일인가"**다.
   */
  estimates: readonly Estimate[]
  /** 학습이 도는 중인가. 도는 동안에는 이 목록을 못 고친다 (TrainView의 같은 판단). */
  running: boolean
  /**
   * 모델마다 언제 시작했나(`performance.now()`). **자리가 `chosen`과 같다.**
   * 안 시작했으면 `null`이다 (`composables/useTraining.ts`).
   */
  startedAt: readonly (number | null)[]
  /** 같은 시계의 지금. **도는 동안에만 흐른다.** */
  now: number
}>()

const emit = defineEmits<{
  remove: [index: number]
  setParam: [algorithm: string, runtime: string, name: string, value: number | undefined]
}>()

const { t } = useI18n()

function specsOf(row: ChosenModel): readonly HyperparameterSpec[] {
  return parametersFor(row.runtime, row.algorithm)
}

/**
 * 상태마다의 색과 문구 (§8.17). **표 하나로 둔다** — 템플릿에서 조건을 조립하면 상태가
 * 하나 늘 때마다 마크업이 길어지고 그 조건을 아무도 안 본다 (§10.1).
 *
 * **색만으로 말하지 않는다.** 테두리 색은 훑을 때 먼저 보이는 것이고, 무엇인지 말하는
 * 것은 언제나 글자다 — 색각 이상이 있는 학생과 흑백으로 인쇄한 교사에게 색은 아무 말도
 * 안 한다.
 */
/**
 * 상태 하나의 색. **왼쪽 띠와 배지가 짝이다** (`architecture.md` §8.17).
 *
 * **배지는 옅은 면(`*-soft`)이 아니라 진한 면에 반전 글자다** (2026-09-01, 코드 소유자).
 *
 * **옅은 면으로는 두 배색 다 안 보였다.** 어두운 쪽에서 `brand-soft`는 카드 면과 대비가
 * **1.09**였다 — `학습 중`이 사실상 안 읽혔다. 밝은 쪽도 옅기는 마찬가지였다.
 *
 * **`*-soft`를 진하게 만드는 것으로는 못 고친다** (한 번 그렇게 고쳤다가 되돌렸다).
 * 그 토큰은 **여러 자리가 함께 쓴다** — 끌어다 놓는 자리의 강조, 고른 실험 카드, 고른
 * 표 줄, 결과 판의 머리. 배지 하나를 위해 올리면 **그 전부가 함께 물든다.**
 *
 * **실측** (면-표면 대비 / 글자 대비):
 *
 * | | 밝은 배색 | 어두운 배색 |
 * |---|---|---|
 * | `brand` | 6.29 / 6.29 | 4.90 / 5.98 |
 * | `positive` | 5.48 / 5.48 | 7.61 / 9.29 |
 * | `danger` | 4.70 / 4.70 | 5.44 / 6.63 |
 *
 * 여섯 칸이 전부 4.5를 넘는다 — **옅은 면으로는 어느 쪽도 그 근처에 못 갔다.**
 */
const STATUS_TONE: Readonly<Record<ModelStatus, { accent: string; badge: string; key: string }>> = {
  /**
   * **대기만 조용하다.** 아무 일도 안 일어난 상태라 물러나 있는 것이 맞다 — 넷이 다
   * 진하면 무엇이 지금 도는지가 안 보인다.
   */
  waiting: {
    accent: 'border-l-line-strong',
    badge: 'bg-surface-sunken text-ink-soft',
    key: 'train.modelWaiting',
  },
  /**
   * **준비도 도는 것이다.** 그래서 색은 `running`과 같고 글자만 다르다 — 학생이 봐야 할
   * 것은 *"이 줄이 지금 내 차례다"*이고, 그 자리에서 무엇을 기다리는지가 글자다.
   *
   * **색까지 가르지 않는 이유**는 준비가 학습의 앞 국면이지 다른 일이 아니어서다. 색을
   * 더 두면 학생은 상태가 여섯이라고 읽는다.
   *
   * **글자는 둘로 가른다.** 27.3MB를 받는 것과 그것을 세우는 것은 **기다리는 길이가
   * 다르고**(회선이 느린 교실에서는 앞이 압도적이다), 학생이 *"내 인터넷이 느린가"*와
   * *"원래 이만큼 걸리나"*를 갈라 읽을 수 있어야 한다.
   */
  downloading: {
    accent: 'border-l-brand',
    badge: 'bg-brand text-ink-invert',
    key: 'train.modelDownloading',
  },
  starting: {
    accent: 'border-l-brand',
    badge: 'bg-brand text-ink-invert',
    key: 'train.modelStarting',
  },
  running: {
    accent: 'border-l-brand',
    badge: 'bg-brand text-ink-invert',
    key: 'train.modelRunning',
  },
  done: {
    accent: 'border-l-positive',
    badge: 'bg-positive text-ink-invert',
    key: 'train.modelDone',
  },
  failed: {
    accent: 'border-l-danger',
    badge: 'bg-danger text-ink-invert',
    key: 'train.modelFailed',
  },
}

/**
 * 이 줄의 상태. **없으면 null이다** — 학습이 안 도는 동안이거나, 목록과 보고가 어긋난
 * 경우다. 없는 것을 `대기`로 지어내지 않는다: 안 도는 목록의 모든 줄에 `대기`가 붙으면
 * 그건 상태가 아니라 장식이다.
 */
const rows = computed(() =>
  props.chosen.map((row, index) => {
    const status = props.statuses[index] ?? null
    const lock = props.locks[index]
    const reasons = lockReasons(lock)
    // **범위를 벗어난 손잡이를 줄마다 한 번만 센다.** 템플릿에서 부르면 손잡이 칸마다
    // `outOfRange` 전체가 다시 돈다 — 모델이 스물이면 곱해진다 (V11 R5 C-3).
    return {
      row,
      index,
      tone: status ? STATUS_TONE[status] : null,
      /**
       * **끝난 줄에는 안 적는다.** 예상은 앞으로 걸릴 시간인데 이미 끝난 줄에 남아
       * 있으면 그 자리가 거짓말을 한다 — 학습 중에 예상을 통째로 숨겼던 원래 이유가
       * 이것이었다(2026-09-01에 그 규칙을 좁혔다).
       */
      // **잠긴 줄은 학습에 안 들어가므로 예상도 없다** — 걸릴 시간을 말하면 돌 것처럼 읽힌다.
      showsEstimate: reasons.length === 0 && status !== 'done' && status !== 'failed',
      reasons,
      lock,
      outOfRangeNames: violated(row),
      estimateText: estimateTextOf(props.estimates[index] ?? { kind: 'unknown' }),
    }
  }),
)

/**
 * 예상 시간을 문장으로. **키를 조립하지 않는다** — 종류 이름을 키 뒤에 이어 붙이면
 * 어느 키가 실제로 불리는지 검사가 못 세고, 안 불리는 키가 남아도 아무도 모른다
 * (`locales.spec.ts`의 짝 규칙).
 *
 * **짧아도 빈칸으로 두지 않는다.** 빈칸이면 "빠른 것"과 "못 재는 것"이 화면에서 같은
 * 모양이 되고, 학생은 그 자리를 보고 어느 쪽인지 알 수 없다.
 */
/**
 * 줄마다의 경과 시간. **`rows`와 나눠 둔다** (2026-09-01 R18 감사 C-4).
 *
 * 시계는 250ms마다 흐르는데, 이것이 `rows` 안에 있으면 **그때마다 `violated()`(손잡이
 * 범위 전수)와 예상 시간 문구까지 통째로 다시 돈다** — 바로 그 자리에 *"줄마다 한 번만
 * 센다"*는 최적화 주석이 있다(V11 R5 C-3). 갈라 두면 시계가 흔드는 것은 산술 몇 줄뿐이다.
 *
 * **도는 줄에서만 흐른다.** 끝난 줄과 대기 줄은 `hidden`이다.
 */
const clocks = computed<readonly ({ minutes: string; seconds: string } | null)[]>(() =>
  props.chosen.map((_row, index) => {
    /**
     * **준비하는 동안에도 흐른다** (2026-09-19). 학생이 기다리는 시간은 27.3MB를 받는
     * 시간까지이고, 그 자리에서 시계가 멈춰 있으면 **아무 일도 안 일어나는 것처럼
     * 보인다** — 이 시계를 넣은 이유가 정확히 그 오해를 막는 것이었다.
     */
    const ticking =
      props.statuses[index] === 'running' ||
      props.statuses[index] === 'downloading' ||
      props.statuses[index] === 'starting'
    const startedAt = ticking ? (props.startedAt[index] ?? null) : null
    const shown: Elapsed = elapsedOf(startedAt, props.now)
    // **화면이 쓸 모양으로 준다.** `Elapsed`를 그대로 내보내면 템플릿이 갈래를 좁히지
    // 못해 캐스트가 생긴다 — 좁히는 일은 좁힐 수 있는 곳에서 한다.
    return shown.kind === 'shown' ? { minutes: shown.minutes, seconds: shown.seconds } : null
  }),
)

function estimateTextOf(estimate: Estimate): string {
  if (estimate.kind === 'unknown') return t('train.estimateUnknown')
  const key = estimate.kind === 'minutes' ? 'train.estimate.minutes' : 'train.estimate.seconds'
  return t(key, { value: estimate.value })
}

/**
 * 칸에 보일 값. **저장된 값이 없으면 기본값을 보여준다.**
 *
 * 빈 칸으로 두면 학생은 자기 모델이 무엇으로 도는지 알 수 없다. 파일에는 여전히
 * 아무것도 안 적힌다 — 손대야 적힌다.
 */
function valueOf(row: ChosenModel, spec: HyperparameterSpec): number {
  const stored = props.values[row.algorithm]?.[row.runtime]?.[spec.name]
  return typeof stored === 'number' && Number.isFinite(stored) ? stored : spec.default
}

/** 지금 눈금 밖인 손잡이들. 학습이 거부하는 것과 같은 함수로 판정한다. */
function violated(row: ChosenModel): ReadonlySet<string> {
  const specs = specsOf(row)
  const values = Object.fromEntries(specs.map((spec) => [spec.name, valueOf(row, spec)]))
  return new Set(outOfRange(specs, values).map((violation) => violation.name))
}

/**
 * 칸을 고친 결과를 올려보낸다.
 *
 * 비우면 `undefined`다 — "기본값으로 돌려 달라"는 뜻이고, 빈 값을 적어 두면 파일에는
 * 값이 있는데 엔진은 기본값으로 도는 상태가 된다.
 *
 * **정수 자리는 여기서 반올림한다.** 학습 직전에 확정하면 화면에 2.5가 떠 있는 채로
 * 3으로 돌게 되고, 학생이 보는 값과 도는 값이 갈린다.
 */
/**
 * **칸을 저장된 값으로 다시 쓴다** (`architecture.md` §8.15.1).
 *
 * 여기는 값을 그대로 올려보내지 않고 **고쳐서** 올려보낸다 — 빈 칸은 기본값으로
 * 되돌리고, 정수 눈금이면 반올림한다. 그래서 저장된 값과 칸의 값이 갈릴 수 있다.
 * `3.7`을 치면 파일에는 `4`가 들어가는데 칸에는 `3.7`이 남아 있었고, 학생이 다시
 * 손대기 전까지 화면이 계속 거짓말했다 — **숫자 칸에는 "한 번 더 누르면 맞아진다"가
 * 없다** (2026-08-12 감사 B-3이 표본 뽑기에서 같은 결함을 잡았고, 검사를 넓히자
 * 이 자리가 함께 나왔다).
 */
function onParam(row: ChosenModel, spec: HyperparameterSpec, event: Event): void {
  const input = event.target as HTMLInputElement
  const raw = input.value.trim()
  if (raw === '') {
    emit('setParam', row.algorithm, row.runtime, spec.name, undefined)
    // 비우면 기본값으로 돌아간다. 그 값을 칸이 보여야 학생이 무엇이 먹히는지 안다.
    input.value = String(valueOf(row, spec))
    return
  }
  const value = Number(raw)
  if (!Number.isFinite(value)) {
    input.value = String(valueOf(row, spec))
    return
  }
  const next = spec.integer ? Math.round(value) : value
  emit('setParam', row.algorithm, row.runtime, spec.name, next)
  input.value = String(next)
}
</script>

<template>
  <!--
    **담은 목록은 자기 카드다** (#52 목업). 학습이 도는 동안 이 목록이 상태판이 되므로(§8.17) 고르는 카드와
    갈라 두고, 넓으면 두 열로 선다. 같은 줄 카드는 옆 카드 높이에 맞춰 늘어난다(격자의 기본 stretch).
    제목 줄의 개수는 **제목 바로 옆이다** — 목록 끝에 두면 추가한 모델이 많을 때 화면 밖으로 나간다.
  -->
  <AppPanel class="min-w-0">
    <div class="flex flex-wrap items-center justify-between gap-3 card-head">
      <h3 v-if="wizardTitle === undefined" class="text-xl leading-tight font-bold">
        {{ t('train.chosenTitle') }}
      </h3>
      <span v-if="props.chosen.length > 0" class="-my-1 text-ink-soft">{{
        t('train.modelSummary', props.chosen.length)
      }}</span>
    </div>
    <!-- **빈 자리는 점선 상자다** (redesign-candidates/APPROVED.md 2026-12-17, 모델 선택 카드의 빈 자리와 같은 모양). -->
    <p
      v-if="props.chosen.length === 0"
      class="rounded-panel border-2 border-dashed border-line-strong bg-surface px-6 py-12 text-center text-ink-soft break-keep"
    >
      {{ t('train.noModelChosen') }}
    </p>

    <ul v-if="props.chosen.length > 0" class="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <!--
        **왼쪽 굵은 선이 상태다** (§8.17). 학습이 안 도는 동안에도 두께는 그대로 두고
        색만 옅게 한다 — 도는 순간 선이 생기면 목록 전체가 4px 밀린다.
      -->
      <li
        v-for="{
          row,
          index,
          tone,
          outOfRangeNames,
          estimateText,
          showsEstimate,
          reasons,
          lock,
        } in rows"
        :key="`${row.algorithm}:${row.runtime}:${index}`"
        data-kind="inner"
        class="flex min-w-0 flex-col gap-4 rounded-panel border border-l-4 border-line bg-surface p-4 ink-trim"
        :class="tone ? tone.accent : 'border-l-line'"
      >
        <!--
          **이름·상태·학습할 곳·시간이 한 줄에서 함께 접힌다.** `ml-auto`가 시간을 오른쪽으로 밀어,
          자리가 남으면 줄마다 같은 자리에 서고 모자라면 제 줄로 내려가 거기서 오른쪽에 선다.

          **예상 시간은 끝난 줄에서만 사라진다** — 앞으로 걸릴 시간이 이미 끝난 줄에 남으면 거짓말이다.
          **경과 시간은 도는 줄에만, 문턱을 넘긴 뒤에만 나온다** — 올라가는 숫자가 곧 *"안 멈췄다"*는
          신호다 (`limits.ts`의 `TRAINING_ELAPSED_VISIBLE_AFTER_MS`).

          **도는 동안에는 뺄 수 없다.** 실험은 [학습하기]를 누른 순간의 스냅샷으로 도므로 지금 빼도 도는
          것은 안 바뀐다 - 뺄 수 있게 두면 화면이 지금 무엇이 도는지에 대해 거짓말을 하게 된다
          (TrainView의 같은 판단).
        -->
        <!--
          **[제거]는 오른쪽 위에 고정이다** (코드 소유자 결정). 접히는 것은 왼쪽 묶음뿐이다 —
          모델 이름, 그 아래(자리가 있으면 옆) 학습 환경·상태, 그 옆이나 아래 시간 순이다.
          시간을 [제거]와 묶어 두면 시간이 있는 카드와 없는 카드에서 [제거]의 높이가 갈렸다.
        -->
        <div class="flex items-start gap-x-4">
          <div class="flex min-w-0 flex-1 flex-col gap-y-2">
            <span class="font-bold">{{ t(`algorithms.${row.algorithm}`) }}</span>

            <span class="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span v-if="tone" class="rounded-field px-2 py-0.5 font-bold" :class="tone.badge">
                {{ t(tone.key) }}
              </span>

              <AppBadge>{{ t(`runtimes.${row.runtime}`) }}</AppBadge>

              <span
                v-if="clocks[index] !== null || showsEstimate"
                class="flex items-baseline gap-x-3 text-ink-soft"
              >
                <span v-if="clocks[index]" class="tabular-nums" aria-live="off">
                  {{ t('train.elapsed', clocks[index]!) }}
                </span>
                <span v-if="showsEstimate">{{ estimateText }}</span>
              </span>
            </span>
          </div>

          <span v-if="!props.running" class="-my-1 shrink-0">
            <AppButton variant="ghost" @click="emit('remove', index)">
              {{ t('train.removeModel') }}
            </AppButton>
          </span>
        </div>

        <!--
          **잠긴 줄의 손잡이는 값을 보이되 고칠 수 없다** (`open-decisions.md` 55, R38-D55 B-3).
          학습이 그 줄을 무시하는데 고치게 두면 화면이 거짓말을 한다. **지우지는 않는다** —
          유형을 되돌리면 그 값으로 돈다. `readonly`인 이유는 §8.9.1.1과 같다(값이 읽혀야 한다).
        -->
        <div
          v-if="specsOf(row).length > 0 && !props.running"
          data-kind="inner"
          class="flex flex-col gap-4 rounded-panel border border-line bg-surface-sunken p-4 ink-trim"
        >
          <details>
            <summary class="-my-1 cursor-pointer font-bold">
              {{ t('train.tuning') }}
            </summary>

            <!-- 바깥이 두 열(xl)이면 카드가 좁아 한 열로 돌아간다 — 두 열을 고집하면 입력 칸이 옆 칸을 덮었다. -->
            <div class="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-1 3xl:grid-cols-2">
              <AppField
                v-for="spec in specsOf(row)"
                :key="spec.name"
                :label="t(`hyperparams.${spec.name}`)"
                :hint="t('train.range', { min: spec.min, max: spec.max })"
                :error="outOfRangeNames.has(spec.name) ? t('train.outOfRange') : undefined"
              >
                <template #default="field">
                  <AppInput
                    v-bind="field"
                    type="number"
                    class="w-full max-w-40 rounded-field border border-line-strong bg-surface px-2 py-1"
                    readable
                    :lock="lock"
                    :value="valueOf(row, spec)"
                    :min="spec.min"
                    :max="spec.max"
                    :step="spec.step"
                    @change="onParam(row, spec, $event)"
                  />
                </template>
              </AppField>
            </div>
          </details>
        </div>

        <!--
          **잠긴 이유는 줄 안에 선다** (`open-decisions.md` 55). 유형을 바꾸면 줄이 사라지던 자리다 —
          이제 줄은 남고, 왜 이번 학습에 안 들어가는지와 유형을 되돌리면 다시 들어간다는 것이 여기서 보인다.
          **안내는 카드 맨 아래, 하이퍼파라미터 조정 뒤다** — 이름 줄과 조정 사이에는 아무것도 두지 않는다
          (코드 소유자 결정, redesign-candidates/APPROVED.md 2026-12-17).
        -->
        <p v-for="reason in reasons" :key="reason" class="text-caution">
          {{ t(`client.${reason}`) }}
        </p>
      </li>
    </ul>
  </AppPanel>
</template>
