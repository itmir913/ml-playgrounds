/**
 * 화면 코드가 지켜야 하는 규칙.
 *
 * 둘 다 **사람의 주의로는 못 지키는 종류다.** 급할 때 `text-sm` 하나, 안 맞을 때
 * `w-[327px]` 하나가 들어가고 리뷰에서는 자연스러워 보인다. i18n 규칙을 검사로
 * 만든 것과 같은 이유로 여기도 검사로 만든다 (tests/i18n-usage.spec.ts).
 *
 * **검사기 자체를 먼저 검사한다.** 정규식이 틀렸을 때 아무것도 안 잡으면서 조용히
 * 초록색이 되는 것이 제일 나쁜 상태다.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'

import { parse as parseHtml, type DefaultTreeAdapterTypes } from 'parse5'
import postcss from 'postcss'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { parse as parseSfc } from 'vue/compiler-sfc'

import {
  LOCK_PRIMITIVES,
  LOCK_WORDS,
  RESTRICTED_NAMES,
  TEMPLATE_LOCK_WORDS,
  WATCH_WRITES,
} from '../src/locks'
import { templateContent, templateOf as parsedTemplateOf } from './fixtures/parsed-source'
import { isMarkup, sourceFiles, windowedHits, withoutComments } from './fixtures/source'

/** 정규식과 예문 안에 그대로 못 적는다 - 이 파일 자신이 검사 대상이라 조립 자리로 읽힌다. */
const BACKTICK = String.fromCharCode(96)

/**
 * 여는 태그 안의 속성들. **따옴표 안의 `>`를 태그 끝으로 안 읽는다.**
 *
 * `[^>]*`로 자르던 때는 `:disabled="page >= total - 1"`이나
 * `v-if="entries.length > 0"`이 **앞에 놓이기만 해도** 그 태그가 통째로 안 보였다.
 * 코드는 그대로인데 **속성 순서만 바꿔도 검사를 빠져나간다** (2026-08-31 사각 감사 A-1).
 * 템플릿에서 속성값에 `>`를 품은 줄이 마흔 곳이 넘으므로, 만나는 것은 시간 문제다.
 */
const ATTRS = String.raw`(?:"[^"]*"|'[^']*'|[^>"'])*`

const SRC = join(process.cwd(), 'src')
if (!existsSync(SRC)) throw new Error(`src not found: ${SRC}`)

interface Rule {
  readonly name: string
  readonly why: string
  readonly pattern: RegExp
  /** 패턴이 걸린 뒤 한 번 더 거르는 조건. **넘어오는 것은 줄이 아니라 매치다** (`hits`). */
  readonly only?: (match: string) => boolean
  readonly violations: readonly string[]
  readonly allowed: readonly string[]
  /**
   * **prettier가 실제로 편 위반.** 여러 줄짜리 한 덩어리로 적는다.
   *
   * 한 줄짜리 표본만 두면 그 규칙은 "한 줄로 쓴 위반"만 지킨다고 말하는 셈이다
   * (`architecture.md` §9.3.1의 규약 2). **지어내지 말고 포매터에 넣어 나온 것을
   * 쓴다** — `npx prettier --stdin-filepath probe.ts`.
   */
  readonly wrapped?: readonly string[]
}

const RULES: readonly Rule[] = [
  {
    name: '범주 목록을 settings에서 직접 읽지 않는다',
    why:
      '범주는 폴더가 갖고 목록과 순서는 settings가 갖는다 - 둘이 갈리면 폴더가 이긴다. ' +
      '그 병합은 imageCategories 하나가 한다. 화면이 settings만 보면 있는 범주를 ' +
      '"모르는 범주"라 부르고, 학생이 그 말대로 빼면 그 범주가 없는 테스트셋으로 ' +
      '채점한다 - 잠금이 막으려던 바로 그 상태다 (2026-08-30 R12 감사 A-2).',
    // 멤버 체인은 prettier가 끊는다. 토큰 사이의 `\s*`는 규약이다 (architecture.md §9.3.1).
    pattern: /dataSettings\([^)]*\)\s*\.\s*categories/,
    violations: [
      "  settings.value === null ? [] : dataSettings('image', settings.value).categories,",
      'return dataSettings(kind, document.settings).categories',
    ],
    allowed: [
      'const categories = computed(() => imageCategories(project.file))',
      "return backboneFor(dataSettings('image', file.document.settings).backboneId)",
    ],
  },
  {
    name: 'text-base보다 작은 글씨를 쓰지 않는다',
    why: '중고등학생이 교실 모니터로 본다. 촘촘함은 글자를 줄여서가 아니라 여백으로 얻는다.',
    pattern: /\btext-(xs|sm)\b/,
    violations: ['<p class="text-sm text-ink-soft">', 'class="mt-1 text-xs"'],
    allowed: [
      '<p class="text-base">',
      '<h2 class="text-lg font-bold">',
      // 낱말 안에 우연히 들어간 경우는 걸리지 않아야 한다.
      'class="context-small"',
    ],
  },
  {
    name: '바인딩 안의 문자열에도 임의 값을 쓰지 않는다',
    why:
      '아래 규칙은 정적 class만 본다 - 바인딩 안의 대괄호는 코드라서 일부러 뺐다. ' +
      '그런데 배열이나 객체 안의 문자열 리터럴은 코드가 아니라 클래스다. ' +
      '지금 0건이고, 0건일 때 세워 두는 것이 값싸다 (2026-08-30 R12 감사 C-5).',
    pattern: /:class="[^"]*'[^']*[a-z]-\[/,
    violations: [':class="[CELL, \'w-[327px]\']"', ':class="{ \'text-[0.625rem]\': small }"'],
    allowed: [
      ":class=\"[CELL, active ? 'bg-brand' : '']\"",
      ':class="toneOf(column)"',
      // 정적 class의 임의 값은 아래 규칙이 잡는다. 두 번 잡지 않는다.
      '<div class="w-[327px]">',
    ],
  },
  {
    name: 'Tailwind 임의 값을 쓰지 않는다',
    why: '기본 클래스만 쓴다. 임의 값이 흩뿌려지면 눈금이 사라지고 디자인 교체가 전수 조사가 된다.',
    // class 속성 안의 `[...]`만 본다. :class 바인딩의 배열·객체는 자바스크립트다.
    pattern: /\sclass="[^"]*\[[^"]*\]/,
    violations: [
      '<div class="w-[327px]">',
      '<span class="text-[0.625rem] font-bold">',
      '<table class="[&_th]:px-4">',
    ],
    allowed: [
      '<div class="w-full max-w-xs">',
      // 바인딩 안의 대괄호는 클래스가 아니라 코드다.
      ":class=\"[CELL, active ? 'bg-brand' : '']\"",
      'v-for="(row, index) in rows"',
    ],
  },
  /*
   * **잠금 조건을 템플릿에서 조립하지 않는다**는 규칙(`:disabled`에 `&&`·`||`)이 여기 있었다
   * (architecture.md §10.3). 결정문 65가 그 자리를 **기본 거부**로 바꿨다 — 부품 밖에서는 잠금
   * 낱말 자체가 설 수 없고(아래 *"잠금 낱말은 기본 부품에만 있다"*), 부품이 받는 잠금은 등록부의
   * 판정 함수만 만든다(`@/locks`). 조합은 `anyLock`으로만 되고 그 재료는 전부 등록된 잠금이다.
   */
  {
    name: '화면에서 데이터 종류·과제 유형을 직접 비교하지 않는다',
    why:
      '"X는 Y에서만 쓸 수 있다"는 X의 등록부 항목에 적는다 (architecture.md §9.1). ' +
      '화면에 적으면 이미지가 들어오는 날 고쳐야 할 파일이 등록부 하나가 아니라 그 ' +
      '사실을 아는 화면 전부가 되고, **그중 하나를 빠뜨린 것은 컴파일도 검사도 못 잡고 ' +
      '학생이 화면에서 알게 된다.**',
    // **문자열 리터럴과의 비교만 잡는다.** `=== undefined`는 "어느 종류인가"가 아니라
    // "아직 안 골랐는가"이고, 안 고른 상태는 등록부가 답할 수 있는 것이 아니다
    // (ml/algorithms.ts의 supportedTaskTypes가 그때 좁히지 않는 것과 같다).
    pattern: /(dataType|taskType)\s*(===|!==)\s*['"`]/,
    violations: [
      `<section v-if="dataType === 'tabular'">`,
      `:class="props.taskType !== 'clustering' ? 'font-bold' : ''"`,
    ],
    allowed: [
      '<component :is="kind.prepPanel" />',
      'v-for="panel in panels"',
      // 등록부에 넘기는 것은 비교가 아니다.
      ':panels="metricPanelsFor(dataType, taskType, run)"',
      // 아직 안 골랐는가는 종류 분기가 아니다.
      'v-if="props.taskType === undefined"',
      'if (taskType === undefined) return []',
    ],
  },
  {
    name: '작업 공간 래퍼의 세로 간격이 화면마다 같다',
    why:
      '단계를 옮길 때마다 내용이 몇 px씩 위아래로 뛴다. 한 화면만 gap-4였던 것이 실제로 ' +
      '그랬고, 원인을 짚기 어려운 만큼 더 나쁘다 — 학생은 화면이 불안하다고만 느낀다.',
    // 작업 공간의 바깥 여백은 `p-4 sm:p-5`로 고정돼 있다. 그 래퍼의 gap이 gap-5가
    // 아니면 그 화면만 다른 리듬으로 선다.
    pattern: /\sclass="[^"]*p-4 sm:p-5[^"]*"/,
    only: (line) => /gap-\d/.test(line) && !/gap-5/.test(line),
    violations: [
      '<div class="flex flex-col gap-4 p-4 sm:p-5">',
      '<div class="flex h-full flex-col gap-3 p-4 sm:p-5">',
    ],
    allowed: [
      '<div class="flex flex-col gap-5 p-4 sm:p-5">',
      '<div class="flex h-full flex-col gap-5 p-4 sm:p-5">',
      // 래퍼가 아닌 곳의 gap-4는 상관없다.
      '<div class="mt-3 flex flex-col gap-4">',
    ],
  },
  {
    name: '작업 공간 래퍼의 높이는 h-full이 아니라 min-h-full이다',
    why:
      '`h-full`은 화면이 낮을 때 남은 자리를 0으로 나눠 준다. 그러면 표가 머리만 남긴 채 ' +
      '**잘리는데 스크롤도 안 생긴다** — 작업 공간의 높이가 바깥과 딱 같아서 바깥도 넘칠 ' +
      '것이 없다고 본다. 실제로 데이터 화면과 결과 화면이 둘 다 그랬고, 낮은 창에서만 ' +
      '재현돼서 눈으로는 원인을 못 짚는다.',
    pattern: /\sclass="[^"]*p-4 sm:p-5[^"]*"/,
    // **`min-h-full`이 `h-full`을 품는다.** 앞이 낱말 문자나 하이픈이면 다른 클래스다 -
    // 이걸 빼먹으면 고쳐 놓은 화면을 검사기가 다시 잡는다.
    only: (line) => /(?<![\w-])h-full\b/.test(line),
    violations: [
      '<div class="flex h-full flex-col gap-5 p-4 sm:p-5">',
      '<div class="h-full p-4 sm:p-5">',
    ],
    allowed: [
      '<div class="flex min-h-full flex-col gap-5 p-4 sm:p-5">',
      '<div class="flex flex-col gap-5 p-4 sm:p-5">',
      // 래퍼가 아닌 곳의 h-full은 상관없다 - 진행 막대가 그렇다.
      '<div class="h-full rounded-pill bg-brand" />',
    ],
  },
  {
    name: '나란한 단추가 줄을 바꾸는 자리를 창 폭으로 정하지 않는다',
    why:
      '**나란한 단추(`grid-flow-col auto-cols-fr`)가 사는 곳은 창이 아니라 대화상자이거나 ' +
      '두 칸 중 한 칸이다.** `sm:`으로 갈랐더니 `max-w-lg`인 대화상자가 창 640px을 ' +
      '영영 못 넘어 **휴대폰에서는 `취소`와 `만들기`까지 언제나 세로로 쌓였다** ' +
      '(2026-08-30, 사용자가 겪었다). 반대쪽도 같다 - 창만 넓으면 좁은 칸에서도 셋이 ' +
      '나란히 눌린다. 재야 하는 것은 **그 줄에 남은 자리**이므로 `@container`로 옮긴다.',
    // 창 접두사가 붙은 것만 잡는다. `@sm:`·`@3xs:`는 컨테이너 질의라 통과한다 -
    // 낱말 경계 앞의 `@`를 빼먹으면 고쳐 놓은 자리를 검사기가 다시 잡는다.
    pattern: /(?<![\w@-])(sm|md|lg|xl):(grid-flow-col|auto-cols-fr)\b/,
    violations: [
      '<div class="mt-6 ml-auto grid w-fit gap-3 sm:grid-flow-col sm:auto-cols-fr">',
      '<div class="grid w-fit gap-2 md:auto-cols-fr">',
    ],
    allowed: [
      '<div class="ml-auto grid w-fit gap-3 @3xs:grid-flow-col @3xs:auto-cols-fr">',
      '<div class="mx-auto grid w-fit gap-2 @sm:grid-flow-col @sm:auto-cols-fr">',
      // 창 폭이 정말 기준인 자리는 상관없다 - 셸이 그렇다.
      '<div class="flex min-h-0 flex-1 flex-col md:flex-row">',
    ],
  },
  {
    name: '테두리 토큰을 글자색으로 쓰지 않는다',
    why:
      '**구분자도 글자다.** 상태바의 가운뎃점이 `text-line-strong`이었는데 흰 바탕에서 ' +
      '대비가 1.6:1이라 사실상 안 보였다 — 선으로는 맞는 값이고 글자로는 틀린 값이다. ' +
      '눈으로만 보이는 결함이라 리뷰가 못 잡는다(같은 자리가 셋이었다). 옅게 두고 ' +
      '싶으면 글자 토큰 중 가장 옅은 `ink-faint`를 쓴다.',
    // `marker:`·`placeholder:` 같은 변형이 앞에 붙어도 걸려야 한다. 낱말 경계가
    // 콜론과 t 사이에서 서므로 접두사는 그냥 통과한다.
    pattern: /\btext-line(-strong)?\b/,
    violations: [
      '<span class="text-line-strong" aria-hidden="true"> · </span>',
      '<ul class="marker:text-line-strong">',
      '<span class="text-line">/</span>',
    ],
    allowed: [
      '<span class="text-ink-faint"> · </span>',
      // 테두리 토큰을 테두리에 쓰는 것은 제자리다.
      '<div class="border border-line-strong">',
      '<hr class="border-line" />',
      // 낱말 안에 우연히 들어간 경우는 걸리지 않아야 한다.
      'class="text-lines-count"',
    ],
  },
  {
    name: '표에 h-full을 주지 않는다',
    why:
      '`AppTable`은 스스로 스크롤하는 상자다. 거기에 `h-full`을 주면 **부모가 얼마나 ' +
      '작든 그만큼 따라 줄어들어** 머리만 남고 줄이 하나도 안 보인다. 자리는 부모가 ' +
      'flex로 주고 표는 `min-h-0 flex-1`로 받는다 — 그래야 최소 높이가 부모 쪽 한 군데에 ' +
      '모인다.',
    // 속성을 건너뛰는 조각은 `ATTRS`다. `[^>]*`를 옮기면서 **RULES 안의 이 한 자리를
    // 빠뜨렸고**, 그러면 앞에 `>`를 품은 속성이 하나만 놓여도 규칙이 통째로 꺼진다
    // (2026-08-31 사각 감사 A-1). 아래 위반 표본의 셋째가 그 모양이다.
    pattern: new RegExp(String.raw`<AppTable${ATTRS}\sclass="[^"]*(?<![\w-])h-full\b`),
    violations: [
      '<AppTable class="h-full">',
      '<AppTable v-if="shown" class="mt-2 h-full">',
      '<AppTable v-if="rows.length > 0" class="h-full">',
    ],
    allowed: [
      '<AppTable class="min-h-0 flex-1">',
      '<AppTable>',
      // min-h-full은 다른 클래스다. 낱말 경계만 보면 이것까지 걸린다.
      '<AppTable class="min-h-full">',
      // 표가 아닌 것의 h-full은 상관없다.
      '<div class="h-full">',
    ],
  },
  {
    name: '종류마다 갈리는 문구의 키를 손으로 조립하지 않는다',
    why:
      '**조립한 키는 등록부를 지나치고, 정적 키 검사는 그것을 못 본다.** 대시보드가 ' +
      '할 일 문구를 조립해서, 이미지 프로젝트의 전처리 줄에 `타깃(Target) 선택하기`가 ' +
      '떴다 — 같은 목록이 데이터 화면 안에서는 `범주(Class) 나누기`였다. 두 언어의 키 ' +
      '집합은 완벽히 맞으므로 로케일 검사도 초록이다. 문구 키는 `stepTasks`·' +
      '`currentTask`·`stepTextKey`가 준 것을 그대로 `t()`에 넣는다.',
    // `steps.{id}.label`은 종류를 안 가려서 조립해도 된다. purpose·locked만 본다.
    // `t(` 다음의 `\s*`는 규약이다 (architecture.md §9.3.1). 인자가 셋이면 prettier가
    // **정확히 그 자리에서** 줄을 바꾸고, 그러면 창으로 이어도 공백 하나 때문에 샌다.
    pattern: new RegExp(
      `t\\(\\s*${BACKTICK}(tasks\\.\\$\\{|steps\\.\\$\\{[^${BACKTICK}]*\\}\\.(purpose|locked)${BACKTICK})`,
    ),
    violations: [
      `{{ t(${BACKTICK}tasks.\${task.key}${BACKTICK}) }}`,
      `t('project.resume', { task: t(${BACKTICK}tasks.\${now.key}${BACKTICK}) })`,
      `{{ t(${BACKTICK}steps.\${entry.step}.purpose${BACKTICK}) }}`,
      `{{ t(${BACKTICK}steps.\${step}.locked${BACKTICK}) }}`,
    ],
    allowed: [
      '{{ t(task.labelKey) }}',
      '{{ t(now.labelKey) }}',
      "{{ t(stepTextKey(kind, entry.step, 'purpose')) }}",
      // 단계 이름은 종류를 안 가린다.
      `{{ t(${BACKTICK}steps.\${entry.step}.label${BACKTICK}) }}`,
      // 등록부 id로 이름을 찾는 것은 이 규칙과 무관하다.
      `t(${BACKTICK}algorithms.\${one.algorithm}${BACKTICK})`,
    ],
    // `npx prettier`에 넣어 받은 출력 그대로다. 인자가 셋이면 포매터가 **`t(` 바로
    // 뒤에서** 줄을 바꾸고, 그 자리가 이 패턴이 인접을 요구하던 곳이다.
    wrapped: [
      [
        'const a = t(',
        `  ${BACKTICK}tasks.\${entryWithARatherLongName.stepAndMoreAndMore}${BACKTICK},`,
        '  fallbackValueWithLongName,',
        '  third,',
        ')',
      ].join('\n'),
    ],
  },
  {
    name: '로케일 파라미터에 이름 목록을 배열째 넘기지 않는다',
    why:
      '**Vue가 배열을 `JSON.stringify(값, null, 2)`로 편다.** 일괄 예측 화면이 없는 열을 ' +
      '배열째 넘겨서, 학생이 받은 문장이 대괄호와 따옴표와 줄바꿈이 든 것이었다 ' +
      '(2026-08-29 전 경로 감사). 던지는 쪽이 `nameList`로 이어 붙여서 준다 — ' +
      '`ClientErrorParams`는 스칼라만 받으므로 던지는 자리는 타입이 막지만, ' +
      '`t()`를 직접 부르는 이 자리는 타입이 못 본다.',
    pattern: /\bt\(.*\{[^}]*\b(columns|names|features|categories)\s*:\s*[A-Za-z_$][\w$.]*\s*[,}]/,
    violations: [
      "{{ t('client.PREDICT_DATASET_COLUMN_MISSING', { columns: missingColumns }) }}",
      "t('data.tabular.droppedColumns', { names: dropped })",
    ],
    allowed: [
      "{{ t('client.PREDICT_DATASET_COLUMN_MISSING', { columns: nameList(missingColumns) }) }}",
      "t('data.tabular.droppedColumns', { names: dropped.join(', ') })",
      // 세는 값은 목록이 아니다.
      "t('data.tabular.tooManyColumns', { columns: 20 })",
    ],
  },
  {
    name: '템플릿에 세는 수를 그대로 찍지 않는다',
    why:
      '**`{{ rows.length }}`는 10만 행에서 `100000`으로 찍힌다** (open-decisions.md 119, #47). 문장 안의 수는 ' +
      '메시지 컴파일러가 그 언어로 찍지만, 문장 밖의 수는 아무도 안 거친다 — 데이터 화면의 행 수·쪽 번호·혼동 ' +
      '행렬의 칸이 그랬다. `format.count(…)`로 감싼다. **함수 호출로 감싼 식은 그 함수가 맡는다**(`rows(…)`는 `t()`를 지난다). ' +
      '`.length`·`.size`·`.missing`·`.unique`·`.support`·`+ 1` 모양만 본다 — 다른 이름의 숫자 변수는 못 본다(`rule-coverage.md`).',
    // 앞보기는 공백 **앞**에 둔다 — 뒤에 두면 `\s*`가 빈 것으로 물러나 공백 하나를 보고 통과시켰다.
    // 식 안에 `t(`가 있으면 글자는 문장이 낸다(조건으로만 쓰인 `.length`).
    // `.missing`·`.unique`·`.support`는 열 요약과 범주별 지표의 행 수다(2026-10-22 감사가 셋을 찾았다).
    pattern:
      /\{\{(?!\s*[\w$.]+\()(?![^}]*\bt\()\s*[^}]*(\.length\b|\.size\b|\.missing\b|\.unique\b|\.support\b|\+\s*1\b)[^}]*\}\}/,
    violations: [
      '<dd class="tabular-nums">{{ saved.dataset.rows.length }}</dd>',
      '<p>{{ page + 1 }} / {{ totalPages }}</p>',
      '<dd>{{ neighborhood.size }}</dd>',
      '<td>{{ predictDataset?.rows.length ?? 0 }}</td>',
      '<td>{{ column.unique }}</td>',
      '<td>{{ entry.support }}</td>',
    ],
    allowed: [
      '<dd class="tabular-nums">{{ format.count(saved.dataset.rows.length) }}</dd>',
      '<p>{{ format.count(page + 1) }} / {{ format.count(totalPages) }}</p>',
      // 함수가 맡는다 — 이 함수는 `t()`로 문장을 만든다.
      '<dd class="tabular-nums">{{ rows(dataset?.rows.length ?? 0) }}</dd>',
      "{{ t('meta.countUnit', items.length) }}",
      "{{ chosen.length === 0 ? t('train.noModelChosen') : t('train.modelSummary', chosen.length) }}",
    ],
  },
  {
    name: '배색을 `data-theme` 속성에서 직접 읽지 않는다',
    why:
      '**속성 읽기는 반응형 원본이 아니라서 감시자가 안 깨어난다.** `ClusterScatter.vue`가 ' +
      '배색을 따라가려고 그 속성을 게터로 읽었는데 **한 번도 안 돌았고**, 배색을 바꾼 ' +
      '학생의 산점도는 이전 배색의 값을 그대로 들고 있었다 — 밝은 화면에 어두운 배색의 ' +
      '선이 검게 그려졌다 (2026-08-29 전 경로 감사). 화면이 볼 원본은 `theme.ts`의 ' +
      '`theme` ref 하나이고, 속성을 쓰는 것은 그 파일뿐이다.',
    // 토큰 사이의 `\s*`는 규약이다 (architecture.md §9.3.1). 지금은 인자가 짧아
    // prettier가 `getAttribute(` 뒤에서 안 꺾지만, 그 사실이 규칙의 근거가 되면 안 된다.
    pattern:
      /dataset\s*(\.\s*theme\b|\[\s*['"]theme['"]\s*\])|getAttribute\(\s*['"]data-theme['"]\s*\)/,
    violations: [
      "watch(() => document.documentElement.dataset['theme'], readTokens)",
      'const now = document.documentElement.dataset.theme',
      "if (root.getAttribute('data-theme') === 'dark') return",
    ],
    allowed: [
      'watch(theme, readTokens)',
      "const dark = theme.value === 'dark'",
      // 데이터셋의 다른 열쇠는 이 규칙과 무관하다.
      'const id = element.dataset.themeIndependent',
      "element.getAttribute('data-open')",
    ],
  },
  {
    name: '아이콘 세트를 화면이 직접 들여오지 않는다',
    why:
      '`icons.ts`가 등록부다 - 아이콘을 바꾸려면 거기 한 줄만 고치면 되고, 무엇을 ' +
      '쓰고 있는지가 한눈에 보이며, 세트를 갈아치울 때 화면을 안 건드린다. 그 파일 ' +
      '머리말이 그렇게 선언해 두었는데 **무엇도 그것을 안 지켰다** - 화면에서 직접 ' +
      '들여와도 검사도 타입도 eslint도 조용했다 (2026-08-31 사각 감사 A-3). ' +
      '`icons.ts` 자신과 검사는 대상이 아니다(등록부와 그 대조가 사는 자리다).',
    pattern: /from\s*['"]lucide-vue-next['"]/,
    violations: [
      "import { Plus } from 'lucide-vue-next'",
      'import { Check } from "lucide-vue-next"',
    ],
    allowed: ["import { ACTION_ICONS } from '@/icons'", "import { STEP_ICONS } from '@/icons'"],
  },
  {
    name: '하이픈 자리를 브라우저에 맡기지 않는다',
    why:
      '`docs/i18n.md` 규칙 9 — 낱말 중간의 끊는 자리는 로케일 파일이 정한다. `hyphens-auto`는 소프트 ' +
      '하이픈이 없는 낱말에 사전이 있는 브라우저만 자리를 더해 같은 이름표가 브라우저마다 다르게 ' +
      '접힌다. 레일이 그것을 쓰고 있었고 아무것도 안 울었다(0.33.3 최종 감사 D-diff C-1).',
    pattern: /\bhyphens-auto\b|hyphens:\s*auto\b/,
    violations: [
      "const LABEL = 'w-full hyphens-auto'",
      '<span class="hyphens-auto">',
      'hyphens: auto;',
    ],
    allowed: ["const LABEL = 'w-full hyphens-manual'", 'hyphens: manual;'],
  },
]

/**
 * **`only`는 매치가 본 것만 본다.**
 *
 * 창으로 여러 줄을 이으면서 갈린 자리다 — 넘긴 것이 줄이면 `only`가 **창 안의 무관한
 * 줄**을 보고 판정이 뒤집힌다. 실제로 그랬다: 쪽 넘김의 `{{ page + 1 }} / {{ total }}`이
 * 여섯 줄 옆의 `t('common.prevPage')` 때문에 "번역이 섞였다"로 잡혔다 (R14-5 감사 A-1을
 * 고치면서 나왔다). 그래서 `only`가 넓은 문맥을 봐야 하는 규칙은 **패턴이 그 문맥까지
 * 잡아야 한다** — `class="…"` 규칙 둘이 그 모양이다.
 */
function hits(rule: Rule, text: string): boolean {
  const match = rule.pattern.exec(text)
  return match !== null && (rule.only?.(match[0]) ?? true)
}

/**
 * 규칙 하나가 이 파일에서 잡은 자리들.
 *
 * **훑기 구현은 `fixtures/source.ts` 하나다** — 이 파일만 창을 갖고 있던 동안
 * `i18n-usage`의 RULES와 `secure-context-rules`는 여전히 줄 하나씩 보고 있었다
 * (R14-5 감사 A-1). 갈라 두면 셋이 고쳐질 때 하나가 안 고쳐진다.
 */
function ruleHits(rule: Rule, source: string, label: string): string[] {
  return windowedHits((text) => hits(rule, text), source, label)
}

/**
 * `<AppButton ... @click="이름">`인데 그 `이름`이 **기다려야 하는 일**인 경우.
 *
 * **`async function`만이 아니다.** `const 이름 = async (` 꼴과, 동기 함수가 안에서
 * `void 오래걸리는것()`을 부르는 래퍼도 같은 것이다 — 예전에는 그 둘이 검사를 그대로
 * 통과했다 (V11 R4 B-9). 지금 그런 자리 둘은 안쪽에 `busy` 가드가 있어 아무것도 안
 * 무너지는데, **문제는 다음 사람이 그 가드를 안 넣어도 초록이라는 것**이다.
 *
 * **오래 걸리는 일은 `action`으로 줘야 버튼이 스스로 꺼진다**(CLAUDE.md §4).
 * `@click`은 리스너의 반환값을 기다려 주지 않으므로 두 번 눌리는 것을 못 막는다.
 */
function unguardedButtons(
  source: string,
  resolveImport?: (name: string) => string | null,
): string[] {
  const asyncNames = new Set(
    [...source.matchAll(/async function (\w+)/g)].map((match) => match[1] ?? ''),
  )
  /**
   * **다른 모듈에서 온 것도 본다** (2026-09-01 감사 B-3). 이 파일 안의 선언만 모으던
   * 동안은 `import { setLimitsOff } from '@/limits-switch'`처럼 **들여온 async 함수**를
   * `@click`에 그대로 써도 안 걸렸다 — 감사자가 상태 표시줄의 `:action`을 `@click`으로
   * 바꿔 확인했다(안 울었다). 이 저장소가 그런 함수를 화면에 들여온 것이 그때가 처음이다.
   *
   * **한 겹만 따라간다.** 들여온 모듈이 또 어디선가 들여온 것까지는 사람이 볼 자리다.
   */
  if (resolveImport) {
    for (const match of source.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/g)) {
      const from = match[2] ?? ''
      const resolved = resolveImport(from)
      if (resolved === null) continue
      /**
       * **주석을 걷고 본다** (2026-09-01 R17 감사 B-2). 이 저장소는 머리글에 **옛 서명을
       * 그대로 인용**하는 것이 관행이라(*"예전에는 `export async function save` 였다"*),
       * 날것으로 훑으면 동기 함수가 async로 잡혀 **멀쩡한 화면이 `:action`으로 바꾸라는
       * 빨강을 받는다.** 거짓 빨강은 관문을 세우고, 다음 사람은 규칙이 아니라 화면을 고친다.
       *
       * **해결기가 아니라 여기서 걷는다.** 아래 짝들이 해결기를 세워서 넘기므로
       * (`() => '...'`) 저쪽에서 걷으면 **짝이 그 자리를 한 번도 안 지나간다.**
       * 받는 쪽이 자기가 쓸 모양으로 만드는 것이 맞다.
       */
      const module = withoutComments(resolved).join('\n')
      for (const raw of (match[1] ?? '').split(',')) {
        /**
         * **`x as y`는 이름이 둘이다** — 저쪽이 내보낸 것은 `x`이고 화면이 부르는 것은
         * `y`다. 하나로 뭉치던 때는 별칭 임포트가 통째로 빠져나갔고, **이 파일의
         * 자기검사가 그것을 잡았다** (2026-09-01).
         */
        const [exportedName, localName] = raw.split(/\s+as\s+/).map((one) => one.trim())
        const outside = exportedName ?? ''
        const inside = localName ?? outside
        if (outside === '') continue
        const exported = new RegExp(
          `export (?:async function ${outside}\\b|const ${outside}\\s*=\\s*async)`,
        )
        if (exported.test(module)) asyncNames.add(inside)
      }
    }
  }
  // `const 이름 = async (` 꼴도 같다. 선언 방식으로 규칙을 빠져나갈 수 있으면 안 된다.
  for (const match of source.matchAll(/const (\w+)\s*=\s*async\s*\(/g)) {
    asyncNames.add(match[1] ?? '')
  }
  // 동기 래퍼: `function 이름(…) { … void 비동기것(…) … }`. **한 겹만 따라간다** —
  // 두 겹부터는 이 검사가 아니라 사람이 볼 자리다 (V11 R4 B-9).
  //
  // **몸통은 `topLevelDeclarations`가 자른다.** 600자 창으로 자르던 때는 **뒤따르는
  // 다른 함수의 몸통을 같이 읽었고**, 반대로 `void 비동기것(`이 600자 뒤에 있으면
  // 그 래퍼를 놓쳤다 (R14-2 감사 C-1).
  for (const declaration of topLevelDeclarations(source)) {
    if (asyncNames.has(declaration.name)) continue
    const called = [...declaration.body.matchAll(/void (\w+)\(/g)].map((one) => one[1] ?? '')
    if (called.some((one) => asyncNames.has(one))) asyncNames.add(declaration.name)
  }

  /**
   * **`<AppButton>`만도 아니고 식별자 하나만도 아니다.**
   *
   * `<AppButton @click="이름">`만 보던 때는 저장소의 `@click` 93개 중 **15개**만
   * 검사했다 — 맨 `<button>`도, `@click="fn(a)"`·`@click="() => fn()"`도 전부
   * 빠져나갔다. 그런데 그 `it`의 이름은 `지금 소스에 안 막힌 버튼이 없다`였다
   * (R14-2 감사 A-2).
   *
   * 핸들러 식에서 **불리는 이름을 전부 뽑아** 비동기 목록과 견준다.
   */
  const template = source.slice(source.indexOf('<template>'))
  const found: string[] = []
  const clickable = new RegExp(String.raw`<(?:AppButton|button)\b${ATTRS}?@click="([^"]+)"`, 'gs')
  for (const match of template.matchAll(clickable)) {
    const handler = match[1] ?? ''
    const names = [...handler.matchAll(/[A-Za-z_$][\w$]*/g)].map((one) => one[0])
    found.push(...names.filter((name) => asyncNames.has(name)))
  }
  return found
}

/**
 * 최상위 선언들의 `이름 · 인자 · 몸통`. **`function` 선언과 화살표 const를 둘 다 본다.**
 *
 * `function`만 보던 때는 `const chooseHoldout = (): void => {…}`가 목록에서 빠졌고,
 * 그러면 그 라디오 그룹이 "확인 모달이 안 걸린 그룹"으로 분류되어 **`register` 검사
 * 자체가 건너뛰어졌다** (R13-5 감사 A-3). **선언 방식으로 규칙을 빠져나갈 수 있으면
 * 안 된다** — 같은 파일의 `unguardedButtons`가 이미 그 교훈을 적어 두었다.
 *
 * 몸통의 끝은 **들여쓰기 없는 닫는 중괄호**다. prettier가 최상위 선언을 그렇게 둔다.
 *
 * **구현이 하나여야 한다** — 세 검사가 각자 같은 정규식을 들고 있었고, 그래서 한 자리를
 * 고치면 둘이 안 고쳐졌다 (`tests/fixtures/source.ts` 머리말과 같은 이야기다).
 */
function topLevelDeclarations(script: string): { name: string; params: string; body: string }[] {
  const opens = String.raw`(?:function (\w+)\(([^)]*)\)[^{]*|const (\w+)\s*=\s*(?:async\s*)?\(([^)]*)\)[^{]*=>\s*)`
  // 몸통의 끝은 들여쓰기 없는 닫는 중괄호다. 줄바꿈을 정규식 리터럴에 못 적으므로
  // 문자열로 조립한다.
  const nl = String.fromCharCode(10)
  const pattern = new RegExp(`${opens}\\{${nl}([\\s\\S]*?)${nl}\\}`, 'g')
  return [...script.matchAll(pattern)].map((match) => ({
    name: match[1] ?? match[3] ?? '',
    params: match[2] ?? match[4] ?? '',
    body: match[5] ?? '',
  }))
}

/**
 * 확인 모달(`request*`)이 걸린 라디오 그룹인데, 그룹의 노드 중 하나라도
 * `useRadioGroupGuard`로 등록돼 있지 않은 경우 (`architecture.md` §8.15).
 *
 * **취소를 거쳐야 하는 옵션이 하나라도 있으면 그룹 전체를 등록해야 한다.** 라디오는
 * 값이 실제로 안 바뀌면 Vue가 `checked`를 다시 안 써 주는데, 브라우저는 클릭한 순간
 * 이미 같은 이름 그룹 전체의 네이티브 `checked`를 새 선택에 맞게 바꿔 둔 뒤다. 하나만
 * 등록해 두면 취소했을 때 그 라디오만 되돌아오고 나머지는 브라우저가 꺼 둔 채로 남는다.
 *
 * "확인 모달이 걸렸다"는 `@change` 핸들러가 `request*` 함수(붙이거나 뗄 때 먼저
 * 물어보는 이 저장소의 기존 관례, `PreprocessView.vue`의
 * `requestApplyTest`/`requestRemoveTest`)를 부르는지로 판정한다.
 */
function unguardedConfirmRadios(source: string): string[] {
  const template = source.slice(source.indexOf('<template>'))
  // 잠길 수 있는 라디오는 기본 부품(`AppInput`)이다(결정문 65) — 같은 태그로 본다.
  const radioTag = new RegExp(
    String.raw`<(?:input|AppInput)\b${ATTRS}\btype="radio"${ATTRS}/?>`,
    'gs',
  )
  const radios = [...template.matchAll(radioTag)].map((match) => match[0])
  if (radios.length === 0) return []

  const groups = new Map<string, string[]>()
  for (const tag of radios) {
    const name = /\bname="([^"]+)"/.exec(tag)?.[1]
    if (!name) continue
    groups.set(name, [...(groups.get(name) ?? []), tag])
  }

  // 몸통에서 request*를 부르는 함수 이름들. 최상위 함수의 닫는 중괄호는 Prettier가
  // 들여쓰기 없이 새 줄에 둔다 - 그 모양만 몸통으로 본다.
  const script = source.slice(0, source.indexOf('<template>'))
  const gatedFunctions = new Set(
    topLevelDeclarations(script)
      .filter((one) => /\brequest[A-Z]\w*\(/.test(one.body))
      .map((one) => one.name),
  )

  const violations: string[] = []
  for (const tags of groups.values()) {
    /**
     * **닫는 따옴표를 요구하지 않는다.** `@change="chooseHoldout()"`처럼 호출 꼴로
     * 적는 것은 Vue에서 완전히 합법인데, 그때 이름이 안 뽑혀 그 그룹이 통째로
     * "확인 모달이 안 걸린 그룹"으로 분류됐다 — `register`가 하나도 없어도 위반이
     * 0건이 되는 조용한 건너뜀이다 (R14-2 감사 A-4). 형제인
     * `unsyncedLockedInputs`는 같은 이유로 이미 열려 있었고 여기만 안 받았다.
     */
    const changeHandlers = tags
      .flatMap((tag) => [...(/@change="([^"]*)"/.exec(tag)?.[1] ?? '').matchAll(/[\w$]+/g)])
      .map((match) => match[0])
    if (!changeHandlers.some((name) => gatedFunctions.has(name))) continue
    for (const tag of tags) {
      if (!/:ref="[^"]*\.register\(/.test(tag)) violations.push(tag)
    }
  }
  return violations
}

/**
 * `:disabled`가 걸린 입력인데 `@change` 핸들러가 **DOM을 스키마 값으로 되돌리지 않는**
 * 경우 (`architecture.md` §8.15.1).
 *
 * **DOM과 스키마가 갈리는 순간 영구 차단이 된다.** `:checked`는 `v-model`이 아니라,
 * 계산값이 안 바뀌면 Vue가 DOM 프로퍼티를 다시 안 쓴다. 그런데 브라우저는 클릭한 순간
 * 이미 `checked`를 뒤집어 둔 뒤다. 그래서 핸들러가 스키마를 못 고치면(파일이 없다·가드가
 * 막았다·적용이 실패했다) 화면이 파일과 다른 값을 보여주고, **잠금 판정은 스키마를 보므로
 * 그 상태에서 입력이 회색이 되면 학생이 고칠 문이 없다.**
 *
 * 되돌리기로 인정하는 모양 둘 - 핸들러가 입력에 직접 쓰거나(`.checked = `), 그 입력이
 * `useRadioGroupGuard`에 등록돼 있는 것(`:ref="....register("`). 후자를 여기서 다시
 * 요구하지 않는 이유는 **되돌리기가 핸들러가 아니라 취소 시점에 일어나기 때문**이고,
 * 그 짝이 맞는지는 위 `unguardedConfirmRadios`가 이미 본다.
 */
function unsyncedLockedInputs(source: string): string[] {
  const template = source.slice(source.indexOf('<template>'))
  const script = source.slice(0, source.indexOf('<template>'))

  // 되돌리기를 하는 함수 이름들. 최상위 함수의 닫는 중괄호는 Prettier가 들여쓰기 없이
  // 새 줄에 둔다 - 그 모양만 몸통으로 본다 (unguardedConfirmRadios와 같은 방식).
  //
  // **숫자 칸은 `.value`로 되돌린다.** 그런데 `foo.value = ...`는 Vue의 ref에도 그대로
  // 나오는 모양이라 그것만 보면 아무 핸들러나 되돌린다고 판정한다. 그래서 **요소를 손에
  // 쥔 함수**(인자로 받거나 몸통에서 캐스팅하거나)에서만 `.value` 대입을 되돌리기로
  // 센다 - 그게 이 저장소가 쓰는 관용구다.
  //
  // **함수 단위로 본다. 갈래 단위가 아니다.** 되돌리는 줄이 한 갈래에만 있어도 그 함수는
  // 되돌린다고 판정한다 - 이르게 `return`하는 갈래 하나가 빠진 것은 이 검사가 못 잡는다.
  // 위 `.checked` 규칙도 같은 굵기이고, 갈래를 세려면 파서가 필요하다.
  const resyncing = new Set(
    topLevelDeclarations(script)
      .filter(({ params, body }) => {
        if (/\.checked\s*=|\.resync\(/.test(body)) return true
        // 인자로 받든(`input: HTMLInputElement`) 몸통에서 캐스팅하든
        // (`event.target as HTMLInputElement`) 둘 다 요소를 손에 쥔 것이다.
        return /HTMLInputElement/.test(params + body) && /\.value\s*=/.test(body)
      })
      .map((one) => one.name),
  )

  // 몸통이 `emit(...)` 하나뿐인 함수들. 값을 고치지 않고 그대로 올려보내는 자리다.
  const forwarding = new Set(
    topLevelDeclarations(script)
      .filter((one) => /^\s*emit\([^;]*\)\s*$/.test(one.body))
      .map((one) => one.name),
  )

  return (
    // 잠길 수 있는 입력은 기본 부품(`AppInput`)이다(결정문 65) — 같은 태그로 본다.
    [...template.matchAll(new RegExp(String.raw`<(?:input|AppInput)\b${ATTRS}>`, 'gs'))]
      .map((match) => match[0])
      // **숫자 칸은 잠기지 않아도 본다.** 아래 "한 번 더 누르면 맞아진다"는 라디오와
      // 체크박스 이야기다 - 그것들은 상태가 둘뿐이라 학생이 다시 누르면 맞아진다.
      // **숫자 칸에는 '한 번 더'가 없다.** 클램프한 값이 지금 값과 같으면 Vue가 DOM을
      // 다시 안 쓰고, 학생이 친 숫자가 칸에 그대로 남아 화면이 계속 거짓말한다
      // (2026-08-12 감사 B-3).
      .filter((tag) => /:(?:disabled|lock)=/.test(tag) || /type="number"/.test(tag))
      // 그룹째 되돌리는 라디오는 §8.15의 검사가 맡는다.
      .filter((tag) => !/:ref="[^"]*\.register\(/.test(tag))
      .filter((tag) => {
        // **인자를 넘기는 꼴도 읽는다** - `@change="setRows($event.target)"`처럼 쓰는
        // 자리가 실재하고, 이름만 읽으면 그 입력이 통째로 검사를 빠져나간다.
        const handler = /@change="(\w+)/.exec(tag)?.[1]
        // 핸들러가 없으면 학생이 바꿀 수 없는 입력이라 갈릴 것도 없다.
        if (handler === undefined) return false
        // **그대로 넘기기만 하는 것은 되돌릴 주체가 아니다.** 상태를 가진 쪽이 부모라
        // 이 컴포넌트에는 되돌릴 값이 없고, 부모가 값을 바꾸면 다시 그려진다.
        // 값을 **고쳐서** 넘기는 핸들러는 여기 안 걸린다 - 그때는 저장된 값과 칸의
        // 값이 갈릴 수 있어서 되돌려야 한다.
        if (handler === 'emit' || forwarding.has(handler)) return false
        return !resyncing.has(handler)
      })
  )
}

/**
 * 보이는 이름에 배지가 없는 이름-값 그룹 (architecture.md 8.16 "나열에서 이름은 배지,
 * 값은 plaintext다").
 *
 * **글자만 이어 붙으면 어디서 한 값이 끝나고 다음 값이 시작하는지 안 보인다.** 처음에는
 * 가운뎃점으로 갈랐는데, 점은 "여기서 끊긴다"만 말하고 **어느 쪽이 이름인지는 여전히
 * 서식으로 알아내야 한다.** 이름을 배지로 세우면 둘을 한 번에 말한다.
 *
 * **`class="flex ... gap-1.5"`인 그룹만 본다.** `ProjectSummary.vue`처럼 `justify-between`으로
 * 한 줄씩 세로로 쌓는 그룹은 줄 자체가 경계라 배지가 필요 없다 - 거기까지 알약을 씌우면
 * 회색이 열 줄 넘게 쌓여 값보다 눈에 띈다.
 *
 * **`sr-only`인 이름은 안 잡는다.** 값 자체가 무엇인지 말하고 있어 이름을 숨겨 둔 자리이고
 * (파일 이름, 실험 개수), 안 보이는 것에 배지를 씌울 수도 없다.
 *
 * **`class`가 첫 속성이 아니어도 본다.** 한때 `<div class="flex…gap-1.5">`로 못 박혀 있어
 * `<div v-if="…" class="…">`도 `class="… gap-1.5 shrink-0"`도 통째로 빠져나갔다 —
 * 앞의 모양은 이 저장소에 이미 있다(`ClusterScatter.vue`). 규칙이 자기 모양의 가장 흔한
 * 변형에서 꺼지고 있었다 (R8 감사 B-1).
 */
function unbadgedMetaNames(source: string): string[] {
  const template = source.slice(source.indexOf('<template>'))
  // 이 훑기는 **지금도 눈이 멀어 있었다** — 근거로 든 `ClusterScatter.vue`의 실물 태그가
  // `<div v-if="props.axes.length > 2" class="…">`라 `[^>]*`에서 잘렸다 (사각 감사 A-1).
  const metaGroup = new RegExp(
    String.raw`<div\b${ATTRS}\bclass="[^"]*\bflex\b[^"]*\bgap-1\.5\b[^"]*"${ATTRS}>\s*(<dt${ATTRS}>[\s\S]*?</dt>)`,
    'g',
  )
  const groups = [...template.matchAll(metaGroup)]
  return groups
    .map((match) => match[1] ?? '')
    .filter((tag) => !tag.includes('sr-only') && !tag.includes('<AppBadge'))
}

/**
 * `AppStatusBar` 밖의 가운뎃점 구분자 (architecture.md 8.16).
 *
 * **이 절은 한 번 뒤집혔다.** 옛 모양을 기억하는 사람이 점을 다시 넣는 것을 막는 자리가
 * 있어야 한다. 상태 표시줄만 예외인 이유는 거기가 `<dl>`이 아니라 한 줄로 이어 붙인
 * 요약이고, **높이를 늘릴 수 없어 배지가 설 자리가 없기 때문이다.**
 */
function strayDotSeparators(source: string): string[] {
  const dot = new RegExp(String.raw`<span${ATTRS}aria-hidden="true">\s*·\s*</span>`, 'g')
  return [...source.matchAll(dot)].map((match) => match[0])
}

/**
 * 상세 패널이 선언한 프롭 이름들 (architecture.md §8.13.2).
 *
 * **패널은 `input` 하나만 받는다.** 개별 프롭으로 흩으면 안 쓰는 패널이 그것을 선언하지
 * 않게 되고, **선언하지 않은 객체 프롭은 `[object Object]`라는 어트리뷰트로 DOM에 그대로
 * 박힌다.** 계약이 넓어질 때마다 패널 전부를 고쳐야 하는 모양이기도 하다.
 *
 * **여기가 검사여야 하는 이유는 타입이 못 지키기 때문이다** — 호출부가
 * `<component :is>` 하나뿐이라 vue-tsc가 프롭을 대조하지 않는다.
 */
function panelProps(source: string): string[] {
  const match = /defineProps<\{([\s\S]*?)\}>\(\)/.exec(source)
  if (!match) return []
  return [...(match[1] ?? '').matchAll(/(\w+)\s*\??\s*:/g)].map((one) => one[1] ?? '')
}

function vueFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry)
    if (statSync(path).isDirectory()) return vueFiles(path)
    return entry.endsWith('.vue') ? [path] : []
  })
}

/**
 * **DOM 부재를 판정하는 유일하게 허용된 표기.**
 *
 * 표기가 여럿이면 아래 `reachesDomGuard`가 못 보는 가드가 생기고, 그 순간 이 규칙
 * 전체가 헛돈다. 그래서 `STRAY_DOM_CHECKS`가 다른 표기를 금지해 이 정규식을 유일한
 * 창으로 만든다. **둘은 한 쌍이고 따로 떼면 안 된다.**
 */
const DOM_GUARD =
  /typeof\s+(?:document|window|navigator|localStorage|matchMedia|ResizeObserver)\s*[!=]==?\s*['"]undefined['"]/

/** 같은 뜻인데 위 정규식이 못 보는 표기들. */
const STRAY_DOM_CHECKS: readonly RegExp[] = [
  /globalThis\s*\.\s*(?:document|window|navigator|localStorage|matchMedia|ResizeObserver)\b/,
  /['"](?:document|window|navigator|localStorage|matchMedia|ResizeObserver)['"]\s+in\s/,
  // 앞에 `.`이나 낱말 글자가 있으면 우리 자료구조의 속성이다 —
  // `record.document?.manifest`(project/storage.ts)가 실제로 그렇다.
  /(?<![.\w$])(?:document|window|navigator|localStorage|matchMedia|ResizeObserver)\s*\?\./,
]

function strayDomChecks(source: string): string[] {
  return withoutComments(source)
    .filter((line) => STRAY_DOM_CHECKS.some((pattern) => pattern.test(line)))
    .map((line) => line.trim())
}

function hasDomGuard(source: string): boolean {
  return withoutComments(source).some((line) => DOM_GUARD.test(line))
}

function codeFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry)
    if (statSync(path).isDirectory()) return codeFiles(path)
    return /\.(?:ts|vue)$/.test(entry) ? [path] : []
  })
}

const sources = new Map<string, string>()
function sourceOf(path: string): string {
  const cached = sources.get(path)
  if (cached !== undefined) return cached
  const text = readFileSync(path, 'utf-8')
  sources.set(path, text)
  return text
}

/**
 * import 대상 중 **우리 소스인 것만.** 외부 패키지는 이 규칙의 관심이 아니다.
 * `await import(...)`도 센다 — 지금 안 불러도 검사가 await하면 그때 닿는다.
 */
function localImports(file: string, source: string): string[] {
  const found: string[] = []
  for (const match of source.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
    const specifier = match[1] ?? ''
    if (!specifier.startsWith('.') && !specifier.startsWith('@/')) continue
    const base = specifier.startsWith('@/')
      ? join(SRC, specifier.slice(2))
      : resolve(dirname(file), specifier)
    const hit = [base, `${base}.ts`, `${base}.vue`, join(base, 'index.ts')].find(
      (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
    )
    if (hit !== undefined) found.push(hit)
  }
  return found
}

/** 이 파일에서 (전이적으로) 닿는 첫 DOM 가드 모듈. 없으면 `null`. */
function reachesDomGuard(file: string, seen: Set<string> = new Set()): string | null {
  if (seen.has(file)) return null
  seen.add(file)
  const source = sourceOf(file)
  if (file.startsWith(SRC) && hasDomGuard(source)) return file
  for (const dependency of localImports(file, source)) {
    const hit = reachesDomGuard(dependency, seen)
    if (hit !== null) return hit
  }
  return null
}

/** 첫 줄에 적는다. vitest는 파일 첫 주석에서 이것을 읽는다. */
const DECLARES_JSDOM = /^\/\/\s*@vitest-environment\s+jsdom\s*$/m

function specFiles(): string[] {
  return codeFiles(join(process.cwd(), 'tests')).filter((path) => path.endsWith('.spec.ts'))
}

describe('검사기가 실제로 잡는다', () => {
  for (const rule of RULES) {
    describe(rule.name, () => {
      for (const line of rule.violations) {
        it(`위반을 잡는다: ${line}`, () => {
          expect(hits(rule, line)).toBe(true)
        })
      }
      for (const line of rule.allowed) {
        it(`정상을 안 잡는다: ${line}`, () => {
          expect(hits(rule, line)).toBe(false)
        })
      }
      for (const [index, source] of (rule.wrapped ?? []).entries()) {
        /**
         * **줄이 펴져도 잡는가** (`architecture.md` §9.3.1의 규약 2).
         *
         * 한 줄짜리 표본만으로는 이 축을 한 번도 안 태운다 — 그래서 창을 세우고도
         * 규칙 하나가 새어 나갔다 (R14-5 감사 A-1).
         */
        it(`prettier가 편 위반도 잡는다 (${index + 1})`, () => {
          // 표본이 진짜로 여러 줄인지부터 본다 - 한 줄에 다 있으면 이 검사는 아무것도
          // 안 재는 것이 된다.
          const perLine = source.split('\n').filter((line) => hits(rule, line))
          expect(perLine, 'the shape must be one that line-by-line reading cannot catch').toEqual(
            [],
          )
          const found = windowedHits((text) => hits(rule, text), source, 'wrapped')
          expect(found).toHaveLength(1)

          /**
           * **적힌 자리를 열면 위반이 거기 있어야 한다** (2026-09-01 R17 감사 C-1).
           *
           * 개수만 세던 동안은 **창 좁히기를 통째로 지워도 336개가 전부 초록**이었다
           * (돌연변이 M7). 좁히기를 넣은 이유가 *"그 줄을 열면 위반이 없었다"*는 것이라
           * (감사자가 76행에 심은 것을 71행이라 보고했다), **개수는 그 이유를 하나도
           * 안 지킨다.**
           */
          const where = /^wrapped:(\d+)(?:-(\d+))?\s/.exec(found[0] ?? '')
          expect(where, 'the hit must name where it is').not.toBeNull()
          const from = Number(where?.[1])
          const to = Number(where?.[2] ?? where?.[1])
          const named = source.split('\n').slice(from - 1, to)
          expect(hits(rule, named.join(' ')), `${found[0]} must hit when read alone`).toBe(true)
        })
      }
    })
  }

  it('주석은 걷어낸다', () => {
    const source = [
      '<!-- text-sm 은 금지다 -->',
      '/* w-[327px] 도 금지 */',
      '// text-xs 금지',
    ].join('\n')
    expect(withoutComments(source).join('').trim()).toBe('')
  })

  it('여러 줄 HTML 주석도 걷어내고 줄 수는 그대로다', () => {
    const source = ['<!--', 'text-sm 은 금지다', '-->', '<p class="text-base">x</p>'].join('\n')
    const lines = withoutComments(source)
    expect(lines).toHaveLength(4)
    expect(lines.slice(0, 3).join('').trim()).toBe('')
    expect(lines[3]).toContain('text-base')
  })

  /**
   * **URL 안의 `//`는 주석이 아니다.**
   *
   * 이 파일은 한때 `line.replace(/\/\/.*$/, '')` 한 줄로 주석을 걷었다. 그래서
   * `href="https://…"`가 앞에 붙은 줄은 **그 지점부터 끝까지가 소스에서 사라졌고**,
   * 줄 단위로 도는 규칙 전부가 그 한 줄에서 통째로 꺼졌다 (R8 감사 A-1).
   * `class="text-xs"`도 `w-[327px]`도 조립한 단계 문구도 아무것도 안 잡혔다.
   */
  it('따옴표 안의 //는 주석이 아니다 - 링크가 든 줄에서도 규칙이 산다', () => {
    const line = '<a href="https://example.org" class="text-xs">x</a>'
    expect(withoutComments(line)[0]).toContain('text-xs')
  })

  /**
   * **한 줄 속성값 속 `<!--`도 주석이 아니다** (#30에서 쟀다). 이 스캐너는 따옴표를 줄 안에서 따라가므로
   * 속성값 `'<!--'`·`"<!--"`에서 주석을 열지 않는다. **여러 줄에 걸친 속성값·템플릿 리터럴과 정규식
   * 리터럴 안의 표시는 못 가른다** — 따옴표를 줄마다 새로 세기 때문이다(`docs/rule-coverage.md`의
   * "소스를 글자로 보는 검사가 주석을 파서로 걷는가" 줄).
   */
  it('한 줄 속성값 속 `<!--`는 주석이 아니다 - 그 사이 규칙이 산다', () => {
    const double = '<template><p title="<!--">x</p><p class="text-xs" title="-->">y</p></template>'
    expect(withoutComments(double).join('')).toContain('text-xs')
    const single = "<template><p title='<!--'>x</p><p class='text-xs' title='-->'>y</p></template>"
    expect(withoutComments(single).join('')).toContain('text-xs')
  })

  /**
   * **`.ts`의 `<!--`는 주석이 아니다** (R41 별건 B). 정규식 리터럴 안의 `<!--`를 HTML
   * 주석으로 읽으면 그 뒤를 다음 `-->`까지 삼킨다. 표본은 `project/portfolio.ts`의 그
   * 모양이고, 삼켜지는 자리에 `secure-context-rules`와 `i18n-usage`가 막는 코드를 둔다.
   */
  it('`.ts`의 `<!--`는 주석이 아니다 - 그 뒤 코드가 규칙에서 안 사라진다', () => {
    const source = [
      'const COMMENT_BLOCK_OPEN = /^ {0,3}<!--/',
      'export const id = (): string => crypto.randomUUID()',
      "throw new Error('hidden')",
      '/** `-->`가 없으면 그냥 글자로 남는다 */',
    ].join('\n')
    const code = withoutComments(source).join('\n')
    expect(code).toContain('crypto.randomUUID()')
    expect(code).toContain("throw new Error('hidden')")
    // 마크업이면 지금처럼 HTML 주석으로 걷는다.
    expect(withoutComments(['<!--', 'text-sm', '-->'].join('\n')).join('').trim()).toBe('')
    // BOM과 앞 공백 뒤의 `<`도 마크업이다 — 윈도 편집기가 붙이는 BOM에 판정이 안 속는다.
    const bom = String.fromCharCode(0xfeff)
    expect(isMarkup(`${bom}<template><!-- text-sm --></template>`)).toBe(true)
    expect(isMarkup(`${bom}\n  <template></template>`)).toBe(true)
    const kept = withoutComments(`${bom}<template><!-- text-sm --></template>`).join('')
    expect(kept).not.toContain('text-sm')
  })

  /**
   * **마크업 판정이 실제 파일에서 맞는가.** `isMarkup`은 첫 글자만 보므로, 그 가정이 깨지는
   * 파일(`<`로 시작하지 않는 `.vue`, `<`로 시작하는 `.ts`)이 생기면 여기서 운다.
   */
  it('src의 `.vue`는 전부 마크업이고 `.ts`는 전부 아니다', () => {
    const wrong = sourceFiles(SRC).filter(
      (path) => isMarkup(readFileSync(path, 'utf-8')) !== path.endsWith('.vue'),
    )
    expect(sourceFiles(SRC).some((path) => path.endsWith('.vue'))).toBe(true)
    expect(wrong).toEqual([])
  })
})

/**
 * **오래 도는 예측은 화면에 양보한다** (`screen.ts`의 `yieldToScreen`).
 *
 * 예측은 메인 스레드에서 돈다. 한 작업 안에서 동기로 끝나면 `AppButton`의 이중 실행
 * 방지가 통째로 무력해진다 — 꺼짐이 화면에 서기 전에 풀려서, **연타한 만큼 계산이 다시
 * 돌고 브라우저가 먹통이 된다**(2026-08-14, 이미지 예측 화면에서 실제로 그랬다).
 *
 * **눈으로는 "느리다"로만 보이는 결함이라** 검사가 본다. 예측 판이 하나 더 생기는 날
 * (음성·텍스트) 같은 실수를 그대로 반복할 자리다.
 */
describe('예측 판은 화면에 양보한다', () => {
  const PREDICT_DIR = join(SRC, 'views', 'predict')

  /**
   * **손으로 적지 않는다.** 예전에는 판 이름 둘을 배열에 박아 두었는데, 그러면
   * **빠진 판을 아무도 못 본다** — `BatchPredict.vue`가 실제로 그렇게 빠져 있었고
   * (V11 R4 B-1) 그 파일이 예측 경로에서 가장 무거운 고리를 돈다. 판이 하나 더
   * 생기는 날(음성·텍스트) 같은 실수를 반복할 자리이기도 하다.
   *
   * 판정 기준은 **무거운 계산을 부르거나, 스스로 양보를 부르거나**다. 목록을 부르지 않는
   * 표시용 부품(`InputRow`·`PredictFilters` 따위)은 여기 해당하지 않는다.
   *
   * **뒤엣것이 빠져 있었다.** 기준이 호출 이름 둘뿐이라 `ImageClusterEvidence.vue`가
   * 검사 밖이었다 — **스스로 `yieldToScreen`을 부르는 판인데** 그 유일한 호출을 지워도
   * 아무도 안 울었다 (R8 감사 B-2). 무겁다고 스스로 선언한 판이 판정 밖에 있으면
   * 이 머리말의 "빠진 판을 아무도 못 본다"가 그대로 다시 일어난다.
   *
   * **정규식을 안 쓴다.** 상태가 없어야 하고, 이 파일에 정규식으로 적어 넣다가
   * 제어문자가 박혀 **조용히 아무것도 안 잡은 적이 있다** (2026-08-18).
   */
  const HEAVY = ['predictPage', 'loadModel', 'yieldToScreen']
  const PANELS = readdirSync(PREDICT_DIR)
    .filter((name) => name.endsWith('.vue'))
    .filter((name) => {
      const source = withoutComments(readFileSync(join(PREDICT_DIR, name), 'utf-8')).join('\n')
      return HEAVY.some((call) => source.includes(call))
    })

  /**
   * **요구가 판마다 다르다.**
   *
   * 단위를 돌며 계산하는 판은 **시작하기 전에 한 번, 단위마다 한 번**이라 둘이다.
   * 한 덩어리로 끝나는 판(`ImageClusterEvidence` — 군집 하나의 대표를 찾는다)은
   * 나눌 단위가 없으므로 **상자를 먼저 세우는 한 번**이 요구의 전부다. 거기에 둘을
   * 요구하면 지킬 수 없는 규칙이 되고, 하나로 낮추면 도는 판에서 하나가 사라져도
   * 안 울게 된다. 그래서 가른다.
   *
   * 가르는 기준은 **`for`가 있는가**다. 문자열로 본다 — 정규식을 안 쓰는 이유는 위와 같다.
   */
  function loopsOverUnits(source: string): boolean {
    return withoutComments(source).some((line) => line.includes('for ('))
  }

  /** 훑을 파일이 실제로 있어야 한다. 0개면 판정이 썩은 것이지 규칙이 지켜진 게 아니다. */
  it('검사할 판을 실제로 찾는다', () => {
    expect(
      PANELS.length,
      `a panel under ${PREDICT_DIR} that calls heavy work`,
    ).toBeGreaterThanOrEqual(4)
  })

  /** **양쪽 갈래가 다 비어 있지 않아야 한다.** 한쪽이 0이면 그 갈래는 아무것도 안 지킨다. */
  it('두 갈래가 다 서 있다', () => {
    const sources = PANELS.map((name) => readFileSync(join(PREDICT_DIR, name), 'utf-8'))
    expect(sources.filter(loopsOverUnits)).not.toHaveLength(0)
    expect(sources.filter((source) => !loopsOverUnits(source))).not.toHaveLength(0)
  })

  for (const name of PANELS) {
    it(`${name}의 예측이 양보한다`, () => {
      const source = readFileSync(join(PREDICT_DIR, name), 'utf-8')
      const calls = [
        ...withoutComments(source)
          .join('\n')
          .matchAll(/await yieldToScreen\(\)/g),
      ]
      const least = loopsOverUnits(source) ? 2 : 1
      expect(calls.length, `${name}: calls yieldToScreen`).toBeGreaterThanOrEqual(least)
    })
  }

  /**
   * **양보하는 것과 멈추는 것은 다른 일이다.** `yieldToScreen()`은 화면에 그릴 틈을 줄
   * 뿐이고, 학생이 다른 단계로 넘어가도 그 틈마다 계산이 다시 이어진다 — 아무도 안 보는
   * 답을 위해 `사진 × 모델`이 끝까지 돈다.
   *
   * **워커를 끊는 것으로는 절반이다.** `ImagePredictPanel`은 임베딩 워커를 끊고 있었고
   * 주석도 *"떠날 때 끊는다"*라고 말했는데, 그 뒤의 답 루프는 워커가 아니라 컴포넌트
   * 안에서 돌아 그대로 남아 있었다 (2026-08-29 사용자 지적).
   *
   * **도는 판만 본다.** 한 덩어리로 끝나는 판은 중간에 끊을 자리가 없다 — 위의 양보
   * 규칙이 갈래를 가르는 이유와 같다.
   *
   * **파일을 내놓는 계산은 예외다** — `BatchPredict`의 내려받기는 떠나도 끝까지 간다.
   * 학생이 누른 버튼이 조용히 아무 파일도 안 내놓으면 그건 고장으로 읽힌다. 그래서 판
   * 하나에 **막는 자리 하나**만 있으면 통과다.
   */
  describe('도는 판은 떠나면 멈춘다', () => {
    /**
     * **수명은 이제 `useWork`가 든다** (2026-09-02 R23 B-2). 화면이 `let alive = true`를
     * 손으로 들던 것을 `alive()`/`retire()`가 가져갔으므로 두 표기를 다 받는다 —
     * 아직 `useWork`를 안 쓰는 판(`TabularPredictPanel`)이 옛 표기로 남아 있다.
     */
    /**
     * **낱말이 아니라 부름을 본다** (2026-09-02 R23 재감사 C-2). `onBeforeUnmount`를
     * 글자로만 찾던 때는 **`import` 줄이 그 조건을 만족시켰다** — 등록을 통째로 지워도
     * 이 규칙이 초록이었다. 여는 괄호까지 요구하고 `import` 줄은 뺀다.
     */
    const REGISTERS = /onBeforeUnmount\s*\(/
    const GUARDS = /if \(!alive\(?\)?\)/

    function stopsOnLeave(source: string): boolean {
      const lines = withoutComments(source).filter((line) => !line.trimStart().startsWith('import'))
      return lines.some((line) => REGISTERS.test(line)) && lines.some((line) => GUARDS.test(line))
    }

    it('검사기가 안 멈추는 판을 잡는다', () => {
      expect(stopsOnLeave('for (const x of xs) { await yieldToScreen() }')).toBe(false)
    })

    it('검사기가 워커만 끊는 판을 잡는다 - 루프는 그대로 돌아간다', () => {
      const half = [
        'onBeforeUnmount(() => {',
        '  running.value?.cancel()',
        '})',
        'for (const x of xs) { await yieldToScreen() }',
      ].join('\n')
      expect(stopsOnLeave(half)).toBe(false)
    })

    it('검사기가 주석 속의 표시는 안 센다', () => {
      const commented = ['// if (!alive) return', 'onBeforeUnmount(() => {})'].join('\n')
      expect(stopsOnLeave(commented)).toBe(false)
    })

    it('검사기가 둘 다 갖춘 판은 안 잡는다', () => {
      const whole = ['onBeforeUnmount(() => {})', 'if (!alive) return'].join('\n')
      expect(stopsOnLeave(whole)).toBe(true)
    })

    it('검사기가 useWork의 수명 표기도 받는다', () => {
      const viaWork = ['onBeforeUnmount(retire)', 'if (!alive()) return'].join('\n')
      expect(stopsOnLeave(viaWork)).toBe(true)
    })

    /**
     * **`import` 줄은 등록이 아니다** (R23 재감사 C-2). 이것을 안 가르던 때는 두 화면에서
     * `onBeforeUnmount(retire)`를 통째로 지워도 이 규칙이 초록이었다.
     */
    it('검사기가 import 줄을 등록으로 안 센다', () => {
      const onlyImport = ["import { onBeforeUnmount } from 'vue'", 'if (!alive()) return'].join(
        '\n',
      )
      expect(stopsOnLeave(onlyImport)).toBe(false)
    })

    const LOOPING = PANELS.filter((name) =>
      loopsOverUnits(readFileSync(join(PREDICT_DIR, name), 'utf-8')),
    )

    /** 0개면 판정이 썩은 것이지 규칙이 지켜진 게 아니다. 위의 양보 규칙과 같은 이유다. */
    it('검사할 판을 실제로 찾는다', () => {
      expect(LOOPING.length, 'a panel that loops over units').toBeGreaterThanOrEqual(3)
    })

    for (const name of LOOPING) {
      it(`${name}이 떠나면 멈춘다`, () => {
        expect(stopsOnLeave(readFileSync(join(PREDICT_DIR, name), 'utf-8')), name).toBe(true)
      })
    }
  })
})

/**
 * **모든 버튼 변종이 테두리를 갖는다. 보이든 안 보이든.**
 *
 * 테두리가 있는 변종만 2px 높아서 나란히 세우면 줄이 어긋난다. 실제로 첫 화면의 버튼
 * 셋이 64·66·69px이었고, **원인이 색이 아니라 상자라서 눈으로는 원인을 못 짚는다.**
 * 안 보여야 하는 자리는 `border-transparent`로 두고 자리는 언제나 차지한다.
 */
describe('버튼의 상자가 변종마다 같다', () => {
  const SOURCE = readFileSync(join(SRC, 'components', 'AppButton.vue'), 'utf-8')

  /**
   * VARIANTS 표의 `이름: '클래스들'` 줄만 뽑는다.
   *
   * **따옴표로 감싼 열쇠도 읽는다.** `(\w+):`였을 때 `'ghost-danger':` 하나가 통째로
   * 안 뽑혀 **여섯 중 다섯만 검사됐다** (R14-2 감사 A-1). 하이픈이 든 이름은 열쇠에
   * 따옴표가 필요하므로, 이름을 늘리는 사람이 그 사실을 알 길이 없다.
   */
  function variantClasses(source: string): [string, string][] {
    const table = source.slice(source.indexOf('const VARIANTS'))
    return [...table.slice(0, table.indexOf('}')).matchAll(/'?([\w-]+)'?:\s*'([^']*)'/g)].map(
      (match) => [match[1] ?? '', match[2] ?? ''],
    )
  }

  /** `type Variant = 'a' | 'b' | …`의 항들. 표가 몇 줄이어야 하는지의 유일한 출처다. */
  function declaredVariants(source: string): string[] {
    const line = /type Variant = ([^\n]+)/.exec(source)?.[1] ?? ''
    return [...line.matchAll(/'([\w-]+)'/g)].map((match) => match[1] ?? '')
  }

  /**
   * **이름 둘을 `toContain`으로 보는 것으로는 부족하다.** 그 둘이 하필 따옴표 없는
   * 안전한 열쇠였고, 표에 몇이 들어왔는지는 아무도 안 셌다 (공통 §2.8).
   */
  it('검사기가 표를 통째로 읽는다 - 타입이 말하는 수만큼', () => {
    const names = variantClasses(SOURCE).map(([name]) => name)
    const declared = declaredVariants(SOURCE)
    expect(declared.length, 'this check needs the variant union to be read').toBeGreaterThan(1)
    expect([...names].sort()).toEqual([...declared].sort())
  })

  it('검사기가 따옴표로 감싼 열쇠도 읽는다', () => {
    const table = "const VARIANTS = {\n  'ghost-danger': 'text-danger',\n}"
    expect(variantClasses(table)).toEqual([['ghost-danger', 'text-danger']])
  })

  it('검사기가 테두리 없는 변종을 잡는다', () => {
    const broken = "const VARIANTS = {\n  ghost: 'text-ink-soft',\n}"
    expect(
      variantClasses(broken).filter(([, classes]) => !/\bborder\b/.test(classes)),
    ).toHaveLength(1)
  })

  it('지금 모든 변종에 테두리가 있다', () => {
    const missing = variantClasses(SOURCE)
      .filter(([, classes]) => !/\bborder\b/.test(classes))
      .map(([name]) => name)
    expect(missing).toEqual([])
  })
})

/**
 * **라우트가 그리는 화면은 루트가 하나여야 한다.**
 *
 * `App.vue`가 라우트 전환에 `<Transition>`을 쓰는데, 트랜지션은 자식이 **하나**여야 한다.
 * 루트가 둘 이상이면 작업 공간이 통째로 비고 DOM에는 `<!---->`만 남는다 — 그런데
 * **새로고침하면 정상으로 보여서** 원인을 짚기가 아주 어렵다. 실제로 그렇게 겪었다.
 *
 * `v-if` / `v-else` 짝은 한 노드로 컴파일되므로 루트 하나다. 세는 것은 **동시에 그려질 수
 * 있는 것**의 수다.
 */
describe('화면의 루트가 하나다', () => {
  const VIEWS = join(SRC, 'views')

  interface Root {
    readonly tag: string
    readonly attrs: string
  }

  /**
   * 최상위 여는 태그들. `.vue`의 최상위는 두 칸 들여쓰기다(Prettier가 맞춰 준다).
   *
   * **주석은 SFC 문법 트리가 가른다** (#30) — *"검사기가 잡는다: 속성값 속 주석 표시 사이의 루트"*가 문다.
   */
  function roots(source: string, path = 'sample.vue'): Root[] {
    const block = parsedTemplateOf(path, source)
    // 여기도 `ATTRS`다. 루트 태그가 `<div v-if="rows.length > 0">`이면 `[^>]*`에서
    // 잘려 **그 화면의 루트를 하나 덜 세고**, 루트가 둘인 것을 못 본다.
    const rootTag = new RegExp(String.raw`^ {2}<([A-Za-z][\w-]*)(${ATTRS})>`, 'gm')
    return [...block.matchAll(rootTag)].map((match) => ({
      tag: match[1] ?? '',
      attrs: match[2] ?? '',
    }))
  }

  /** 동시에 그려질 수 있는 루트. v-else 가지는 앞의 것과 같은 자리를 나눠 쓴다. */
  function drawnAtOnce(source: string, path?: string): string[] {
    return roots(source, path)
      .filter((root) => !/\bv-else\b|\bv-else-if=/.test(root.attrs))
      .map((root) => root.tag)
  }

  it('검사기가 v-else 짝을 하나로 센다', () => {
    const source = '<template>\n  <div v-if="x">a</div>\n\n  <AppEmpty v-else />\n</template>'
    expect(drawnAtOnce(source)).toEqual(['div'])
  })

  /**
   * **속성값 속 주석 표시가 루트를 지우지 않는다** (#30). `<!--[\s\S]*?-->`로 걷던 때는 첫 루트의 속성값
   * `'<!--'`에서 열려 마지막 루트의 `'-->'`까지 삼켜, 여러 루트를 하나로 셌다.
   */
  it('검사기가 잡는다: 속성값 속 주석 표시 사이의 루트', () => {
    const source = [
      '<template>',
      '  <div title="<!--">a</div>',
      '',
      '  <section>b</section>',
      '',
      '  <i title="-->" />',
      '</template>',
    ].join('\n')
    expect(drawnAtOnce(source)).toEqual(['div', 'section', 'i'])
  })

  it('검사기가 안 잡는다: 주석 안의 루트', () => {
    const source =
      '<template>\n  <div>a</div>\n\n  <!--\n  <section>b</section>\n  -->\n</template>'
    expect(drawnAtOnce(source)).toEqual(['div'])
  })

  it('검사기가 여분의 루트를 잡는다', () => {
    const source =
      '<template>\n  <div v-if="x">a</div>\n\n  <AppEmpty v-else />\n\n  <AppDialog\n    :open="y"\n  >\n  </AppDialog>\n</template>'
    expect(drawnAtOnce(source)).toEqual(['div', 'AppDialog'])
  })

  it('지금 모든 화면의 루트가 하나다', () => {
    const found = readdirSync(VIEWS)
      .filter((entry) => entry.endsWith('.vue'))
      .map((entry) => {
        const path = join(VIEWS, entry)
        return { entry, tags: drawnAtOnce(readFileSync(path, 'utf-8'), path) }
      })
      .filter(({ tags }) => tags.length !== 1)
      .map(({ entry, tags }) => `${entry}  ${tags.join(', ')}`)
    expect(found).toEqual([])
  })
})

describe('버튼이 두 번 눌리지 않는다', () => {
  const NEWLINE = String.fromCharCode(10)

  it('검사기가 안 막힌 버튼을 잡는다', () => {
    const source = [
      'async function save() {}',
      '<template>',
      '<AppButton @click="save">x</AppButton>',
    ].join(NEWLINE)
    expect(unguardedButtons(source)).toEqual(['save'])
  })

  it('검사기가 action과 동기 핸들러는 안 잡는다', () => {
    const source = [
      'async function save() {}',
      'function close() {}',
      '<template>',
      '<AppButton :action="save">x</AppButton>',
      '<AppButton @click="close">x</AppButton>',
    ].join(NEWLINE)
    expect(unguardedButtons(source)).toEqual([])
  })

  /**
   * **기다리는 것이 다음 틱뿐인 둘.** 규칙이 지키려는 것은 "오래 걸리는 일"이고,
   * 이 둘은 두 번 눌려도 같은 자리에 머문다. **파일과 이름을 함께 못 박는다** —
   * 이름만 적으면 다른 화면의 같은 이름이 조용히 함께 빠져나간다.
   */
  const ALLOWED = new Set([
    // 가드 자신이다. 이 함수가 `blocked`를 보고 두 번째 클릭을 버린다.
    'components/AppButton.vue  run',
    // `await nextTick()` 뒤에 `select()`뿐이다. 두 번 누르면 글자가 두 번 선택된다.
    'components/ProjectName.vue  start',
  ])

  /**
   * `@/…` 임포트를 소스로 바꿔 준다. **`unguardedButtons`가 임포트를 한 겹 따라갈 때 쓴다**
   * (2026-09-01 감사 B-3). 없는 파일이면 `null`이고, 그때는 따라가지 않는다.
   */
  function moduleSource(specifier: string, from?: string): string | null {
    /**
     * **별칭과 상대 경로를 다 푼다** (2026-09-01 감사 B-1). `@/`만 풀던 때는 **같은 파일을
     * `../`로 들여오면** 규칙이 그 async 함수를 몰랐다 — 감사자가 실물로 재현했다(`@/`면
     * 울고 `../`면 안 운다). 지금 그런 자리는 0건이지만 **막는 것이 아무것도 없었다.**
     *
     * **재수출은 안 따라간다** (`export * from`). 한 겹만 본다는 뜻이고, 지금 저장소의
     * 재수출 인덱스 아래에는 async 함수가 하나도 없다.
     */
    const base = specifier.startsWith('@/')
      ? join(SRC, specifier.slice(2))
      : specifier.startsWith('.') && from !== undefined
        ? join(dirname(from), specifier)
        : null
    if (base === null) return null
    for (const suffix of ['.ts', '.vue', '/index.ts']) {
      // 날것으로 준다. **주석을 걷는 것은 받는 쪽(`unguardedButtons`)의 일이다** —
      // 여기서 걷으면 해결기를 세워 넘기는 짝들이 그 자리를 안 지나간다 (R17 감사 B-2).
      if (existsSync(`${base}${suffix}`)) return readFileSync(`${base}${suffix}`, 'utf-8')
    }
    return null
  }

  /**
   * **검사기 자체를 검사한다** (2026-09-01 감사 B-2). 임포트 한 겹 따라가기는 이번에
   * 새로 생긴 능력인데 **그 짝이 없었다** — `moduleSource`를 통째로 `null`로 죽여도
   * 202개가 초록이었다. 이 파일의 다른 검사기 열둘은 전부 합성 소스로 물리는 짝을 갖는다.
   */
  describe('임포트를 한 겹 따라간다', () => {
    // **`<template>`부터 본다** — 검사기가 그 뒤만 훑는다. 합성 소스도 같아야 한다.
    const button = '<template><AppButton @click="save">저장</AppButton></template>'

    it('들여온 async 함수를 잡는다', () => {
      const found = unguardedButtons(
        `import { save } from '@/x'
${button}`,
        () => 'export async function save(): Promise<void> {}',
      )
      expect(found).toEqual(['save'])
    })

    it('들여온 동기 함수는 안 잡는다', () => {
      const found = unguardedButtons(
        `import { save } from '@/x'
${button}`,
        () => 'export function save(): void {}',
      )
      expect(found).toEqual([])
    })

    it('이름을 바꿔 들여와도 잡는다', () => {
      const source = `import { store as save } from '@/x'
${button}`
      expect(
        unguardedButtons(source, () => 'export async function store(): Promise<void> {}'),
      ).toEqual(['save'])
    })

    it('따라갈 것이 없으면 안 잡는다 - 이 능력이 죽으면 여기가 아니라 위가 운다', () => {
      expect(
        unguardedButtons(
          `import { save } from '@/x'
${button}`,
          () => null,
        ),
      ).toEqual([])
    })

    /**
     * **주석의 옛 서명에 안 속는다** (2026-09-01 R17 감사 B-2). 이 저장소는 머리글에
     * 옛 서명을 그대로 인용하는 것이 관행이고, 날것으로 읽던 때는 그것이 **거짓 빨강**이
     * 됐다. 지금 저장소에 그 조합은 없다 — **다음 사람이 밟는다.**
     */
    it('주석에만 있는 async 서명에 안 속는다', () => {
      const found = unguardedButtons(
        `import { save } from '@/x'
${button}`,
        () => `/** 예전에는 export async function save 였다. 지금은 동기다. */
export function save(): void {}`,
      )
      expect(found).toEqual([])
    })
  })

  /**
   * **`moduleSource` 자체를 잰다** (2026-09-01 R17 감사 B-3).
   *
   * 위 짝들은 전부 해결기를 **세워서**(`() => '...'`) 넘기므로 `moduleSource`를 한 번도
   * 안 지나간다. 그리고 실소스 훑기는 `@/`뿐이라, **상대 경로 갈래를 통째로 지워도
   * 206개가 전부 초록이었다**(돌연변이 M5). 그 갈래를 넣은 근거가 *"`@/`면 울고 `../`면
   * 안 운다"*는 실물 재현이었는데 짝이 안 따라왔다.
   */
  describe('`moduleSource`가 두 표기를 다 푼다', () => {
    // 실제로 있는 파일로 잰다. **없는 파일로 재면 `null`끼리 같아서 늘 통과한다.**
    const viaAlias = moduleSource('@/limits')

    it('별칭을 푼다', () => {
      expect(viaAlias).not.toBeNull()
      expect(viaAlias).toContain('MAX_DATASET_ROWS')
    })

    it('상대 경로를 푼다 - 같은 파일에 닿는다', () => {
      expect(moduleSource('../limits', join(SRC, 'ml', 'backend.ts'))).toBe(viaAlias)
    })

    it('기준 파일이 없으면 상대 경로는 안 푼다', () => {
      expect(moduleSource('../limits')).toBeNull()
    })
  })

  it('지금 소스에 안 막힌 버튼이 없다', () => {
    const found = vueFiles(SRC).flatMap((path) =>
      unguardedButtons(readFileSync(path, 'utf-8'), (spec) => moduleSource(spec, path)).map(
        (name) =>
          `${path
            .slice(SRC.length + 1)
            .split('\\')
            .join('/')}  ${name}`,
      ),
    )
    expect(found.filter((one) => !ALLOWED.has(one))).toEqual([])
  })

  /**
   * **허용 목록이 실재하는 자리를 가리키는가.** 안 그러면 다음 사람이 그 파일을
   * 고치거나 지웠을 때 목록만 남아 "여기는 봤다"고 거짓말한다.
   */
  it('허용한 둘이 실제로 그 자리에 있다', () => {
    const found = new Set(
      vueFiles(SRC).flatMap((path) =>
        unguardedButtons(readFileSync(path, 'utf-8'), (spec) => moduleSource(spec, path)).map(
          (name) =>
            `${path
              .slice(SRC.length + 1)
              .split('\\')
              .join('/')}  ${name}`,
        ),
      ),
    )
    expect([...ALLOWED].filter((one) => !found.has(one))).toEqual([])
  })
})

describe('확인 모달이 걸린 라디오는 그룹째 되돌린다', () => {
  const NEWLINE = String.fromCharCode(10)

  it('검사기가 안 막힌 그룹을 잡는다', () => {
    const source = [
      'function requestRemove(): void {}',
      'function chooseHoldout(): void {',
      '  requestRemove()',
      '}',
      '<template>',
      '<input type="radio" name="g" @change="chooseHoldout" />',
      '<input type="radio" name="g" @change="chooseOther" />',
      '</template>',
    ].join(NEWLINE)
    expect(unguardedConfirmRadios(source)).toEqual([
      '<input type="radio" name="g" @change="chooseHoldout" />',
      '<input type="radio" name="g" @change="chooseOther" />',
    ])
  })

  it('검사기가 전부 등록된 그룹은 안 잡는다', () => {
    const source = [
      'function requestRemove(): void {}',
      'function chooseHoldout(): void {',
      '  requestRemove()',
      '}',
      '<template>',
      '<input :ref="guard.register(\'a\')" type="radio" name="g" @change="chooseHoldout" />',
      '<input :ref="guard.register(\'b\')" type="radio" name="g" @change="chooseOther" />',
      '</template>',
    ].join(NEWLINE)
    expect(unguardedConfirmRadios(source)).toEqual([])
  })

  it('검사기가 확인 모달이 없는 그룹은 안 잡는다', () => {
    const source = [
      'function chooseHoldout(): void {',
      '  doSomething()',
      '}',
      '<template>',
      '<input type="radio" name="g" @change="chooseHoldout" />',
      '<input type="radio" name="g" @change="chooseOther" />',
      '</template>',
    ].join(NEWLINE)
    expect(unguardedConfirmRadios(source)).toEqual([])
  })

  it('지금 소스에 안 막힌 확인 라디오가 없다', () => {
    const found = vueFiles(SRC).flatMap((path) =>
      unguardedConfirmRadios(readFileSync(path, 'utf-8')).map(
        (tag) => `${path.slice(SRC.length + 1)}  ${tag.trim()}`,
      ),
    )
    expect(found).toEqual([])
  })

  /**
   * **층이 하나 더 있다.** 위 검사는 `register(`가 적혀 있는지만 보고, 훅 안은
   * `radio-guard.spec.ts`가 태운다. 그 사이에 **되돌리기를 실제로 부르는 한 줄**이
   * 있는데 그것을 아무도 안 봤다 — 지워도 저장소 전체가 조용했다
   * (2026-08-31 사각 감사 A-5).
   *
   * 그때 학생이 겪는 일: 취소했는데 **라디오가 방금 누른 것에 머문다.** 값은 안
   * 바뀌었으므로 Vue는 DOM을 다시 안 쓰고, 브라우저는 이미 옮겨 둔 뒤다.
   */
  it('가드를 만든 화면은 되돌리기를 실제로 부른다', () => {
    const owners = vueFiles(SRC)
      .map((path) => ({ path, source: readFileSync(path, 'utf-8') }))
      .filter(({ source }) => source.includes('useRadioGroupGuard<'))

    expect(owners.length, 'this check needs a screen that uses the guard').toBeGreaterThan(0)
    const silent = owners
      .filter(({ source }) => !/\.resync\(/.test(source))
      .map(({ path }) => path.slice(SRC.length + 1))
    expect(silent).toEqual([])
  })
})

describe('잠기는 입력은 DOM을 스키마로 되돌린다', () => {
  const NEWLINE = String.fromCharCode(10)

  it('되돌리지 않는 잠기는 입력을 잡는다', () => {
    const source = [
      'function onStratify(): void {',
      '  apply(withSplit(file.document, { stratify: true }, now()))',
      '}',
      '<template>',
      '<input type="checkbox" :checked="x" :disabled="locked" @change="onStratify" />',
      '</template>',
    ].join(NEWLINE)
    expect(unsyncedLockedInputs(source)).toEqual([
      '<input type="checkbox" :checked="x" :disabled="locked" @change="onStratify" />',
    ])
  })

  it('되돌리는 핸들러는 안 잡는다', () => {
    const source = [
      'function onStratify(event: Event): void {',
      '  apply(withSplit(file.document, { stratify: true }, now()))',
      '  input.checked = settings.split.stratify',
      '}',
      '<template>',
      '<input type="checkbox" :checked="x" :disabled="locked" @change="onStratify" />',
      '</template>',
    ].join(NEWLINE)
    expect(unsyncedLockedInputs(source)).toEqual([])
  })

  it('라디오 그룹 가드에 등록된 입력은 안 잡는다 - 되돌리기가 취소 시점에 있다', () => {
    const source = [
      'function chooseProvided(): void {',
      '  requestApplyTest()',
      '}',
      '<template>',
      `<input :ref="guard.register('provided')" type="radio" :disabled="!ok" @change="chooseProvided" />`,
      '</template>',
    ].join(NEWLINE)
    expect(unsyncedLockedInputs(source)).toEqual([])
  })

  it('되돌리지 않는 숫자 칸을 잡는다 - 잠겨 있지 않아도 본다', () => {
    const source = [
      'function setRows(raw: string): void {',
      '  apply(withSampling(file.document, clamp(raw), now()))',
      '}',
      '<template>',
      '<input type="number" :value="n" @change="setRows($event.target.value)" />',
      '</template>',
    ].join(NEWLINE)
    expect(unsyncedLockedInputs(source)).toEqual([
      '<input type="number" :value="n" @change="setRows($event.target.value)" />',
    ])
  })

  it('요소를 받아 되돌리는 숫자 칸은 안 잡는다', () => {
    const source = [
      'function setRows(input: HTMLInputElement): void {',
      '  apply(withSampling(file.document, clamp(input.value), now()))',
      '  input.value = String(next)',
      '}',
      '<template>',
      '<input type="number" :value="n" @change="setRows($event.target)" />',
      '</template>',
    ].join(NEWLINE)
    expect(unsyncedLockedInputs(source)).toEqual([])
  })

  it('ref에 쓰는 것은 되돌리기가 아니다 - 요소를 받는 함수만 센다', () => {
    // `foo.value = ...`는 Vue의 ref에도 그대로 나오는 모양이다. 그것만 보면
    // 아무 핸들러나 되돌린다고 판정해 검사가 통째로 무력해진다.
    const source = [
      'function setRows(raw: string): void {',
      '  opened.value = null',
      '  apply(withSampling(file.document, clamp(raw), now()))',
      '}',
      '<template>',
      '<input type="number" :value="n" @change="setRows($event.target.value)" />',
      '</template>',
    ].join(NEWLINE)
    expect(unsyncedLockedInputs(source)).toHaveLength(1)
  })

  it('잠기지 않는 입력은 안 잡는다 - 한 번 더 누르면 맞아진다', () => {
    const source = [
      'function onTestSize(): void {',
      '  apply(withSplit(file.document, { testSize: 0.2 }, now()))',
      '}',
      '<template>',
      '<input type="range" :value="size" @change="onTestSize" />',
      '</template>',
    ].join(NEWLINE)
    expect(unsyncedLockedInputs(source)).toEqual([])
  })

  it('지금 소스에 안 막힌 잠기는 입력이 없다', () => {
    const found = vueFiles(SRC).flatMap((path) =>
      unsyncedLockedInputs(readFileSync(path, 'utf-8')).map(
        (tag) => `${path.slice(SRC.length + 1)}  ${tag.replace(/\s+/g, ' ').trim()}`,
      ),
    )
    expect(found).toEqual([])
  })
})

describe('나열에서 이름은 배지, 값은 plaintext다', () => {
  const NEWLINE = String.fromCharCode(10)

  it('배지 없는 이름을 잡는다', () => {
    const source = [
      '<template>',
      '<dl>',
      '  <div class="flex items-baseline gap-1.5"><dt>a</dt><dd>1</dd></div>',
      '</dl>',
      '</template>',
    ].join(NEWLINE)
    expect(unbadgedMetaNames(source)).toEqual(['<dt>a</dt>'])
  })

  it('배지가 있으면 안 잡는다', () => {
    const source = [
      '<template>',
      '<dl>',
      '  <div class="flex items-baseline gap-1.5"><dt><AppBadge>a</AppBadge></dt><dd>1</dd></div>',
      '</dl>',
      '</template>',
    ].join(NEWLINE)
    expect(unbadgedMetaNames(source)).toEqual([])
  })

  it('class가 첫 속성이 아니어도 잡는다', () => {
    const source = [
      '<template>',
      '<dl>',
      '  <div v-if="ok" class="flex items-baseline gap-1.5"><dt>a</dt><dd>1</dd></div>',
      '</dl>',
      '</template>',
    ].join(NEWLINE)
    expect(unbadgedMetaNames(source)).toEqual(['<dt>a</dt>'])
  })

  it('gap-1.5 뒤에 클래스가 더 붙어도 잡는다', () => {
    const source = [
      '<template>',
      '<dl>',
      '  <div class="flex items-baseline gap-1.5 shrink-0"><dt>a</dt><dd>1</dd></div>',
      '</dl>',
      '</template>',
    ].join(NEWLINE)
    expect(unbadgedMetaNames(source)).toEqual(['<dt>a</dt>'])
  })

  it('숨긴 이름은 안 잡는다 - 값 자체가 무엇인지 말하는 자리다', () => {
    const source = [
      '<template>',
      '<dl>',
      '  <div class="flex items-baseline gap-1.5"><dt class="sr-only">a</dt><dd>1</dd></div>',
      '</dl>',
      '</template>',
    ].join(NEWLINE)
    expect(unbadgedMetaNames(source)).toEqual([])
  })

  it('가운뎃점 구분자를 잡는다', () => {
    const source = '<span class="text-line-strong" aria-hidden="true"> · </span>'
    expect(strayDotSeparators(source)).toHaveLength(1)
  })

  it('지금 소스에 배지 없는 이름이 없다', () => {
    const found = vueFiles(SRC).flatMap((path) =>
      unbadgedMetaNames(readFileSync(path, 'utf-8')).map(
        (tag) => `${path.slice(SRC.length + 1)}  ${tag.trim()}`,
      ),
    )
    expect(found).toEqual([])
  })

  it('가운뎃점은 하단 상태 표시줄에만 있다', () => {
    const found = vueFiles(SRC)
      .filter((path) => !path.endsWith('AppStatusBar.vue'))
      .flatMap((path) =>
        strayDotSeparators(readFileSync(path, 'utf-8')).map(
          (tag) => `${path.slice(SRC.length + 1)}  ${tag.trim()}`,
        ),
      )
    expect(found).toEqual([])
  })
})

/**
 * **테스트 데이터를 바꾸는 일은 실험을 지운다. 판이 둘이어도 계약은 하나여야 한다.**
 *
 * 이미지 판은 붙일 때만 안 묻고 올린 뒤에 "지웠습니다"라고 알렸다 — 같은 판의
 * [지우기]는 묻는데 [올리기]는 안 묻는 상태였다 (2026-08-29 전 경로 감사).
 * **조각마다 초록인데 잇는 검사가 없던 자리다.**
 */
describe('전처리 판은 붙일 때도 뗄 때도 묻는다', () => {
  const PANELS = ['preprocess/TabularPrepPanel.vue', 'preprocess/ImagePrepPanel.vue']

  /** 확인 대화상자가 실험 수를 세어 말하는가. 세는 자리가 곧 묻는 자리다. */
  function asksBeforeLosingExperiments(source: string): {
    counts: boolean
    attach: boolean
    remove: boolean
  } {
    const code = withoutComments(source).join('\n')
    return {
      counts: /experimentCount\.value > 0/.test(code),
      attach: /Attach(Title|Confirm)'\)/.test(code),
      remove: /Remove(Title|Confirm)'\)/.test(code),
    }
  }

  it('묻지 않는 판을 잡는다', () => {
    const source = ["t('preprocess.testImagesRemoveTitle')", 'if (count > 0) return'].join('\n')
    expect(asksBeforeLosingExperiments(source)).toEqual({
      counts: false,
      attach: false,
      remove: true,
    })
  })

  it('주석으로만 적어 둔 것은 안 센다', () => {
    const source = "// t('preprocess.testImagesAttachTitle')를 붙여야 한다"
    expect(asksBeforeLosingExperiments(source).attach).toBe(false)
  })

  it('지금 두 판이 둘 다 묻는다', () => {
    const found = PANELS.map((name) => ({
      name,
      asks: asksBeforeLosingExperiments(readFileSync(join(SRC, 'views', name), 'utf-8')),
    }))
      .filter((entry) => !entry.asks.counts || !entry.asks.attach || !entry.asks.remove)
      .map((entry) => `${entry.name}  ${JSON.stringify(entry.asks)}`)

    expect(found).toEqual([])
  })

  /**
   * **묻고 나서 실패했을 때 창이 닫히는가.** 닫는 줄이 `try` 안에 있으면 실패했을 때
   * "실험 N개가 사라집니다"라고 적힌 경고창이 열린 채로 남고, 그 아래에 실패 토스트가
   * 뜬다 — 학생은 방금 무슨 일이 났는지 못 읽는다 (2026-08-29 전 경로 감사).
   * 셋이 그 모양이었고 하나는 `try`가 아예 없었다.
   *
   * **닫는 줄은 항목이 적는다** (`closes`). 창을 여는 값이 불리언이면 `.value = false`이고, 지울
   * 대상의 id이면(`ResultsView`의 실험 지우기, 결정 66) `.value = null`이다.
   */
  const CLOSERS: readonly { file: string; fn: string; closes: string }[] = [
    {
      file: 'preprocess/TabularPrepPanel.vue',
      fn: 'applyTest',
      closes: 'testAttaching.value = false',
    },
    {
      file: 'preprocess/TabularPrepPanel.vue',
      fn: 'removeTest',
      closes: 'testRemoving.value = false',
    },
    {
      file: 'preprocess/ImagePrepPanel.vue',
      fn: 'removeTest',
      closes: 'testRemoving.value = false',
    },
    { file: 'data/TabularPanel.vue', fn: 'apply', closes: 'confirming.value = false' },
    { file: 'ResultsView.vue', fn: 'deleteExperiment', closes: 'deleting.value = null' },
  ]

  /** 함수 하나의 본문. 다음 최상위 선언 전까지다. */
  function bodyOf(source: string, name: string): string {
    const start = source.indexOf(`async function ${name}(`)
    if (start < 0) return ''
    const rest = source.slice(start + 1)
    const end = rest.search(/\n(async function|function|const|\/\*\*|<\/script>)/)
    return end < 0 ? rest : rest.slice(0, end)
  }

  it('본문을 함수 이름으로 자른다', () => {
    const source = [
      'async function a(): Promise<void> {',
      '  x()',
      '}',
      '',
      'function b() {}',
    ].join('\n')
    expect(bodyOf(source, 'a')).toContain('x()')
    expect(bodyOf(source, 'a')).not.toContain('function b')
  })

  it('try 안에서 닫는 것을 잡는다', () => {
    const source = [
      'async function apply(): Promise<void> {',
      '  try {',
      '    confirming.value = false',
      '  } catch (error) {',
      '    toasts.pushError(error)',
      '  } finally {',
      '    busy.value = false',
      '  }',
      '}',
    ].join('\n')
    const body = bodyOf(source, 'apply')
    expect(body.indexOf('} catch (')).toBeGreaterThan(body.indexOf('confirming.value = false'))
  })

  it('지금 다섯이 전부 catch 뒤에서 닫는다', () => {
    const found = CLOSERS.filter(({ file, fn, closes: closer }) => {
      const body = bodyOf(readFileSync(join(SRC, 'views', file), 'utf-8'), fn)
      const closes = body.indexOf(closer)
      const caught = body.indexOf('} catch (')
      return closes < 0 || caught < 0 || closes < caught
    }).map(({ file, fn }) => `${file}  ${fn}`)

    expect(found).toEqual([])
  })

  /**
   * **새 확인 대화상자가 생기면 여기가 운다.**
   *
   * 위 `CLOSERS`는 손으로 적은 목록이라 대화상자가 하나 더 생겨도 조용하다
   * (2026-08-30, R12 감사 C-3) — 같은 파일이 위에서 *"손으로 적지 않는다. 그러면 빠진
   * 판을 아무도 못 본다"*고 못 박아 두었는데 여기만 그 모양이었다.
   *
   * **무엇이 대상인지는 사람이 판단해야 한다** — 일하기 전에 닫는 것도 있고
   * (`ImagePrepPanel`의 붙이기 경로) 실패를 안 잡는 것도 있다. 그래서 목록을 자동으로
   * 만들지 않고 **이름을 못 박아** 판단을 부른다. 늘었으면 그 화면이 `CLOSERS`에
   * 들어가는지 보고, 아니면 왜 아닌지를 이 주석에 적어라.
   *
   * **`ChartDialog.vue`는 `CLOSERS`가 아니다** (2026-09-21). `CLOSERS`가 지키는 것은
   * *"일이 실패해도 확인창이 닫히는가"*인데, 이 창은 **묻는 창이 아니라 보는 창**이라
   * 확인할 일도 실패할 일도 없다 — 여는 것은 학생의 클릭이고 닫는 것도 학생이다.
   * 그래서 `apply`에 해당하는 함수 자체가 없다.
   *
   * **`LeaveGuard.vue`도 `CLOSERS`가 아니다** (2026-09-29, open-decisions.md 74). 이 창의 일
   * ([파일로 저장])이 실패하면 **창이 남아 창 안에서 이유를 말한다** — 학생이 그 자리에서
   * [저장하지 않고 이동]이나 [머무르기]를 골라야 해서다. 알림으로 말하려고 닫는 `CLOSERS`와 반대다.
   * `WelcomeView.vue`의 덮기 전 창(결정 75)은 답을 받는 순간 닫고 일을 시작한다 — 일하기 전에 닫는 창이다.
   *
   * **`SketchDialog.vue`도 `CLOSERS`가 아니다** (#38, open-decisions.md 67). 이 창의 일([추가]가 그린 장을
   * PNG로 만드는 것)이 실패하면 `LeaveGuard`처럼 **창이 남아 창 안에서 이유를 말한다** — 닫으면 그린
   * 그림이 사라진다. 버릴지 묻는 창은 일이 없다(답을 받으면 닫는다).
   *
   * **`flow/FlowDialog.vue`도 `CLOSERS`가 아니다** (#48). `ChartDialog`처럼 묻는 창이 아니라 **보는 창**이다 —
   * 확인할 일도 실패할 일도 없고, 여는 것도 닫는 것도 학생이다. 수를 구하다 실패하면 윤곽으로 둔다.
   *
   * **`ColumnEncodingDialog.vue`도 `CLOSERS`가 아니다** (open-decisions.md 116). [적용]은 고른 설정을 동기로
   * 넘기고 끝나는 창이라 실패할 일이 없다 — 받는 쪽(`TabularPrepPanel`의 `applyEncoding`)이 닫고 쓴다.
   */
  /**
   * **보는 창은 제목줄에서 닫는다** (#51, architecture.md §8.14). 아래 동작 줄에 단추가 하나뿐이면
   * 그것은 [닫기]이고 결정이 없는 창이다 — 그 줄이 본문 자리를 먹는다. `actions` 슬롯이 없는 창은
   * `closeLabel`이 있어야 한다(없으면 닫는 단추가 아예 없다). 결정을 받는 창(단추 둘 이상)은 그대로다.
   */
  it('보는 창은 제목줄에서 닫는다', () => {
    const offenders: string[] = []
    for (const path of vueFiles(SRC)) {
      const source = readFileSync(path, 'utf-8')
      for (const hit of source.matchAll(/<AppDialog\b([\s\S]*?)<\/AppDialog>/g)) {
        const body = hit[1] ?? ''
        const name = path.slice(SRC.length + 1).replace(/\\/g, '/')
        const actions = /<template #actions>([\s\S]*?)<\/template>/.exec(body)
        if (actions === null) {
          if (!/:close-label=/.test(body)) offenders.push(`${name}: no close`)
          continue
        }
        const buttons = (actions[1] ?? '').match(/<AppButton\b/g) ?? []
        if (buttons.length < 2) offenders.push(`${name}: lone action`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('AppDialog를 쓰는 화면이 그대로다 - 늘었으면 CLOSERS를 다시 보라', () => {
    const screens = vueFiles(SRC)
      .filter((path) => readFileSync(path, 'utf-8').includes('AppDialog'))
      .map((path) => path.slice(SRC.length + 1).replace(/\\/g, '/'))
      .sort()

    expect(screens).toEqual([
      'components/LeaveGuard.vue',
      'components/flow/FlowDialog.vue',
      'views/PortfolioView.vue',
      'views/PreprocessView.vue',
      'views/ResultsView.vue',
      'views/TrainView.vue',
      'views/WelcomeView.vue',
      'views/data/ChartDialog.vue',
      'views/data/ImagePanel.vue',
      'views/data/SketchDialog.vue',
      'views/data/TabularPanel.vue',
      'views/predict/ImagePredictPanel.vue',
      'views/preprocess/ColumnEncodingDialog.vue',
      'views/preprocess/ImagePrepPanel.vue',
      'views/preprocess/TabularPrepPanel.vue',
    ])
  })
})

/**
 * **표를 덮는 한 줄은 그 표에 실제로 있는 것만 말해야 한다.**
 *
 * 군집 요약표의 머리말이 `각 칸은 … 평균입니다` 하나였는데, 범주형 열의 칸에 앉는 것은
 * 평균이 아니라 최빈 범주다 — 학생이 보는 칸에는 `체육`이라고 적혀 있었다
 * (2026-08-29 전 경로 감사). **바로 아래 열 머리 도움말은 이미 갈라져 있었고**
 * (`clusterMeanHelp`/`clusterModeHelp`) 갈리지 않은 것은 모두가 읽는 그 한 줄뿐이었다.
 */
describe('군집 요약표는 평균과 최빈을 갈라 말한다', () => {
  const PANEL = join(SRC, 'views', 'results', 'panels', 'ClusterResultPanel.vue')

  /** 이 파일이 실제로 부르는 로케일 키들. 주석에 적어 둔 것은 안 센다. */
  function keysIn(source: string): string[] {
    return [
      ...withoutComments(source)
        .join('\n')
        .matchAll(/'(results\.tabular\.cluster\w+)'/g),
    ].map((hit) => hit[1] ?? '')
  }

  it('주석에 적힌 키는 안 센다', () => {
    expect(keysIn("// t('results.tabular.clusterModeHelp')를 붙여야 한다")).toEqual([])
  })

  it('부르는 키를 전부 센다', () => {
    expect(keysIn("t('results.tabular.clusterMeanHelp', x)")).toEqual([
      'results.tabular.clusterMeanHelp',
    ])
  })

  /**
   * **머리 문장의 두 갈래는 이제 판이 아니라 `ml/clusters.ts`가 든다** (2026-08-30,
   * R12 감사 C-2). 화면에서 삼항으로 조립하던 때에는 두 갈래를 서로 바꿔도 아무도 안
   * 울어서, 판정을 밖으로 뺐다 — 열 머리 도움말 둘은 그대로 판이 든다.
   */
  it('머리말도 도움말도 두 갈래를 다 든다', () => {
    const keys = [
      ...keysIn(readFileSync(PANEL, 'utf-8')),
      ...keysIn(readFileSync(join(SRC, 'ml', 'clusters.ts'), 'utf-8')),
    ]

    for (const pair of [
      ['results.tabular.clusterMeanHelp', 'results.tabular.clusterModeHelp'],
      ['results.tabular.clusterSummaryLead', 'results.tabular.clusterSummaryLeadMixed'],
    ]) {
      for (const key of pair) expect(keys, `${key} is missing`).toContain(key)
    }
  })
})

describe('상세 패널은 프롭을 하나만 선언한다', () => {
  const PANELS = join(SRC, 'views', 'results', 'panels')

  it('개별 프롭으로 흩은 패널을 잡는다', () => {
    const source = `<script setup lang="ts">
const props = defineProps<{ run: Run; dataset: Dataset | null }>()
</script>`
    expect(panelProps(source)).toEqual(['run', 'dataset'])
  })

  it('선택 프롭도 이름으로 센다', () => {
    // `modelBytes?: Uint8Array`처럼 물음표가 붙어도 프롭은 프롭이다.
    const source = 'const props = defineProps<{ input: PanelInput; extra?: number }>()'
    expect(panelProps(source)).toEqual(['input', 'extra'])
  })

  it('지금 패널이 전부 input 하나만 받는다', () => {
    const found = vueFiles(PANELS)
      .map((path) => ({ path, props: panelProps(readFileSync(path, 'utf-8')) }))
      .filter((entry) => entry.props.length !== 1 || entry.props[0] !== 'input')
      .map((entry) => `${entry.path.slice(SRC.length + 1)}  ${entry.props.join(', ')}`)
    expect(found).toEqual([])
  })

  it('패널이 하나라도 있다 - 빈 디렉터리에서 조용히 통과하지 않는다', () => {
    expect(vueFiles(PANELS).length).toBeGreaterThan(0)
  })

  /**
   * **판의 세로 리듬은 둘뿐이다** (2026-08-31 여백 감사) — 덩어리 사이는 `gap-5`,
   * 덩어리 안의 제목과 내용은 `gap-1.5`다. 결과 카드 본문이 `gap-5`이고
   * `ClusterResultPanel`이 그 안에서 같은 리듬을 쓴다.
   *
   * **어긋나면 카드 안에 층이 생긴다.** 실제로 둘이 그랬다 — 새 판이 덩어리 여럿을
   * 전부 `gap-1.5`로 붙여 표 제목이 설명문에 달라붙었고(사용자가 화면에서 봤다),
   * `ImageClusterPanel`은 저 혼자 `4`와 `2`였다. **눈으로만 지키면 다음 판에서 또 갈린다.**
   *
   * **세로 스택만 본다.** 가로줄(`flex items-center gap-4`)과 격자(`grid gap-2`)는
   * 리듬이 아니라 그 부품의 내부 간격이라 대상이 아니다.
   */
  const verticalGaps = (source: string): string[] =>
    [...source.matchAll(/class="([^"]*\bflex-col\b[^"]*)"/g)]
      .flatMap((match) => [...(match[1] ?? '').matchAll(/(?<![\w-])gap-([\d.]+)/g)])
      .map((match) => match[1] ?? '')

  it('세로 간격을 골라낸다', () => {
    expect(verticalGaps('<div class="flex flex-col gap-4">')).toEqual(['4'])
    // 가로 간격만 있는 줄은 세로 리듬이 아니다.
    expect(verticalGaps('<div class="flex items-center gap-4">')).toEqual([])
    // `gap-x-3`은 다른 클래스다 - 앞의 경계가 없으면 이것까지 잡는다.
    expect(verticalGaps('<div class="flex flex-col gap-x-3 gap-1.5">')).toEqual(['1.5'])
  })

  /**
   * **시각화 그림도 `input` 하나만 받는다** (`data/charts.ts`, 2026-09-21).
   *
   * 위 상세 패널과 같은 계약이고 같은 실패 모양이다 — 호출부가 `<component :is>` 하나뿐이라
   * vue-tsc가 프롭을 대조하지 않고, **선언하지 않은 객체 프롭은 `[object Object]`라는
   * 어트리뷰트로 DOM에 박힌다.**
   *
   * **목록을 손으로 적지 않는다.** 등록부가 가리키는 파일을 그대로 읽는다 — 손으로 적으면
   * 도구를 하나 더 만든 사람이 여기 안 적고 지나간다 (2026-09-01 감사 B-2가 워커 목록에서
   * 잡은 것과 같은 병).
   */
  /**
   * **`<dialog>`에 `display`를 직접 주지 않는다** (2026-09-22, 사용자가 실물에서 봤다).
   *
   * 닫힌 `<dialog>`를 숨기는 것은 브라우저의 `display: none` 한 줄이다. 클래스로
   * `flex`·`grid`·`block`을 주면 **그 한 줄을 덮어** 열리지도 않은 창이 화면에 눌러앉는다 —
   * 확인창 둘이 한꺼번에 뜨고, 그중 하나는 대상이 없어 이름 자리가 `()`로 비어 있었다.
   *
   * **검사로 세우는 이유는 어떤 단위 검사도 이것을 못 보기 때문이다.** jsdom에는
   * 스타일시트가 없어 `display`가 계산되지 않으므로, 대화상자를 마운트하는 검사 스물은
   * 그때도 전부 초록이었다. 배치가 필요하면 `dialog-panel`의 `&[open]` 안에 둔다.
   */
  /**
   * **`sr-only`에는 담는 상자가 있어야 한다** (2026-09-22, 사용자가 실물에서 봤다).
   *
   * Tailwind의 `sr-only`는 **`position: absolute`**다. 위치 지정된 조상이 없으면 담는
   * 상자가 **화면**이 되고, 그러면 셋이 한꺼번에 참이 된다.
   *
   * - 스크롤 상자도 `overflow: hidden`도 **그것을 못 자른다** — 자르기는 자기가 담는
   *   상자인 자손에게만 걸린다.
   * - 화면 아래에 선 만큼 **문서의 스크롤 영역이 늘어난다.** 상태 표시줄 밑으로 빈 칸이
   *   생기고 거기까지 스크롤된다.
   * - **`body`는 안 늘고 `html`만 는다.** 그 둘이 갈리는 것이 이 병의 서명이다.
   *
   * **눈에 안 보이는 글자가 레이아웃을 망가뜨리는 자리라 눈으로는 영영 못 찾는다.**
   * 실제로 화면 하나가 이것 때문에 며칠 어긋나 있었고, 원인을 좁히는 데 측정이 여섯 번
   * 들었다.
   *
   * **못 보는 것 둘.** 담는 상자를 `relative`가 아니라 `absolute`·`sticky`로 준 자리,
   * 그리고 감싸는 요소가 창보다 멀리 있는 자리. 창을 넓히면 **엉뚱한 `relative`를 제
   * 것으로 세므로** 좁게 둔다 — 지금 네 자리가 전부 그 안에 있다.
   */
  describe('sr-only는 담는 상자 안에 있다', () => {
    /**
     * `sr-only`가 있는 줄과 그 위 마흔 줄.
     *
     * **이 수는 감싸는 요소의 여는 태그까지의 거리다.** 열둘로 뒀더니 `SectionIndex`가
     * 걸렸다 — 단추의 `class`가 서른 줄 위에 있고, 그 사이는 전부 단추의 내용이다.
     * **넓힌 값을 무르게 하지 않으려고 `class` 안의 `relative`만 센다** — 주석이나 문장에
     * 적힌 낱말은 담는 상자가 아니다.
     */
    const WINDOW = 40

    /** 줄 나누기. **이 파일의 다른 규칙들과 같은 표기다** — 문자열 리터럴로 적지 않는다. */
    const NEWLINE = String.fromCharCode(10)

    /** 담는 상자 없이 선 `sr-only`의 줄 번호들. */
    function unanchored(source: string): number[] {
      const lines = source.split(NEWLINE)
      const found: number[] = []
      lines.forEach((line, index) => {
        if (!/class="[^"]*\bsr-only\b/.test(line)) return
        const near = lines.slice(Math.max(0, index - WINDOW), index + 1).join(NEWLINE)
        if (!/class="[^"]*\brelative\b/.test(near)) found.push(index + 1)
      })
      return found
    }

    it('검사기가 담는 상자 없는 자리를 잡는다', () => {
      const bare = ['<div class="flex">', '<span class="sr-only">x</span>'].join(
        String.fromCharCode(10),
      )
      const anchored = ['<div class="relative flex">', '<span class="sr-only">x</span>'].join(
        String.fromCharCode(10),
      )
      expect(unanchored(bare)).toEqual([2])
      expect(unanchored(anchored)).toEqual([])
    })

    it('멀리 있는 `relative`는 제 것이 아니다', () => {
      const far = ['<div class="relative">']
        .concat(new Array<string>(WINDOW + 5).fill('<p>.</p>'))
        .concat('<span class="sr-only">x</span>')
        .join(String.fromCharCode(10))
      expect(unanchored(far).length).toBe(1)
    })

    /** **주석에 적힌 낱말은 담는 상자가 아니다.** 창을 넓힌 값을 이 줄이 지킨다. */
    it('`class` 밖의 `relative`는 안 센다', () => {
      const inComment = ['<!-- relative 하게 배치한다 -->', '<span class="sr-only">x</span>'].join(
        String.fromCharCode(10),
      )
      expect(unanchored(inComment)).toEqual([2])
    })

    it('`sr-only`를 쓰는 자리를 실제로 찾는다', () => {
      const sites = vueFiles(SRC).filter((path) =>
        /class="[^"]*\bsr-only\b/.test(readFileSync(path, 'utf-8')),
      )
      // 0개면 마크업이 바뀐 것이지 규칙이 지켜진 게 아니다.
      // 셋이다: TabularPanel의 파일 이름 `dt`가 보이게 바뀌어(StepFact) 하나가 줄었다.
      expect(sites.length).toBeGreaterThanOrEqual(3)
    })

    it('지금 소스에 담는 상자 없는 `sr-only`가 없다', () => {
      const offenders = vueFiles(SRC).flatMap((path) =>
        unanchored(readFileSync(path, 'utf-8')).map(
          (line) => `${path.slice(SRC.length + 1)}:${line}`,
        ),
      )
      expect(offenders).toEqual([])
    })
  })

  /**
   * 높이가 `auto`인 창 안에서 **퍼센트 높이를 쓰지 않는다** (2026-09-22, 아이패드에서
   * 코드 소유자가 봤다).
   *
   * `fill`이 아닌 대화상자는 높이가 내용만큼이다. 그 안에서 `height: 100%`는 **부모가
   * 자식을 보고 자식이 부모를 보는 순환**이라 브라우저가 서로 다르게 답한다 — 크로뮴은
   * `auto`로 무시하고 **웹킷은 0에 가깝게 잡는다.** 그래서 같은 확인창이 아이패드에서만
   * **제목과 첫 줄 높이로 잘려** 단추가 안 보였다.
   *
   * **크로뮴으로는 못 본다.** 개발도 관문도 크로뮴이라 이 규칙은 **글자로만 지킬 수
   * 있다** — 실기기는 어느 관문도 안 본다(`audit-round-queue`의 사각).
   */
  describe('높이가 auto인 창 안에서 퍼센트 높이를 안 쓴다', () => {
    /** 퍼센트로 높이를 잡는 유틸리티. `dvh`·`px`는 부모를 안 보므로 대상이 아니다. */
    const PERCENT_HEIGHT = /\b(?:h-full|min-h-full|max-h-full|h-screen)\b/

    /** `<dialog ...>`부터 `</dialog>`까지의 안쪽 마크업. */
    function insideDialog(source: string): string {
      const open = source.search(/<dialog\b/)
      const close = source.indexOf('</dialog>')
      return open === -1 || close === -1 ? '' : source.slice(open, close)
    }

    /**
     * 그 클래스가 **조건 없이** 붙었는가.
     *
     * `:class="fill ? 'h-full' : ''"`처럼 **높이가 정해진 창에만** 주는 것은 옳다 —
     * 막는 것은 언제나 붙는 것이다. 그래서 `:class`가 있는 줄은 그냥 넘긴다.
     */
    function unconditional(markup: string): string[] {
      return markup
        .split(/\r?\n/)
        .filter((line) => !/:class=/.test(line))
        .filter((line) => PERCENT_HEIGHT.test(/(?<!:)\bclass="([^"]*)"/.exec(line)?.[1] ?? ''))
        .map((line) => line.trim())
    }

    it('검사기가 무는 것과 안 무는 것', () => {
      expect(unconditional('<div class="flex h-full flex-col">')).toHaveLength(1)
      expect(unconditional('<div class="flex flex-col">')).toHaveLength(0)
      // 높이가 정해진 창에만 주는 모양은 통과한다.
      expect(unconditional(`<div class="flex" :class="fill ? 'h-full' : ''">`)).toHaveLength(0)
      // `dvh`는 부모를 안 본다.
      expect(unconditional('<div class="h-dvh">')).toHaveLength(0)
    })

    it('`<dialog>`을 실제로 찾는다 — 모집단이 비면 규칙이 아니다', () => {
      const found = vueFiles(SRC).filter((path) => insideDialog(readFileSync(path, 'utf-8')) !== '')
      expect(found.length).toBeGreaterThan(0)
    })

    it('지금 소스의 모든 대화상자 안에 그런 자리가 없다', () => {
      const offenders = vueFiles(SRC).flatMap((path) =>
        unconditional(insideDialog(readFileSync(path, 'utf-8'))).map(
          (line) => `${path.slice(SRC.length + 1)}: ${line}`,
        ),
      )
      expect(offenders).toEqual([])
    })
  })

  describe('닫힌 대화상자를 숨기는 규칙을 덮지 않는다', () => {
    /** `<dialog` 부터 여는 꺾쇠가 닫힐 때까지. 그 안의 `class`만 본다. */
    const DISPLAY = /\b(?:flex|grid|block|inline-flex|inline-grid|table)\b/

    function dialogClasses(source: string): string[] {
      return [...source.matchAll(/<dialog\b[^>]*>/g)]
        .flatMap((tag) => [...(tag[0] ?? '').matchAll(/class="([^"]*)"/g)])
        .map((found) => found[1] ?? '')
    }

    it('검사기가 display 유틸리티를 잡는다', () => {
      expect(dialogClasses('<dialog class="m-auto flex w-full">')[0]).toMatch(DISPLAY)
      expect(dialogClasses('<dialog class="m-auto w-full rounded-card">')[0]).not.toMatch(DISPLAY)
      // 내용을 담는 안쪽 칸은 대상이 아니다.
      expect(dialogClasses('<div class="flex flex-col">')).toEqual([])
    })

    it('`<dialog>`을 실제로 찾는다', () => {
      const found = vueFiles(SRC).filter((path) => readFileSync(path, 'utf-8').includes('<dialog'))
      // 0개면 마크업이 바뀐 것이지 규칙이 지켜진 게 아니다.
      expect(found.length).toBeGreaterThan(0)
    })

    it('지금 소스에 그런 자리가 없다', () => {
      const offenders = vueFiles(SRC).flatMap((path) =>
        dialogClasses(readFileSync(path, 'utf-8'))
          .filter((names) => DISPLAY.test(names))
          .map(() => path.slice(SRC.length + 1)),
      )
      expect(offenders).toEqual([])
    })
  })

  /**
   * **닫힌 팝오버도 같다 — `display`는 `open:`에만 건다** (`open-decisions.md` 79, #35).
   *
   * 닫힌 `popover`를 숨기는 것도 브라우저의 `display: none` 한 줄이다. 목록 판(`ProjectPicker`)은
   * 제목과 [닫기]를 제자리에 두고 목록만 굴리려고 판 자신이 세로 flex여야 하는데, 그 `flex`를 조건
   * 없이 주면 **닫힌 판이 첫 화면에 눌러앉는다.** 그래서 `open:flex`로 열렸을 때만 준다.
   *
   * 위 대화상자 규칙과 달리 **낱말을 토큰으로 가른다** — `open:flex`와 `flex-col`은 통과해야 한다.
   * **못 보는 것**: `:class` 바인딩, `v-bind` 객체로 준 `popover`, 여는 태그 안의 `>`(`=>` 같은)에서
   * 끊긴 태그.
   */
  describe('닫힌 팝오버를 숨기는 규칙을 덮지 않는다', () => {
    const DISPLAY_TOKENS: ReadonlySet<string> = new Set([
      'flex',
      'grid',
      'block',
      'inline',
      'inline-block',
      'inline-flex',
      'inline-grid',
      'table',
      'contents',
    ])

    /** `popover` 속성을 가진 여는 태그의 정적 `class`. `:popovertarget`은 대상이 아니다. */
    function popoverClasses(source: string): string[] {
      return [...source.matchAll(/<[a-z][\w-]*\s[^>]*?(?<=\s)popover(?=[\s=>])[^>]*>/g)]
        .flatMap((tag) => [...(tag[0] ?? '').matchAll(/(?<![:\w-])class="([^"]*)"/g)])
        .map((found) => found[1] ?? '')
    }

    /** 변종 없이 선 `display` 토큰들. `open:flex`는 열렸을 때만이라 통과한다. */
    function unconditionalDisplay(names: string): string[] {
      return names.split(/\s+/).filter((token) => DISPLAY_TOKENS.has(token.replace(/^!|!$/g, '')))
    }

    it('검사기가 조건 없는 display를 잡고, open:과 안쪽 칸은 통과시킨다', () => {
      const bare = popoverClasses(
        ['<div', ':id="x"', 'popover="auto"', 'class="m-auto flex flex-col"', '>'].join(
          String.fromCharCode(10),
        ),
      )
      expect(bare.flatMap(unconditionalDisplay)).toEqual(['flex'])
      const important = popoverClasses('<div popover class="!grid">')
      expect(important.flatMap(unconditionalDisplay)).toEqual(['!grid'])
      const opened = popoverClasses('<div popover="auto" class="m-auto open:flex open:flex-col">')
      expect(opened).toHaveLength(1)
      expect(opened.flatMap(unconditionalDisplay)).toEqual([])
      // 여는 단추(`popovertarget`)와 안쪽 칸은 대상이 아니다.
      expect(popoverClasses('<button :popovertarget="id" class="flex">')).toEqual([])
      expect(popoverClasses('<div class="flex flex-col">')).toEqual([])
    })

    it('`popover`를 실제로 찾는다 — 모집단이 비면 규칙이 아니다', () => {
      const found = vueFiles(SRC).filter(
        (path) => popoverClasses(readFileSync(path, 'utf-8')).length > 0,
      )
      expect(found.length).toBeGreaterThan(0)
    })

    it('지금 소스에 그런 자리가 없다', () => {
      const offenders = vueFiles(SRC).flatMap((path) =>
        popoverClasses(readFileSync(path, 'utf-8'))
          .flatMap(unconditionalDisplay)
          .map((token) => `${path.slice(SRC.length + 1)}: ${token}`),
      )
      expect(offenders).toEqual([])
    })
  })

  describe('시각화 그림은 프롭을 하나만 선언한다', () => {
    const REGISTRY = join(SRC, 'data', 'charts.ts')

    /** 등록부가 지연 로딩으로 가리키는 `.vue` 경로들. */
    const PANELS = [
      ...readFileSync(REGISTRY, 'utf-8').matchAll(/import\('@\/([^']+\.vue)'\)/g),
    ].map((match) => join(SRC, match[1] ?? ''))

    it('등록부가 가리키는 그림을 실제로 찾는다', () => {
      // 0개면 정규식이 썩은 것이지 규칙이 지켜진 게 아니다.
      expect(PANELS.length).toBeGreaterThanOrEqual(4)
      for (const path of PANELS) expect(existsSync(path), path).toBe(true)
    })

    it('지금 그림이 전부 input 하나만 받는다', () => {
      const found = PANELS.map((path) => ({ path, props: panelProps(readFileSync(path, 'utf-8')) }))
        .filter((entry) => entry.props.length !== 1 || entry.props[0] !== 'input')
        .map((entry) => `${entry.path.slice(SRC.length + 1)}  ${entry.props.join(', ')}`)
      expect(found).toEqual([])
    })
  })

  it('지금 판이 전부 gap-1.5 아니면 gap-5다', () => {
    const found = vueFiles(PANELS).flatMap((path) =>
      verticalGaps(readFileSync(path, 'utf-8'))
        .filter((gap) => gap !== '1.5' && gap !== '5')
        .map((gap) => `${path.slice(SRC.length + 1)}  gap-${gap}`),
    )
    expect(found).toEqual([])
  })
})

/**
 * **`.vue`만 본다.** 이름 그대로 화면 코드의 규칙이라 의도한 범위다. `.ts`에서 파라미터를
 * 넘겨 `t()`를 부르는 자리는 지금 없지만, 생기면 이 훑기가 못 본다
 * (R13-5 감사 C-8). `src/composables/`에는 `useI18n()`을 쓰는 `.ts`가 이미 있다.
 */
describe('지금 화면 코드에 위반이 없다', () => {
  for (const rule of RULES) {
    it(`${rule.name} — ${rule.why}`, () => {
      const found = vueFiles(SRC).flatMap((path) =>
        ruleHits(rule, readFileSync(path, 'utf-8'), path.slice(SRC.length + 1)),
      )
      expect(found).toEqual([])
    })
  }
})

/**
 * **DOM이 필요한 검사는 스스로 밝힌다.**
 *
 * vitest의 기본 환경은 `node`다(`vite.config.ts`). DOM이 필요한 스펙은 첫 줄에
 * `// @vitest-environment jsdom`을 적고, **빠뜨리면 `document is not defined`로 그
 * 자리에서 죽는다** — 거기까지는 사람이 안 지켜도 시끄러우니 검사가 필요 없다.
 *
 * **조용한 구멍은 그다음이다.** 소스가 `typeof document === 'undefined'`로 DOM 부재를
 * 분기하고 있으면, 밝히지 않은 스펙은 죽는 대신 **대체 경로를 검사한다.** 초록색인데
 * 다른 것을 보고 있는 상태라 사람 눈으로는 영원히 안 보인다. 실제로 `i18n.ts`·
 * `theme.ts`·`ClusterScatter.vue` 셋에 그런 분기가 있다.
 *
 * **직접 부르지 않아도 막는다.** 지금 그 함수를 안 부른다는 것이 내일도 안 부른다는
 * 뜻은 아니고, 부르는 줄이 하나 늘어나는 순간 조용해진다. 닿기만 하면 요구한다.
 */
describe('DOM이 필요한 검사는 스스로 밝힌다', () => {
  const guarded = codeFiles(SRC).filter((path) => hasDomGuard(sourceOf(path)))
  const specs = specFiles()
  const needsDom = specs
    .map((path) => ({ path, via: reachesDomGuard(path) }))
    .filter((entry): entry is { path: string; via: string } => entry.via !== null)

  it('허용된 표기의 가드를 잡는다', () => {
    expect(hasDomGuard("if (typeof document === 'undefined') return")).toBe(true)
    expect(hasDomGuard('return typeof window === "undefined" ? null : matchMedia(query)')).toBe(
      true,
    )
    expect(hasDomGuard("if (typeof navigator !== 'undefined') {")).toBe(true)
  })

  it('주석 속 가드는 안 잡는다 - 규칙을 설명할 수 있어야 한다', () => {
    expect(hasDomGuard("// typeof document === 'undefined'로 판정한다")).toBe(false)
  })

  it('검사기가 못 보는 표기를 잡는다', () => {
    expect(strayDomChecks('const target = globalThis.document')).toHaveLength(1)
    expect(strayDomChecks("if ('document' in globalThis) return")).toHaveLength(1)
    expect(strayDomChecks('document?.documentElement.setAttribute("lang", locale)')).toHaveLength(1)
  })

  it('같은 이름의 속성 접근은 안 잡는다 - 우리 자료구조에도 document가 있다', () => {
    // project/storage.ts의 `record.document?.manifest`가 실제로 이 모양이다.
    expect(strayDomChecks('taskType: record.document?.manifest?.taskType')).toEqual([])
    expect(strayDomChecks('const saved = state.document')).toEqual([])
  })

  it('지금 소스에 인정되지 않은 DOM 부재 표기가 없다', () => {
    const found = codeFiles(SRC).flatMap((path) =>
      strayDomChecks(sourceOf(path)).map((line) => `${path.slice(SRC.length + 1)}  ${line}`),
    )
    expect(found).toEqual([])
  })

  it('가드가 있는 모듈이 실제로 있다 - 없으면 아래가 조용히 통과한다', () => {
    expect(guarded.length).toBeGreaterThan(0)
  })

  it('가드에 닿는 스펙이 실제로 있다 - 없으면 아래가 조용히 통과한다', () => {
    expect(specs.length).toBeGreaterThan(10)
    expect(needsDom.length).toBeGreaterThan(0)
  })

  it('가드에 닿는 스펙은 전부 jsdom을 밝히고 있다', () => {
    const silent = needsDom
      .filter((entry) => !DECLARES_JSDOM.test(sourceOf(entry.path)))
      .map(
        (entry) =>
          `${entry.path.split(/[\\/]/).pop()} — ${entry.via.slice(SRC.length + 1)}에 닿는다. ` +
          `첫 줄에 // @vitest-environment jsdom 을 적어라`,
      )
    expect(silent).toEqual([])
  })
})

/**
 * **종류를 모르는 화면은 데이터 계층과 학습 계층을 import하지 않는다**
 * (architecture.md §9.1.2).
 *
 * 표의 열이든 이미지의 범주든, 그 사실을 아는 것은 등록부에서 꺼낸 판이다. 공통 화면이
 * 한 줄만 끌어와도 그 화면은 "표가 있다"를 아는 화면이 되고, **이미지가 들어오는 날
 * 고쳐야 할 파일이 등록부 하나가 아니라 그 사실을 아는 화면 전부가 된다** (§9.1).
 *
 * 실제로 그 자리가 둘 있었다 — 테스트용 파일의 `accept`와 시트 고르기가 종류를 모르는
 * 화면에 있었고(2026-08-12에 판으로 옮겼다), 층화 판정이 타깃 열 분포를 직접 보고
 * 있었다(같은 날 라벨 분포로 낮췄다). **둘 다 그 자리에서는 한 줄이 더 싸 보였다.**
 *
 * **`@/project`의 종류별 계층도 본다 (2026-08-12).** 예전에는 `@/data/*`와 `@/ml/*`만
 * 봤고, 그 사이로 `PreprocessView`가 `readDataset`을 부르고 있었다 — 머리글의 행 수·열
 * 수다. 그 자리를 판으로 옮기면서(§9.3.2) 이 구멍도 함께 닫았다. **정본을 표로 파싱하는
 * 함수를 종류를 모르는 화면이 부르면, 이미지 프로젝트는 영원히 빈 화면이고 그 사실이
 * 컴파일에서도 검사에서도 안 드러난다.**
 */
describe('종류를 모르는 화면은 종류를 모른다', () => {
  /**
   * 데이터 종류를 모른 채 판을 그리는 화면들. **판(`views/data/`·`views/preprocess/`)은
   * 여기 없다** — 그쪽은 자기 종류를 아는 것이 일이다.
   */
  const KIND_AGNOSTIC = ['DataView.vue', 'PreprocessView.vue']

  const NEWLINE = String.fromCharCode(10)
  /** 윈도우와 POSIX를 함께 다룬다 - 경로 구분자가 갈린다. */
  const SEPARATOR = new RegExp('[\\\\/]')

  /**
   * 종류를 아는 계층. 판만 여기서 꺼내 쓴다.
   *
   * **등록부(`@/data/kinds`)는 예외다.** 종류를 모르는 화면이 판을 얻는 유일한 문이고,
   * 그것을 부르는 것이 곧 "종류를 모른 채 그린다"는 뜻이다 — 막으면 규칙이 자기 장치를
   * 금지하는 셈이 된다.
   */
  /**
   * **별칭과 상대 경로를 둘 다 본다.** 예전에는 `@/`만 봐서
   * `from '../project/dataset'`가 한 글자도 안 걸렸다 (2026-08-30 R12 감사 A-2).
   * 지금 이 두 화면은 상대 경로를 안 쓰지만 `src/`의 `.ts`에는 118곳이 있고,
   * `.vue`에서 그 표기를 막는 린트 규칙은 없다 - **표기 하나가 규칙을 통째로 끈다.**
   */
  const KIND_AWARE =
    /from '(?:@\/|(?:\.\.\/)+)(?:(?:data|ml)\/(?!kinds')|project\/(?:dataset|images)')/

  /**
   * 예문은 **조립해서 만든다.** 이 파일도 import 훑기의 대상이라, 예문을 그대로 적으면
   * `ui-rules.spec.ts`가 진짜로 그 모듈을 부르는 것으로 읽힌다 - 실제로 그렇게 읽혀서
   * DOM 가드 도달성 검사가 울었다. 위의 `BACKTICK`이 같은 이유로 서 있다.
   */
  const QUOTE = String.fromCharCode(39)
  const imported = (spec: string): string => `import { x } from ${QUOTE}${spec}${QUOTE}`

  const KIND_AWARE_HITS = [
    '@/project/dataset',
    '../project/dataset',
    '../../project/images',
    '../ml/selection',
    '@/data/columns',
  ].map(imported)

  const KIND_AWARE_MISSES = [
    '@/data/kinds',
    '../data/kinds',
    '@/stores/project',
    '@/components/AppEmpty.vue',
    '@/project/settings',
  ].map(imported)

  it.each(KIND_AWARE_HITS)('검사기가 잡는다: %s', (line) => {
    expect(KIND_AWARE.test(line)).toBe(true)
  })

  it.each(KIND_AWARE_MISSES)('검사기가 안 잡는다: %s', (line) => {
    expect(KIND_AWARE.test(line)).toBe(false)
  })

  it('목록의 화면이 실제로 있다 - 없으면 아래가 조용히 통과한다', () => {
    const names = vueFiles(SRC).map((path) => path.split(SEPARATOR).pop())
    for (const screen of KIND_AGNOSTIC) expect(names, screen).toContain(screen)
  })

  it('종류를 아는 계층(data/*, ml/*, project/dataset, project/images)을 별칭으로도 상대 경로로도 import하지 않는다', () => {
    const found = vueFiles(SRC)
      .filter((path) => KIND_AGNOSTIC.includes(path.split(SEPARATOR).pop() ?? ''))
      .flatMap((path) =>
        readFileSync(path, 'utf-8')
          .split(NEWLINE)
          .filter((line) => KIND_AWARE.test(line))
          .map((line) => `${path.slice(SRC.length + 1)}  ${line.trim()}`),
      )
    expect(
      found,
      'the layer that knows the kind is called by the panel taken from the registry',
    ).toEqual([])
  })
})

/**
 * **단계 문구를 화면이 손으로 조립하지 않는다** (architecture.md 8.10, docs/i18n.md 규칙 10).
 *
 * 종류를 가리는 셋(`data.purpose`·`predict.purpose`·`train.locked`)은 `steps.*`에 없고
 * 등록부가 갖는다. 그런데 대시보드가 `steps.${step}.purpose`를 직접 만들고 있어서
 * **로케일에 없는 키를 부르고, 화면에 키 문자열이 그대로 떴다** (2026-08-13에 발견).
 *
 * **왜 아무 검사도 안 울었나.** 정적 키 검사는 따옴표 안에 통째로 적힌 키만 보고,
 * 조립 자리 검사는 앞부분(`steps.`)에 키가 하나라도 있으면 통과한다 — `label`이 거기
 * 남아 있어서 조용했다. 조립된 키의 **뒤**는 어떤 검사도 확인할 수 없다. 그러므로
 * 막을 자리는 문구가 아니라 **조립 자체**다.
 *
 * `label`은 예외다. 그건 종류를 안 가려서 언제나 `steps.*`에 있다.
 */
function composedStepText(source: string): string[] {
  // 주석은 걷어낸다. 이 규칙을 설명하려면 금지된 모양을 주석에 적어야 한다.
  const code = withoutComments(source).join(String.fromCharCode(10))
  const pattern = new RegExp(String.fromCharCode(96) + String.raw`steps[.]\$\{[^}]*\}[.](\w+)`, 'g')
  return [...code.matchAll(pattern)]
    .map((match) => match[1] ?? '')
    .filter((slot) => slot !== 'label')
}

describe('단계 문구를 화면이 조립하지 않는다', () => {
  it('검사기가 purpose와 locked를 잡는다', () => {
    expect(composedStepText('t(`steps.${step}.purpose`)')).toEqual(['purpose'])
    expect(composedStepText('t(`steps.${entry.step}.locked`)')).toEqual(['locked'])
  })

  it('검사기가 label은 안 잡는다', () => {
    expect(composedStepText('t(`steps.${step}.label`)')).toEqual([])
  })

  it('지금 소스에 조립한 단계 문구가 없다', () => {
    const found = codeFiles(SRC).flatMap((path) =>
      composedStepText(readFileSync(path, 'utf-8')).map(
        (slot) => `${path.slice(SRC.length + 1)}  steps.*.${slot}`,
      ),
    )
    expect(found).toEqual([])
  })
})

/**
 * **`v-html`은 한 자리에만 있다** (mlpx-spec.md §8.1).
 *
 * 남이 준 마크다운을 그리는 일이 이 앱에 하나 생겼고(문항 안내문), 그 살균은
 * `renderGuidance` 한 곳이 한다. **`v-html`이 다른 자리에 하나만 더 생기면 그 자리가
 * 곧 구멍이다** — 살균을 안 거친 글자가 그대로 DOM이 된다.
 *
 * **지금이 못 박기 가장 싼 시점이었다.** 이 규칙을 세울 때 소스 전체에 `v-html`이
 * 정확히 하나였다.
 */
describe('v-html은 안내문 한 자리에만 있다', () => {
  /** 살균을 거친 것만 넣는 자리. 늘리려면 그 자리도 `renderGuidance`를 지나야 한다. */
  const ALLOWED = 'GuidanceText.vue'

  /** 윈도와 POSIX를 함께 다룬다 - 경로 구분자가 갈린다. */
  const PATH_SEPARATOR = new RegExp('[\\\\/]')

  function usesVHtml(source: string): boolean {
    return /\sv-html\s*=/.test(source)
  }

  it('검사기가 v-html을 잡는다', () => {
    expect(usesVHtml('<div v-html="html" />')).toBe(true)
    expect(usesVHtml('<div :inner="html" />')).toBe(false)
  })

  it('허용된 자리가 실제로 있다 - 없으면 아래가 조용히 통과한다', () => {
    const users = vueFiles(SRC).filter((path) => usesVHtml(readFileSync(path, 'utf-8')))
    expect(users.map((path) => path.split(PATH_SEPARATOR).pop())).toEqual([ALLOWED])
  })

  it('허용된 자리 밖에 v-html이 없다', () => {
    const found = vueFiles(SRC)
      .filter((path) => usesVHtml(readFileSync(path, 'utf-8')))
      .filter((path) => path.split(PATH_SEPARATOR).pop() !== ALLOWED)
      .map((path) => path.slice(SRC.length + 1))
    expect(found).toEqual([])
  })
})

/**
 * **머리의 맥락 자리에는 버튼이 없다** (architecture.md §8.9, 2026-08-13).
 *
 * `StepHeader`의 맥락 슬롯은 `<dl>`이다 — 이름-값 쌍이 들어가는 자리다. 데이터 화면이
 * 거기에 [파일 선택]·[사진 추가]를 넣어 두어서, **버튼이 `<dl>` 안에 있었고** 네 단계
 * 화면의 같은 자리가 데이터에서만 다른 모양이었다. 데이터가 없을 때는 화면 가운데
 * [파일 선택]과 **같은 동작의 버튼이 둘**이 되기도 했다.
 *
 * **동작 슬롯까지 막지는 않는다.** 대시보드의 [바로가기]가 맨 위 오른쪽이어야 하는
 * 이유가 §8.9에 따로 있다. 막는 것은 맥락 슬롯 하나다.
 */
describe('머리의 맥락 자리에는 버튼이 없다', () => {
  /** `<StepHeader …> … </StepHeader>` 안쪽들. 없으면 빈 배열이다. */
  function headerBlocks(source: string): string[] {
    // 닫는 태그가 있는 머리와 스스로 닫는 머리(`<StepHeader … />`, 슬롯이 없는 화면) 둘 다 센다.
    return [...source.matchAll(/<StepHeader\b(?:[^>]*\/>|[\s\S]*?<\/StepHeader>)/g)].map(
      (match) => match[0],
    )
  }

  /**
   * 맥락 슬롯 안에 버튼이 있는가.
   *
   * **동작 슬롯은 걷어내고 본다.** `#actions` 안의 버튼은 허용이므로, 그 블록을 먼저
   * 지운 뒤에 남은 자리에서 찾는다.
   */
  function buttonsInContext(source: string): boolean {
    return headerBlocks(source)
      .map((block) => block.replaceAll(/<template #actions>[\s\S]*?<\/template>/g, ''))
      .some((block) => /<AppButton/.test(block))
  }

  it('맥락 슬롯 안의 버튼을 잡는다', () => {
    const source = `<StepHeader :title="t('steps.data.label')" :purpose="p">
      <template #context>
        <dd>{{ rows }}</dd>
        <AppButton @click="pick">고르기</AppButton>
      </template>
    </StepHeader>`
    expect(buttonsInContext(source)).toBe(true)
  })

  it('동작 슬롯 안의 버튼은 안 잡는다 - 대시보드의 [바로가기]가 거기 산다', () => {
    const source = `<StepHeader :title="t('project.dashboard')" :purpose="p">
      <template #actions>
        <AppButton size="lg" @click="go">바로가기</AppButton>
      </template>
    </StepHeader>`
    expect(buttonsInContext(source)).toBe(false)
  })

  it('머리 밖의 버튼은 안 잡는다 - 동작은 본문에 선다', () => {
    const source = `<StepHeader :title="t" :purpose="p">
      <template #context><dd>{{ rows }}</dd></template>
    </StepHeader>
    <div><AppButton @click="change">데이터 바꾸기</AppButton></div>`
    expect(buttonsInContext(source)).toBe(false)
  })

  it('머리를 쓰는 화면이 실제로 있다 - 없으면 아래가 조용히 통과한다', () => {
    const users = vueFiles(SRC).filter(
      (path) => headerBlocks(readFileSync(path, 'utf-8')).length > 0,
    )
    expect(users.length).toBeGreaterThan(0)
  })

  it('지금 소스에 맥락 슬롯 안의 버튼이 없다', () => {
    const found = vueFiles(SRC)
      .filter((path) => buttonsInContext(readFileSync(path, 'utf-8')))
      .map((path) => path.slice(SRC.length + 1))
    expect(found).toEqual([])
  })
})

/**
 * **양식을 나르는 부품이 인자를 흘리면 안 된다** (mlpx-spec.md §8.5).
 *
 * `TemplateSourceMenu`는 `TemplateSourceList`를 감싸 되보내기만 한다. 그런데 **선언을
 * 손으로 두 벌 적어 두어서, 목록에 언어가 붙던 날 메뉴만 인자 하나짜리로 남았다** —
 * 시작 화면(목록을 직접 쓴다)은 멀쩡하고 팝오버로 가져온 양식만 언어를 잃었다.
 * 타입도 안 울었다. 되보내는 쪽이 덜 받는 것은 TypeScript에서 정상이기 때문이다.
 *
 * 아이패드에서 만든 실물 `.mlpx`가 잡았다 (2026-08-15).
 */
describe('되보내는 부품은 같은 것을 보낸다', () => {
  const declarationOf = (file: string): string => {
    const source = readFileSync(join(SRC, 'views', 'portfolio', file), 'utf-8')
    // `pick: [...]` 한 줄. 주석은 안 본다.
    const found = /^\s*pick: \[(.+)\]$/m.exec(source)
    return found?.[1]?.trim() ?? ''
  }

  it('양식 목록과 그것을 감싼 메뉴가 같은 인자를 보낸다', () => {
    const list = declarationOf('TemplateSourceList.vue')
    // 선언을 실제로 찾았는지부터 본다 - 못 찾으면 아래가 빈 문자열끼리 통과한다.
    expect(list).not.toBe('')
    expect(declarationOf('TemplateSourceMenu.vue')).toBe(list)
  })
})

/**
 * **`t()`에 넘기는 인자는 새 객체여야 한다.**
 *
 * vue-i18n은 복수 판정에 쓰는 `count`·`n`을 **넘겨받은 객체에 써 넣는다.** 스토어나
 * `computed`가 든 읽기 전용 객체를 그대로 넘기면 그 쓰기가 막혀 콘솔에 경고가 쌓이고,
 * **복수형이 있는 언어에서는 그 값이 안 들어가 문장이 어긋난다** — 한국어는 복수형이
 * 없어 여태 안 드러났다 (2026-09-02, dev 서버를 직접 밟다 봤다).
 *
 * 검사로 세우는 이유는 **콘솔 경고가 조용하기 때문이다** — 검사도 타입도 안 운다.
 */
describe('t()의 인자는 새 객체다', () => {
  /**
   * `t(…, X.value…)`나 `t(…, Object.freeze(…))` 꼴. 객체 리터럴이나 개별 값은 안 잡는다.
   *
   * **얼린 것도 같은 병이다** — vue-i18n이 `count`를 써 넣지 못하는 것은 `readonly`든
   * `Object.freeze`든 마찬가지다. R21 감사가 이 구멍을 돌연변이로 찾았다.
   */
  const REF_PARAMS =
    /\bt\(\s*(?:'[^']*'|"[^"]*"|`[^`]*`|[\w.]+)\s*,\s*(?:[\w.$]+\.value|Object\.freeze\()/g

  function refParams(source: string): string[] {
    const code = withoutComments(source).join(String.fromCharCode(10))
    return [...code.matchAll(REF_PARAMS)].map((match) => match[0])
  }

  it('읽기 전용 객체를 그대로 넘기는 모양을 잡는다', () => {
    expect(refParams("t('train.progress', training.progress.value)")).toHaveLength(1)
    expect(refParams("t('train.progress', Object.freeze({ completed: 1 }))")).toHaveLength(1)
    expect(refParams("t('train.progress', { completed: at.value ?? 0 })")).toEqual([])
    expect(refParams("t('x', { done: now.completed, total: now.total })")).toEqual([])
  })

  /**
   * **못 보는 것**: `props.x`나 스토어 항목을 그대로 넘기는 것. 지금 소스에 그런 호출은
   * 없고(R21이 3인자 `t()`를 전수로 훑었다), 이름만으로는 읽기 전용인지 알 수 없어
   * 넓히면 멀쩡한 코드를 문다 — **거짓 빨강도 결함이다.**
   */
  it('개별 값과 이름 있는 객체는 안 잡는다 - 알고 그렇다', () => {
    expect(refParams("t('x', props.params)")).toEqual([])
    expect(refParams("t('x', { count: props.count })")).toEqual([])
  })

  it('화면 어디에도 그 모양이 없다', () => {
    const offenders = vueFiles(SRC).flatMap((path) =>
      refParams(sourceOf(path)).map((hit) => `${path}: ${hit}`),
    )
    expect(offenders).toEqual([])
  })
})

/**
 * **화면은 스토어에 함수로 쓴다** (architecture.md §8.10.3).
 *
 * 파일을 통째로 넘기면 그 값은 **부르는 쪽이 언제 읽었는지**에 달린다. 긴 비동기를 여는
 * 함수는 시작할 때 `project.file`을 붙들고 끝에 그 스냅샷의 파생물을 쓰므로, 그 사이
 * 학생이 한 일이 사라진다 — 예측이 도는 동안 놓은 사진, 백본을 받는 동안 뺀 모델
 * (2026-09-02 R20 A-2·A-3에서 실측).
 *
 * **`await`를 건너는 자리만 고르지 않는다.** 그 판정은 사람이 해야 하고, 사람은 틀린다 —
 * 이 저장소에서 실제로 **한 자리만 고쳐진 채 넷이 남아 있었다.** 모양을 하나로 두면
 * 다섯째 자리가 생기는 날 그 자리도 안전하다.
 *
 * 동기 경로에서는 두 모양이 같은 값을 낸다. **그래서 이 규칙은 손해가 없다.**
 */
describe('화면은 스토어에 함수로 쓴다', () => {
  const WRITE = /project\.(?:save|update)\(/g
  /** `(live) => …`나 `live => …`로 시작하는가. 이름은 안 본다. */
  const RECIPE = /^project\.(?:save|update)\(\s*(?:\([^()]*\)|[A-Za-z_$][\w$]*)\s*=>/

  /** 파일 통째로 넘기는 자리들. **주석과 문자열이 아니라 코드만 본다.** */
  function snapshotWrites(source: string): string[] {
    const code = withoutComments(source).join('\n')
    const found: string[] = []
    for (const match of code.matchAll(WRITE)) {
      const rest = code.slice(match.index)
      if (!RECIPE.test(rest)) found.push(rest.slice(0, 60).split('\n')[0] ?? '')
    }
    return found
  }

  /**
   * **검사기를 먼저 검사한다.** 정규식이 아무것도 안 잡으면서 초록인 것이 제일 나쁜
   * 상태다 — 이 파일의 머리말이 그것을 말한다.
   */
  it('통째로 넘기는 모양을 실제로 잡는다', () => {
    expect(snapshotWrites('await project.save(applied.project)')).toHaveLength(1)
    expect(snapshotWrites('project.update({ ...file, document: next })')).toHaveLength(1)
    // 함수로 넘긴 것은 안 잡는다 — 한 줄로도, 줄을 바꿔서도.
    expect(snapshotWrites('await project.save((live) => addImages(live))')).toEqual([])
    expect(snapshotWrites('project.update(\n  (live) => ({ ...live }),\n)')).toEqual([])
    // 주석 안의 예문은 코드가 아니다.
    expect(snapshotWrites('// project.save(applied.project)')).toEqual([])
  })

  /**
   * **함수 참조도 잡는다. 알고 그렇다.** 이름만으로는 값인지 함수인지 못 가르고, 가르려
   * 들면 타입 정보가 필요하다. 그래서 `ImagePanel.save`가 받은 함수를 `(live) => next(live)`로
   * 한 번 더 감싼다 — **규칙을 위한 규칙이 맞다**(R21 C-3). 값이 같고 한 줄이라 치르는
   * 값이 없어 그대로 둔다.
   */
  it('함수 참조를 값과 못 가른다 - 감싸는 이유가 그것이다', () => {
    expect(snapshotWrites('await project.save(next)')).toHaveLength(1)
    expect(snapshotWrites('await project.save((live) => next(live))')).toEqual([])
  })

  it('화면과 부품 어디에도 통째로 넘기는 자리가 없다', () => {
    const offenders = vueFiles(SRC).flatMap((path) =>
      snapshotWrites(sourceOf(path)).map((line) => `${path}: ${line}`),
    )
    expect(offenders).toEqual([])
  })
})

/**
 * **화면은 도는 일을 셈으로 든다** (architecture.md §8.10.4).
 *
 * 겹침을 허용한 뒤로(§8.10.3) **칸 하나짜리 상태는 전부 주인이 둘이 됐다.** `busy`가
 * boolean이면 굽는 중에 들어온 읽기가 자기 `finally`에서 **굽는 중인 자물쇠를 열고**,
 * 손잡이가 칸 하나면 먼저 끝난 쪽이 **남의 손잡이를 지워** 떠날 때 워커가 한쪽만 끊긴다.
 * R21 감사가 화면 넷에서 실측했다.
 *
 * **타입이 절반을 막는다** — `useWork()`의 `busy`는 `ComputedRef`라 값을 못 쓴다.
 * 여기서 막는 것은 **그 앞 단계**다: 화면이 자기 boolean과 자기 손잡이 칸을 다시
 * 만드는 것. (그 타입이 정말 서는지는 `useWork.spec.ts`가 `@ts-expect-error`로 지킨다 —
 * `Ref<boolean>`을 돌려주던 동안 이 문장은 **거짓이었다**, 2026-09-02 R22 A-2.)
 *
 * **이 그물이 못 보는 것 셋.** 규칙에 못 보는 것을 안 적으면 다음 사람이 그물을 방패로
 * 읽는다:
 *
 * - **다른 이름의 칸.** `const baking = ref(false)`는 안 걸린다. 이름을 고르는 사람을
 *   막을 방법이 없어서, 그 뒤는 화면을 띄워 재는 검사들이 받는다
 *   (`image-panel-drop`·`image-prep-drop`·`tabular-panel-overlap`·`image-predict-race`).
 * - **`ref`가 아닌 손잡이.** `let handle: Cancellable | null = null`은 그물 밖이다.
 *   아래 `SPAWNS` 규칙이 `.hold(`를 요구해 그 자리를 대신 좁힌다.
 * - **간접으로 워커를 여는 화면.** `TrainView`는 `trainingSourceOf`를 거치므로
 *   `SPAWNS`에 안 걸리고 **아래 두 규칙이 통째로 면제다.** 그 화면의 손잡이와 취소
 *   삼킴은 `train-preparing.spec.ts`와 `train-preparing-live.spec.ts`가 따로 잰다.
 */
describe('화면은 도는 일을 셈으로 든다', () => {
  const VIEWS = join(SRC, 'views')

  /**
   * 화면이 스스로 든 바쁨 boolean. 이름이 `busy`인 것만 본다 — 그것이 이 저장소의 말이다.
   *
   * **`let`과 타입 주석까지 본다** (2026-09-02 R22 C-4). `const busy =`만 보던 때는
   * `let busy = ref(false)`와 `const busy: Ref<boolean> = ref(false)`가 **그대로
   * 빠져나갔다** — 같은 병을 두 글자 차이로 다시 만들 수 있었다.
   */
  const OWN_BUSY = /(?:const|let)\s+busy\s*(?::[^=]+)?=\s*(?:shallowRef|ref)\s*[(<]/
  /** 끊을 것을 담아 둔 칸. `ref`에 담으면 주인이 하나뿐이라는 가정이 박힌다. */
  const OWN_HANDLE = /(?:const|let)\s+\w*[Rr]unning\s*(?::[^=]+)?=\s*(?:shallowRef|ref)\s*[(<]/

  function ownsWorkState(source: string): string[] {
    const code = withoutComments(source).join('\n')
    return code
      .split('\n')
      .filter((line) => OWN_BUSY.test(line) || OWN_HANDLE.test(line))
      .map((line) => line.trim())
  }

  /**
   * 워커를 여는 화면들. **이들은 끊을 것을 일에 맡겨야 한다.**
   *
   * **학습 워커가 한동안 빠져 있었다** (2026-09-18 R28 A-1). 이름이 사진 워커 둘뿐이라
   * 규칙 이름은 "워커를 여는 화면"인데 실제로는 **사진 화면만** 훑었고, 점검의 대조 판이
   * `train()`으로 학습 워커를 열면서 `retire`도 `JOB_CANCELLED`도 없이 초록이었다.
   * **이름이 넓고 그물이 좁으면 다음 사람은 그물을 이름으로 읽는다.**
   */
  const SPAWNS = /\b(?:canonicalizeImages|embedImages|train)\s*\(/

  it('검사기가 화면이 스스로 든 것을 잡는다', () => {
    expect(ownsWorkState('const busy = ref(false)')).toHaveLength(1)
    expect(ownsWorkState('const busy = shallowRef(false)')).toHaveLength(1)
    expect(ownsWorkState('const running = ref<CanonicalizeHandle | null>(null)')).toHaveLength(1)
    // **두 글자 차이로 빠져나가던 모양들** (2026-09-02 R22 C-4).
    expect(ownsWorkState('let busy = ref(false)')).toHaveLength(1)
    expect(ownsWorkState('const busy: Ref<boolean> = ref(false)')).toHaveLength(1)
    expect(ownsWorkState('let running: Ref<Handle | null> = shallowRef(null)')).toHaveLength(1)
    // `useWork()`에서 받아 오는 것은 잡지 않는다.
    expect(ownsWorkState('const { busy, start } = useWork()')).toEqual([])
    // 주석 속의 옛 모양은 코드가 아니다 — 이 파일의 머리말이 그 이유다.
    expect(ownsWorkState('// const busy = ref(false)')).toEqual([])
    // 다른 이름의 boolean은 이 규칙의 대상이 아니다(대화상자 플래그가 그렇다).
    expect(ownsWorkState('const deleting = ref(false)')).toEqual([])
    // **`ref`가 아닌 것도 아니다.** 손잡이를 그냥 변수로 드는 것은 이 그물 밖이다.
    expect(ownsWorkState('let preparingHandle: Cancellable | null = null')).toEqual([])
  })

  /**
   * **부품도 훑는다.** 화면만 보던 때는 `src/components/**`가 통째로 면제였는데, 그
   * 면제의 실제 이유는 `AppButton`의 boolean `running` 하나뿐이었다 — 다른 부품이 같은
   * 칸을 들어도 아무도 안 봤다 (2026-09-02 R22 C-4).
   *
   * **`AppButton`은 경로로 면제한다.** 그 `running`은 **한 버튼이 자기 동작이 도는지**
   * 아는 칸이라 화면의 겹침과 무관하고, 그것이 없으면 `action`이 두 번 눌리는 것을
   * 못 막는다 (CLAUDE.md §4).
   */
  const OWN_STATE_EXEMPT = 'AppButton.vue'

  it('화면과 부품 어디에도 자기 바쁨과 자기 손잡이 칸이 없다', () => {
    const scanned = [...vueFiles(VIEWS), ...vueFiles(join(SRC, 'components'))].filter(
      (path) => !path.endsWith(OWN_STATE_EXEMPT),
    )
    // **면제가 실제로 무언가를 빼고 있는지 본다.** 파일이 안 늘면 이 규칙이 죽은 것이다.
    expect(scanned.length).toBeGreaterThan(vueFiles(VIEWS).length)

    const offenders = scanned.flatMap((path) =>
      ownsWorkState(sourceOf(path)).map((line) => `${path}: ${line}`),
    )
    expect(offenders).toEqual([])
  })

  it('면제한 부품은 실제로 그 칸을 들고 있다 - 면제가 낡으면 여기서 선다', () => {
    const button = vueFiles(join(SRC, 'components')).find((path) => path.endsWith(OWN_STATE_EXEMPT))
    expect(button).toBeDefined()
    expect(ownsWorkState(sourceOf(button ?? ''))).toHaveLength(1)
  })

  it('워커를 여는 화면은 끊을 것을 일에 맡기고 떠날 때 전부 끊는다', () => {
    const opens = vueFiles(VIEWS).filter((path) =>
      SPAWNS.test(withoutComments(sourceOf(path)).join('\n')),
    )
    // **검사할 화면을 실제로 찾는다.** 0개면 이 규칙이 죽은 것이다.
    expect(opens.length).toBeGreaterThan(0)

    for (const path of opens) {
      const code = withoutComments(sourceOf(path)).join('\n')
      expect(code, `${path}: handle is not held by a job`).toMatch(/\.hold\(/)
      // **떠날 때 실제로 등록하는지를 본다** (2026-09-02 R23 재감사 C-2). 낱말만 찾던
      // 때는 **구조 분해 줄(`const { ..., retire } = useWork()`)이 이 조건을 만족시켜**
      // 등록을 지워도 초록이었다. 워커를 여는 화면 셋은 전부 `retire`를 등록한다.
      expect(code, `${path}: leaving does not cancel every job`).toMatch(
        /onBeforeUnmount\(\s*retire\s*\)/,
      )
    }
  })

  /**
   * **끊은 것을 실패로 말하지 않는다.** 손잡이를 맡기는 순간 떠나기가 워커를 끊고, 그
   * 거절(`JOB_CANCELLED`)이 굽기의 `catch`로 온다. 삼키지 않으면 **다음 화면에 빨간
   * 알림이 뜨고, 그 문구는 "학습을 멈췄습니다"다** — 굽기는 학습이 아니고 전처리 화면은
   * 학습 화면도 아니다.
   *
   * **R21이 이 자리를 만들었다.** `ImagePrepPanel`은 손잡이를 버리고 있어서 취소가 아예
   * 안 일어났고, 위 규칙을 세워 손잡이를 맡기게 하자 **거절이 처음으로 도착했다.**
   * 이웃 넷은 전부 삼키고 있었고 그 하나만 안 삼켰다 — **사람이 자리마다 판정하면 틀린다.**
   */
  /**
   * **일을 드는 화면은 떠날 때 끝났다고 표시한다** (2026-09-18 R28 A-1, R28-V에서 넓혔다).
   *
   * `retire`는 둘을 한다 — 맡긴 것을 끊고, `alive()`를 거짓으로 만든다. 안 걸면 워커가
   * 끝까지 돌고, 더 조용하게는 **`alive()` 가드가 한 줄도 막지 않으면서 막는 것처럼
   * 보인다** (점검의 두 화면이 그렇게 서 있었다).
   *
   * **기준이 `useWork()`를 부르는가다.** 처음에는 *`alive()`를 묻는가*로 잡았는데,
   * `const { alive: living } = useWork()`로 이름만 바꾸면 그물 밖이었다 (R28-V V-U1).
   * **이름에 기대는 그물은 이름을 바꾸는 사람을 못 막는다** — 일을 드는 것 자체가 조건이다.
   *
   * **거는 모양도 안 따진다.** `onBeforeUnmount(retire)`만 찾던 때는 **정리할 것이 하나
   * 더 생겨 화살표로 감싸는 순간 거짓 빨강**이 났다(이 저장소에서 실제로 났다). 떠나는
   * 자리 안에서 `retire`를 **부르면** 된다.
   *
   * **부름을 찾지 낱말을 찾지 않는다** (2026-09-18 R28-F C-1). 낱말로 찾던 때는
   * `void retire`처럼 **언급만 하고 안 부르는 것이 통과**했다. 이 파일은 같은 병을 한 번
   * 앓았다 — `import` 줄이 등록으로 세어지던 자리다(R23 재감사).
   */
  /**
   * `(`부터 **짝이 맞는 `)`**까지. 짝이 안 맞으면 **빈 글자를 준다** — 여기서 찾는 것은
   * *있어야 하는 것*이라, 빈 글자는 "안 걸었다"가 되어 붉어진다. 반대로 나머지를 통째로
   * 주면 파일 어딘가의 `retire`에 걸려 **조용히 초록**이 된다.
   */
  function argsAt(code: string, open: number): string {
    let depth = 0
    for (let index = open; index < code.length; index += 1) {
      if (code[index] === '(') depth += 1
      else if (code[index] === ')') {
        depth -= 1
        if (depth === 0) return code.slice(open + 1, index)
      }
    }
    return ''
  }

  /** 떠나는 자리들이 받는 것 전부. */
  function onLeaving(code: string): string[] {
    return [...code.matchAll(/onBeforeUnmount\s*\(/g)].map((match) =>
      argsAt(code, code.indexOf('(', match.index)),
    )
  }

  /**
   * 떠나는 자리가 `retire`를 **부르는가.**
   *
   * 둘 중 하나여야 한다 — 인자가 `retire` 그 자체이거나(`onBeforeUnmount(retire)`),
   * 몸통 안에서 `retire()`를 부르거나. **언급은 부름이 아니다.**
   *
   * **앞의 점까지 본다.** `job.retire()`는 일 하나를 놓는 것이지 화면이 떠나는 것이
   * 아니다 — `\W` 하나로 가르면 그것이 통과한다.
   */
  const CALLS_RETIRE = /(?<![.\w])retire\s*\(\s*\)/

  function retires(code: string): boolean {
    return onLeaving(code).some((args) => args.trim() === 'retire' || CALLS_RETIRE.test(args))
  }

  it('일을 드는 화면은 떠날 때 끝났다고 표시한다', () => {
    const holders = [...vueFiles(VIEWS), ...vueFiles(join(SRC, 'components'))].filter((path) =>
      /\buseWork\(/.test(withoutComments(sourceOf(path)).join('\n')),
    )
    // **일을 드는 화면을 실제로 찾는다.** 0개면 이 규칙이 죽은 것이다.
    expect(holders.length).toBeGreaterThan(0)

    const offenders = holders.filter((path) => !retires(withoutComments(sourceOf(path)).join('\n')))
    expect(offenders, 'holds work but never retires on leave').toEqual([])
  })

  it('검사기가 거는 모양을 안 따지고, 안 건 것은 잡는다', () => {
    expect(retires('onBeforeUnmount(() => {\n  retire()\n  roster.stop()\n})')).toBe(true)
    expect(retires('onBeforeUnmount(retire)')).toBe(true)
    expect(retires('onBeforeUnmount(() => {\n  roster.stop()\n})')).toBe(false)
    // **떠나는 자리 밖의 `retire`는 안 센다.** 파일 어딘가에 있다고 걸린 것이 아니다.
    expect(retires('const { retire } = useWork()\nonBeforeUnmount(() => close())')).toBe(false)
    expect(retires('const { retire } = useWork()')).toBe(false)
    // **언급은 부름이 아니다** (R28-F C-1). 낱말로 찾던 때는 이것이 통과했다.
    expect(retires('onBeforeUnmount(() => {\n  void retire\n  roster.stop()\n})')).toBe(false)
    expect(retires('onBeforeUnmount(() => {\n  const kept = retire\n})')).toBe(false)
    // 이름이 겹치는 남의 함수는 안 센다.
    expect(retires('onBeforeUnmount(() => {\n  job.retire()\n})')).toBe(false)
  })

  it('워커를 여는 화면은 취소를 실패로 말하지 않는다', () => {
    const opens = vueFiles(VIEWS).filter((path) =>
      SPAWNS.test(withoutComments(sourceOf(path)).join('\n')),
    )
    expect(opens.length).toBeGreaterThan(0)

    for (const path of opens) {
      const code = withoutComments(sourceOf(path)).join('\n')
      expect(code, `${path}: cancellation is reported as a failure`).toMatch(/JOB_CANCELLED/)
    }
  })
})

/**
 * **받은 것을 그리는 부품은 스토어를 안 읽는다** (`architecture.md` §8.21,
 * `open-decisions.md` "점검은 읽기 전용 열람기다 — 대조는 그 안의 한 판이다").
 *
 * `ResultsView`가 머리말에 *"파일을 아는 것은 이 화면 하나이고, 아래는 받은 것을
 * 나르기만 한다"*라고 규칙을 적어 두었는데 **넷이 그것을 어기고 있었다** — 지표 패널
 * 하나와 요약 부품 셋이 `useProjectStore()`를 직접 불렀다.
 *
 * **눈으로는 안 보이는 결함이다.** 스토어가 있는 화면에서는 멀쩡히 그려지고, 스토어가
 * 없는 화면(점검)에서 **그 부품만 빈다.** 그래서 검사가 본다.
 */
describe('받은 것을 그리는 부품은 스토어를 안 읽는다', () => {
  /** 파일을 프롭으로 받아야 하는 자리들. 화면(`views/*View.vue`)은 여기 없다. */
  const SHARED = [
    join(SRC, 'views', 'results', 'panels'),
    join(SRC, 'components', 'summary'),
    join(SRC, 'components', 'ProjectSummary.vue'),
    // 프로젝트 흐름도의 그림·창·단추는 파일만 받는다 — 점검에서도 열린다 (`architecture.md` §8.22).
    join(SRC, 'components', 'flow'),
  ]

  const FILES = SHARED.flatMap((path) =>
    path.endsWith('.vue') ? [path] : existsSync(path) ? vueFiles(path) : [],
  )

  /** 훑을 파일이 실제로 있어야 한다. 0개면 판정이 썩은 것이지 규칙이 지켜진 게 아니다. */
  it('검사할 부품을 실제로 찾는다', () => {
    expect(FILES.length).toBeGreaterThanOrEqual(6)
  })

  for (const path of FILES) {
    it(`${basename(path)}가 스토어를 안 읽는다`, () => {
      const source = readFileSync(path, 'utf-8')
      expect(source, path).not.toContain('useProjectStore')
      expect(source, path).not.toContain('stores/project')
    })
  }
})

/**
 * **객체 URL은 손으로 만들지 않는다** (`composables/useObjectUrls.ts`).
 *
 * 만드는 것은 한 줄이고 **놓아주는 시점이 어렵다.** 다섯 화면이 같은 모양을 각자 들고
 * 있었고(V11 R5 C-2), 그러고도 포트폴리오 화면이 여섯째로 남아 있었다 — 키만 경로인
 * 같은 코드였다. 점검 화면이 일곱째가 될 뻔했다 (2026-09-18).
 *
 * **예외는 내려받기 하나다** — 거기서 만드는 URL은 화면에 안 걸리고 그 자리에서 놓는다.
 */
/**
 * **예상 시간은 실행 방법을 말하고 받는다** (2026-09-19 R32 C-3).
 *
 * `estimateMs`는 `runtime`이 **선택 인자**라 안 넘기면 조용히 순수 JS의 수를 낸다. 화면
 * 둘을 `browserEstimateMs`(필수 인자)로 옮겨 놓았지만 **덫 자체는 그대로 있고**, 새 화면이
 * 저쪽을 부르는 것을 막는 것이 아무것도 없었다. `browserEstimateMs`의 독스트링이
 * *"`runtime`이 필수인 것이 이 함수의 전부다"*라고 적는데, **그 말이 참이려면 선택인 쪽이
 * 화면에서 안 보여야 한다.**
 *
 * 실제로 그 덫을 밟은 자리가 있었다 — `TrainView.vue`의 배수 보정이 `baselineMs`를 직접
 * 불러 **sklearn 줄의 배수를 순수 JS 기준표로 셈했다**(R32 B-1). 그쪽은 타입으로 닫았고,
 * 이 규칙은 **같은 병이 화면으로 다시 들어오는 길**을 막는다.
 */
describe('화면은 예상을 실행 방법과 함께 낸다', () => {
  const VIEWS = join(SRC, 'views')

  /**
   * 화면이 들여오면 안 되는 이름.
   *
   * **`baselineMs`는 여기 없다.** 그쪽은 학습 뒤 배수를 다듬는 자리가 실제로 쓰고
   * (`TrainView.vue`), **실행 방법을 안 적으면 컴파일이 선다** — 진짜 그물은 타입이다.
   * `estimateMs`도 이제 그 타입을 쓰지만, 화면은 `runtime`을 **좁혀지지 않은 문자열**로
   * 들고 있어 서버 줄을 거르는 일까지 해야 한다. 그 일을 하는 것이 `browserEstimateMs`다.
   */
  const FORBIDDEN = ['estimateMs']

  function viewSources(directory: string): string[] {
    return readdirSync(directory).flatMap((entry) => {
      const path = join(directory, entry)
      if (statSync(path).isDirectory()) return viewSources(path)
      return entry.endsWith('.vue') || entry.endsWith('.ts') ? [path] : []
    })
  }

  /** `@/ml/estimate`에서 들여오는 이름들. **들여오는 절만 본다.** */
  function importedFromEstimate(code: string): string {
    const marker = "from '@/ml/estimate'"
    let names = ''
    for (let at = code.indexOf(marker); at !== -1; at = code.indexOf(marker, at + 1)) {
      const opened = code.lastIndexOf('{', at)
      if (opened !== -1) names += code.slice(opened, at)
    }
    return names
  }

  it('화면은 실행 방법 없는 예상 함수를 안 들여온다', () => {
    const offenders: string[] = []
    for (const path of viewSources(VIEWS)) {
      const names = importedFromEstimate(withoutComments(readFileSync(path, 'utf-8')).join('\n'))
      for (const name of FORBIDDEN) {
        // `browserEstimateMs`가 `estimateMs`를 품으므로 낱말 경계를 손으로 본다.
        if (names.split(/[^A-Za-z]+/).includes(name)) offenders.push(`${basename(path)}: ${name}`)
      }
    }
    expect(offenders).toEqual([])
  })

  /** **잣대가 실제로 무는지.** 막는 이름이 소스에 실재해야 규칙이 뜻을 갖는다. */
  it('막는 이름이 실재한다 - 그리고 대신 쓸 것이 있다', () => {
    const estimate = readFileSync(join(SRC, 'ml', 'estimate.ts'), 'utf-8')
    for (const name of FORBIDDEN) {
      expect(estimate, name).toContain(`export function ${name}`)
    }
    expect(estimate).toContain('export function browserEstimateMs')
  })

  /**
   * **그물이 실제로 무는지.** 잣대가 들여오는 절만 보므로, 다른 자리에 같은 낱말이 있으면
   * 안 물어야 하고 들여오면 물어야 한다 — 그 둘을 여기서 갈라 둔다.
   */
  it('들여오는 절만 본다', () => {
    const importing = "import { estimateMs } from '@/ml/estimate'"
    expect(importedFromEstimate(importing).split(/[^A-Za-z]+/)).toContain('estimateMs')
    // 말만 나오는 자리는 안 문다.
    expect(importedFromEstimate('const x = 1 // estimateMs를 쓰지 마라')).toBe('')
    // **`browserEstimateMs`가 `estimateMs`를 품는다.** 낱말로 갈라야 거짓 빨강이 안 난다.
    const allowed = "import { browserEstimateMs } from '@/ml/estimate'"
    expect(importedFromEstimate(allowed).split(/[^A-Za-z]+/)).not.toContain('estimateMs')
  })

  /**
   * **화면은 예상 입력을 손으로 조립하지 않는다** (감사 슬라이스 1 B-2). 학습 화면이 두 자리 —
   * 누르기 전의 예상과 학습 뒤의 배수 보정 — 에서 입력 객체를 직접 짰을 때는 `classes` 줄을
   * 지워도 아무 검사도 안 울었다. 입력은 `ml/training-source.ts`의 `trainingEstimateInput`이 만들고
   * 그쪽을 `training-source.spec.ts`의 *"예상 입력"*이 문다 — 이 잣대는 **화면이 그것을 거치는지**,
   * 그리고 **몫을 손대지 않고 넘기는지**를 본다: 첫 인자는 `shape` 그대로이고 `shape`는
   * `estimateShape.value` 그대로다. computed 안의 몫은 `train-prep-kind.spec.ts`의 *"학습 화면의 예상
   * 몫은 순수 함수의 몫 그대로다"*가 본다.
   *
   * **글자 모양을 보는 잣대라 한계가 있다** — 별칭으로 들여오거나 다른 이름의 변수를 거치면 못 본다.
   */
  const ESTIMATE_CALL =
    /\b(baselineMs|browserEstimateMs)\(\s*([A-Za-z_$][\w$]*)?(?:\(\s*([^,()]*?)\s*,)?/g

  /**
   * 예상 함수를 부르는 자리마다 `이름(첫 인자의 머리(그 첫 인자` — 객체를 직접 넘기면 머리가 비고,
   * 몫을 펴서 고치면 그 첫 인자가 `shape`가 아니다.
   */
  function estimateCalls(code: string): string[] {
    return [...code.matchAll(ESTIMATE_CALL)].map((found) =>
      found[2] === undefined ? `${found[1]}(` : `${found[1]}(${found[2]}(${found[3] ?? ''}`,
    )
  }

  const THROUGH = '(trainingEstimateInput(shape'

  it('화면의 예상 입력은 부품 밖의 함수가 만든다', () => {
    const calls: string[] = []
    const shapes: string[] = []
    for (const path of viewSources(VIEWS)) {
      const code = withoutComments(readFileSync(path, 'utf-8')).join('\n')
      for (const call of estimateCalls(code)) calls.push(`${basename(path)}: ${call}`)
      for (const found of code.matchAll(/\bconst shape = ([^\n]+)/g)) {
        shapes.push(`${basename(path)}: ${found[1]?.trim()}`)
      }
    }
    // 학습 화면의 두 자리가 실재해야 잣대가 뜻을 갖는다.
    expect(calls).toContain(`TrainView.vue: baselineMs${THROUGH}`)
    expect(calls).toContain(`TrainView.vue: browserEstimateMs${THROUGH}`)
    expect(calls.filter((call) => !call.endsWith(THROUGH))).toEqual([])
    // 넘기는 `shape`는 computed의 값 그대로다 — 두 자리가 따로 둔다.
    expect(shapes).toEqual([
      'TrainView.vue: estimateShape.value',
      'TrainView.vue: estimateShape.value',
    ])
  })

  /** **잣대가 실제로 무는지.** 객체를 직접 넘기거나 몫을 고쳐 넘기면 물고, 그대로 넘기면 안 문다. */
  it('예상 입력 잣대는 손으로 짠 객체와 고친 몫을 문다', () => {
    expect(estimateCalls('baselineMs({ algorithm, rows })')).toEqual(['baselineMs('])
    expect(
      estimateCalls('browserEstimateMs(\n  trainingEstimateInput(shape, row, values),'),
    ).toEqual([`browserEstimateMs${THROUGH}`])
    expect(
      estimateCalls('baselineMs(trainingEstimateInput({ ...shape, classes: undefined }, row, v))'),
    ).not.toEqual([`baselineMs${THROUGH}`])
  })
})

describe('객체 URL은 한 곳에서만 만든다', () => {
  const ALLOWED = [
    join(SRC, 'composables', 'useObjectUrls.ts'),
    join(SRC, 'project', 'download.ts'),
  ]

  function sourcesUnder(directory: string): string[] {
    return readdirSync(directory).flatMap((entry) => {
      const path = join(directory, entry)
      if (statSync(path).isDirectory()) return sourcesUnder(path)
      return entry.endsWith('.vue') || entry.endsWith('.ts') ? [path] : []
    })
  }

  it('허용한 둘 말고는 createObjectURL을 안 부른다', () => {
    const offenders = sourcesUnder(SRC)
      .filter((path) => !ALLOWED.includes(path))
      .filter((path) =>
        withoutComments(readFileSync(path, 'utf-8')).some((line) =>
          line.includes('createObjectURL'),
        ),
      )
      .map((path) => basename(path))
    expect(offenders).toEqual([])
  })

  /** 허용 목록이 썩지 않았는지. 둘 다 실제로 부르고 있어야 규칙이 뜻을 갖는다. */
  it('허용한 둘은 실제로 부른다', () => {
    for (const path of ALLOWED) {
      expect(readFileSync(path, 'utf-8'), basename(path)).toContain('createObjectURL')
    }
  })
})

/**
 * **없는 토큰을 부르는 색 유틸리티는 아무 일도 안 한다** (2026-09-18, 사용자).
 *
 * 명렬의 고른 줄과 hover가 `bg-surface-soft`·`hover:bg-surface-soft`였는데 **그런 토큰이
 * 없다.** Tailwind는 모르는 이름에 CSS를 아예 안 만들고, 클래스는 붙어 있고 화면은
 * 멀쩡히 그려진다 — 교사 눈에는 **고른 줄이 굵어지기만 하고 강조가 없었다.**
 *
 * 같은 날 `th`의 `text-right`가 특정도에 눌려 죽은 것과 **같은 병의 다른 얼굴이다**:
 * 화면에 적은 것이 조용히 아무 일도 안 한다 (`tests/table-align.spec.ts`).
 *
 * **우리 토큰만 본다.** 첫 마디가 `theme.css`의 토큰 이름과 같은 것만 잣대에 걸고,
 * Tailwind 기본 팔레트(`bg-slate-100`)와 치수 유틸리티(`text-base`·`border-t`)는
 * 첫 마디가 우리 것이 아니라서 저절로 빠진다.
 */
describe('없는 색 토큰을 부르지 않는다', () => {
  /** `theme.css`가 정한 이름들. **값의 출처가 하나라는 것이 이 검사의 전제다.** */
  const TOKENS = new Set(
    [...readFileSync(join(SRC, 'styles', 'theme.css'), 'utf-8').matchAll(/--color-([\w-]+):/g)].map(
      (match) => match[1] ?? '',
    ),
  )

  /** 우리 토큰 이름의 첫 마디. `surface-soft`가 우리 것인지 가르는 잣대다. */
  const ROOTS = new Set([...TOKENS].map((name) => name.split('-')[0] ?? ''))

  /** 색을 받는 유틸리티. 변종(`hover:`)이 앞에 붙어도 낱말 경계라 걸린다. */
  const COLOR_UTILITY =
    /\b(?:bg|text|border|ring|outline|fill|stroke|from|via|to|divide|decoration|accent|caret|placeholder|shadow)-([a-z][\w-]*)\b/g

  /** 이 소스가 부르는, **우리 것인데 없는** 토큰들. */
  function missingTokens(source: string): string[] {
    const code = withoutComments(source).join('\n')
    const found: string[] = []
    for (const [, name] of code.matchAll(COLOR_UTILITY)) {
      const token = name ?? ''
      if (!ROOTS.has(token.split('-')[0] ?? '')) continue
      if (!TOKENS.has(token)) found.push(token)
    }
    return found
  }

  it('검사기가 실제로 잡는다', () => {
    expect(missingTokens('<tr class="hover:bg-surface-soft">')).toEqual(['surface-soft'])
    expect(missingTokens('<tr class="bg-surface-sunken">')).toEqual([])
    // 기본 팔레트와 치수는 우리 잣대 밖이다.
    expect(missingTokens('<p class="bg-slate-100 text-base border-t">')).toEqual([])
    // 주석 안의 예문은 화면이 부르는 것이 아니다.
    expect(missingTokens('// bg-surface-soft로 두었다가 지웠다')).toEqual([])
  })

  /**
   * **`.vue`만 훑던 그물을 소스 전체로 넓혔다** (2026-09-18 R28 C-12). 클래스 이름을
   * 조립해 주는 `.ts`가 생기는 날 — 등록부에 색을 적는 자리가 그 모양이 되기 쉽다 —
   * 그쪽은 통째로 면제였고, 넓히는 값이 한 줄이라 지금 넓힌다.
   *
   * **템플릿 리터럴 안의 조립(`bg-${tone}`)은 여전히 밖이다.** 이름이 코드로 만들어지면
   * 정규식이 볼 글자가 없다 — 그 자리는 사람 확인이다.
   */
  it('소스 어디에도 없는 토큰이 없다', () => {
    const offenders = sourceFiles(SRC).flatMap((path) =>
      missingTokens(sourceOf(path)).map((token) => `${path.slice(SRC.length + 1)}  ${token}`),
    )
    expect(offenders, 'uses a color token that theme.css does not define').toEqual([])
  })
})

/**
 * **스크롤 도착 지점은 붙박이 바 아래에서 멈춘다** (2026-09-18, 사용자).
 *
 * `ExperimentDetail`은 결과 화면과 점검 화면에 **함께 서는데 점검에만 붙박이 동작 바가
 * 있다.** 도착 지점이 바 높이를 안 빼면 `scrollIntoView`가 데려간 자리를 바가 덮어서,
 * 모델 줄을 눌러도 열린 것이 안 보인다 — 실제로 그랬다.
 *
 * **기본값이 0이어야 한다.** 바가 없는 화면(결과)도 같은 클래스를 쓰므로, `under-step-bar`
 * 처럼 한 줄짜리 바의 높이를 기본으로 두면 거기서 여백이 84px 더 생긴다.
 */
describe('도착 지점은 붙박이 바를 비켜선다', () => {
  const css = readFileSync(join(SRC, 'styles', 'utilities.css'), 'utf-8')

  /** `@utility <이름> { ... }`의 몸통. */
  function utility(name: string): string {
    const start = css.indexOf(`@utility ${name} {`)
    expect(start, `${name} not found`).toBeGreaterThan(-1)
    return css.slice(start, css.indexOf('}', css.indexOf('{', start)) + 1)
  }

  it('scroll-below-shell이 바 높이를 빼고 기본값은 0이다', () => {
    const rule = utility('scroll-below-shell')
    expect(rule, 'the arrival point ignores the sticky bar').toContain('--step-bar-height')
    expect(rule, 'a screen without a bar would gain the fallback gap').toMatch(
      /--step-bar-height,\s*0px/,
    )
  })

  it('바가 늘 있는 화면의 것과 기본값이 다르다', () => {
    // `under-step-bar`는 바가 늘 있는 화면의 것이라 **아직 못 쟀을 때**를 위한 기본값을 갖는다.
    expect(utility('under-step-bar')).toMatch(/--step-bar-height,\s*5\.25rem/)
  })

  /**
   * **`md` 미만에서 동작 바는 붙지 않고 게이지 줄만 붙는다** (`open-decisions.md` 59). 예외는
   * 예측 화면 하나이고 바의 `sticky` 속성으로만 연다. 그래서 컴포넌트와 유틸리티를 보고,
   * 그 속성을 쓰는 화면을 전부 센다. 읽는 높이와 게이지가 실제로 보이는지는 브라우저로 잰
   * 것이다(사람 확인) — 여기서는 규칙이 선 자리만 문다.
   */
  it('동작 바는 lg 이상에서 위에 붙고, 그 아래에서는 엄지 바다', () => {
    const bar = readFileSync(join(SRC, 'components', 'StepActionBar.vue'), 'utf-8')
    const template = bar.slice(bar.indexOf('<template>'))
    const open = (kind: string): string => {
      const found = [...template.matchAll(new RegExp(String.raw`<(?:div|section)${ATTRS}>`, 'g'))]
        .map((one) => one[0])
        .filter((one) => one.includes(`data-kind="${kind}"`))
      expect(found, `${kind} block not found exactly once`).toHaveLength(1)
      return found[0]!
    }
    const classes = (tag: string): string[] =>
      (/\sclass="([^"]*)"/.exec(tag)?.[1] ?? '').split(/\s+/).filter(Boolean)

    // 할 일 카드는 좁은 폭에서 흐름에 선다 — 붙는 계열은 전부 `lg:`다.
    const card = classes(open('task-card'))
    const sticking = card.filter((one) => /(?:sticky|stick-[\w-]+)$/.test(one))
    expect(sticking.sort(), 'the task card must stick only from lg').toEqual([
      'lg:stick-task-card',
      'lg:sticky',
    ])
    // 카드 없는 화면의 단추 줄과 엄지 바는 저마다 한 폭에만 그린다 — `wide` 판정이 가른다.
    expect(open('action-row')).toMatch(/\sv-else-if="wide && !guided"/)
    expect(open('thumb-bar')).toMatch(/\sv-if="!wide && !guided"/)
    expect(bar).toContain("window.matchMedia('(min-width: 64rem)')")
    // 엄지 바는 바닥에 붙고 화면의 마지막 칸이다. 단추가 없으면 서지 않는다.
    expect(classes(open('thumb-bar'))).toEqual(
      expect.arrayContaining(['sticky', 'stick-thumb', 'order-last', 'mt-auto', 'thumb-bar']),
    )
    expect(utility('stick-thumb')).toContain('bottom: var(--shell-bottom)')
    expect(utility('stick-task-card')).toContain('--shell-top')
    // 단추도 상태·진행도 그리지 않으면(슬롯 상자가 다 비면) 바는 서지 않는다 - 상태 줄만 차 있어도 남는다.
    expect(utility('thumb-bar')).toContain(':not(:has([data-slot-holder]:not(:empty)))')
    // 붙는 것은 비치지 않는다 (`styles/glass.css`의 `[data-solid]`).
    for (const kind of ['task-card', 'action-row', 'thumb-bar', 'wizard-bar']) {
      expect(open(kind), `${kind} is see-through`).toMatch(/\sdata-solid\b/)
    }

    // 폭은 화면이 정하지 않는다 — 어느 화면도 바에 붙박이 속성을 주지 않는다.
    const tag = new RegExp(String.raw`<(?:StepActionBar|step-action-bar)\b${ATTRS}>`, 'g')
    let seen = 0
    for (const file of sourceFiles(SRC).filter((one) => one.endsWith('.vue'))) {
      const name = relative(SRC, file).split(sep).join('/')
      for (const [one] of readFileSync(file, 'utf-8').matchAll(tag)) {
        seen++
        expect(one, `a screen decides the bar's stickiness (${name})`).not.toMatch(
          /\s(?::|v-bind:)?(?:sticky|class|style)\b/,
        )
      }
    }
    expect(seen, 'no screen uses the action bar').toBeGreaterThan(5)
  })
})

/**
 * **폭에 따라 글자를 숨기는 손잡이는 이름을 따로 가진다.** 숨은 글자(`display: none`)는 이름
 * 계산에서 빠져서, 아이콘이 `aria-hidden`이면 좁은 폭에서 이름이 빈다 — [내보내기]와 프로젝트
 * 상태 단추, 툴바의 앱 이름 링크가 그렇게 나가 있었다(0.29 최종 승인 2 C-6, 그 패치 감사 C-1).
 *
 * **못 보는 것** — 숨는 요소 안에 같은 태그가 겹치면 가장 가까운 닫는 태그까지만 걷어 덜 걷고,
 * 그때는 이름이 있다고 보는 쪽으로 틀린다. 스크립트 상수에 든 클래스, 순서가 뒤집힌
 * `class="sm:inline hidden"`은 못 본다. `aria-labelledby`로 준 이름은 이름으로 안 쳐서 없다고
 * 보는 쪽으로 틀린다. 실제로 숨는지는 CSS라 여기서 못 본다(사람 확인).
 */
describe('폭에 따라 글자를 숨기는 손잡이', () => {
  const BREAKPOINT = String.raw`(?:sm|md|lg|xl|2xl)`
  const HIDES = String.raw`class="[^"]*(?:max-${BREAKPOINT}:hidden|(?<![\w:-])hidden\s+${BREAKPOINT}:)[^"]*"`
  const handle = new RegExp(
    String.raw`<(AppButton|button|RouterLink|a)\b(${ATTRS})>([\s\S]*?)</\1>`,
    'g',
  )
  const hidesText = new RegExp(HIDES)
  // 숨는 요소를 걷어 낸 뒤에도 보간(`{{ }}`)이 남으면 늘 보이는 글자가 이름이 된다 — 상태
  // 표시줄의 단추가 그렇다(곁가지만 숨는다).
  const hidden = new RegExp(String.raw`<([\w][\w-]*)\b[^>]*${HIDES}[^>]*>[\s\S]*?</\1>`, 'g')
  /** 무엇이 이름이 되는가는 태그마다 다르다 — 네이티브 `<button>`의 `label`은 아무 일도 안 한다. */
  const NAMES: Record<string, RegExp> = {
    AppButton: /\s(?::|v-bind:)?(?:label|aria-label)=/,
    button: /\s(?::|v-bind:)?aria-label=/,
    RouterLink: /\s(?::|v-bind:)?(?:aria-label|title)=/,
    a: /\s(?::|v-bind:)?(?:aria-label|title)=/,
  }

  /**
   * 한 파일에서 폭에 따라 글자를 숨기는 손잡이가 있는가, 그중 이름이 없는 것. **템플릿 블록만 보고, 주석은
   * SFC 문법 트리가 가른다** (#30) — 아래 *"검사기가 잡는다: 속성값 속 주석 표시 사이의 숨는 글자"*가 문다.
   */
  function widthHandles(name: string, source: string): { hides: boolean; unnamed: string[] } {
    let hides = false
    const unnamed: string[] = []
    for (const [, tag, attrs, inner] of parsedTemplateOf(name, source).matchAll(handle)) {
      const body = inner ?? ''
      if (!hidesText.test(body)) continue
      hides = true
      const visible = body.replace(hidden, '')
      const named = NAMES[tag ?? '']?.test(attrs ?? '') ?? false
      if (!visible.includes('{{') && !named) unnamed.push(`${name} <${tag}>`)
    }
    return { hides, unnamed }
  }

  it('이름을 가진다', () => {
    const offenders: string[] = []
    const seen = new Set<string>()
    for (const file of sourceFiles(SRC).filter((one) => one.endsWith('.vue'))) {
      const name = relative(SRC, file).split(sep).join('/')
      const { hides, unnamed } = widthHandles(name, readFileSync(file, 'utf-8'))
      if (hides) seen.add(name)
      offenders.push(...unnamed)
    }
    // 규칙이 무는 자리가 **그 자리들 그대로**인지 — 수만 보면 정규식이 한 갈래를 통째로 잃어도
    // 다른 갈래가 수를 채워 초록이 된다(그 패치 감사 C-2d).
    expect([...seen].sort(), 'handles hiding text by width changed').toEqual([
      'components/AppStatusBar.vue',
      'components/AppToolbar.vue',
      'components/ExportButton.vue',
      'components/ProjectStatus.vue',
      'components/StepRail.vue',
      'components/WizardSteps.vue',
      'components/WizardSwitch.vue',
      'components/flow/FlowOpenButton.vue',
      'views/PortfolioView.vue',
      'views/portfolio/TemplateSourceMenu.vue',
      'views/predict/TabularPredictPanel.vue',
    ])
    expect(offenders, 'handle hides its text by width without a name').toEqual([])
  })

  /**
   * **속성값 속 주석 표시가 숨는 글자를 지우지 않는다** (#30). `<!--[\s\S]*?-->`로 걷던 때는 손잡이 안의
   * 속성값 `'<!--'`에서 열려 뒤의 `'-->'`까지 — 숨는 글자까지 — 지워, 이름 없는 손잡이를 안 봤다.
   */
  it('검사기가 잡는다: 속성값 속 주석 표시 사이의 숨는 글자', () => {
    const source = [
      '<template>',
      '  <button type="button">',
      '    <span title="<!--" />',
      '    <span class="max-sm:hidden">{{ t(\'x\') }}</span>',
      '    <span title="-->" />',
      '  </button>',
      '</template>',
    ].join('\n')
    expect(widthHandles('sample.vue', source)).toEqual({
      hides: true,
      unnamed: ['sample.vue <button>'],
    })
  })

  it('검사기가 안 잡는다: 주석 안의 손잡이', () => {
    const source = [
      '<template>',
      '  <!-- <button type="button"><span class="max-sm:hidden">x</span></button> -->',
      '  <p>x</p>',
      '</template>',
    ].join('\n')
    expect(widthHandles('sample.vue', source)).toEqual({ hides: false, unnamed: [] })
  })
})

/**
 * **입력칸의 포커스 링은 잘리지 않는다** (architecture.md §8.4, 2026-09-27). 링이 칸 바깥에 서면
 * 칸이 스크롤 상자 끝에 닿을 때 잘리는데, 잘렸는지는 레이아웃이라 여기서 못 잰다. 그래서
 * **잘릴 수 없는 모양을 강제한다** — 기본 규칙이 입력칸의 링을 안쪽(음수 `outline-offset`)에
 * 두는지, 그리고 화면이 그 링을 덮어쓰지 않는지를 본다. 스크롤 상자 끝에 닿은 버튼은 못 본다
 * (사람 확인).
 */
describe('입력칸의 포커스 링은 잘리지 않는다', () => {
  /**
   * 링을 덮어써도 되는 **클래스 한 자리**와 그 이유. 파일을 통째로 면제하지 않는다 — 그러면 그 파일에
   * 새로 들어오는 덮어쓰기를 못 본다. 여기 없는 덮어쓰기는 운다.
   */
  const ALLOWED: readonly { file: string; exact: string; why: string }[] = [
    {
      // 왼쪽 선만 있는 글쓰기 칸이라 링 대신 그 선의 색이 포커스를 말한다. 선은 칸 안에 그려진다.
      file: 'views/portfolio/SectionCard.vue',
      exact: 'focus:border-brand focus:outline-none',
      why: 'border-left focus indicator',
    },
  ]

  it('기본 규칙이 입력칸의 링을 안쪽에 둔다', () => {
    const css = readFileSync(join(SRC, 'styles', 'base.css'), 'utf-8')
    expect(css, 'inset focus rule for fields not found').toMatch(
      /:is\(input,\s*textarea,\s*select\):focus-visible\s*\{[^}]*outline-offset/,
    )
    // 입력칸을 가리키는 규칙에 걸린 `outline-offset`은 **전부** 음수다 — 뒤에 한 규칙이 양수로
    // 덮어써도 운다.
    const offsets = [...css.matchAll(/([^{}]*)\{([^}]*)\}/g)]
      .filter(([, selector]) => /\b(?:input|textarea|select)\b/.test(selector ?? ''))
      .flatMap(([, , body]) => [...(body ?? '').matchAll(/outline-offset:\s*(-?\d+(?:\.\d+)?)px/g)])
      .map((found) => Number(found[1]))
    expect(offsets.length, 'no field outline-offset found').toBeGreaterThan(0)
    expect(
      offsets.filter((one) => one >= 0),
      'field focus ring is drawn outside',
    ).toEqual([])
  })

  it('화면이 링을 덮어쓰지 않는다', () => {
    // 클래스(`outline-none`·`outline-hidden`·`outline-0`·`outline-offset-*`, 임의값 포함)와
    // `<style>` 안의 CSS(`outline: none`·`outline-offset:`)를 함께 본다.
    const OVERRIDE =
      /(?<![\w-])(?:[\w-]+:)*(?:outline-none|outline-hidden|outline-0|outline-offset-(?:\[[^\]]*\]|[\w-]+))(?![\w-])|outline(?:-style)?\s*:\s*(?:none|0)\b|outline-offset\s*:/
    const offenders: string[] = []
    for (const file of sourceFiles(SRC).filter((one) => one.endsWith('.vue'))) {
      const name = relative(SRC, file).split(sep).join('/')
      let text = withoutComments(readFileSync(file, 'utf-8')).join(' ')
      for (const allowed of ALLOWED.filter((one) => one.file === name)) {
        text = text.replace(allowed.exact, '')
      }
      if (OVERRIDE.test(text)) offenders.push(name)
    }
    expect(offenders, 'focus ring overridden outside the allow list').toEqual([])
  })
})

/**
 * **크기를 박은 라디오·체크박스는 줄어들지 않는다** (2026-10-01 브라우저 실측).
 *
 * 라디오는 대개 옆의 긴 문구와 한 `flex` 줄에 선다. 문구가 두 줄이 되면 flex가 입력까지 눌러
 * `size-4`(16px)인 원이 14×16으로 찌그러졌다 — 예측 화면에서 그렇게 보였다. 같은 모양이 여덟
 * 자리에 있었다. **`shrink-0`이 없으면 운다.** 누르는 영역(라벨이 감싸는가)은 여기서 안 본다 —
 * 그건 사람 확인(브라우저)이다.
 */
describe('크기를 박은 라디오와 체크박스는 줄어들지 않는다', () => {
  function squishable(source: string): string[] {
    const text = withoutComments(source, true).join(' ')
    return [...text.matchAll(new RegExp(String.raw`<(?:input|AppInput)\b${ATTRS}>`, 'gs'))]
      .map((match) => match[0])
      .filter((tag) => /\btype="(?:radio|checkbox)"/.test(tag))
      .filter((tag) => /\bclass="[^"]*(?<![\w-])size-\d/.test(tag))
      .filter((tag) => !/\bclass="[^"]*(?<![\w-])shrink-0(?![\w-])/.test(tag))
  }

  it('표본을 가른다', () => {
    expect(
      squishable('<template><input type="radio" class="size-4 accent-brand" /></template>'),
    ).toHaveLength(1)
    // prettier가 편 모양.
    expect(
      squishable(
        [
          '<template>',
          '  <input',
          '    type="checkbox"',
          '    class="mt-1 size-4 accent-brand"',
          '    :checked="column.role === \'target\'"',
          '  />',
          '</template>',
        ].join(String.fromCharCode(10)),
      ),
    ).toHaveLength(1)
    expect(
      squishable(
        '<template><input type="radio" class="size-4 shrink-0 accent-brand" /></template>',
      ),
    ).toEqual([])
    expect(squishable('<template><input type="text" class="size-4" /></template>')).toEqual([])
  })

  it('화면에 줄어드는 라디오·체크박스가 없다', () => {
    const found = vueFiles(SRC).flatMap((path) =>
      squishable(readFileSync(path, 'utf-8')).map(
        (tag) => `${relative(SRC, path)}: ${tag.slice(0, 80)}`,
      ),
    )
    expect(found, 'radio/checkbox with a fixed size but no shrink-0').toEqual([])
  })
})

/**
 * **캔버스에 먹일 색을 읽는 자리는 하나다** (2026-09-22).
 *
 * 한때 셋이었다 — `useChartTokens` · `ClusterScatter` · `LossCurvePanel`. 베낀 자리는
 * **틀려도 조용하다**: 배색을 바꿨을 때 안 따라오는 그림이 생겨도 화면은 멀쩡히 서고,
 * 어두운 배색으로 그림을 하나하나 열어 보기 전까지 아무도 모른다. 2026-08-29 전 경로
 * 감사가 잡은 결함(`data-theme`을 게터로 읽어 **감시자가 한 번도 안 깨어남**)이 정확히
 * 그 모양이었고, 그때 고친 것은 **복사본 하나뿐이었다.**
 *
 * 그래서 세는 것은 "다시 읽는가"가 아니라 **읽는 파일이 몇 개인가**다.
 */
describe('배색 토큰을 읽는 자리', () => {
  /** 루트에서 CSS 변수를 직접 집어 오는 줄. 컴포저블 말고는 없어야 한다. */
  const READS_TOKENS = /getComputedStyle\(\s*document\.documentElement\s*\)/

  it('컴포저블 하나뿐이다', () => {
    const offenders = sourceFiles(SRC)
      .filter((path) => READS_TOKENS.test(sourceOf(path)))
      .map((path) =>
        path
          .slice(SRC.length + 1)
          .split(sep)
          .join('/'),
      )
    expect(offenders, 'reads theme tokens outside useChartTokens').toEqual([
      'composables/useChartTokens.ts',
    ])
  })

  it('검사기가 실제로 잡는다', () => {
    expect(READS_TOKENS.test('const s = getComputedStyle(document.documentElement)')).toBe(true)
    // 요소 하나의 계산값을 재는 것은 다른 일이다 (치수 측정).
    expect(READS_TOKENS.test('getComputedStyle(element).height')).toBe(false)
  })
})
/**
 * **쓰는 분기점이 정의돼 있는가** (2026-09-22).
 *
 * Tailwind의 기본 분기점은 `2xl`에서 끝난다. 데이터 화면이 `3xl`에서 두 열로 갈리는데
 * (§8.9), **모르는 변형을 만나면 Tailwind는 그 클래스를 안 만들 뿐 아무 말도 안 한다** —
 * 토큰을 지우면 화면이 영영 한 열이 되고 검사도 빌드도 초록이다. 눈으로만 보인다.
 */
describe('화면이 쓰는 분기점', () => {
  const THEME = readFileSync(join(SRC, 'styles', 'theme.css'), 'utf-8')
  /**
   * Tailwind가 기본으로 주는 것들. 이 밖의 것은 우리가 세웠어야 한다.
   *
   * **`@4xl:` 같은 컨테이너 질의는 뺀다** — 철자가 같지만 다른 이름 공간이고
   * (`--container-*`), 기본값이 `@7xl`까지 있다. 뺄 때 `@`를 안 봤더니
   * `AnswerList`의 `@4xl:`·`@6xl:`이 "없는 분기점"으로 잡혔다.
   * **못 보는 것: 정의 안 된 컨테이너 크기** — 그쪽은 이 검사 밖이다.
   */
  const BUILT_IN = ['sm', 'md', 'lg', 'xl', '2xl']

  it('기본에 없는 분기점은 theme.css가 세운다', () => {
    const used = new Set<string>()
    for (const path of sourceFiles(SRC)) {
      for (const match of sourceOf(path).matchAll(/(?<!@)\b(\d?[a-z]+):[a-z-]/g)) {
        const name = match[1] ?? ''
        if (/^\d?xl$|^sm$|^md$|^lg$/.test(name)) used.add(name)
      }
    }
    const missing = [...used]
      .filter((name) => !BUILT_IN.includes(name))
      .filter((name) => !THEME.includes(`--breakpoint-${name}:`))
    expect(missing, 'uses a breakpoint that nothing defines').toEqual([])
  })

  it('검사기가 실제로 잡는다', () => {
    // 지금 실제로 쓰고 있는 것이라, 토큰을 지우면 위 검사가 운다.
    expect(THEME).toContain('--breakpoint-3xl:')
    expect(sourceOf(join(SRC, 'views', 'data', 'TabularPanel.vue'))).toContain('3xl:')
  })
})

/* ------------------------------------------------------------------ 결정문 65 */

/**
 * **잠금 낱말은 기본 부품에만 있다** (`open-decisions.md` 65, `architecture.md` §10.7).
 *
 * **찾아내는 그물이 아니라 기본 거부다.** 먼저 만든 그물(`backup/lock-census-2026-09-27`)은
 * 잠금의 *표기*를 세어 목록과 견줬고, 감사 두 번에 옆길이 여덟 나왔다 — 표기 하나를 놓치면
 * 조용히 통과했다. 여기는 표기를 세지 않는다: `@/locks`의 `LOCK_PRIMITIVES` 밖의 `src/` 파일에서
 * **주석을 뺀 글자에 잠금 낱말(`LOCK_WORDS`)이 보이기만 하면** 운다. 바인딩·정적 속성·객체·수식어·
 * 스크립트 대입·대소문자를 가리지 않는다. **모르는 표기가 곧 실패다.**
 *
 * 걷어내는 것은 둘뿐이다 — 주석, 그리고 **TypeScript의 `readonly` 수식어와 `Readonly<T>` 계열 타입
 * 이름**(타입은 화면을 잠글 수 없다). 둘 다 글자가 아니라 **문법 트리**로 걷는다: 정규식으로
 * 주석을 걷으면 문자열 안의 `//`에서 무너지고, 수식어를 글자로 빼면 `{ readonly: true }`까지
 * 빠진다(그것은 문법 트리에서 식별자다).
 *
 * **못 보는 것.** 이름을 실행 중에 조립하는 것(`'dis' + 'abled'`)은 글자에 안 남는다 — 검사가
 * 띄운 화면에서는 `tests/setup/lock-net.ts`가 실제 DOM을 본다. 잠긴 **모양만** 흉내 낸 것(흐린
 * 글자에 핸들러 없는 `<span>`)은 잠금 낱말이 없어 못 본다. `docs/rule-coverage.md`의 그 줄이 적는다.
 */
describe('잠금 낱말은 기본 부품에만 있다', () => {
  const READONLY_TYPES = new Set(['Readonly', 'ReadonlyArray', 'ReadonlyMap', 'ReadonlySet'])

  /**
   * 스크립트의 글자에서 **주석과 타입의 `readonly`를 뺀** 토큰들. 식별자와 문자열은 **날것과 푼 것을
   * 둘 다** 싣는다 — `'disabled'`나 `disabled` 같은 이스케이프가 날것에서는 안 보인다.
   */
  function scriptText(text: string): string {
    const file = ts.createSourceFile(
      'probe.ts',
      text,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS,
    )
    const dropped = new Set<number>()
    const mark = (node: ts.Node): void => {
      if (node.kind === ts.SyntaxKind.ReadonlyKeyword) dropped.add(node.getStart(file))
      if (ts.isTypeOperatorNode(node) && node.operator === ts.SyntaxKind.ReadonlyKeyword) {
        dropped.add(node.getStart(file))
      }
      if (
        ts.isTypeReferenceNode(node) &&
        ts.isIdentifier(node.typeName) &&
        READONLY_TYPES.has(node.typeName.text)
      ) {
        dropped.add(node.typeName.getStart(file))
      }
      ts.forEachChild(node, mark)
    }
    mark(file)

    const out: string[] = []
    const walk = (node: ts.Node): void => {
      if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) {
        return
      }
      const children = node.getChildren(file)
      if (children.length > 0) {
        for (const child of children) walk(child)
        return
      }
      if (node.kind === ts.SyntaxKind.EndOfFileToken) return
      const start = node.getStart(file)
      if (dropped.has(start)) return
      out.push(file.text.slice(start, node.getEnd()))
      // 푼 글자에 CSS 이스케이프가 남을 수 있다(`el.style.cssText = 'pointer-ev\\65nts: none'`).
      if ('text' in node && typeof node.text === 'string') out.push(cssUnescape(node.text))
    }
    walk(file)
    return out.join(' ')
  }

  /** 코드 포인트 하나. 범위 밖의 수는 대체 문자다 — 던지면 검사기가 그 파일을 못 읽는다. */
  function codePoint(value: string, radix: number): string {
    const point = Number.parseInt(value, radix)
    return Number.isFinite(point) && point > 0 && point <= 0x10ffff
      ? String.fromCodePoint(point)
      : '�'
  }

  /**
   * **CSS 이스케이프를 푼다** (구조 뒤 감사 B-2). `pointer-ev\65nts`·`not-\61llowed`는 브라우저에서
   * 그 낱말이 되는데 글자에는 안 남았다. 규칙은 CSS의 것이다 — 16진 한두~여섯 자리 뒤의 공백 하나는
   * 이스케이프의 일부이고, 16진이 아닌 글자 앞의 역슬래시는 그 글자 자신이다. 스타일 블록·`.css`만이
   * 아니라 템플릿(`style` 속성)과 스크립트의 문자열(`cssText`)에도 건다.
   */
  function cssUnescape(text: string): string {
    return text
      .replace(/\\([0-9a-f]{1,6})[ \t\n\f\r]?/gi, (_all, hex: string) => codePoint(hex, 16))
      .replace(/\\([^\n0-9a-f])/gi, '$1')
  }

  /** JS·CSS 이스케이프를 푼다 — 그것들로 낱말을 가릴 수 있다. */
  function unescapeText(text: string): string {
    return cssUnescape(
      text
        .replace(/\\u\{([0-9a-f]+)\}/gi, (_all, hex: string) => codePoint(hex, 16))
        .replace(/\\u([0-9a-f]{4})/gi, (_all, hex: string) => codePoint(hex, 16))
        .replace(/\\x([0-9a-f]{2})/gi, (_all, hex: string) => codePoint(hex, 16)),
    )
  }

  /** 템플릿의 글자. 숫자 엔티티와 JS·CSS 이스케이프를 푼다. 주석은 넘기기 전에 걷는다(`templateContent`). */
  function templateText(text: string): string {
    return unescapeText(
      text
        .replace(/&#x([0-9a-f]+);?/gi, (_all, hex: string) => codePoint(hex, 16))
        .replace(/&#(\d+);?/g, (_all, dec: string) => codePoint(dec, 10)),
    )
  }

  // 템플릿 블록의 주석을 문법 트리로 걷는 `templateContent`는 `fixtures/parsed-source.ts`로 옮겼다 — 다른 검사들도
  // 같은 길로 걷는다(#30).

  /**
   * 스타일의 글자. **주석은 CSS 파서(`postcss`)가 가른다** (0.30.0 배포 승인 감사 A-2) — 정규식
   * `/\/\*[\s\S]*?\*\//`는 문자열 `content: "/*"`에서 열려 뒤의 `content: "*\/"`까지 사이의 규칙을
   * 통째로 삼켰다. 남기는 것은 선택자·속성과 값·at-규칙의 매개변수다 — 값과 선택자 안에 낀 주석은
   * 파서가 따로 떼어 둔다(`raws`). 파서가 못 읽는 스타일이면 던진다 — 조용히 덜 보지 않는다. 문자열 속
   * 주석 표시가 주석이 아닌 것은 *"검사기가 잡는다: comment markers inside CSS strings"* 둘이 문다.
   *
   * `postcss`는 이 검사가 직접 들이므로 `package.json`의 `devDependencies`에 적혀 있다(결정문 65
   * "0.30.0 배포 승인 감사에서 더한 것"). 빠지면 들이는 줄에서 선다(사람 확인).
   */
  function styleText(text: string): string {
    const parts: string[] = []
    postcss.parse(text).walk((node) => {
      if (node.type === 'decl') {
        parts.push(`${node.prop}: ${node.value}${node.important ? ' !important' : ''}`)
      } else if (node.type === 'rule') parts.push(node.selector)
      // 이름과 매개변수 사이의 글자를 그대로 둔다 — `postcss`는 `@imp\6frt`를 이름 `imp`에서 끊는데,
      // 브라우저는 이스케이프까지 이름으로 읽어 `@import`가 된다(0.30.0 최종 승인 감사 C-3).
      else if (node.type === 'atrule') {
        parts.push(`@${node.name}${node.raws.afterName ?? ' '}${node.params}`)
      }
    })
    return cssUnescape(parts.join('\n'))
  }

  /**
   * HTML 문서의 글자 (`index.html`, 0.30.0 배포 승인 감사 B-2). **주석은 HTML 파서(`parse5`, 브라우저와
   * 같은 규칙)가 가른다.** 엔티티는 파서가 풀고, `<style>`은 스타일로, `<script>`는 스크립트로 읽는다.
   * `parse5`도 이 검사가 직접 들이므로 `devDependencies`에 적혀 있다(사람 확인).
   */
  function htmlText(source: string): string {
    const out: string[] = []
    const visit = (node: DefaultTreeAdapterTypes.Node): void => {
      if (node.nodeName === '#comment') return
      if (node.nodeName === '#text') {
        const parent = (node as DefaultTreeAdapterTypes.TextNode).parentNode
        const value = (node as DefaultTreeAdapterTypes.TextNode).value
        const tag = parent !== null && 'tagName' in parent ? parent.tagName : ''
        if (tag === 'style') out.push(styleText(value))
        else if (tag === 'script') out.push(scriptText(value))
        else out.push(unescapeText(value))
        return
      }
      if ('tagName' in node) {
        out.push(node.tagName)
        for (const attribute of node.attrs) {
          out.push(`${attribute.name}="${unescapeText(attribute.value)}"`)
        }
      }
      if (node.nodeName === 'template') visit((node as DefaultTreeAdapterTypes.Template).content)
      if ('childNodes' in node) for (const child of node.childNodes) visit(child)
    }
    visit(parseHtml(source))
    return out.join(' ')
  }

  /**
   * SFC를 가른다. **파서가 오류를 냈으면 파일 이름과 함께 던진다** (0.30.0 최종 승인 감사 B-1) —
   * 안 닫힌 `<template>`·`<style>`·`<script>`는 오류 하나를 내고 그 블록을 **빈 글자**로 돌려줘서, 그 안의
   * 잠금이 통째로 안 보인 채 초록이었다. 이 절의 SFC 가르기는 전부 여기를 지난다. 검사기 짝은
   * *"검사기가 던진다: 안 닫힌 블록"*이다.
   */
  function sfcOf(
    path: string,
    source: string,
    options: Omit<Parameters<typeof parseSfc>[1], 'filename'> = {},
  ): ReturnType<typeof parseSfc>['descriptor'] {
    const { descriptor, errors } = parseSfc(source, { ...options, filename: path })
    if (errors.length > 0) {
      throw new Error(
        `${path}: the SFC parser reported ${errors.map((error) => error.message).join('; ')}`,
      )
    }
    return descriptor
  }

  /**
   * SFC 블록이 **`src=`로 파일 밖을 끌어오는가** (0.30.0 최종 승인 감사 C-4). `<style src="…">`·
   * `<script src="…">`·`<template src="…">`는 그 글자를 이 파일에 안 두므로 낱말 검사가 못 본다. 지금
   * `src/`에 한 곳도 없어서(2026-09-27에 셌다) 낱말처럼 막는다.
   */
  function blockSources(descriptor: ReturnType<typeof parseSfc>['descriptor']): string[] {
    return [
      descriptor.template,
      descriptor.script,
      descriptor.scriptSetup,
      ...descriptor.styles,
      ...descriptor.customBlocks,
    ].flatMap((block) => (block?.src === undefined ? [] : [`<${block.type} src>`]))
  }

  /**
   * `index.html`이 들여도 되는 `<script>`·`<link>` (0.30.0 최종 승인 감사 C-4). **지금 있는 것뿐이다** —
   * 새 줄은 이 표를 고쳐야 들어온다. 인라인 `<script>`는 하나도 없다: 그 안의 코드는 `import.meta`·
   * 중계·이름 검사(`src/`만 훑는다) 밖이고, 루트·`public/` 밖의 스타일시트·스크립트는 낱말 검사 밖이다.
   * `src/` 아래의 `.html`에는 허락된 것이 없다.
   */
  const HTML_LOADS: ReadonlyMap<string, readonly string[]> = new Map([
    [
      'index.html',
      [
        'link href="./manifest.webmanifest" rel="manifest"',
        'link href="./icon.svg" rel="icon" type="image/svg+xml"',
        'script src="/src/main.ts" type="module"',
      ],
    ],
  ])

  /**
   * HTML 문서가 들이는 `<script>`·`<link>` 중 표(`HTML_LOADS`)에 없는 것. 표는 `frontend/` 아래 경로로
   * 찾는다 — 이름만 견주면 `src/` 아래의 `index.html`이 앱 문서의 허락을 빌린다.
   */
  function htmlLoads(path: string, source: string): string[] {
    const key = relative(process.cwd(), resolve(path)).split(sep).join('/')
    const allowed = HTML_LOADS.get(key) ?? []
    const wrong: string[] = []
    const visit = (node: DefaultTreeAdapterTypes.Node): void => {
      if ('tagName' in node && (node.tagName === 'script' || node.tagName === 'link')) {
        const attributes = [...node.attrs]
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((attribute) => `${attribute.name}="${attribute.value}"`)
        const inline = node.childNodes.some(
          (child) =>
            child.nodeName === '#text' &&
            (child as DefaultTreeAdapterTypes.TextNode).value.trim() !== '',
        )
        const load = [node.tagName, ...attributes].join(' ')
        if (inline || !allowed.includes(load)) wrong.push(`<${load}${inline ? ' inline' : ''}>`)
      }
      if (node.nodeName === 'template') visit((node as DefaultTreeAdapterTypes.Template).content)
      if ('childNodes' in node) for (const child of node.childNodes) visit(child)
    }
    visit(parseHtml(source))
    return wrong
  }

  /** 한 파일에서 볼 글자. 템플릿 글자는 따로 준다 — 템플릿에서만 보는 표기가 있다. */
  function lockText(path: string, source: string): { all: string; template: string } {
    if (path.endsWith('.vue')) {
      const descriptor = sfcOf(path, source, {
        // 주석 노드를 트리에 남긴다 — 기본값은 빌드 모드에 따라 갈린다(`templateContent`가 그 자리로 걷는다).
        templateParseOptions: { comments: true },
      })
      const template = templateText(descriptor.template ? templateContent(descriptor.template) : '')
      const scripts = [descriptor.script, descriptor.scriptSetup]
        .map((block) => (block ? scriptText(block.content) : ''))
        .join(' ')
      const styles = descriptor.styles.map((block) => styleText(block.content)).join(' ')
      const custom = descriptor.customBlocks.map((block) => block.content).join(' ')
      return { all: [template, scripts, styles, custom].join(' '), template }
    }
    if (/\.(?:ts|js|mjs|cjs)$/.test(path)) return { all: scriptText(source), template: '' }
    if (path.endsWith('.css')) return { all: styleText(source), template: '' }
    // HTML 문서는 **템플릿 전용 낱말도 본다** (0.30.0 최종 승인 감사 C-4) — `src/` 아래 `.html`을 `?raw`로
    // 들여 템플릿으로 쓰면 `v-once`·`:[name]`이 거기서 설 수 있었다.
    if (path.endsWith('.html')) {
      const text = htmlText(source)
      return { all: text, template: text }
    }
    return { all: source, template: '' }
  }

  const WORDS = LOCK_WORDS.map((one) => ({ ...one, pattern: new RegExp(one.word, 'i') }))
  const TEMPLATE_WORDS = TEMPLATE_LOCK_WORDS.map((one) => ({
    ...one,
    pattern: new RegExp(one.word, 'i'),
  }))

  /**
   * 이 글자에서 걸린 낱말들. **글자를 파일 밖에서 끌어오는 길**도 여기서 운다 — SFC 블록의 `src=`,
   * HTML 문서가 표(`HTML_LOADS`) 밖에서 들이는 `<script>`·`<link>` (0.30.0 최종 승인 감사 C-4).
   */
  function lockWordsIn(path: string, source: string): string[] {
    const { all, template } = lockText(path, source)
    return [
      ...WORDS.filter((one) => one.pattern.test(all)).map((one) => one.word),
      ...TEMPLATE_WORDS.filter((one) => one.pattern.test(template)).map((one) => one.word),
      ...(path.endsWith('.vue') ? blockSources(sfcOf(path, source)) : []),
      ...(path.endsWith('.html') ? htmlLoads(path, source) : []),
    ]
  }

  /** `src/` 아래 경로(구분자 `/`). */
  function relativeToSrc(path: string): string {
    return relative(SRC, path).split(sep).join('/')
  }

  function allSrcFiles(directory: string): string[] {
    return readdirSync(directory).flatMap((entry) => {
      const path = join(directory, entry)
      return statSync(path).isDirectory() ? allSrcFiles(path) : [path]
    })
  }

  const EXEMPT = new Set(['locks.ts', ...LOCK_PRIMITIVES.map((one) => one.file)])

  /**
   * **검사기를 먼저 검사한다.** 결정문 65의 감사가 먼저 만든 그물에서 찾은 옆길이 전부 여기서
   * 운다 — 옆길마다 한 줄이다. 셋은 낱말이 아니라 **구조가** 막으므로 여기 없다(표지 붙은 잠금 값,
   * 감시자 안의 작업 시작, 부품이 받는 타입). 그 셋은 `locks.spec.ts`가 잰다.
   */
  const BYPASSES: readonly {
    readonly name: string
    readonly path: string
    readonly source: string
  }[] = [
    {
      name: 'binding',
      path: 'x.vue',
      source: '<template><button :disabled="busy">x</button></template>',
    },
    {
      name: 'v-bind long form',
      path: 'x.vue',
      source: '<template><button v-bind:disabled="busy">x</button></template>',
    },
    {
      name: 'static attribute',
      path: 'x.vue',
      source: '<template><button disabled>x</button></template>',
    },
    {
      name: 'casing (:Disabled)',
      path: 'x.vue',
      source: '<template><button :Disabled="busy">x</button></template>',
    },
    {
      name: 'object v-bind',
      path: 'x.vue',
      source: '<template><button v-bind="{ disabled: busy }">x</button></template>',
    },
    {
      name: 'prop shorthand modifier',
      path: 'x.vue',
      source: '<template><button .disabled="busy">x</button></template>',
    },
    {
      name: 'dynamic argument',
      path: 'x.vue',
      source: '<template><button v-bind:[name]="busy">x</button></template>',
    },
    {
      name: 'dynamic argument shorthand',
      path: 'x.vue',
      source: '<template><button :[name]="busy">x</button></template>',
    },
    {
      name: 'aria-disabled',
      path: 'x.vue',
      source: '<template><span :aria-disabled="true">x</span></template>',
    },
    {
      name: 'readonly attribute',
      path: 'x.vue',
      source: '<template><input :readonly="reasons.length > 0" /></template>',
    },
    {
      name: 'inert',
      path: 'x.vue',
      source: '<template><div :inert="working"></div></template>',
    },
    {
      name: 'pointer-events-none class binding',
      path: 'x.vue',
      source:
        '<template><button :class="{ ' +
        "'pointer-events-none'" +
        ': busy }">x</button></template>',
    },
    {
      name: 'cursor-not-allowed class',
      path: 'x.vue',
      source: '<template><span class="cursor-not-allowed">x</span></template>',
    },
    {
      name: 'tabindex -1',
      path: 'x.vue',
      source: '<template><button tabindex="-1">x</button></template>',
    },
    {
      name: 'HTML entity hides a letter',
      path: 'x.vue',
      source: '<template><span class="cursor-not-&#97;llowed">x</span></template>',
    },
    {
      name: 'style block',
      path: 'x.vue',
      source: '<template><b /></template><style>.x { pointer-events: none }</style>',
    },
    {
      name: 'script property write',
      path: 'x.ts',
      source: 'export function lock(el: HTMLButtonElement): void { el.disabled = true }',
    },
    {
      name: 'setAttribute',
      path: 'x.ts',
      source: "export function lock(el: Element, name: string): void { el.setAttribute(name, '') }",
    },
    {
      name: 'escaped identifier',
      path: 'x.ts',
      source: 'export function lock(el: HTMLButtonElement): void { el.\\u0064isabled = true }',
    },
    {
      name: 'escaped string',
      path: 'x.ts',
      source: "export const key = 'dis\\x61bled'",
    },
    {
      name: 'enabled shorthand becomes a lock word in the child',
      path: 'x.vue',
      source: '<template><button :aria-disabled="!cell.item.enabled">x</button></template>',
    },
    {
      name: 'defineExpose of a disabled flag',
      path: 'x.vue',
      source: '<script setup lang="ts">defineExpose({ disabled: busy })</script>',
    },
    {
      name: 'withDefaults on a disabled prop',
      path: 'x.vue',
      source:
        '<script setup lang="ts">withDefaults(defineProps<{ disabled?: boolean }>(), { disabled: true })</script>',
    },
    {
      name: 'readonly as a property name',
      path: 'x.ts',
      source: 'export const attrs = { readonly: true }',
    },
    {
      name: 'Vue readonly helper',
      path: 'x.ts',
      source: "import { readonly } from 'vue'",
    },
    // **CSS 이스케이프** (구조 뒤 감사 B-2) — 브라우저에서는 그 낱말이 된다.
    {
      name: 'CSS hex escape in a style block',
      path: 'x.vue',
      source: '<template><b /></template><style>.x { pointer-ev\\65nts: none }</style>',
    },
    {
      name: 'CSS hex escape with its trailing space',
      path: 'x.css',
      source: '.x { cursor: not-\\61 llowed }',
    },
    {
      name: 'CSS six-digit escape',
      path: 'x.css',
      source: '.x { pointer-ev\\000065nts: none }',
    },
    {
      name: 'CSS escape of a non-hex letter',
      path: 'x.vue',
      source: '<template><b /></template><style>.x { pointer-e\\vents: none }</style>',
    },
    {
      name: 'CSS escape inside a style attribute',
      path: 'x.vue',
      source: '<template><b style="pointer-ev\\65nts: none" /></template>',
    },
    {
      name: 'CSS escape inside a script string',
      path: 'x.ts',
      source: "export const css = 'cursor: not-\\\\61llowed'",
    },
    // **주석 표시가 문자열 안에 있다** (0.30.0 배포 승인 감사 A-1·A-2) — 정규식으로 주석을 걷던 때는
    // 여기서 주석이 열려 사이의 잠금이 통째로 사라졌다.
    {
      name: 'comment markers inside attribute values',
      path: 'x.vue',
      source:
        '<template><button :title="' +
        "'<!--'" +
        '" :disabled="busy" :data-x="' +
        "'-->'" +
        '">x</button></template>',
    },
    {
      name: 'comment markers inside CSS strings (style block)',
      path: 'x.vue',
      source:
        '<template><b /></template><style>.a { content: "/*" } .b { pointer-events: none } .c { content: "*/" }</style>',
    },
    {
      name: 'comment markers inside CSS strings (.css)',
      path: 'x.css',
      source: '.a { content: "/*" } .b { pointer-events: none } .c { content: "*/" }',
    },
    // **`src/` 밖에서 앱에 실리는 글자** (0.30.0 배포 승인 감사 B-2).
    {
      name: 'index.html style',
      path: 'index.html',
      source: '<!doctype html><html><head><style>.x { pointer-events: none }</style></head></html>',
    },
    {
      name: 'index.html attribute behind a comment marker in a value',
      path: 'index.html',
      source: '<!doctype html><p title="<!--"></p><button disabled>x</button><p title="-->"></p>',
    },
    {
      name: 'index.html entity hides a letter',
      path: 'index.html',
      source: '<!doctype html><span class="cursor-not-&#97;llowed">x</span>',
    },
    // **잠금을 첫 상태로 얼리는 지시자** (0.30.0 배포 승인 감사 C-6).
    {
      name: 'v-once freezes a lock',
      path: 'x.vue',
      source: '<template><AppButton v-once :lock="lock">x</AppButton></template>',
    },
    {
      name: 'v-memo freezes a lock',
      path: 'x.vue',
      source: '<template><AppButton v-memo="[]" :lock="lock">x</AppButton></template>',
    },
    // **글자를 이 파일 밖에 두는 스타일시트** (0.30.0 최종 승인 감사 C-3). 아래 base64는
    // `.x { pointer-events:none }`이다.
    {
      name: '@import of a base64 data: URL',
      path: 'x.css',
      source: '@import url("data:text/css;base64,LnggeyBwb2ludGVyLWV2ZW50czpub25lIH0=");',
    },
    {
      name: '@import of a percent-encoded data: URL',
      path: 'x.vue',
      source:
        '<template><b /></template><style>@import "data:text/css,.x%7Bpointer%2Devents:none%7D";</style>',
    },
    {
      name: 'data: URL with blanks around its type',
      path: 'x.css',
      source: '.x { background: url("data: text / css,x") }',
    },
    {
      name: '@import of a URL',
      path: 'x.css',
      source: "@import 'https://example.com/lock.css';",
    },
    {
      name: '@import of a sibling folder',
      path: 'x.css',
      source: "@import '../../public/lock.css';",
    },
    {
      name: '@import escaped in CSS',
      path: 'x.css',
      source: "@imp\\6frt 'https://example.com/lock.css';",
    },
    {
      name: 'a Blob typed text/css',
      path: 'x.ts',
      source: "export const b = new Blob([rules], { type: 'text/css' })",
    },
    {
      name: 'a stylesheet link in a template',
      path: 'x.vue',
      source: '<template><link rel="stylesheet" href="https://example.com/lock.css" /></template>',
    },
    {
      name: 'a constructed stylesheet',
      path: 'x.ts',
      source: 'export const s = new CSSStyleSheet()',
    },
    // **글자를 파일 밖에서 끌어오는 길** (0.30.0 최종 승인 감사 C-4).
    {
      name: 'SFC style block with src',
      path: 'x.vue',
      source: '<template><b /></template><style src="../../public/lock.css"></style>',
    },
    {
      name: 'SFC script block with src',
      path: 'x.vue',
      source: '<template><b /></template><script src="./lock.js"></script>',
    },
    {
      name: 'SFC template block with src',
      path: 'x.vue',
      source: '<template src="./lock.html"></template>',
    },
    {
      name: 'index.html inline module script',
      path: 'index.html',
      source: '<!doctype html><script type="module">import("/src/lo" + "cks.ts")</script>',
    },
    {
      name: 'index.html script from outside the root',
      path: 'index.html',
      source: '<!doctype html><script type="module" src="https://example.com/x.js"></script>',
    },
    {
      name: 'index.html preload link',
      path: 'index.html',
      source: '<!doctype html><link rel="preload" href="./lock.css" as="style" />',
    },
    {
      name: 'the app script allowed only in index.html',
      path: 'src/other/index.html',
      source: '<!doctype html><script type="module" src="/src/main.ts"></script>',
    },
    {
      name: 'template-only word in an HTML file',
      path: 'src/x.html',
      source: '<div v-once><b :[name]="x"></b></div>',
    },
  ]

  for (const bypass of BYPASSES) {
    it(`검사기가 잡는다: ${bypass.name}`, () => {
      expect(lockWordsIn(bypass.path, bypass.source)).not.toEqual([])
    })
  }

  /** 걸리면 안 되는 것. **타입의 `readonly`·주석·`inertia`**다. */
  const ALLOWED: readonly {
    readonly name: string
    readonly path: string
    readonly source: string
  }[] = [
    {
      name: 'readonly modifier and Readonly types',
      path: 'x.ts',
      source:
        'export interface A { readonly b: readonly string[]; readonly c: Readonly<Record<string, ReadonlyMap<string, ReadonlySet<number>>>> }',
    },
    {
      name: 'comments',
      path: 'x.ts',
      source:
        '// disabled readonly inert\n/** aria-disabled pointer-events-none */\nexport const a = 1',
    },
    {
      name: 'HTML comment in a template',
      path: 'x.vue',
      source: '<template><!-- :disabled="busy" --><b /></template>',
    },
    {
      name: 'CSS comments, also inside a value and a selector',
      path: 'x.css',
      source: '/* pointer-events: none */ .a /* disabled */ { color: red /* not-allowed */ }',
    },
    {
      name: 'HTML comment in index.html',
      path: 'index.html',
      source:
        '<!doctype html><!-- disabled --><html><head><style>/* inert */</style></head></html>',
    },
    {
      name: 'inertia is a k-means score',
      path: 'x.ts',
      source: 'export const inertia = 1',
    },
    {
      name: 'lock prop',
      path: 'x.vue',
      source: '<template><AppButton :lock="busyLock">x</AppButton></template>',
    },
    {
      name: 'the stylesheet imports in use (0.30.0 final approval audit C-3)',
      path: 'x.css',
      source:
        "@import 'tailwindcss';\n@import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';\n@import \"./theme.css\";",
    },
    {
      name: 'the loads of index.html (0.30.0 final approval audit C-4)',
      path: 'index.html',
      source:
        '<!doctype html><head><link rel="manifest" href="./manifest.webmanifest" />' +
        '<link rel="icon" type="image/svg+xml" href="./icon.svg" /></head>' +
        '<body><script type="module" src="/src/main.ts"></script></body>',
    },
  ]

  for (const allowed of ALLOWED) {
    it(`검사기가 안 잡는다: ${allowed.name}`, () => {
      expect(lockWordsIn(allowed.path, allowed.source)).toEqual([])
    })
  }

  /**
   * **안 닫힌 블록은 빈 글자가 아니다** (0.30.0 최종 승인 감사 B-1). 파서는 오류 하나를 내고 그 블록을
   * 비워 돌려줬다 — 안의 잠금이 통째로 안 보였다. 이 절에서 SFC를 가르는 자리 다섯(`lockText`·
   * `scriptsOf`·`stringsIn`·`conditionalActions`·`primitiveFaults`)이 전부 `sfcOf`를 지나 던진다.
   */
  it('검사기가 던진다: 안 닫힌 블록', () => {
    const unclosed = [
      '<template><button :disabled="busy">x</button>',
      '<template><b /></template><style>.x { pointer-events: none }',
      '<script setup lang="ts">el.disabled = true',
      '<template><b /></template><script>el.disabled = true',
    ]
    for (const source of unclosed) {
      expect(() => lockWordsIn('views/Probe.vue', source), source).toThrow(/views\/Probe\.vue/)
      expect(() => scriptsOf('views/Probe.vue', source), source).toThrow(/views\/Probe\.vue/)
      expect(() => stringsIn('views/Probe.vue', source), source).toThrow(/views\/Probe\.vue/)
      expect(() => conditionalActions('views/Probe.vue', source), source).toThrow(
        /views\/Probe\.vue/,
      )
      expect(
        () =>
          primitiveFaults({ file: 'components/AppProbe.vue', takesLock: false, why: '' }, source),
        source,
      ).toThrow(/components\/AppProbe\.vue/)
    }
  })

  it('기본 부품 목록이 실재하는 파일을 가리킨다', () => {
    const missing = LOCK_PRIMITIVES.map((one) => one.file).filter(
      (file) => !existsSync(join(SRC, file)),
    )
    expect(missing).toEqual([])
  })

  it('지금 기본 부품 밖의 src에 잠금 낱말이 없다', () => {
    const files = allSrcFiles(SRC)
    // **파일을 실제로 훑는다.** 0개면 이 규칙이 죽은 것이다.
    expect(files.length).toBeGreaterThan(100)
    const found = files
      .filter((path) => !EXEMPT.has(relativeToSrc(path)))
      .flatMap((path) =>
        lockWordsIn(path, readFileSync(path, 'utf-8')).map(
          (word) => `${relativeToSrc(path)}  ${word}`,
        ),
      )
    expect(found, 'a lock word outside the primitives listed in src/locks.ts').toEqual([])
  })

  /**
   * **`src/` 밖에서 앱과 함께 실리는 글자** (0.30.0 배포 승인 감사 B-2). 앱이 뜨는 문서
   * `index.html`은 통째로, `public/`의 스타일시트(`.css`)는 스타일로 본다 — 그 규칙은 앱의 버튼에도
   * 걸린다. `public/legal/`의 HTML은 앱 밖의 문서라 안 본다(`docs/rule-coverage.md`).
   */
  it('앱과 함께 실리는 src 밖의 글자에도 잠금 낱말이 없다', () => {
    const FRONT = process.cwd()
    const files = [
      join(FRONT, 'index.html'),
      ...allSrcFiles(join(FRONT, 'public')).filter((path) => path.endsWith('.css')),
    ]
    // **문서를 실제로 읽는다** — 없으면 이 규칙이 죽은 것이다.
    expect(existsSync(files[0] ?? '')).toBe(true)
    const found = files.flatMap((path) =>
      lockWordsIn(path, readFileSync(path, 'utf-8')).map(
        (word) => `${relative(FRONT, path).split(sep).join('/')}  ${word}`,
      ),
    )
    expect(found, 'a lock word in a file shipped next to src/').toEqual([])
  })

  /**
   * **기본 부품은 실제로 잠금 낱말을 쓴다** — 안 쓰는 파일이 목록에 남으면 예외만 열어 둔 채
   * 아무것도 안 하는 자리가 된다. `locks.ts`는 낱말을 이유와 함께 적으므로 당연히 걸린다.
   */
  it('목록의 기본 부품은 전부 잠금 낱말을 쓴다', () => {
    const idle = LOCK_PRIMITIVES.map((one) => one.file).filter(
      (file) => lockWordsIn(file, readFileSync(join(SRC, file), 'utf-8')).length === 0,
    )
    expect(idle).toEqual([])
  })

  /** 한 파일에서 정해진 자리 밖에 나온 이름(`RESTRICTED_NAMES`). `where`는 `src/` 아래 경로다. */
  function restrictedIn(where: string, source: string): string[] {
    if (where === 'locks.ts') return []
    const wrong: string[] = []
    const code = /\.(?:ts|vue)$/.test(where) ? lockText(where, source).all : source
    for (const [name, homes] of Object.entries(RESTRICTED_NAMES)) {
      if (!homes.includes(where) && new RegExp(`\\b${name}\\b`).test(code)) {
        wrong.push(`${where}  ${name}`)
      }
    }
    // 네임스페이스·동적 import는 이름을 글자로 안 남기고 꺼낼 수 있다. 지정자 끝의 `?…`·`#…`는
    // 같은 모듈을 가리키므로 떼고 본다(0.30.0 최종 승인 감사 C-1 — `'@/locks?x'`가 지나갔다). 확장자를
    // 적은 `'./locks.ts'`도 같은 모듈이다.
    //
    // **`scriptText`는 식별자와 문자열을 날것과 푼 것으로 두 번 싣는다** — `import * as L L from '…' …`.
    // 전에는 그 모양을 몰라 두 식이 `.ts`·`.vue`에서 **한 번도 안 맞았다**(같은 감사에서 재서 알았다). 그동안
    // 막은 것은 `lockRelayPaths`(`locks.ts`도 이어 주는 모듈로 센다)였다. 이제 두 번 실린 꼴을 받는다.
    const LOCKS_SPECIFIER = String.raw`['"][^'"]*\blocks(?:\.ts)?(?:[?#][^'"]*)?['"](?:\s+[^\s)]+)?`
    const NAMESPACE = String.raw`import\s*\*\s*as\s+[\w$]+(?:\s+[\w$]+)?\s+from\s+${LOCKS_SPECIFIER}`
    if (new RegExp(NAMESPACE).test(code)) {
      wrong.push(`${where}  import * from locks`)
    }
    if (new RegExp(String.raw`import\s*\(\s*${LOCKS_SPECIFIER}\s*\)`).test(code)) {
      wrong.push(`${where}  import() of locks`)
    }
    return wrong
  }

  /** 부르는 자리가 정해진 이름(`RESTRICTED_NAMES`)이 그 밖에 없다. 별칭·네임스페이스 import도 막는다. */
  it('정해진 자리 밖에서 잠금을 내는 이름을 부르지 않는다', () => {
    const wrong = allSrcFiles(SRC).flatMap((path) =>
      restrictedIn(relativeToSrc(path), readFileSync(path, 'utf-8')),
    )
    expect(wrong).toEqual([])
  })

  /**
   * **감시자 쓰기의 표는 아무도 들이지 않는다** (0.30.0 배포 승인 감사 A-4). 표를 들이면 이름을 글자
   * 없이 꺼내(`Object.keys(WATCH_WRITES)[0]`) 파일 묶기 검사를 지났다.
   */
  it('검사기가 잡는다: 정해진 자리 밖의 이름', () => {
    const cases: readonly (readonly [string, string, string])[] = [
      [
        'views/Other.vue',
        '<script setup lang="ts">import { WATCH_WRITES } from \'@/locks\'\n' +
          'start({ watch: Object.keys(WATCH_WRITES)[0] as never })</script>',
        'WATCH_WRITES',
      ],
      ['stores/other.ts', "import { WATCH_WRITES as W } from '@/locks'", 'WATCH_WRITES'],
      ['stores/other.ts', "import { issueBusyLock } from '@/locks'", 'issueBusyLock'],
    ]
    for (const [where, source, name] of cases) {
      expect(restrictedIn(where, source), source).toEqual([`${where}  ${name}`])
    }
    // **지정자 끝의 `?…`·`#…`와 확장자** (0.30.0 최종 승인 감사 C-1) — 같은 모듈이다.
    for (const [source, found] of [
      ["import * as L from '@/locks'", 'import * from locks'],
      ["export const m = import('@/locks')", 'import() of locks'],
      ["import * as L from '@/locks?x'", 'import * from locks'],
      ["import * as L from '../locks.ts#y'", 'import * from locks'],
      ["export const m = import('@/locks?x')", 'import() of locks'],
      ["export const m = import('./locks.ts?raw=0')", 'import() of locks'],
    ] as const) {
      expect(restrictedIn('stores/other.ts', source), source).toEqual([`stores/other.ts  ${found}`])
    }
    // 정해진 자리와 주석은 안 잡는다.
    expect(restrictedIn('composables/useWork.ts', 'issueBusyLock(true)')).toEqual([])
    expect(restrictedIn('stores/other.ts', '// WATCH_WRITES\nexport {}')).toEqual([])
  })

  it('정해진 이름이 실제로 그 자리에서 쓰인다 - 목록이 낡지 않았다', () => {
    const stale: string[] = []
    for (const [name, homes] of Object.entries(RESTRICTED_NAMES)) {
      for (const home of homes) {
        if (!new RegExp(`\\b${name}\\b`).test(readFileSync(join(SRC, home), 'utf-8'))) {
          stale.push(`${home}  ${name}`)
        }
      }
    }
    expect(stale).toEqual([])
  })

  /* -------------------------------------------------- 구조 뒤 감사 (2026-09-27) */

  /** 한 파일의 스크립트 블록들(`.ts`는 통째로, `.vue`는 `<script>` 둘). */
  function scriptsOf(path: string, source: string): string[] {
    if (path.endsWith('.vue')) {
      const descriptor = sfcOf(path, source)
      return [descriptor.script, descriptor.scriptSetup].flatMap((block) =>
        block ? [block.content] : [],
      )
    }
    return /\.(?:ts|js|mjs|cjs)$/.test(path) ? [source] : []
  }

  function astOf(text: string): ts.SourceFile {
    return ts.createSourceFile('probe.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  }

  /**
   * 한 파일에 문자열로 나오는 값들. **문법 트리로 센다** — 주석 안의 이름은 이름이 아니다. 템플릿은
   * 식이라 트리를 따로 세우지 않고 따옴표 셋으로 감싼 글자를 센다.
   */
  function stringsIn(path: string, source: string): Set<string> {
    const found = new Set<string>()
    for (const script of scriptsOf(path, source)) {
      const visit = (node: ts.Node): void => {
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
          found.add(node.text)
        }
        ts.forEachChild(node, visit)
      }
      visit(astOf(script))
    }
    if (path.endsWith('.vue')) {
      const template = sfcOf(path, source).template?.content ?? ''
      for (const match of template.matchAll(/(['"`])([A-Za-z0-9_$]+)\1/g)) {
        if (match[2] !== undefined) found.add(match[2])
      }
    }
    return found
  }

  /** 감시자 쓰기의 이름이 제 파일 밖에 나온 자리. `files`는 `src/` 아래 경로 → 글자다. */
  function borrowedWatchNames(files: ReadonlyMap<string, string>): string[] {
    const wrong: string[] = []
    for (const [where, source] of files) {
      if (where === 'locks.ts') continue
      const strings = stringsIn(where, source)
      for (const [name, entry] of Object.entries(WATCH_WRITES)) {
        if (strings.has(name) && entry.file !== where) wrong.push(`${where}  ${name}`)
      }
    }
    return wrong
  }

  /**
   * **감시자 쓰기의 이름은 제 파일에 묶인다** (구조 뒤 감사 A-1). 이름이 문자열이라 어느 감시자든
   * `'batchPage'`를 넘기면 가드를 지났다. 이제 이름의 문자열이 `WATCH_WRITES[name].file` 밖의
   * `src/`에 나오면 운다 — 새 자리는 **새 이름**을 더해야 들어온다.
   */
  it('감시자 쓰기의 이름은 제 파일에서만 쓴다', () => {
    const files = new Map(
      allSrcFiles(SRC).map((path) => [relativeToSrc(path), readFileSync(path, 'utf-8')] as const),
    )
    expect(borrowedWatchNames(files)).toEqual([])
    // **목록이 낡지 않았다** — 이름이 제 파일에 실제로 있다.
    const stale = Object.entries(WATCH_WRITES).filter(
      ([name, entry]) => !stringsIn(entry.file, files.get(entry.file) ?? '').has(name),
    )
    expect(stale.map(([name]) => name)).toEqual([])
  })

  it('검사기가 잡는다: 다른 파일이 빌린 감시자 쓰기의 이름', () => {
    const [name, entry] = Object.entries(WATCH_WRITES)[0] ?? ['', { file: '' }]
    const cases: readonly (readonly [string, string])[] = [
      ['views/Other.vue', `<script setup lang="ts">start({ watch: '${name}' })</script>`],
      ['views/Other.vue', `<template><b @click="run('${name}')" /></template>`],
      ['stores/other.ts', `export const id = "${name}"`],
      ['stores/other.ts', `export const id = ${BACKTICK}${name}${BACKTICK}`],
    ]
    for (const [where, source] of cases) {
      expect(borrowedWatchNames(new Map([[where, source]])), source).toEqual([`${where}  ${name}`])
    }
    // 제 파일에서는 안 잡는다. 주석 안의 이름도 이름이 아니다. **제 파일은 `.vue`라 SFC로 준다** —
    // 스크립트 글자만 주던 때는 파서가 빈 파일로 읽어 이 줄이 아무것도 안 쟀다(0.30.0 최종 승인 감사
    // B-1의 `sfcOf`가 던져서 드러났다).
    expect(
      borrowedWatchNames(
        new Map([[entry.file, `<script setup lang="ts">start({ watch: '${name}' })</script>`]]),
      ),
    ).toEqual([])
    expect(borrowedWatchNames(new Map([['stores/other.ts', `// '${name}'`]]))).toEqual([])
  })

  /**
   * 모듈 지정자를 `src/` 아래 경로로. 우리 파일이 아니면 `null`이다. **끝의 `?…`·`#…`를 뗀다**
   * (0.30.0 최종 승인 감사 C-1) — 번들러는 `'@/locks?x'`도 같은 모듈로 들인다.
   */
  function resolveModule(
    from: string,
    specifier: string,
    known: ReadonlySet<string>,
  ): string | null {
    const bare = specifier.replace(/[?#].*$/s, '')
    let base: string
    if (bare.startsWith('@/')) base = bare.slice(2)
    // 뿌리 기준 경로도 번들러가 같은 모듈로 들인다(`import.meta.glob('/src/locks.ts')`와 같은 표기).
    else if (bare.startsWith('/src/')) base = bare.slice('/src/'.length)
    else if (bare.startsWith('.')) {
      base = join(dirname(from), bare).split(sep).join('/')
    } else return null
    for (const candidate of [base, `${base}.ts`, `${base}.vue`, `${base}/index.ts`]) {
      if (known.has(candidate)) return candidate
    }
    return null
  }

  /**
   * `locks.ts`의 이름을 **글자 없이** 꺼내는 길 (구조 뒤 감사 C-1). `export * from '@/locks'`로 이어
   * 준 모듈을 네임스페이스로 들이면 `M['issue' + 'BusyLock']`이 이름을 글자에 안 남긴다. 그래서
   * ① `locks.ts`를 `export *`로 이어 주지 않고 ② `locks.ts`에서 무엇이든 다시 내보내는 모듈은
   * 네임스페이스·동적 `import`로 들이지 않는다.
   */
  /**
   * 지정자를 실행 중에 짓는 동적 `import`가 허락된 파일 → 왜. **원격 모듈을 주소로 부르는 자리뿐이다** —
   * 번들 안의 모듈을 가리킬 수 없다.
   */
  const REMOTE_IMPORTS: ReadonlyMap<string, string> = new Map([
    [
      'ml/engines/pyodide-runtime.ts',
      'Pyodide is served by its origin; the address is a URL, not a module of this bundle',
    ],
  ])

  /**
   * `src/`가 읽어도 되는 `import.meta`의 속성 → 왜. 여기 없는 속성(`glob`)과 속성을 글자로 안 적은
   * 읽기(`import.meta['glob']`, `import.meta`를 값으로 넘기기)는 운다.
   */
  const IMPORT_META: ReadonlyMap<string, string> = new Map([
    ['env', 'build-time flags (DEV, BASE_URL); they carry no module'],
    ['url', 'the address of this module, for new URL(...) of a worker or an asset'],
  ])

  function lockRelayPaths(files: ReadonlyMap<string, string>): string[] {
    const known = new Set(files.keys())
    const wrong: string[] = []
    const relays = new Set<string>(['locks.ts'])
    const declarations = new Map<string, ts.SourceFile[]>()
    for (const [where, source] of files) {
      declarations.set(where, scriptsOf(where, source).map(astOf))
    }
    for (const [where, trees] of declarations) {
      if (where === 'locks.ts') continue
      for (const tree of trees) {
        for (const statement of tree.statements) {
          if (!ts.isExportDeclaration(statement) || statement.moduleSpecifier === undefined)
            continue
          if (!ts.isStringLiteral(statement.moduleSpecifier)) continue
          const target = resolveModule(where, statement.moduleSpecifier.text, known)
          if (target !== 'locks.ts') continue
          relays.add(where)
          const clause = statement.exportClause
          if (clause === undefined || ts.isNamespaceExport(clause)) {
            wrong.push(`${where}  export * from locks`)
          }
        }
      }
    }
    for (const [where, trees] of declarations) {
      for (const tree of trees) {
        const visit = (node: ts.Node): void => {
          if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
            const target = resolveModule(where, node.moduleSpecifier.text, known)
            const bindings = node.importClause?.namedBindings
            if (
              target !== null &&
              relays.has(target) &&
              bindings &&
              ts.isNamespaceImport(bindings)
            ) {
              wrong.push(`${where}  import * from ${target}`)
            }
          }
          if (
            ts.isCallExpression(node) &&
            node.expression.kind === ts.SyntaxKind.ImportKeyword &&
            node.arguments[0] !== undefined
          ) {
            const argument = node.arguments[0]
            const target = ts.isStringLiteralLike(argument)
              ? resolveModule(where, argument.text, known)
              : null
            // 지정자를 글자로 안 적은 동적 import는 어디로 가는지 모른다 — 그것도 운다. 원격 모듈을
            // 주소로 부르는 자리만 이름과 이유로 뺀다(`REMOTE_IMPORTS`).
            const unknown = !ts.isStringLiteralLike(argument) && !REMOTE_IMPORTS.has(where)
            if (unknown || (target !== null && relays.has(target))) {
              wrong.push(`${where}  import() of ${target ?? 'an unknown module'}`)
            }
          }
          // **`import.meta`는 허락한 속성으로만 읽는다** (0.30.0 배포 승인 감사 A-3). `import.meta.glob`은
          // 동적 `import`와 같은 일을 한다 — 모듈을 이름 없이 통째로 들여 `['issue' + 'BusyLock']`을 부른다.
          if (ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword) {
            const access = node.parent
            const name =
              ts.isPropertyAccessExpression(access) && access.expression === node
                ? access.name.text
                : null
            if (name === null || !IMPORT_META.has(name)) {
              wrong.push(`${where}  import.meta${name === null ? '' : `.${name}`}`)
            }
          }
          ts.forEachChild(node, visit)
        }
        visit(tree)
      }
    }
    return wrong
  }

  it('locks.ts의 이름을 이어 주는 모듈을 통째로 들이지 않는다', () => {
    const files = new Map(
      allSrcFiles(SRC)
        .filter((path) => /\.(?:ts|vue)$/.test(path))
        .map((path) => [relativeToSrc(path), readFileSync(path, 'utf-8')] as const),
    )
    expect(lockRelayPaths(files)).toEqual([])
  })

  it('검사기가 잡는다: export * 중계와 그 모듈의 네임스페이스 import', () => {
    const locks = ['locks.ts', 'export function issueBusyLock(): void {}']
    expect(
      lockRelayPaths(
        new Map([locks, ['relay.ts', "export * from '@/locks'"]] as [string, string][]),
      ),
    ).toEqual(['relay.ts  export * from locks'])
    expect(
      lockRelayPaths(
        new Map([locks, ['relay.ts', "export * as L from './locks'"]] as [string, string][]),
      ),
    ).toEqual(['relay.ts  export * from locks'])
    // **지정자 끝의 `?…`·`#…`, 뿌리 기준 경로** (0.30.0 최종 승인 감사 C-1) — 같은 모듈이다.
    for (const specifier of ['@/locks?x', './locks#y', '/src/locks.ts?z']) {
      expect(
        lockRelayPaths(
          new Map([locks, ['relay.ts', `export * from '${specifier}'`]] as [string, string][]),
        ),
        specifier,
      ).toEqual(['relay.ts  export * from locks'])
    }
    expect(
      lockRelayPaths(
        new Map([
          locks,
          ['relay.ts', "export { anyLock } from '@/locks?x'"],
          ['x.ts', "export const m = import('./relay?y')"],
        ] as [string, string][]),
      ),
    ).toEqual(['x.ts  import() of relay.ts'])
    expect(
      lockRelayPaths(
        new Map([
          locks,
          ['relay.ts', "export { anyLock } from '@/locks'"],
          ['views/X.vue', '<script setup lang="ts">import * as R from \'@/relay\'</script>'],
        ] as [string, string][]),
      ),
    ).toEqual(['views/X.vue  import * from relay.ts'])
    expect(
      lockRelayPaths(
        new Map([
          locks,
          ['relay.ts', "export { anyLock } from '@/locks'"],
          ['x.ts', "export const m = import('./relay')"],
        ] as [string, string][]),
      ),
    ).toEqual(['x.ts  import() of relay.ts'])
    expect(
      lockRelayPaths(
        new Map([locks, ['x.ts', 'export const m = (p: string) => import(p)']] as [
          string,
          string,
        ][]),
      ),
    ).toEqual(['x.ts  import() of an unknown module'])
    // **`import.meta.glob`은 동적 import다** (0.30.0 배포 승인 감사 A-3).
    expect(
      lockRelayPaths(
        new Map([
          locks,
          [
            'views/X.vue',
            '<script setup lang="ts">const m = import.meta.glob(\'/src/locks.ts\', { eager: true })</script>',
          ],
          ['x.ts', "export const m = import.meta['glob']"],
          ['y.ts', 'export const meta = import.meta'],
        ] as [string, string][]),
      ),
    ).toEqual(['views/X.vue  import.meta.glob', 'x.ts  import.meta', 'y.ts  import.meta'])
    expect(
      lockRelayPaths(
        new Map([
          locks,
          [
            'x.ts',
            "export const u = new URL('./a.ts', import.meta.url); export const d = import.meta.env.DEV",
          ],
        ] as [string, string][]),
      ),
    ).toEqual([])
    // 이어 주지 않는 모듈의 네임스페이스 import는 괜찮다.
    expect(
      lockRelayPaths(
        new Map([locks, ['x.ts', "import * as V from '@/other'"], ['other.ts', 'export {}']] as [
          string,
          string,
        ][]),
      ),
    ).toEqual([])
  })

  /** 템플릿 문법 트리의 요소와 지시자 (`@vue/compiler-core`의 `NodeTypes.ELEMENT`·`DIRECTIVE`). */
  const ELEMENT_NODE = 1
  const DIRECTIVE_NODE = 7

  const LOGICAL_OPERATORS: ReadonlySet<ts.SyntaxKind> = new Set([
    ts.SyntaxKind.AmpersandAmpersandToken,
    ts.SyntaxKind.BarBarToken,
    ts.SyntaxKind.QuestionQuestionToken,
  ])

  interface TemplateNode {
    readonly type: number
    readonly loc: { readonly start: { readonly line: number } }
    readonly children?: readonly TemplateNode[]
    readonly props?: readonly {
      readonly type: number
      readonly name: string
      readonly arg?: { readonly content?: string; readonly isStatic?: boolean }
      readonly exp?: { readonly content?: string }
    }[]
  }

  /**
   * `:action`의 값이 **조건으로 동작을 비우는** 자리 (0.30.0 배포 승인 감사 C-2). `cond ? fn : undefined`,
   * `cond && fn`, `fn ?? undefined`처럼 식의 맨 위가 조건이면 조건이 거짓일 때 `AppButton`은 할 일이 없어
   * **누르면 조용하다** — 잠금 낱말도 잠금 값도 없이 잠근 셈이다. 식의 맨 위만 본다 — 할 일 **안의**
   * 조건(`() => batch?.remove()`)은 동작의 몸이라 가르지 못한다(`docs/rule-coverage.md`).
   */
  function conditionalActions(path: string, source: string): string[] {
    if (!path.endsWith('.vue')) return []
    const ast = sfcOf(path, source).template?.ast as TemplateNode | undefined
    const wrong: string[] = []
    const visit = (node: TemplateNode): void => {
      if (node.type === ELEMENT_NODE) {
        for (const prop of node.props ?? []) {
          if (prop.type !== DIRECTIVE_NODE || prop.name !== 'bind') continue
          if (prop.arg?.isStatic !== true || prop.arg.content !== 'action') continue
          let expression: ts.Node | undefined = astOf(`(${prop.exp?.content ?? ''})`).statements[0]
          if (expression !== undefined && ts.isExpressionStatement(expression)) {
            expression = expression.expression
          }
          // 괄호와 **타입만 바꾸는 감싸개**(`as`·`satisfies`·`!`·`<T>`)를 벗긴다 — 감싸도 조건은 그대로
          // 조건이다(0.30.0 최종 승인 감사 C-2).
          while (
            expression !== undefined &&
            (ts.isParenthesizedExpression(expression) ||
              ts.isAsExpression(expression) ||
              ts.isSatisfiesExpression(expression) ||
              ts.isNonNullExpression(expression) ||
              ts.isTypeAssertionExpression(expression))
          ) {
            expression = expression.expression
          }
          const conditional =
            expression !== undefined &&
            (ts.isConditionalExpression(expression) ||
              (ts.isBinaryExpression(expression) &&
                LOGICAL_OPERATORS.has(expression.operatorToken.kind)))
          if (conditional) wrong.push(`${path}:${node.loc.start.line}  :action`)
        }
      }
      for (const child of node.children ?? []) visit(child)
    }
    if (ast !== undefined) visit(ast)
    return wrong
  }

  it('누르면 할 일을 조건으로 비우지 않는다', () => {
    const wrong = allSrcFiles(SRC).flatMap((path) =>
      conditionalActions(relativeToSrc(path), readFileSync(path, 'utf-8')),
    )
    expect(wrong).toEqual([])
  })

  it('검사기가 잡는다: 조건으로 비운 할 일', () => {
    for (const value of [
      'ready ? run : undefined',
      '(ready ? run : undefined)',
      'ready && run',
      'run || undefined',
      'maybe ?? undefined',
      // 타입만 바꾸는 감싸개 (0.30.0 최종 승인 감사 C-2).
      '(ready ? run : undefined) as never',
      '(ready && run) satisfies unknown',
      '(ready ? run : undefined)!',
      '((ready && run) as never)!',
      '<never>(ready ? run : undefined)',
    ]) {
      const source = `<template><div><AppButton :action="${value}">x</AppButton></div></template>`
      expect(conditionalActions('x.vue', source), value).toEqual(['x.vue:1  :action'])
    }
    expect(
      conditionalActions(
        'x.vue',
        '<template><AppButton v-bind:action="ready ? run : undefined">x</AppButton></template>',
      ),
    ).toEqual(['x.vue:1  :action'])
    // 할 일 안의 조건과 조건 없는 할 일은 안 잡는다.
    for (const value of ['run', '() => batch?.remove()', '() => (ready ? run() : undefined)']) {
      const source = `<template><AppButton :action="${value}">x</AppButton></template>`
      expect(conditionalActions('x.vue', source), value).toEqual([])
    }
  })

  /** 잠금 값을 **한 번** 내는 이름들 — 부른 자리에서 그때의 재료로 굳는다. `useGate`는 `computed`라 뺀다. */
  const ONE_SHOT_LOCKS: ReadonlySet<string> = new Set(['lockFor', 'anyLock'])

  /**
   * 잠금을 **얼리는** 자리 (0.30.0 최종 승인 감사 C-6). `setup`의 맨 위(또는 모듈의 맨 위)에서
   * `const l = lockFor(…)`처럼 부르면 그 순간의 재료로 잠금이 굳어 **다시 안 풀린다** — `v-once`와 같은
   * 병이다. 그래서 `lockFor`·`anyLock`은 **함수 몸 안에서만** 부른다(`computed`의 게터, 템플릿이 부르는
   * 함수, 핸들러). 템플릿의 식은 그릴 때마다 다시 돌므로 보지 않는다. 곧바로 부르는 함수(`(() => …)()`)는
   * 몸이 아니다. **못 보는 것**: 몸 안이라도 한 번만 불리는 함수(합성 함수의 몸, 한 번 부른 도우미의
   * 결과를 담아 두기) — 부르는 횟수는 글자로 못 잰다.
   */
  function frozenLocks(path: string, source: string): string[] {
    if (path === 'locks.ts') return []
    const wrong: string[] = []
    for (const script of scriptsOf(path, source)) {
      const tree = astOf(script)
      const names = new Set<string>()
      for (const statement of tree.statements) {
        if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
          continue
        }
        if (!/(?:^|\/)locks(?:\.ts)?(?:[?#].*)?$/s.test(statement.moduleSpecifier.text)) continue
        const bindings = statement.importClause?.namedBindings
        if (bindings === undefined || !ts.isNamedImports(bindings)) continue
        for (const element of bindings.elements) {
          if (ONE_SHOT_LOCKS.has((element.propertyName ?? element.name).text)) {
            names.add(element.name.text)
          }
        }
      }
      const inBody = (node: ts.Node): boolean => {
        for (let at: ts.Node | undefined = node.parent; at !== undefined; at = at.parent) {
          if (!ts.isFunctionLike(at)) continue
          let outer: ts.Node = at
          while (ts.isParenthesizedExpression(outer.parent)) outer = outer.parent
          const invoked = ts.isCallExpression(outer.parent) && outer.parent.expression === outer
          if (!invoked) return true
        }
        return false
      }
      const visit = (node: ts.Node): void => {
        if (
          ts.isCallExpression(node) &&
          ts.isIdentifier(node.expression) &&
          names.has(node.expression.text) &&
          !inBody(node)
        ) {
          const { line } = tree.getLineAndCharacterOfPosition(node.getStart(tree))
          wrong.push(`${path}:${line + 1}  ${node.expression.text}`)
        }
        ts.forEachChild(node, visit)
      }
      visit(tree)
    }
    return wrong
  }

  it('잠금을 스크립트의 맨 위에서 얼리지 않는다', () => {
    const wrong = allSrcFiles(SRC)
      .filter((path) => /\.(?:ts|vue)$/.test(path))
      .flatMap((path) => frozenLocks(relativeToSrc(path), readFileSync(path, 'utf-8')))
    expect(wrong).toEqual([])
  })

  it('검사기가 잡는다: 스크립트의 맨 위에서 얼린 잠금', () => {
    const header = "import { anyLock, lockFor as lf } from '@/locks'\n"
    const frozen = [
      "const l = lf('pageFirst', { page: 0 })",
      'const l = anyLock(a, b)',
      "const l = (() => lf('pageFirst', { page: 0 }))()",
      "const l = (function () { return lf('pageFirst', { page: 0 }) })()",
    ]
    for (const line of frozen) {
      expect(
        frozenLocks('views/X.vue', `<script setup lang="ts">${header}${line}</script>`),
        line,
      ).not.toEqual([])
      expect(frozenLocks('x.ts', `${header}export ${line}`), line).not.toEqual([])
    }
    // 함수 몸과 템플릿은 안 잡는다.
    const alive = [
      "const l = computed(() => lf('pageFirst', { page: page.value }))",
      "function l(page: number) { return lf('pageFirst', { page }) }",
      'const l = computed(() => anyLock(a.value, b.value))',
    ]
    for (const line of alive) {
      expect(
        frozenLocks('views/X.vue', `<script setup lang="ts">${header}${line}</script>`),
        line,
      ).toEqual([])
    }
    expect(
      frozenLocks(
        'views/X.vue',
        `<template><AppButton :lock="lockFor('pageFirst', { page })" /></template>`,
      ),
    ).toEqual([])
  })

  /** 스크립트 블록에서 `defineProps`의 타입이 `Lock`에 닿는가. 같은 파일의 인터페이스·별칭을 따라간다. */
  function propsTakeLock(script: string): boolean {
    const tree = astOf(script)
    const locals = new Map<string, ts.Node>()
    for (const statement of tree.statements) {
      if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) {
        locals.set(statement.name.text, statement)
      }
    }
    const reaches = (node: ts.Node, seen: Set<string>): boolean => {
      if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
        const name = node.typeName.text
        if (name === 'Lock') return true
        const local = locals.get(name)
        if (local !== undefined && !seen.has(name)) {
          seen.add(name)
          if (reaches(local, seen)) return true
        }
      }
      return ts.forEachChild(node, (child) => (reaches(child, seen) ? true : undefined)) === true
    }
    let found = false
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'defineProps'
      ) {
        found ||= (node.typeArguments ?? []).some((type) => reaches(type, new Set()))
      }
      ts.forEachChild(node, visit)
    }
    visit(tree)
    return found
  }

  /** 스크립트 블록이 `defineOptions({ inheritAttrs: false })`를 부르는가. */
  function dropsInheritedAttrs(script: string): boolean {
    let found = false
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'defineOptions'
      ) {
        const options = node.arguments[0]
        if (options !== undefined && ts.isObjectLiteralExpression(options)) {
          found ||= options.properties.some(
            (property) =>
              ts.isPropertyAssignment(property) &&
              ts.isIdentifier(property.name) &&
              property.name.text === 'inheritAttrs' &&
              property.initializer.kind === ts.SyntaxKind.FalseKeyword,
          )
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(astOf(script))
    return found
  }

  /** 기본 부품 하나가 자격을 갖췄는가. 모자란 것을 돌려준다. */
  function primitiveFaults(entry: (typeof LOCK_PRIMITIVES)[number], source: string): string[] {
    const faults: string[] = []
    if (!/^components\/App[A-Z][A-Za-z0-9]*\.vue$/.test(entry.file)) faults.push('path')
    const descriptor = sfcOf(entry.file, source)
    const setup = descriptor.scriptSetup?.content ?? ''
    if (entry.takesLock && !propsTakeLock(setup)) faults.push('no Lock prop')
    if (!dropsInheritedAttrs(setup)) faults.push('inherits attrs')
    const template = descriptor.template?.content ?? ''
    // **넘겨받은 속성은 허락 목록을 지나서만 건넨다.** `$attrs`를 그대로 붙이거나 `useAttrs`로 꺼내면
    // `inheritAttrs: false`가 뜻을 잃는다.
    if (template.replace(/forwardAttrs\(\$attrs\)/g, '').includes('$attrs')) faults.push('$attrs')
    if (/\buseAttrs\b/.test(setup)) faults.push('useAttrs')
    return faults
  }

  /**
   * **기본 부품은 자격을 갖춘다** (구조 뒤 감사 C-2). 목록이 아무 파일이나 가리키면 그 파일은 잠금
   * 낱말을 마음껏 쓴다 — 목록에 드는 것이 곧 예외이므로 자격을 잰다. `components/App*.vue`이고,
   * 잠그는 부품이면 `Lock`을 받고, 모두 넘겨받은 속성을 뿌리에 흘리지 않는다(구조 뒤 감사 A-3).
   */
  it('기본 부품은 자격을 갖춘다', () => {
    const faults = LOCK_PRIMITIVES.flatMap((entry) =>
      primitiveFaults(entry, readFileSync(join(SRC, entry.file), 'utf-8')).map(
        (fault) => `${entry.file}  ${fault}`,
      ),
    )
    expect(faults).toEqual([])
  })

  it('검사기가 잡는다: 자격 없는 기본 부품', () => {
    const entry = { file: 'components/AppProbe.vue', takesLock: true, why: '' }
    const good =
      '<script setup lang="ts">import type { Lock } from \'@/locks\'\n' +
      'interface Item { lock?: Lock }\n' +
      'defineOptions({ inheritAttrs: false })\n' +
      'defineProps<{ items: readonly Item[] }>()</script>' +
      '<template><b v-bind="forwardAttrs($attrs)" /></template>'
    expect(primitiveFaults(entry, good)).toEqual([])
    expect(primitiveFaults({ ...entry, file: 'views/AppProbe.vue' }, good)).toEqual(['path'])
    expect(primitiveFaults(entry, good.replace('lock?: Lock', 'lock?: boolean'))).toEqual([
      'no Lock prop',
    ])
    expect(
      primitiveFaults(entry, good.replace('inheritAttrs: false', 'inheritAttrs: true')),
    ).toEqual(['inherits attrs'])
    expect(primitiveFaults(entry, good.replace('forwardAttrs($attrs)', '$attrs'))).toEqual([
      '$attrs',
    ])
  })
})

/**
 * **엄지 바에는 살아 있는 단추가 둘까지다** (#52, `open-decisions.md` 123). `StepActionBar`의 기본 자리와 `end`
 * 자리에 한꺼번에 서는 단추를 센다 — 좁은 폭에서 둘이 엄지 바 한 줄에 서므로, 셋이 되면 바가 접히고 눌러야 할
 * 것이 묻힌다. 나머지는 `#more`(본문)로 보낸다. **한꺼번에**는 `v-if`·`v-else-if`·`v-else` 사슬이 가른다 —
 * 사슬 안의 가지는 서로 배타이므로 가장 큰 가지만 센다. 조건을 읽어 배타를 짐작하지 않는다(사슬로 적는다).
 */
describe('동작 바의 살아 있는 단추는 둘까지다', () => {
  interface Node {
    type: number
    tag?: string
    props?: { type: number; name: string; arg?: { content?: string } }[]
    children?: Node[]
  }
  const ELEMENT = 1
  const DIRECTIVE = 7
  const BUTTONS = new Set([
    'AppButton',
    'AppPlainButton',
    'ImageSourceMenu',
    'TemplateSourceMenu',
    'ExportButton',
    'FlowButton',
    'button',
  ])
  const LIMIT = 2

  const directive = (node: Node, name: string) =>
    node.props?.find((prop) => prop.type === DIRECTIVE && prop.name === name)

  /** 같은 자리에 한꺼번에 설 수 있는 단추 수. 사슬은 가장 큰 가지만 센다. */
  function count(nodes: readonly Node[]): number {
    let total = 0
    let chain = 0
    let open = false
    const close = (): void => {
      total += chain
      chain = 0
      open = false
    }
    for (const node of nodes.filter((one) => one.type === ELEMENT)) {
      const own = BUTTONS.has(node.tag ?? '') ? 1 : count(node.children ?? [])
      if (directive(node, 'else') || directive(node, 'else-if')) {
        chain = Math.max(chain, own)
      } else {
        close()
        if (directive(node, 'if')) {
          chain = own
          open = true
        } else {
          total += own
        }
      }
    }
    if (open) close()
    return total
  }

  /** 템플릿의 모든 `StepActionBar`와 그 기본·`end` 자리의 단추 수. */
  function bars(source: string, name: string): { count: number; where: string }[] {
    const ast = parseSfc(source, { filename: name }).descriptor.template?.ast as Node | undefined
    const found: { count: number; where: string }[] = []
    const visit = (node: Node): void => {
      if (
        node.type === ELEMENT &&
        (node.tag === 'StepActionBar' || node.tag === 'step-action-bar')
      ) {
        const live: Node[] = []
        for (const child of node.children ?? []) {
          const slot = child.tag === 'template' ? directive(child, 'slot') : undefined
          const slotName = slot?.arg?.content ?? 'default'
          if (child.tag === 'template' && slot) {
            if (slotName === 'end' || slotName === 'default') live.push(...(child.children ?? []))
          } else {
            live.push(child)
          }
        }
        found.push({ count: count(live), where: name })
      }
      for (const child of node.children ?? []) visit(child)
    }
    if (ast) visit(ast)
    return found
  }

  it('어느 화면도 기본·end 자리에 단추를 셋 이상 한꺼번에 세우지 않는다', () => {
    let seen = 0
    for (const file of sourceFiles(SRC).filter((one) => one.endsWith('.vue'))) {
      const name = relative(SRC, file).split(sep).join('/')
      for (const one of bars(readFileSync(file, 'utf-8'), name)) {
        seen++
        expect(
          one.count,
          `${name} stands ${one.count} live buttons in the bar`,
        ).toBeLessThanOrEqual(LIMIT)
      }
    }
    expect(seen, 'no bar found - the walker is blind').toBeGreaterThanOrEqual(9)
  })

  it('검사기가 잡는다: 셋, 사슬의 가지, 더 좁은 자리', () => {
    const bar = (inner: string): number =>
      bars(`<template><StepActionBar>${inner}</StepActionBar></template>`, 'probe.vue')[0]!.count
    const b = '<AppButton />'
    expect(bar(`${b}${b}<template #end>${b}</template>`)).toBe(3)
    expect(
      bar(
        `<template #end><template v-if="x">${b}${b}</template><${'AppButton'} v-else />${b}</template>`,
      ),
    ).toBe(3)
    expect(
      bar(`<template #end><template v-if="x">${b}${b}</template><AppButton v-else /></template>`),
    ).toBe(2)
    expect(bar(`<template #more>${b}${b}${b}</template><template #end>${b}</template>`)).toBe(1)
    expect(bar(`<AppButton v-if="a" /><AppButton v-else-if="b" /><AppButton v-else />`)).toBe(1)
    expect(bar(`<AppButton v-if="a" /><AppButton v-if="b" />`)).toBe(2)
  })
})

/**
 * **뿌리에는 스크롤 막대 자리를 걸지 않는다** (#52). 목업의 `:root { scrollbar-gutter: stable }`를 옮겼더니 막대가
 * 없는 넓은 화면 오른쪽에 15px 빈 띠가 섰다 — 자리는 `AppShell`의 `<main>`이 이미 잡는다(`scroll-gutter-stable`).
 */
describe('스크롤 막대 자리는 뿌리에 걸지 않는다', () => {
  const dir = join(SRC, 'styles')
  const files = readdirSync(dir).filter((one) => one.endsWith('.css'))

  /** 선택자가 뿌리(`:root`·`html`)이면서 `scrollbar-gutter`를 선언하는 규칙의 선택자들. */
  function rootGutterRules(css: string): string[] {
    const bare = css.replace(/\/\*[\s\S]*?\*\//g, '')
    return [...bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, , body]) => /scrollbar-gutter\s*:/.test(body ?? ''))
      .map(([, selector]) => (selector ?? '').trim())
      .filter((selector) => /(^|[\s,>+~])(:root|html)\b/.test(selector))
  }

  it('styles/*.css의 :root·html 규칙은 scrollbar-gutter를 선언하지 않는다', () => {
    expect(files.length).toBeGreaterThan(0)
    for (const file of files) {
      expect(
        rootGutterRules(readFileSync(join(dir, file), 'utf-8')),
        `${file} puts a scrollbar gutter on the root`,
      ).toEqual([])
    }
  })

  it('검사기가 잡는다: 뿌리의 scrollbar-gutter, 놓아도 되는 자리는 잡지 않는다', () => {
    expect(rootGutterRules(':root[data-glass] { scrollbar-gutter: stable; }')).toHaveLength(1)
    expect(rootGutterRules('html { scrollbar-gutter: stable both-edges }')).toHaveLength(1)
    expect(rootGutterRules('@utility scroll-gutter-stable { scrollbar-gutter: stable; }')).toEqual(
      [],
    )
    expect(rootGutterRules('/* :root { scrollbar-gutter: stable } */')).toEqual([])
  })
})
