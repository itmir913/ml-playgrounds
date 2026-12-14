<script setup lang="ts">
/**
 * **무결성 판** — 이 파일이 학생의 마지막 저장 뒤에 바뀌었는가 (mlpx-spec.md §7.2).
 *
 * **층 셋 중 둘만 여기 있다** (open-decisions.md "점검은 읽기 전용 열람기다"). 엔트리별
 * 해시와 파일 전체 해시가 이 판의 몫이고, 재실행 대조는 다음 판이다. **셋째 층 — 수거
 * 시점의 해시 기록 — 은 앱 밖이고 그것이 설계다**: 교사가 `certutil`/`Get-FileHash`로
 * 우리 도구 없이 계산한다. 그러므로 **이 판이 답하지 못하는 것이 하나 있다** — 파일이
 * 수거된 뒤에 바뀌었는가. 그 한 줄을 화면이 스스로 말한다.
 *
 * **접히는 것은 학생에 대한 독립성이 아니라 우리 구현에 대한 독립성이다.** 이 계산은
 * 교사 브라우저에서 돌고 학생은 거기 못 닿는다.
 *
 * **어긋난 엔트리만 펼친다.** 서른 개를 훑는 교사에게 `그대로`인 줄 스물아홉은 소음이고,
 * 신호는 "무엇이 달라졌는가" 하나다 (`entries`에는 `UNCHANGED`도 들어 있다).
 */

import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import AppBadge from '@/components/AppBadge.vue'
import AppPanel from '@/components/AppPanel.vue'

import type { HashCheck } from '@/project/integrity'

const props = defineProps<{ integrity: HashCheck }>()

const { t } = useI18n()

/** 그대로가 아닌 엔트리. **이것이 비어 있는 것이 정상이다.** */
const changed = computed(() => props.integrity.entries.filter((one) => one.state !== 'UNCHANGED'))
</script>

<template>
  <!--
    **판은 `AppPanel`이다** (#52). 왼쪽 열의 판 셋(무결성·같은 프로젝트·재실행 대조)이 같은 부품이라
    여백·간격이 한 곳에서 온다 — 판마다 클래스를 복사하면 셋이 갈린다. 머리줄은 제목(카드 제목 크기)과
    배지가 세로 가운데이고, 안의 문장 사이는 판의 간격 하나다.
  -->
  <AppPanel>
    <!--
      **판정은 제목 오른쪽의 배지다** (2026-09-18, 사용자). 왼쪽 열의 판 셋이 같은 모양으로
      서야 한 카드 뭉치로 읽힌다.

      **색은 배지가 아니라 안쪽 글자가 갖는다.** `AppBadge`는 색을 안 받는다 — 뜻을 가진
      색은 그 화면의 판정과 함께 있어야 하기 때문이다(§10.1). 그래서 바뀐 흔적이 있을 때의
      주의색만 여기서 글자에 준다.
    -->
    <div class="flex flex-wrap items-center justify-between gap-3 card-head">
      <h3 class="text-xl leading-tight font-bold text-ink-soft">{{ t('inspect.integrity') }}</h3>
      <AppBadge class="whitespace-nowrap">
        <span
          :class="props.integrity.status === 'UNCHANGED' ? 'font-bold' : 'font-bold text-caution'"
        >
          {{ t(`fileHash.${props.integrity.status}`) }}
        </span>
      </AppBadge>
    </div>

    <!--
      **설명이 목록보다 먼저다** (2026-09-18 R28 C-16). 이 문장은 *"어느 부분이 바뀌었는지
      아래에 함께 표시합니다"*라고 말하는데, 목록이 그 위에 서 있었다 — 화면이 자기 문장과
      반대로 서 있으면 교사는 그 목록이 무엇인지 모르는 채로 먼저 읽는다.
    -->
    <p class="leading-relaxed text-ink-faint">{{ t('inspect.integrityNote') }}</p>

    <!--
      **어긋난 자리는 이름으로 말한다** (mlpx-spec.md §7.2). `runs.json은 바뀌었고
      dataset/은 그대로`가 교사에게 넘길 신호이고, "파일이 바뀌었습니다" 한 줄로는
      학생에게도 교사에게도 할 수 있는 일이 없다.
    -->
    <ul
      v-if="changed.length > 0"
      class="flex flex-col gap-1 rounded-panel border border-line bg-surface p-4"
    >
      <li v-for="entry in changed" :key="entry.path" class="flex flex-wrap justify-between gap-x-4">
        <span class="font-mono break-all">{{ entry.path }}</span>
        <span class="text-caution">{{ t(`entryHash.${entry.state}`) }}</span>
      </li>
    </ul>
  </AppPanel>
</template>
