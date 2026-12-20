<script setup lang="ts">
/**
 * 지금 이 프로젝트가 무엇인지. 언제 만들었고, 무슨 데이터가 몇 줄이고, 무엇을
 * 예측하려 하고, 모델이 몇 개 나왔는가.
 *
 * **두 곳이 같은 것을 본다** — 대시보드 오른쪽 열과 점검 화면.
 * 한 벌로 두는 이유는 뻔하다. 두 벌이면 한쪽만 고쳐지고, 학생은 같은 프로젝트가
 * 자리마다 다르게 보이는 화면을 갖게 된다.
 *
 * **여기는 "지금 할 일"을 말하는 자리가 아니다.** 그건 대시보드 왼쪽 열이 한다.
 * 두 군데서 재촉하면 학생은 어느 쪽을 따라야 하는지 모른다.
 */

import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import { useFormat } from '@/composables/useFormat'
import { dataKindFor } from '@/data/kinds'
import { needsSizeWarning } from '@/project/file-size'
import { PROJECT_FILE_WARN_BYTES } from '@/limits'
import { runCountOf } from '@/project/facts'
import type { ProjectFile } from '@/project/format'
import { totalBytes } from '@/project/storage'

/**
 * **파일은 받는다.** 스토어를 직접 읽고 있었고, 그래서 스토어가 없는 화면(점검)에서는
 * 이 카드가 통째로 비었다 — 교사가 제출물에서 가장 먼저 보는 줄들이 그것이다
 * (open-decisions.md "점검은 읽기 전용 열람기다").
 */
/**
 * **`late`는 판정을 받기만 한다** (open-decisions.md 121). 점검 화면이 교사의 마감으로 가른
 * 결과이고, 학생 화면은 안 넘기므로 늘 거짓이다 — 여기서 판단을 만들지 않는다.
 */
const props = withDefaults(
  defineProps<{ file: ProjectFile; withName?: boolean; late?: boolean }>(),
  { withName: false, late: false },
)

const { t } = useI18n()
const format = useFormat()

/**
 * 보여줄 값들. **문서에서 읽기만 한다** — 여기서 판단을 만들지 않는다.
 *
 * 표의 크기는 정본 CSV를 파싱해서 센다. 저장해 둔 숫자가 아니라 실제 바이트에서
 * 세는 이유는, 파일을 손으로 고친 남의 프로젝트에서도 맞아야 하기 때문이다.
 */
const kind = computed(() => dataKindFor(props.file.document.manifest.dataType))

const info = computed(() => {
  const file = props.file
  const { manifest, settings, runs } = file.document

  return {
    manifest,
    /**
     * **저장이 세는 것과 같은 함수다** (`project/storage.ts`의 `totalBytes`). 여기서
     * 따로 세고 있었고 사진과 임베딩이 빠져 있어서, 이미지 프로젝트는 사진 200장을
     * 들고도 `0byte`라고 말했다.
     */
    bytes: totalBytes(file),
    /**
     * **번역된 이름이다. 등록부 id가 아니다.** `decision_tree`가 그대로 뜨고 있었다 -
     * 화면에 나가는 모든 알고리즘 이름은 `algorithms.*`를 지난다(결과·예측 화면이 이미
     * 그렇게 하고 있고, 여기만 빠져 있었다).
     *
     * 등록부에 없는 id면 `t()`가 키를 그대로 돌려준다. 그대로 둔다 - 남의 파일에서
     * 온 모르는 모델이고, 모르는 것을 아는 척하는 것보다 낫다(§8.13의 모르는 경로와
     * 같은 판단이다).
     */
    algorithms: settings.selectedAlgorithms.map((one) => t(`algorithms.${one.algorithm}`)),
    runs: runCountOf(runs.experiments),
  }
})
</script>

<template>
  <div>
    <!-- **자르지 않고 접는다.** 휴대폰의 툴바에서 잘린 이름을 끝까지 읽는 자리다 (`open-decisions.md` 127). -->
    <h2 v-if="props.withName" class="mb-3 font-bold wrap-anywhere">{{ info.manifest.name }}</h2>

    <!--
      **이름은 한 줄, 값은 오른쪽이다.** 목록이 좁아지면 이름이 접히고 접힌 값만 왼쪽에
      서서 줄마다 값의 시작점이 달라진다. 이름은 짧은 우리 문구라 안 접고
      (`whitespace-nowrap`), 값은 접히더라도 오른쪽 끝에 맞춘다. 사람 확인(브라우저).
    -->
    <dl class="flex flex-col gap-1.5">
      <div class="flex justify-between gap-4">
        <dt class="shrink-0 font-bold whitespace-nowrap text-ink-soft">{{ t('meta.taskType') }}</dt>
        <!-- 아직 안 골랐으면 없는 것이 맞다. 기본값을 보여주면 고른 것처럼 읽힌다. -->
        <dd class="text-right">
          {{
            info.manifest.taskType === undefined
              ? t('meta.none')
              : t(`taskTypes.${info.manifest.taskType}`)
          }}
        </dd>
      </div>

      <!--
        **무엇을 셀지 이 화면이 모른다** (architecture.md §9.3.2). 여기 파일 이름·행·열·
        타깃·특성이 박혀 있었고, 이미지 프로젝트는 그 다섯 줄이 전부 `없음`·`0개`로
        떴다 — 없는 것이 아니라 **애초에 그 종류에 없는 항목**인데 "아직 안 골랐다"로
        읽힌다.
      -->
      <component :is="kind.summaryRows" v-if="kind" :file="props.file" />

      <!--
        **모델은 한 줄에 하나다.** 쉼표로 이어 잘라 두면 좁은 폭에서 뒤의 모델이 볼 방법 없이
        숨는다. 이름 하나가 `K-최근접 이웃(KNN)`처럼 띄어쓰기를 품어서, 이어 쓴 채로 접게 두면
        이름 가운데서 줄이 갈린다.
      -->
      <div class="flex justify-between gap-4">
        <dt class="shrink-0 font-bold whitespace-nowrap text-ink-soft">
          {{ t('meta.algorithms') }}
        </dt>
        <dd v-if="info.algorithms.length === 0" class="text-right">{{ t('meta.none') }}</dd>
        <dd v-else class="flex min-w-0 flex-col items-end gap-1.5 text-right">
          <span v-for="(name, index) in info.algorithms" :key="index">{{ name }}</span>
        </dd>
      </div>

      <div class="flex justify-between gap-4">
        <dt class="shrink-0 font-bold whitespace-nowrap text-ink-soft">{{ t('meta.runs') }}</dt>
        <dd class="tabular-nums">{{ t('meta.countUnit', info.runs) }}</dd>
      </div>

      <div class="mt-2 flex justify-between gap-4 border-t border-line pt-2">
        <dt class="shrink-0 font-bold whitespace-nowrap text-ink-soft">{{ t('meta.created') }}</dt>
        <dd class="text-right">{{ format.dateTime(info.manifest.createdAt) }}</dd>
      </div>

      <div class="flex justify-between gap-4">
        <dt class="shrink-0 font-bold whitespace-nowrap text-ink-soft">{{ t('meta.updated') }}</dt>
        <dd class="text-right" :class="props.late ? 'font-bold text-danger' : ''">
          {{ format.dateTime(info.manifest.updatedAt) }}
        </dd>
      </div>
      <div class="flex justify-between gap-4">
        <dt class="shrink-0 font-bold whitespace-nowrap text-ink-soft">{{ t('meta.size') }}</dt>
        <dd :class="needsSizeWarning(info.bytes) ? 'font-bold text-caution' : ''">
          {{ format.bytes(info.bytes) }}
        </dd>
      </div>
    </dl>

    <!--
      **상태 표시줄 팝오버와 같은 문장이다.** 두 화면이 같은 사실을 다르게 말하면 학생은
      자리마다 다른 프로젝트를 보게 된다 (이 파일 머리말).
    -->
    <p v-if="needsSizeWarning(info.bytes)" class="mt-3 leading-relaxed text-caution">
      {{ t('meta.sizeWarning', { limit: format.bytes(PROJECT_FILE_WARN_BYTES) }) }}
    </p>
  </div>
</template>
