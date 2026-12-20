<script setup lang="ts">
/**
 * 타깃과 특성을 고르는 표 (architecture.md §8.9).
 *
 * **드롭다운 하나와 체크박스 목록을 따로 두지 않는다.** 고르는 대상이 같은 열들이고,
 * 판단 재료(자료형·결측 수·값 종류)가 그 자리에 있어야 한다 — "값이 한 종류뿐인 열을
 * 타깃으로 골랐다"가 [학습하기]를 눌러야 드러나면 안 된다.
 *
 * **판정은 여기서 하지 않는다.** `ml/selection.ts`가 만든 `ColumnPlan`을 그리기만 한다.
 * 화면이 따로 판정하면 [학습하기]가 거부하는 것과 갈린다.
 *
 * 못 고르는 것은 **이유와 함께** 꺼 둔다. 이유 없이 회색이면 학생에게 고장으로 보인다.
 */

import { useI18n } from 'vue-i18n'

import AppButton from '@/components/AppButton.vue'
import AppInput from '@/components/AppInput.vue'
import AppTable from '@/components/AppTable.vue'
import TermPopover from '@/components/TermPopover.vue'
import { useFormat } from '@/composables/useFormat'
import type { FittedColumn } from '@/ml/preprocess'
import { isLocked, lockFor, type Lock } from '@/locks'
import { columnBlocks, columnNote, type ColumnPlan } from '@/ml/selection'
import type { Preprocessing } from '@/project/schema'

const props = defineProps<{
  plan: ColumnPlan
  /**
   * 지금 과제 유형이 타깃에 요구하는 것. 없으면 요구가 없다.
   *
   * **문구가 코드에서 나온다** — `requiredTargetKind`가 주는 코드로 키를 만든다.
   * 요구를 하나 더 만드는 사람은 로케일에 문장을 함께 넣어야 화면이 말을 한다.
   */
  targetRule?: 'TARGET_NOT_NUMERIC' | undefined
  /**
   * 훈련 데이터에서 구한 열별 전처리 값 — 무엇으로 채우고 무엇을 기준으로 스케일링하는가.
   *
   * **여기서 계산하지 않는다.** `planRun`이 학습과 같은 함수로 구한 것을 받아 적기만
   * 한다 (architecture.md §9.1.3). 계획이 아직 못 섰으면 비어 있고, 그때는 이 칸이
   * 빈다 — 아직 정해지지 않은 것을 지어내지 않는다.
   */
  fitted?: ReadonlyMap<string, FittedColumn> | undefined
  /**
   * 기준을 읽는 말이 방식마다 다르다 — 평균·표준편차인지 최솟값·범위인지.
   *
   * **문구가 `훈련 데이터`라고 밝힌다.** 이 숫자는 그 열의 최솟값이 아니라 **스케일러가
   * 훈련 데이터에서 잡은 기준값**이다(§9.1.3). 그냥 `최솟값 3.2`라고 적으면 학생이
   * 열의 최솟값으로 읽고, 예측 화면이 말하는 그 특성의 값 범위와 안 맞는 것을 보고
   * 화면이 틀렸다고 여긴다 — **둘이 같아지면 그때가 데이터 누수다.**
   */
  scaling: Preprocessing['scaling']
  /** 타깃 칸의 잠금 (`@/locks`의 `targetRole`). 유형을 고르기 전이다. */
  targetLock?: Lock | undefined
  /** 인코딩을 열마다 덮어쓴 열. 그 열의 전처리 칸에 [열별 인코딩]이라고 적는다. */
  overridden: ReadonlySet<string>
}>()

const emit = defineEmits<{
  pickTarget: [name: string]
  toggleFeature: [name: string, on: boolean]
  setAllFeatures: [on: boolean]
  /** 범주형 열의 인코딩 창을 연다 (open-decisions.md 116, `ColumnEncodingDialog.vue`). */
  editEncoding: [name: string]
}>()

const { t } = useI18n()
const format = useFormat()

/**
 * 이 열에 실제로 무슨 일이 일어나는가. **결측이 없으면 채움값을 말하지 않는다** —
 * 채울 것이 없는데 값을 보여주면 그 열에도 빈 칸이 있는 것처럼 읽힌다.
 */
function effectOf(column: ColumnPlan['columns'][number]): string[] {
  /**
   * **인코딩하지 않아 빠진 열도 이 칸이 말한다** (2026-10-20, 코드 소유자). 전처리기에 안 담겨 아래 값이
   * 없으므로 이 줄이 없으면 칸이 비고, 열마다 `하지 않음`을 고른 열에서 무엇이 정해졌는지 안 보였다.
   */
  if (column.featureNote === 'notEncodable') return [t('encodingBasis.none')]
  const fitted = props.fitted?.get(column.summary.name)
  if (!fitted) return []
  const parts: string[] = []
  if (fitted.fill !== undefined && column.summary.missing > 0) {
    parts.push(
      t('preprocess.tabular.fillWith', {
        value: typeof fitted.fill === 'number' ? format.stat(fitted.fill) : fitted.fill,
      }),
    )
  }
  if (fitted.scale) {
    parts.push(
      t(`scalingBasis.${props.scaling}`, {
        center: format.stat(fitted.scale.center),
        spread: format.stat(fitted.scale.spread),
      }),
    )
  }
  /**
   * **인코딩도 이 열에 실제로 일어나는 일이다.** 스케일링 기준만 적고 이 줄을 빼 두어,
   * 미리보기에는 `동아리=음악`처럼 늘어난 열이 보이는데 그 열의 `전처리` 칸은 비어
   * 있었다 (2026-08-29 전 경로 감사).
   *
   * **원-핫은 열이 몇 개가 되는지가 학생이 알아야 하는 값이다** — 범주가 많은 열
   * 하나가 표를 수십 열로 불린다. 그 수는 훈련 데이터에서 본 범주 수와 같다
   * (`fitPreprocessor`).
   */
  if (fitted.kind === 'categorical') {
    const categories = fitted.categories
    // 인코딩은 열마다 다를 수 있다 — 전처리기가 든 그 열의 값을 쓴다 (open-decisions.md 116).
    parts.push(
      fitted.encoding === 'ordinal'
        ? t('encodingBasis.ordinal', { last: categories.length - 1 })
        : t('encodingBasis.onehot', { count: categories.length }),
    )
  }
  return parts
}

/**
 * 이 줄에 붙일 한 줄. **하나만 붙인다** — 세 줄이 겹치면 아무것도 안 읽힌다.
 *
 * **판정은 여기서 하지 않는다** (`ml/selection.ts`의 `columnNote`). 화면에 두었을 때
 * 우선순위를 통째로 뒤집어도 저장소가 조용했다 (R14-4 감사 A-4). 여기 남은 것은
 * 키를 문구로 바꾸는 일뿐이다.
 */
function noteOf(column: ColumnPlan['columns'][number]): string | null {
  const note = columnNote(column)
  if (note === null) return null
  if (note.param === 'feature') return t(note.key, { feature: column.summary.name })
  if (note.param === 'target') return t(note.key, { target: column.summary.name })
  return t(note.key)
}

/**
 * 그 한 줄의 색. **빨강은 "학습이 거부한다"는 뜻이다** (`columnBlocks`가 정한다).
 *
 * **나머지는 회색이 아니라 주의 색이다** (2026-08-31, 사용자). `columnNote`는 할 말이
 * 있을 때만 문장을 내주는데, 그 말은 전부 **거부이거나 주의**다 — *"문자 값이 든 열이라
 * 지금 설정에서는 학습에서 빠집니다"*는 학습을 막지는 않지만 **그 열이 통째로 빠진다는
 * 사실**이라 회색으로 말할 것이 아니다. 층화가 잠긴 이유를 말하는 문장과 같은 색이다.
 */
function toneOf(column: ColumnPlan['columns'][number]): string {
  return columnBlocks(column) ? 'text-danger' : 'text-caution'
}

function onFeature(name: string, event: Event): void {
  emit('toggleFeature', name, (event.target as HTMLInputElement).checked)
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <div class="flex flex-wrap items-center gap-2">
      <AppButton variant="secondary" @click="emit('setAllFeatures', true)">
        {{ t('preprocess.tabular.selectAll') }}
      </AppButton>
      <AppButton variant="secondary" @click="emit('setAllFeatures', false)">
        {{ t('preprocess.tabular.clearAll') }}
      </AppButton>
    </div>

    <!-- 이유 없이 회색이면 고장으로 본다. 푸는 카드가 바로 위에 있다. -->
    <p v-if="isLocked(props.targetLock)" class="text-caution">
      {{ t('tasks.lockedBy', { task: t('tasks.taskTypeChosen') }) }}
    </p>

    <!--
      **높이 상한이 있다** (architecture.md §8.9). 표가 전체 폭을 갖게 되면서 열이 서른
      개일 때 아래 설정 셋이 한 화면 밖으로 밀린다. 1080p에서 쓸 수 있는 높이가 900px
      남짓이고 화면 머리와 여백이 200px이라, 600px이면 다음 카드의 머리가 첫 화면에
      걸린다. 열이 적으면 상한에 안 닿으므로 그때는 아무 변화가 없다.

      **그래서 머리글을 고정한다.** 안에서 스크롤하는 동안 열 이름이 사라지면 어느 칸을
      보고 있는지 알 수 없다. `top-0`이어야 한다 — 조금이라도 띄우면 그 틈으로 아래 행이
      지나가는 것이 보인다(§8.13.1의 동작 바에서 밟은 것과 같다). 여백은 `data-table`이
      `th`에 준 안쪽 여백이 갖고, 그 바탕이 불투명해서 행을 덮는다.
    -->
    <AppTable class="lg:max-h-150">
      <thead class="sticky top-0 z-10">
        <!--
          **머리글을 눌러 설명을 연다** (§8.13, 결과 화면의 지표 머리글과 같다). 이 표는
          학생이 이 화면에서 가장 먼저 만나는 것인데 낱말 여섯이 한꺼번에 선다 — 상시
          설명을 깔지 않는 규칙(§8.7)과 부딪히지 않으려면 눌러서 여는 수밖에 없다.

          **`열 이름`에는 안 붙는다.** 설명할 것이 "학생 파일의 첫 줄에서 온 이름"뿐이라,
          붙이면 머리글 일곱이 전부 눌리는 것이 되어 정작 설명이 필요한 칸이 묻힌다.
        -->
        <tr>
          <!--
            **타깃을 안 쓰는 유형에서는 이 칸이 통째로 없다** (§8.9). 잠그기만 하면
            남아 있는 라디오가 "군집화에도 타깃이 있다"고 가르친다. 판정은 계획이
            들고 온다 — 이 표는 과제 유형을 모른다.
          -->
          <th v-if="props.plan.usesTarget">
            <TermPopover
              :title="t('preprocess.tabular.roleTarget')"
              :body="t('columnHelp.target')"
            />
          </th>
          <th>
            <TermPopover
              :title="t('preprocess.tabular.roleFeature')"
              :body="t('columnHelp.feature')"
            />
          </th>
          <!--
            **이름 칸이 남는 폭을 전부 가진다.** 안 그러면 숫자 세 칸이 자리를 나눠 갖고
            열 이름이 글자마다 줄바꿈된다 — 사유가 붙은 줄에서 특히 그렇다.
          -->
          <th class="w-full">{{ t('data.tabular.columnName') }}</th>
          <th>
            <TermPopover :title="t('data.tabular.kind')" :body="t('columnHelp.kind')" />
          </th>
          <!--
            **숫자 열의 머리는 한 줄이다** (2026-10-01, 코드 소유자). 데이터 요약
            (`data/ColumnInspector.vue`)은 줄을 바꾸게 두지만 여기서는 안 된다 — 이 표는 이름 칸이
            `w-full`이라 나머지 칸이 최소 폭으로 줄고, 줄을 바꿀 수 있는 머리의 최소 폭은 가장 긴
            낱말이라 **화면이 넓어도 낱말마다 꺾였다.** 휴대폰에서 아끼는 폭도 없다 — 한 줄인
            `전처리` 칸이 이미 표를 가로로 넘치게 한다. 사람 확인(브라우저).
          -->
          <th>
            <TermPopover :title="t('data.tabular.missing')" :body="t('columnHelp.missing')" />
          </th>
          <th>
            <TermPopover :title="t('data.tabular.unique')" :body="t('columnHelp.unique')" />
          </th>
          <!-- 훈련 데이터에서 구한 값이라 계획이 서야 채워진다. 그전에는 빈 칸이다. -->
          <th class="whitespace-nowrap">
            <TermPopover :title="t('preprocess.tabular.effect')" :body="t('columnHelp.effect')" />
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="column in props.plan.columns" :key="column.summary.name">
          <td v-if="props.plan.usesTarget">
            <!--
              **열의 사정으로는 잠그지 않는다. 사유는 고른 뒤에 줄이 말한다** (open-decisions.md "타깃의
              자료형 문제는 고르는 것을 막지 않고 말한다"). 잠기는 것은 유형을 고르기
              전뿐이다(`open-decisions.md` 126). 거부는 학습이 한다 — `planRun`이 `TARGET_NOT_NUMERIC`으로 계획에서 막는다.
            -->
            <!--
              **누르는 자리는 상자가 아니라 칸이다** (2026-10-01 브라우저 실측). 입력은 16px인데
              라벨로 안 감싸서 휴대폰에서 그 16px만 눌렸다 — 표 하나에 29개였다. 라벨이 44px를
              갖고, 바깥 여백을 음수로 덜어 줄 높이는 그대로다. 사람 확인(브라우저).
            -->
            <label class="-m-2.5 flex size-11 cursor-pointer items-center justify-center">
              <AppInput
                type="radio"
                class="size-4 shrink-0 accent-brand"
                :checked="column.role === 'target'"
                :lock="props.targetLock"
                :aria-label="column.summary.name"
                @change="emit('pickTarget', column.summary.name)"
              />
            </label>
          </td>
          <td>
            <label class="-m-2.5 flex size-11 cursor-pointer items-center justify-center">
              <AppInput
                type="checkbox"
                class="size-4 shrink-0 accent-brand"
                :checked="column.featureChosen"
                :lock="lockFor('featureRole', { column })"
                :aria-label="column.summary.name"
                @change="onFeature(column.summary.name, $event)"
              />
            </label>
          </td>
          <td class="w-full">
            <span class="block font-bold text-ink">{{ column.summary.name }}</span>
            <span v-if="noteOf(column)" class="block" :class="toneOf(column)">
              {{ noteOf(column) }}
            </span>
          </td>
          <td class="whitespace-nowrap">{{ t(`columnKind.${column.summary.kind}`) }}</td>
          <td class="whitespace-nowrap">{{ format.count(column.summary.missing) }}</td>
          <td class="whitespace-nowrap">{{ format.count(column.summary.unique) }}</td>
          <td class="whitespace-nowrap text-ink-soft">
            <span v-for="part in effectOf(column)" :key="part" class="block">{{ part }}</span>
            <!--
              **범주형 특성 열에만 선다** (open-decisions.md 116). 표에 칸을 더하지 않고 이 칸에서 창을
              연다 — 인코딩은 이 칸이 이미 말하는 것이다. 덮어쓴 열은 말로 표시한다 — 굵기로 가르려
              했더니 버튼이 원래 굵어서 모든 열이 같아 보였다(2026-10-20 브라우저 실측).
            -->
            <span
              v-if="props.overridden.has(column.summary.name)"
              class="block font-bold text-brand"
            >
              {{ t('preprocess.tabular.columnOverrides') }}
            </span>
            <AppButton
              v-if="column.role === 'feature' && column.summary.kind === 'categorical'"
              class="mt-1"
              variant="secondary"
              @click="emit('editEncoding', column.summary.name)"
            >
              {{ t('preprocess.tabular.changeEncoding') }}
            </AppButton>
          </td>
        </tr>
      </tbody>
    </AppTable>

    <!--
      이 유형이 타깃에 요구하는 것. 줄마다 붙이면 표가 사유로 뒤덮인다.
      **잠그는 대신 여기서 미리 말한다** — 고르기 전에 읽고, 고른 뒤에는 그 줄이 말한다.
    -->
    <p v-if="props.targetRule" class="text-base text-ink-soft">
      {{ t(`preprocess.tabular.targetRule.${props.targetRule}`) }}
    </p>
  </div>
</template>
