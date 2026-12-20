// @vitest-environment jsdom
// **왜 jsdom인가.** 이 스펙이 시각화 도구 등록부(`data/charts.ts`)를 읽는데, 그
// 등록부가 지연 로딩으로 그림 부품들을 가리키고 그 부품들이 배색 토큰을 읽는다
// (`useChartTokens`). **실제로 `document`에 닿지는 않는다** — 지연 로딩이라 여기서
// 평가되지 않는다. 다만 `ui-rules`의 그물은 임포트를 따라가므로, 안 밝히면 그 그물이
// 운다. 밝히는 값이 그물을 무르게 하는 것보다 싸다 (2026-09-21).
/**
 * 로케일 파일 사이의 계약.
 *
 * **jsdom 선언을 뗐다** (2026-08-19, R7 감사 B-14). 근거가 *"양식 출처 등록부를 통해
 * `i18n.ts`에 닿는다"*였는데 **이 파일은 그 등록부를 더 이상 import하지 않는다.**
 * 전이 도달로도 DOM 가드에 안 닿고, 떼고 돌려도 마흔여섯 개가 전부 통과한다.
 *
 *
 * 키 집합이 같아야 하고, 각 문장의 보간 변수도 같아야 한다.
 * 번역하다 {limitMb} 하나를 빠뜨리면 사용자는 숫자 없는 문장을 보게 된다.
 * CI 스크립트가 errors.py까지 포함해 같은 검사를 하지만, 개발 중에 즉시 잡히도록 여기도 둔다.
 *
 * **언어마다 같은 것을 요구하는 검사는 `LOCALE_MESSAGES` 전부를 돈다** (`fixtures/locales.ts`).
 * 등록부와 짝짓는 검사들이 `english`·`korean`만 보는 것은 키 집합이 모든 로케일에서
 * 같다는 맨 위 검사가 나머지 언어를 덮기 때문이다.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { LOCALE_MESSAGES, LOCALE_SCRIPTS, LOCALE_TAGS, messagesOf } from './fixtures/locales'
import { sourceFiles } from './fixtures/source'
import { matches, RETIRED_WORDS, retiredIn } from './fixtures/retired-words'

import {
  CLIENT_ERROR_CODES,
  CLIENT_WARNING_CODES,
  ENTRY_HASH_STATUSES,
  FILE_HASH_STATUSES,
  REPRODUCTION_STATUSES,
  SHARED_ERROR_CODES,
  errorMessageKey,
} from '../src/errors'
import { ALGORITHMS } from '../src/ml/algorithms'
import { ENGINE_STATES, RUNTIMES, TRAINING_LOCATIONS, UNAVAILABLE_REASONS } from '../src/ml/backend'
import { parametersFor } from '../src/ml/hyperparams'
import { metricsOf } from '../src/ml/metrics'
import { PER_CLASS_METRICS } from '../src/ml/results'
import { CHART_BLOCKS, CHART_TOOLS } from '../src/data/charts'
import { COLUMN_KINDS } from '../src/ml/preprocess'
import { FEATURE_NOTES, requiredTargetKind } from '../src/ml/selection'
import { DEADLINE_VERDICTS } from '../src/project/deadline'
import { EXPORT_STATES } from '../src/project/export-state'
import { parsePortfolioForm } from '../src/project/portfolio-form'
import {
  CATEGORICAL_ENCODINGS,
  DATA_TYPES,
  MISSING_STRATEGIES,
  MODEL_OMISSION_REASONS,
  SCALING_METHODS,
  TASK_TYPES,
} from '../src/project/schema'
import {
  isStepUnlocked,
  DERIVED_LOCK_TEXT,
  KIND_SPECIFIC_STEP_TEXT,
  NO_FACTS,
  STEP_IDS,
  factLabelKey,
  stepRequires,
  stepTasks,
  type StepId,
  type StepTextSlot,
} from '../src/router/steps'

/**
 * 문장 안의 보간 변수 이름들. **중복은 지운다.**
 *
 * 복수 규칙(`|`)이 있는 문장은 같은 변수가 형태마다 한 번씩 나온다 -
 * 영어는 "{count} project | {count} projects"로 둘, 한국어는 하나다. 세는 방식으로
 * 비교하면 **규칙대로 쓴 문장이 실패한다** (docs/i18n.md 규칙 4).
 * 여기서 보려는 것은 "번역하다 변수를 빠뜨렸는가"이므로 이름의 집합이면 충분하다.
 */
function placeholders(message: string): string[] {
  return [...new Set([...message.matchAll(/\{(\w+)\}/g)].map((match) => match[1] ?? ''))].sort()
}

const english = messagesOf('en')
const korean = messagesOf('ko')

/** vitest는 vite.config.ts가 있는 곳에서 돈다. cwd가 frontend/ 다. */
const SRC = join(process.cwd(), 'src')

/** 내장 양식이 사는 곳. 학생이 읽는 한국어가 로케일 JSON 밖에도 있다. */
const PORTFOLIO = join(process.cwd(), 'public', 'portfolio')
if (!existsSync(SRC)) throw new Error(`src not found: ${SRC}`)

/** 영어를 뺀 로케일들. 영어가 기준이고 나머지가 그것과 같아야 한다. */
const NON_ENGLISH = LOCALE_TAGS.filter((tag) => tag !== 'en')

describe('로케일 파일', () => {
  it('로케일 파일을 실제로 읽는다', () => {
    // 픽스처가 파일을 못 찾으면 아래 검사가 전부 빈 목록을 돌며 초록이 된다.
    expect(LOCALE_TAGS).toContain('en')
    expect(NON_ENGLISH.length).toBeGreaterThan(0)
  })

  it.each(NON_ENGLISH)('%s의 키 집합이 영어와 완전히 같다', (tag) => {
    expect([...messagesOf(tag).keys()].sort()).toEqual([...english.keys()].sort())
  })

  it('끊는 자리 문자는 이스케이프로 적는다', () => {
    // **날것이면 소스에서 안 보인다** (docs/i18n.md 규칙 9). 편집기에도 diff에도 안 보여서,
    // 어느 낱말의 어디를 끊었는지 읽을 수 없고 지워져도 모른다.
    const raw = LOCALE_TAGS.filter((tag) =>
      /[\u200b\u00ad]/u.test(readFileSync(join(SRC, 'locales', `${tag}.json`), 'utf-8')),
    )
    expect(raw).toEqual([])
  })

  it('값의 앞뒤에 공백이 없다', () => {
    // **화면에서는 안 보이고 diff에서도 안 보인다.** 실제로 문장 끝에 공백 하나가
    // 딸려 들어왔다 (2026-08-13). 붙여 쓰는 자리(배지·버튼)에서는 칸이 한 칸 어긋나고,
    // 여러 언어 중 한쪽에만 있으면 아무도 그 차이를 못 찾는다.
    const ragged = [...LOCALE_MESSAGES].flatMap(([tag, messages]) =>
      [...messages].filter(([, value]) => value !== value.trim()).map(([key]) => `${tag}: ${key}`),
    )
    expect(ragged).toEqual([])
  })

  it('모든 값이 비어 있지 않다', () => {
    for (const [tag, messages] of LOCALE_MESSAGES) {
      for (const [key, value] of messages) {
        expect(value.trim(), `${tag}: ${key}`).not.toBe('')
      }
    }
  })

  it.each(NON_ENGLISH)('%s의 보간 변수가 같은 키의 영어와 같다', (tag) => {
    const messages = messagesOf(tag)
    for (const [key, message] of english) {
      expect(placeholders(messages.get(key) ?? ''), key).toEqual(placeholders(message))
    }
  })

  it('필요한 네임스페이스가 모두 있다', () => {
    for (const namespace of [
      'errors',
      'stages',
      'fileHash',
      'entryHash',
      'reproduction',
      'engineState',
      'modelOmission',
      'portfolio',
      'language',
      'client',
      'steps',
      'taskTypes',
      'common',
      'algorithms',
      'runtimes',
      'hyperparams',
      'missingStrategy',
      'scalingMethod',
      'categoricalEncoding',
      'preprocess',
      'train',
    ]) {
      expect([...english.keys()].some((key) => key.startsWith(`${namespace}.`))).toBe(true)
    }
  })
})

describe('프런트엔드 전용 코드', () => {
  it('코드마다 문장이 있다', () => {
    // 경고도 같은 네임스페이스를 쓴다 - client.*가 가리키는 것은 "실패"가 아니라
    // "프런트엔드가 만든 코드"다 (errors.ts의 CLIENT_WARNING_CODES).
    for (const code of [...CLIENT_ERROR_CODES, ...CLIENT_WARNING_CODES]) {
      expect(english.has(`client.${code}`), code).toBe(true)
      expect(korean.has(`client.${code}`), code).toBe(true)
    }
  })

  /**
   * **`docs/error-codes.md`가 코드를 하나도 안 빠뜨렸는가.**
   *
   * 그 문서는 "학생이 할 일이 다르니 코드를 나눈다"를 설명하는 자리라, 새 코드가 가장
   * 들어가야 할 곳이 거기다. 그런데 코드↔문서 대조를 아무도 안 봐서 실제로 하나가
   * 빠졌다 (`SAMPLE_STRATIFY_IMPOSSIBLE`, 2026-08-12 감사 B-4). **검사가 없으면 다음에도
   * 또 빠진다.**
   *
   * **문장이 아니라 등장 여부만 본다.** 설명이 맞는지는 기계가 모르고, 여기서 문구까지
   * 요구하면 문서를 고칠 때마다 검사가 운다.
   */
  it('에러 코드 문서에 빠진 코드가 없다', () => {
    const doc = readFileSync(join(process.cwd(), '..', 'docs', 'error-codes.md'), 'utf-8')
    const missing = [...CLIENT_ERROR_CODES, ...CLIENT_WARNING_CODES].filter(
      (code) => !doc.includes(code),
    )
    expect(missing).toEqual([])
  })

  it('client.* 에 쓰이지 않는 키가 없다', () => {
    const declared = new Set<string>([...CLIENT_ERROR_CODES, ...CLIENT_WARNING_CODES])
    const used = [...english.keys()]
      .filter((key) => key.startsWith('client.'))
      .map((key) => key.slice('client.'.length))
    expect(used.filter((key) => !declared.has(key))).toEqual([])
  })

  it('선택 불가 이유가 전부 코드 목록 안에 있다', () => {
    // errors.ts가 클라이언트 코드의 단일 출처다. ml/backend.ts가 따로 늘어나면 안 된다.
    const declared = new Set<string>(CLIENT_ERROR_CODES)
    for (const reason of UNAVAILABLE_REASONS) {
      expect(declared.has(reason), reason).toBe(true)
    }
  })

  it('공유 코드는 errors.* 에서 찾는다', () => {
    // 백엔드가 정의한 코드다. client.* 에 복제하면 같은 문장이 두 곳에 생기고
    // 번역이 갈라진다. 단일 출처는 backend/app/errors.py다.
    for (const code of SHARED_ERROR_CODES) {
      expect(errorMessageKey(code), code).toBe(`errors.${code}`)
      expect(english.has(`errors.${code}`), code).toBe(true)
      expect(korean.has(`errors.${code}`), code).toBe(true)
      expect(english.has(`client.${code}`), code).toBe(false)
    }
  })

  it('클라이언트 전용 코드는 client.* 에서 찾는다', () => {
    for (const code of CLIENT_ERROR_CODES) {
      expect(errorMessageKey(code), code).toBe(`client.${code}`)
    }
  })

  it('무결성 어휘가 로케일과 양방향으로 일치한다', () => {
    // 확인이 전부 브라우저에서 끝나므로 백엔드 errors.py에 이 어휘가 없다.
    // check_locales.py가 못 보는 자리라 여기서 강제한다.
    const pairs = [
      ['fileHash', FILE_HASH_STATUSES],
      ['entryHash', ENTRY_HASH_STATUSES],
      ['reproduction', REPRODUCTION_STATUSES],
      ['engineState', ENGINE_STATES],
      ['modelOmission', MODEL_OMISSION_REASONS],
    ] as const

    for (const [namespace, codes] of pairs) {
      for (const code of codes) {
        expect(english.has(`${namespace}.${code}`), code).toBe(true)
        expect(korean.has(`${namespace}.${code}`), code).toBe(true)
      }
      const declared = new Set<string>(codes)
      const used = [...english.keys()]
        .filter((key) => key.startsWith(`${namespace}.`))
        .map((key) => key.slice(namespace.length + 1))
      expect(used.filter((key) => !declared.has(key))).toEqual([])
    }
  })

  it('무결성 문구에 보증으로 읽히는 낱말을 쓰지 않는다', () => {
    // mlpx-spec.md 7.3. 도구가 보증할 수 있는 것보다 강한 말을 쓰면
    // 교사가 허술한 탐지기를 신뢰하게 된다.
    const integrityKeys = [...english.keys()].filter(
      (key) => key.startsWith('fileHash.') || key.startsWith('entryHash.'),
    )
    for (const key of integrityKeys) {
      expect(english.get(key)?.toLowerCase(), key).not.toContain('verified')
    }
  })

  // CLAUDE.md 3 규칙 5 · copy.md 2. **동작의 이름은 한자어이고, 순우리말은 copy.md 2의
  // 닫힌 목록에 있는 것만 쓴다.** 목록과 그 경위는 `fixtures/retired-words.ts`에 있다 — 원형 하나가
  // 정규식 한 줄이고, 줄마다 걸려야 할 꼴(`hits`)과 걸리면 안 될 꼴(`misses`)을 단다.
  //
  // **규칙부터 시험한다.** 활용형을 손으로 적던 때는 `견줄`·`지울`·`나누었`이 목록에서 빠진 채
  // 초록이었다. 이제 `hits`가 하나라도 안 걸리면 이 검사가 먼저 운다.
  it('물러난 말의 규칙마다 걸릴 꼴은 걸리고 다른 낱말은 안 걸린다', () => {
    for (const word of RETIRED_WORDS) {
      expect(word.hits.length, `${word.retired} needs at least one hit example`).toBeGreaterThan(0)
      for (const hit of word.hits) {
        expect(matches(word, hit), `${word.retired} should catch '${hit}'`).toBe(true)
      }
      for (const miss of word.misses) {
        expect(matches(word, miss), `${word.retired} should not catch '${miss}'`).toBe(false)
      }
    }
  })

  it('동작의 이름에 순우리말을 쓰지 않는다', () => {
    const found = [...korean].flatMap(([key, value]) =>
      retiredIn(value, key).map(
        (hit) => `${key}: '${hit.found}' (${hit.retired} -> ${hit.instead})`,
      ),
    )
    expect(found).toEqual([])
  })

  /**
   * **물러나지 않은 키는 좁다** (#38). 그리기의 자리에서 `그림`·`그리다`를 받는다고 그 말이 다른
   * 화면으로 새면 안 된다 — 키를 안 주거나 다른 키를 주면 그대로 걸린다.
   */
  it('물러난 말의 예외는 그 키에서만 선다', () => {
    const drawing = '여기에 그리세요'
    expect(retiredIn(drawing, 'data.image.sketch.hint')).toEqual([])
    expect(retiredIn(drawing, 'data.charts.lead')).not.toEqual([])
    expect(retiredIn(drawing)).not.toEqual([])
  })

  /**
   * **학생이 읽는 한국어는 로케일 JSON만이 아니다.** 내장 양식(`public/portfolio/`)의
   * 안내문도 그렇고, 그쪽은 이 검사가 안 훑고 있었다 — 옆의 `terms.spec.ts`는 정확히
   * 반대 판단을 내려 그 트리를 넣어 두었는데도 그랬다 (2026-08-31 사각 감사 A-2).
   * 넓히자마자 `나누었는지` 하나가 살아 있었다.
   *
   * **학생이 읽는 글만 본다 — 앱이 양식을 읽는 함수를 그대로 부른다** (#30). HTML 주석은
   * 양식을 쓴 사람의 메모이고 읽을 때 통째로 사라진다 (mlpx-spec.md §8.2) — 학생에게 안 가는
   * 글을 이 규칙이 잡으면 목록 자체를 안 믿게 된다. 전에는 앱과 **같은 정규식을 여기서 한 번 더**
   * 적었다 — 앱이 걷는 법을 바꾸면 앱과 검사가 갈린다. 이제 `parsePortfolioForm`이 남긴 것(문서 제목·문항
   * 제목·안내문)이 곧 검사가 보는 글이다. 첫 문항 앞의 머리말은 앱이 버리므로 여기서도 안 본다.
   */
  function studentReads(markdown: string): string {
    const form = parsePortfolioForm(markdown)
    return [
      form.title ?? '',
      ...form.sections.flatMap((section) => [section.title, section.description ?? '']),
    ].join('\n')
  }

  it('내장 양식의 안내문도 동작의 이름에 순우리말을 안 쓴다', () => {
    const forms = readdirSync(PORTFOLIO).filter((name) => name.endsWith('.ko.md'))
    expect(forms.length, 'this check needs at least one form to scan').toBeGreaterThan(0)

    for (const name of forms) {
      const text = studentReads(readFileSync(join(PORTFOLIO, name), 'utf-8'))
      expect(text.length, `${name} reads as empty`).toBeGreaterThan(0)
      const found = retiredIn(text).map(
        (hit) => `'${hit.found}' (${hit.retired} -> ${hit.instead})`,
      )
      expect(found, `${name} uses retired words`).toEqual([])
    }
  })

  it('양식 검사기가 학생이 읽는 글을 본다 - 주석과 머리말은 안 본다', () => {
    const form = [
      '# 제목',
      '',
      '머리말 재서', // 첫 문항 앞 — 앱이 버린다
      '',
      '## 문항 {#one}',
      '',
      '안내문 재서 적으세요.',
      '<!-- 메모 답을 냅니다 -->',
      '`<!--` 코드 속 표시 답을 낸 `-->`',
    ].join('\n')
    const text = studentReads(form)
    expect(text).toContain('안내문 재서')
    expect(text).not.toContain('머리말')
    expect(text).not.toContain('답을 냅')
    // 앱이 코드 스팬 속 표시에서도 주석을 걷는다 — 학생 화면에 없으므로 검사도 안 본다.
    expect(text).not.toContain('답을 낸')
  })

  it('전처리 설정의 어휘가 로케일과 양방향으로 일치한다', () => {
    // 전처리 화면이 이 배열들을 그대로 돌며 선택지를 그린다. 여기가 비면 화면에
    // 로케일 키가 그대로 뜨고, 남으면 아무도 못 보는 문장이 두 언어에 산다.
    const pairs = [
      ['missingStrategy', MISSING_STRATEGIES],
      ['scalingMethod', SCALING_METHODS],
      ['categoricalEncoding', CATEGORICAL_ENCODINGS],
      /**
       * **설명도 같은 배열에 매인다** (`architecture.md` §8.13 "목록과 설명은 1:1이고
       * 검사가 문다"). 선택지가 여섯에서 일곱이 되면 팝오버는 **화면에서 아무 일도 안
       * 일어난 채 한 줄이 모자란다** — 조용히 낡는 자리라 사람이 못 본다.
       *
       * **개수가 아니라 집합을 본다.** 개수만 세면 하나를 빼고 하나를 더한 날, 또는
       * 이름이 바뀐 날 그대로 통과한다.
       */
      ['missingHelp', MISSING_STRATEGIES],
      ['scalingHelp', SCALING_METHODS],
      ['encodingHelp', CATEGORICAL_ENCODINGS],
    ] as const

    /**
     * **스케일링 기준을 읽는 말은 `none`에만 없다** — 안 하는데 기준이 있을 수 없다.
     * 열 표가 그 이름으로 부르므로 나머지 셋에는 반드시 있어야 한다.
     */
    for (const method of SCALING_METHODS) {
      expect(english.has(`scalingBasis.${method}`), method).toBe(method !== 'none')
      expect(korean.has(`scalingBasis.${method}`), method).toBe(method !== 'none')
    }

    for (const [namespace, codes] of pairs) {
      for (const code of codes) {
        expect(english.has(`${namespace}.${code}`), code).toBe(true)
        expect(korean.has(`${namespace}.${code}`), code).toBe(true)
      }
      const declared = new Set<string>(codes)
      const used = [...english.keys()]
        .filter((key) => key.startsWith(`${namespace}.`))
        .map((key) => key.slice(namespace.length + 1))
      expect(used.filter((key) => !declared.has(key))).toEqual([])
    }
  })

  it('특성 참고 문구마다 문장이 있다', () => {
    // 화면이 이 값으로 키를 조립한다 (`ColumnPicker`). **`FEATURE_NOTES`를 늘리는 사람이
    // 문장도 함께 넣게 한다** - 빠지면 열 옆에 키 문자열이 그대로 뜬다.
    //
    // **표 아래에 있다** (docs/i18n.md 규칙 10). `notEncodable`은 열이 있어야 하는 말이다.
    for (const note of FEATURE_NOTES) {
      expect(english.has(`preprocess.tabular.${note}`), note).toBe(true)
      expect(korean.has(`preprocess.tabular.${note}`), note).toBe(true)
    }
  })

  /**
   * 화면에 이름이 뜨는 지표 전부. **두 곳에서 온다** — 실험 표의 지표(`METRIC_DISPLAY`)와
   * 범주별 표의 열(`PER_CLASS_METRICS`)이다. 뒤엣것은 실험 표에 없는 이름을 셋 갖는다.
   */
  function metricNames(): Set<string> {
    const names = new Set<string>(PER_CLASS_METRICS)
    for (const taskType of TASK_TYPES) {
      for (const display of metricsOf(taskType)) names.add(display.label ?? display.name)
    }
    return names
  }

  it('지표마다 이름과 설명이 있다', () => {
    // 결과 화면이 `metrics.${이름}`으로 조립한다. 지표를 늘리는 사람이 문구도 함께 넣게 한다.
    // **화면 이름은 label이 있으면 label이다** (`f1Macro` -> `f1`, docs/copy.md).
    const names = metricNames()
    expect(names.size).toBeGreaterThan(0)

    for (const name of names) {
      expect(english.has(`metrics.${name}`), name).toBe(true)
      expect(korean.has(`metrics.${name}`), name).toBe(true)
      expect(english.has(`metricHelp.${name}`), name).toBe(true)
      expect(korean.has(`metricHelp.${name}`), name).toBe(true)
    }

    // 남는 이름도 없어야 한다 - 지표를 빼면 문장이 남는다.
    for (const namespace of ['metrics', 'metricHelp'] as const) {
      const used = [...english.keys()]
        .filter((key) => key.startsWith(`${namespace}.`))
        .map((key) => key.slice(namespace.length + 1))
      // `support`는 지표가 아니라 범주별 표의 열이라 metricHelp에만 있다.
      expect(used.filter((key) => !names.has(key) && key !== 'support')).toEqual([])
    }
  })

  it('수식은 있는 지표의 것만 있다', () => {
    // **수식은 선택이다** — 회귀 지표는 한 줄에 안 들어가서 안 넣었고, 화면이 `te()`로
    // 있는지 보고 그린다. 그러므로 "모두 있다"가 아니라 **남는 것이 없다**를 본다.
    const names = metricNames()
    const used = [...english.keys()]
      .filter((key) => key.startsWith('metricFormula.'))
      .map((key) => key.slice('metricFormula.'.length).split('.')[0] ?? '')
    expect([...new Set(used)].filter((name) => !names.has(name))).toEqual([])
  })

  it('열 자료형·내보내기 상태·언어·데이터 종류·마감 판정마다 이름이 있다', () => {
    // 넷 다 화면이 값으로 키를 조립하는 자리다. 값을 늘리는 사람이 문구를 함께 넣게 한다.
    // **포트폴리오 문항은 여기 없다.** 문구가 로케일을 떠나 `public/`의 프리셋 파일로
    // 갔다 - 쓴 사람의 말이라 애초에 번역 대상이 아니다 (mlpx-spec.md §8.5).
    const pairs = [
      ['columnKind', COLUMN_KINDS],
      ['save', EXPORT_STATES],
      ['language', LOCALE_TAGS],
      ['dataTypes', DATA_TYPES],
      ['inspect.deadline', DEADLINE_VERDICTS],
    ] as const

    for (const [namespace, codes] of pairs) {
      for (const code of codes) {
        expect(english.has(`${namespace}.${code}`), code).toBe(true)
        expect(korean.has(`${namespace}.${code}`), code).toBe(true)
      }
    }
  })

  /**
   * 시각화 도구와 그 잠금 이유 (`data/charts.ts`). **양방향으로 본다** — 등록부에
   * 있는데 문구가 없으면 화면에 키가 그대로 뜨고, 문구만 있고 등록부에 없으면
   * 아무도 안 부르는 문장이 남는다.
   */
  it('시각화 도구마다 이름이 있고 남는 것이 없다', () => {
    for (const tool of CHART_TOOLS) {
      expect(english.has(`data.charts.${tool.id}.name`), tool.id).toBe(true)
      expect(korean.has(`data.charts.${tool.id}.name`), tool.id).toBe(true)
    }

    const ids = new Set(CHART_TOOLS.map((tool) => tool.id))
    const orphans = [...english.keys()]
      .filter((key) => key.endsWith('.name') && key.startsWith('data.charts.'))
      .map((key) => key.slice('data.charts.'.length, -'.name'.length))
      .filter((id) => !ids.has(id))
    expect(orphans).toEqual([])
  })

  /**
   * **`data.charts.` 접두사가 고아 검사에서 통째로 빠진다** (2026-09-22 감사 B-7).
   *
   * `ChartDialog`가 `` t(`data.charts.${one.id}.name`) ``으로 키를 조립하므로, 아래
   * "아무 데서도 안 불리는 키가 없다"가 **이 묶음 전체를 면제한다.** 그러면 `sampled`·
   * `capped` 같은 **문장 키**는 부르는 자리가 사라져도 아무도 안 운다.
   *
   * **조립하는 둘만 빼고 나머지는 글자 그대로 불린다** — 그 사실을 여기서 못 박는다.
   */
  it('시각화 문구 중 조립하지 않는 키는 전부 소스에 그대로 있다', () => {
    const composed = /^data\.charts\.(?:blocked\.|[a-z]+\.name$)/
    const sentences = [...english.keys()].filter(
      (key) => key.startsWith('data.charts.') && !composed.test(key),
    )
    // 0개면 이름이 바뀐 것이지 규칙이 지켜진 게 아니다.
    expect(sentences.length).toBeGreaterThan(10)

    const blob = sourceFiles(SRC)
      .map((path) => readFileSync(path, 'utf-8'))
      .join(String.fromCharCode(10))
    expect(sentences.filter((key) => !blob.includes(key))).toEqual([])
  })

  it('그림이 잠기는 이유마다 문구가 있고 남는 것이 없다', () => {
    for (const block of CHART_BLOCKS) {
      expect(english.has(`data.charts.blocked.${block}`), block).toBe(true)
      expect(korean.has(`data.charts.blocked.${block}`), block).toBe(true)
    }

    const declared = new Set<string>(CHART_BLOCKS)
    const extra = [...english.keys()]
      .filter((key) => key.startsWith('data.charts.blocked.'))
      .map((key) => key.slice('data.charts.blocked.'.length))
      .filter((name) => !declared.has(name))
    expect(extra).toEqual([])
  })

  it('등록부의 모델과 실행 방법마다 이름이 있다', () => {
    // **이름은 두 벌이고 서로 독립이다** (open-decisions.md "무엇을 학습할 수 있는지는
    // 서버가 알려준다"). 화면의 "결정 트리 / 순수 JS"는 합친 이름이 아니라 두 번 조회해
    // 조립한 것이다. 그래서 검사도 둘로 나뉜다.
    for (const algorithm of ALGORITHMS) {
      expect(english.has(`algorithms.${algorithm.id}`), algorithm.id).toBe(true)
      expect(korean.has(`algorithms.${algorithm.id}`), algorithm.id).toBe(true)
    }
    for (const runtime of RUNTIMES) {
      expect(english.has(`runtimes.${runtime.id}`), runtime.id).toBe(true)
      expect(korean.has(`runtimes.${runtime.id}`), runtime.id).toBe(true)
    }

    const declared = new Set<string>(ALGORITHMS.map((algorithm) => algorithm.id))
    const used = [...english.keys()]
      .filter((key) => key.startsWith('algorithms.'))
      .map((key) => key.slice('algorithms.'.length))
    expect(used.filter((key) => !declared.has(key))).toEqual([])
  })

  it('손잡이마다 이름이 있다', () => {
    // 서술을 늘리는 사람이 문구를 함께 넣게 만든다. 빠지면 화면에 `maxDepth`가 뜬다.
    const names = new Set<string>()
    for (const runtime of RUNTIMES) {
      for (const algorithm of ALGORITHMS) {
        for (const spec of parametersFor(runtime.id, algorithm.id)) names.add(spec.name)
      }
    }
    expect(names.size).toBeGreaterThan(0)

    for (const name of names) {
      expect(english.has(`hyperparams.${name}`), name).toBe(true)
      expect(korean.has(`hyperparams.${name}`), name).toBe(true)
    }
    const used = [...english.keys()]
      .filter((key) => key.startsWith('hyperparams.'))
      .map((key) => key.slice('hyperparams.'.length))
    expect(used.filter((key) => !names.has(key))).toEqual([])
  })

  it('타깃 자료형을 요구하는 유형마다 그 이유를 적을 자리가 있다', () => {
    // 요구가 있으면 어떤 열의 타깃 칸이 꺼진다. 이유 없이 회색이면 학생에게 고장으로
    // 보인다 - 요구를 하나 더 만드는 사람이 문장도 함께 넣게 한다.
    //
    // **표 아래에 있다** (docs/i18n.md 규칙 10). 요구하는 것이 "타깃 **열**의 자료형"이라
    // 열이 없는 종류에는 이 문장이 성립하지 않는다.
    for (const taskType of TASK_TYPES) {
      const required = requiredTargetKind(taskType)
      if (!required) continue
      expect(english.has(`preprocess.tabular.targetRule.${required.code}`), taskType).toBe(true)
      expect(korean.has(`preprocess.tabular.targetRule.${required.code}`), taskType).toBe(true)
    }
  })

  it('실행 위치마다 이름이 있다', () => {
    for (const location of TRAINING_LOCATIONS) {
      expect(english.has(`execution.${location}`), location).toBe(true)
      expect(korean.has(`execution.${location}`), location).toBe(true)
    }
  })

  it('과제 유형마다 이름이 있고 남는 것이 없다', () => {
    for (const taskType of TASK_TYPES) {
      expect(english.has(`taskTypes.${taskType}`), taskType).toBe(true)
      expect(korean.has(`taskTypes.${taskType}`), taskType).toBe(true)
    }
    const declared = new Set<string>(TASK_TYPES)
    const used = [...english.keys()]
      .filter((key) => key.startsWith('taskTypes.'))
      .map((key) => key.slice('taskTypes.'.length))
    expect(used.filter((key) => !declared.has(key))).toEqual([])
    for (const strings of [english, korean]) {
      expect(['target', 'feature'].filter((one) => !strings.has(`columnHelp.${one}`))).toEqual([])
      const help = [...strings.keys()].filter((key) => key.startsWith('wizard.taskType.')).sort()
      expect(help).toEqual(TASK_TYPES.map((one) => `wizard.taskType.${one}`).sort())
    }
  })

  it('단계마다 탭에 쓸 이름이 있다', () => {
    // 탭바가 STEP_IDS를 그대로 돈다. 여기가 비면 화면에 키가 그대로 뜬다.
    for (const step of STEP_IDS) {
      expect(english.has(`steps.${step}.label`), step).toBe(true)
      expect(korean.has(`steps.${step}.label`), step).toBe(true)
    }
  })

  /**
   * **종류가 갖는 자리는 공통 자리에 없어야 한다** (docs/i18n.md 규칙 10). 여기 문장이
   * 하나 되살아나면 그것이 다시 기본값이 되고, 종류를 더하는 사람이 자기 문장을
   * 빠뜨려도 화면이 멀쩡해 보인다 — `kinds.spec`은 종류가 **선언했는지**만 보므로
   * 그 상태를 못 잡는다. 두 검사가 같은 배열 하나를 본다.
   */
  const kindSpecific = (step: StepId, slot: StepTextSlot): boolean =>
    KIND_SPECIFIC_STEP_TEXT.some((entry) => entry.step === step && entry.slot === slot)

  it('잠기는 단계에는 왜 못 가는지가 있다', () => {
    // 이유 없이 회색으로 죽어 있는 것은 학생에게 고장으로 보인다 (architecture.md §7.3).
    // data와 portfolio는 잠기지 않으므로 이유가 없는 것이 맞다.
    for (const step of STEP_IDS) {
      // 손으로 쓴 문장이 있어야 하는 단계는 **잠기고, 종류가 안 가리고, 뽑지도 않는** 것뿐이다.
      const locks =
        !isStepUnlocked(step, NO_FACTS) &&
        !kindSpecific(step, 'locked') &&
        !DERIVED_LOCK_TEXT.includes(step)
      expect(english.has(`steps.${step}.locked`), step).toBe(locks)
      expect(korean.has(`steps.${step}.locked`), step).toBe(locks)
    }
  })

  /**
   * 잠김 이유의 글자 칸. 한글(호환 자모 포함)·가나·한자·전각 문장부호가 둘, 나머지(반각 가나 포함)가
   * 하나다. 아래 "글자 칸 셈은 넓은 글자를 둘로 센다"가 이 셈을 문다 — 범위 하나가 빠져도 위
   * 검사는 덜 세어 초록이 된다(0.33.3 최종 감사 D-diff C-1).
   */
  const LOCK_WIDE =
    /[\u1100-\u11ff\u3000-\u30ff\u3130-\u318f\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]/u
  const lockCells = (run: string): number =>
    [...run].reduce((sum, char) => sum + (LOCK_WIDE.test(char) ? 2 : 1), 0)

  /**
   * **잠김 이유는 끊을 자리 사이가 짧다** (docs/i18n.md 규칙 9). 대시보드의 셋째 칸은 `@md`
   * 경계에서 113px까지 좁아진다(브라우저 실측). 그보다 긴 덩어리는 칸을 넘어 왼쪽으로 자라
   * 가운데 칸의 할 일에 3px까지 붙었다 — 일본어의 `auto-phrase`는 문절에서 끊지만
   * `読み込んでください。`는 문절 하나라 안 접힌다(0.33.3).
   *
   * 열두 칸은 전각 여섯 자, `text-base`에서 96px이다. 끊는 자리는 공백과 폭 없는 공백뿐이다 —
   * `\s`는 줄을 안 끊는 NBSP까지 잡는다(D-diff C-3).
   *
   * **`tasks.lockedBy`는 넣을 수 있는 할 일 이름을 전부 넣어 잰다** — 뽑는 단계(`DERIVED_LOCK_TEXT`)가
   * 요구하는 사실의 이름이다(`stepRequires`·`factLabelKey`). 그 이름도 셋째 칸에 들어간다(D-diff C-2).
   */
  it('잠김 이유는 끊을 자리 사이가 열두 칸을 넘지 않는다', () => {
    const tooLong = [...LOCALE_MESSAGES].flatMap(([tag, messages]) => {
      const tasks = DERIVED_LOCK_TEXT.flatMap((step) =>
        stepRequires(step).flatMap((fact) =>
          DATA_TYPES.map((dataType) => messages.get(factLabelKey(fact, dataType)) ?? ''),
        ),
      )
      expect(tasks.length, tag).toBeGreaterThan(0)
      expect(tasks, tag).not.toContain('')
      return [...messages]
        .filter(([key]) => /^steps\..+\.locked$/.test(key) || key === 'tasks.lockedBy')
        .flatMap(([key, message]) =>
          (message.includes('{task}')
            ? tasks.map((task) => message.replace('{task}', task))
            : [message]
          )
            .flatMap((sentence) => sentence.split(/[ \u200b]/u))
            .filter((run) => lockCells(run) > 12)
            .map((run) => `${tag}:${key}: ${run}`),
        )
    })
    expect(tooLong).toEqual([])
  })

  it('글자 칸 셈은 넓은 글자를 둘로 센다', () => {
    expect([...'読み込んでください。'].map(lockCells)).toEqual(Array<number>(10).fill(2))
    expect(['ー', '（', '、', '가', 'ㅋ', 'ｱ', 'a', '1', '('].map(lockCells)).toEqual([
      2, 2, 2, 2, 2, 1, 1, 1, 1,
    ])
  })

  it('단계마다 무엇을 하는 곳인지가 있다', () => {
    // 작업 공간 머리가 이걸 쓴다 (architecture.md §8.9).
    for (const step of STEP_IDS) {
      const shared = !kindSpecific(step, 'purpose')
      expect(english.has(`steps.${step}.purpose`), step).toBe(shared)
      expect(korean.has(`steps.${step}.purpose`), step).toBe(shared)
    }
  })

  it('체크리스트 항목마다 문구가 있다 - 어느 기계학습 유형에서든', () => {
    // 여기가 비면 화면에 로케일 키가 그대로 뜬다.
    //
    // **유형을 전부 돈다.** 항목의 집합이 유형마다 다르므로(steps.ts의
    // FACTS_NOT_IN_TASK) 하나만 보면 다른 유형에서만 뜨는 항목을 놓친다. 지금은
    // 군집화가 빼기만 하지만 더하는 유형이 생기면 그때 이 검사가 잡는다.
    for (const taskType of TASK_TYPES) {
      for (const step of STEP_IDS) {
        for (const task of stepTasks(step, NO_FACTS, taskType)) {
          expect(english.has(`tasks.${task.key}`), `${taskType}.${task.key}`).toBe(true)
          expect(korean.has(`tasks.${task.key}`), `${taskType}.${task.key}`).toBe(true)
        }
      }
    }
  })

  it('steps에 단계가 아닌 키가 없다', () => {
    const declared = new Set<string>(STEP_IDS)
    const used = [...english.keys()]
      .filter((key) => key.startsWith('steps.'))
      .map((key) => key.slice('steps.'.length).split('.')[0] ?? '')
    expect([...new Set(used)].filter((key) => !declared.has(key))).toEqual([])
  })
})

describe('화면이 부르는 키가 로케일에 있다', () => {
  /** 정규식 안에 그대로 못 적는다 - 이 파일 자신이 검사 대상이라 조립 자리로 읽힌다. */
  const BACKTICK = String.fromCharCode(96)

  /**
   * **키를 옮기면 참조가 남는다.** 실제로 겪었다 — `preprocess.*`의 모델 쪽 문구를
   * `train.*`으로 옮겼는데 `ModelPicker`가 옛 키를 계속 불러서 화면에 `preprocess.tuning`이
   * 그대로 떴다. 위의 네임스페이스 검사는 "그 네임스페이스에 키가 하나라도 있는가"만
   * 보므로 이걸 못 잡는다.
   *
   * **정적으로 적힌 키만 본다.** `t(\`errors.${code}\`)` 같은 동적 조립은 여기서 확인할
   * 수 없고, 그쪽은 등록부와 로케일을 짝지어 보는 위의 검사들이 맡는다.
   *
   * **등록부가 받는 번역 함수 `translate`도 본다** (#38). 입력 방식·양식 출처의 등록부는 `vue`를 모르는
   * 층이라 `t`가 아니라 context로 받은 `translate('…')`로 부른다(`data/image/sources.ts`·
   * `project/portfolio-sources.ts`). `t(`만 보던 때는 그 키가 로케일에 없어도 여기가 조용했다 —
   * `data.image.source.*`가 실제로 세 로케일 어디에도 없는 채로 초록이었다.
   */
  function staticKeys(source: string): string[] {
    // t('a.b') / $t("a.b") / translate('a.b'). 점이 하나라도 있어야 네임스페이스가 있는 키다.
    return [...source.matchAll(/(?:\$?\bt|\btranslate)\(\s*['"]([\w.-]*\.[\w.-]+)['"]/g)].map(
      (match) => match[1] ?? '',
    )
  }

  it('검사기가 정적 키만 골라낸다', () => {
    expect(staticKeys("t('train.tuning')")).toEqual(['train.tuning'])
    expect(staticKeys("translate('portfolio.source.file')")).toEqual(['portfolio.source.file'])
    // 이름 끝이 `t`인 다른 함수는 아니다.
    expect(staticKeys("format('a.b')")).toEqual([])
    expect(staticKeys('t(`errors.${code}`)')).toEqual([])
    // 점이 없는 것은 네임스페이스가 아니다.
    expect(staticKeys("format('a')")).toEqual([])
  })

  it('지금 화면이 부르는 키가 전부 있다', () => {
    const missing: string[] = []
    for (const path of sourceFiles(SRC)) {
      for (const key of staticKeys(readFileSync(path, 'utf-8'))) {
        if (!english.has(key)) missing.push(`${path.slice(SRC.length + 1)}  ${key}`)
      }
    }
    expect(missing).toEqual([])
  })

  /**
   * **이름을 조립해 부르는 자리의 앞부분.** `t(`preprocess.${note}`)`처럼 뒤가 값으로
   * 채워지는 호출에서 **앞의 네임스페이스만** 본다.
   *
   * **여기가 잡는 것은 네임스페이스가 통째로 사라진 것뿐이다.** 이 검사만으로 부족하다는
   * 것을 실제로 확인했다 (2026-08-12) — `preprocess.notEncodable`을 `preprocess.tabular.*`로
   * 내리고 `ColumnPicker`의 조립 자리를 안 고쳤을 때, 앞부분 `preprocess.`에 다른 키가
   * 남아 있어서 **이 검사는 조용했다.** 그 자리를 잡는 것은 값 목록과 로케일을 짝지어
   * 보는 검사다 (위의 `FEATURE_NOTES`처럼).
   *
   * 그래도 두는 이유는, 네임스페이스를 통째로 옮기는 일이 지금 실제로 벌어지고 있고
   * 그때는 조립 자리가 소리 없이 빈 곳을 가리키기 때문이다.
   *
   * **뒤는 못 본다.** 값이 무엇이 될지는 여기서 모른다.
   */
  function dynamicPrefixes(source: string): string[] {
    const pattern = new RegExp(
      String.raw`\$?\bt\(\s*` + BACKTICK + String.raw`([\w.-]*\.)\$\{`,
      'g',
    )
    return [...source.matchAll(pattern)].map((match) => match[1] ?? '')
  }

  it('검사기가 조립 자리의 앞부분을 골라낸다', () => {
    expect(dynamicPrefixes('t(`errors.${code}`)')).toEqual(['errors.'])
    expect(dynamicPrefixes('t(`preprocess.tabular.${note}`)')).toEqual(['preprocess.tabular.'])
    // 앞이 통째로 값이면 볼 것이 없다.
    expect(dynamicPrefixes('t(`${key}`)')).toEqual([])
  })

  it('조립해 부르는 자리의 네임스페이스가 비어 있지 않다', () => {
    const keys = [...english.keys()]
    const empty: string[] = []
    for (const path of sourceFiles(SRC)) {
      for (const prefix of dynamicPrefixes(readFileSync(path, 'utf-8'))) {
        if (!keys.some((key) => key.startsWith(prefix))) {
          empty.push(`${path.slice(SRC.length + 1)}  ${prefix}`)
        }
      }
    }
    expect(empty).toEqual([])
  })

  /**
   * **아직 화면이 없는 기능의 어휘.** 여기 있는 것은 "안 쓰이는 것이 정상"이라는 선언이고,
   * 목록에 없는데 안 불리면 아래 검사가 실패한다.
   *
   * **지우지 않고 남기는 이유는 문구가 이미 정해졌기 때문이다.** 무결성 확인 화면과
   * 백엔드 큐는 어휘를 먼저 못 박아 둔 자리라(`docs/architecture.md`), 화면을 만들 때
   * 다시 짓게 하면 같은 것을 두 번 정하게 된다.
   *
   * **화면을 붙이는 사람이 여기서 자기 줄을 지운다.** 안 지워도 아무 일이 안 일어나는
   * 것이 이 목록의 유일한 약점이라, 줄마다 언제 지울 수 있는지를 적어 둔다.
   */
  const NOT_ON_SCREEN_YET: readonly string[] = [
    // 백엔드 큐의 단계. 자가호스팅 백엔드가 서면 상태 표시줄이 부른다.
    'stages.',
    // 나누기 방식의 이름. 요약이 아직 이 축을 안 보인다.
    'splitMethod.',
    // 프로젝트 정보 화면의 제목. 지금은 대화상자 안에 항목만 있다.
    'identity.title',
    // 포트폴리오 제출 상태. 게시글 모양이 정해지면 쓴다 (open-decisions.md #23).
    'project.done',
    'project.locked',
  ]

  /**
   * **아무 데서도 안 불리는 문장을 두지 않는다** (docs/i18n.md의 CI 목록).
   *
   * 위의 "부르는 키가 다 있는가"와 **반대 방향**이다. 화면이 바뀌면 참조만 사라지고
   * 문장은 두 언어에 그대로 남는다 — 실제로 15개가 그렇게 남아 있었고(2026-08-12에
   * 지웠다), 그중에는 **화면 설계가 바뀌어 못 쓰게 된 문장**과 **한 번도 안 쓰인
   * 문장**이 섞여 있었다. 아무도 못 보는데 번역 감사와 새 언어 추가에는 짐이 된다.
   */
  /**
   * 따옴표 안에 통째로 적힌 것 전부. **`t()` 안만 보면 안 된다** — 등록부가 키를 값으로
   * 들고 있고(`kinds.ts`의 `labelKey`·`stepText`), 토스트도 코드가 키를 넘긴다.
   * 키가 아닌 문자열(`'data.csv'`)은 로케일에 없으므로 저절로 걸러진다.
   */
  function literalKeys(source: string): string[] {
    return [...source.matchAll(/['"`]([A-Za-z][\w-]*(?:\.[\w-]+)+)['"`]/g)].map(
      (match) => match[1] ?? '',
    )
  }

  /**
   * 이름을 조립하는 자리의 앞부분 — **`t()` 안이 아닌 것까지 본다.** 키를 만들어
   * 돌려주는 함수가 있다(`ml/results.ts`의 `whereTrainedKeyOf`, `project/portfolio.ts`).
   * 그것까지 세지 않으면 멀쩡히 쓰이는 문장이 "안 불린다"로 잡힌다.
   */
  function builtPrefixes(source: string): string[] {
    const pattern = new RegExp(BACKTICK + String.raw`([A-Za-z][\w.-]*\.)\$\{`, 'g')
    return [...source.matchAll(pattern)].map((match) => match[1] ?? '')
  }

  it('아무 데서도 안 불리는 키가 없다', () => {
    const used = new Set<string>()
    const prefixes: string[] = [...NOT_ON_SCREEN_YET]
    for (const path of sourceFiles(SRC)) {
      const source = readFileSync(path, 'utf-8')
      for (const key of literalKeys(source)) used.add(key)
      prefixes.push(...builtPrefixes(source))
    }

    const orphans = [...english.keys()].filter(
      (key) => !used.has(key) && !prefixes.some((prefix) => key.startsWith(prefix)),
    )
    expect(orphans).toEqual([])
  })

  /**
   * **키를 조립해도 되는 자리.** 여기 적힌 앞부분만 조립할 수 있고, 다른 것이 새로
   * 생기면 아래 검사가 실패한다.
   *
   * **조립 자체가 나쁜 것이 아니다.** 값이 닫힌 집합이고 그 집합을 로케일과 짝지어 보는
   * 검사가 있으면, 값이 늘 때 문구가 빠진 것을 그 검사가 잡는다. 위험한 것은 **짝이
   * 없는 조립**이다 — 뒷부분이 실행 중 값이라 정적으로는 아무것도 확인할 수 없고,
   * 화면에는 키 문자열이 그대로 뜬다.
   *
   * **그 일이 실제로 일어났다** (2026-08-13). `steps.`는 세 자리를 다 짝지어 봤는데
   * 그중 둘을 종류 아래로 옮기면서 짝을 지웠고, 조립하는 코드는 그대로 남았다.
   * 그래서 목록을 **선언**으로 만든다 — 조립을 늘리는 사람이 짝도 함께 만들게.
   *
   * 각 줄 옆의 검사가 그 자리의 짝이다.
   */
  const PAIRED_PREFIXES: readonly string[] = [
    'algorithms.', // 등록부의 모델과 실행 방법마다 이름이 있다
    'runtimes.', //   〃
    'hyperparams.', // 손잡이마다 이름이 있다
    'taskTypes.', // 과제 유형마다 이름이 있고 남는 것이 없다
    'wizard.taskType.', //   〃 (마법사의 한 줄 설명)
    'tasks.', // 체크리스트 항목마다 문구가 있다
    'steps.', // 단계마다 탭에 쓸 이름이 있다 (label만 조립한다 - ui-rules가 나머지를 막는다)
    'errors.', // 공유 코드는 errors.* 에서 찾는다
    'client.', // 클라이언트 전용 코드는 client.* 에서 찾는다
    'execution.', // 실행 위치마다 이름이 있다
    'engineState.', // 무결성 어휘가 로케일과 양방향으로 일치한다
    'fileHash.', // 파일 전체와 엔트리 하나하나의 대조 결과 (점검 화면의 무결성 판)
    'entryHash.', //   〃
    'reproduction.', // 재실행 대조의 판정마다 문구가 있다 (점검 화면의 대조 판)
    'inspect.blocked.', // 대조를 막는 이유마다 문구가 있다 (`reproduceBlockers`)
    'modelOmission.', // 모델이 안 담긴 사유마다 문구가 있다 (위 어휘 짝 검사)
    'missingStrategy.', // 전처리 설정의 어휘가 로케일과 양방향으로 일치한다
    'missingHelp.', //     〃 (선택지마다의 설명. 아래 같은 검사가 개수까지 맞춘다)
    'scalingHelp.', //     〃
    'encodingHelp.', //    〃
    'scalingMethod.', //   〃
    'scalingBasis.', // 스케일링 방식마다 기준을 읽는 말이 있다 (none만 없다)
    'categoricalEncoding.', //   〃
    'data.charts.', // 시각화 도구마다 이름이 있고 남는 것이 없다
    'data.charts.blocked.', // 그림이 잠기는 이유마다 문구가 있고 남는 것이 없다
    'columnHelp.', // 마법사의 타깃·특성 스텝이 설명을 부른다 (`ColumnCards`의 `asking`)
    'columnKind.', // 열 자료형·내보내기 상태·언어·포트폴리오 문항마다 이름이 있다
    'save.', //   〃
    'language.', //   〃
    'dataTypes.', //   〃
    'inspect.deadline.', //   〃 (마감 판정, open-decisions.md 121)
    'portfolio.preset.', // 지원 언어마다 내장 양식 파일이 있다 (portfolio-preset.spec.ts)
    'metrics.', // 지표마다 이름과 설명이 있다
    'metricHelp.', //   〃
    'metricFormula.', // 수식은 있는 지표의 것만 있다
    'preprocess.tabular.', // 특성 참고 문구마다 문장이 있다 + 타깃 자료형 이유
    'preprocess.tabular.targetRule.', //   〃
  ]

  it('조립해 부르는 자리마다 짝이 있다', () => {
    const namespaces = new Set([...english.keys()].map((key) => key.split('.')[0] ?? ''))
    const composed = new Set<string>()
    for (const path of sourceFiles(SRC)) {
      for (const prefix of builtPrefixes(readFileSync(path, 'utf-8'))) {
        // 로케일 키가 아닌 것도 같은 모양이다 (`runs.experiments.${i}`는 파일 안 경로다).
        if (namespaces.has(prefix.split('.')[0] ?? '')) composed.add(prefix)
      }
    }
    expect(composed.size).toBeGreaterThan(0)
    expect([...composed].filter((prefix) => !PAIRED_PREFIXES.includes(prefix))).toEqual([])
  })
})

/**
 * **언어들이 나란히 말하는가.**
 *
 * 키 집합도 보간 변수도 같은데 **뜻만 갈릴 수 있다.** 실제로 갈렸다 - 사진 준비
 * 문구가 키 둘로 나뉘어 있었고, 한국어는 글자까지 같은데 영어만 `Preparing` /
 * `Preparing photos`로 갈려 있었다(2026-08-13에 키 하나로 합쳤다). **두 문장이 파일의
 * 다른 구역에 떨어져 있으면 사람은 못 본다** - 나란히 놓는 것이 검사가 할 일이다.
 *
 * 한 언어에서 같은 문장이 다른 언어에서 갈리면 둘 중 하나다. **한쪽만 고쳤거나**,
 * 애초에 다른 뜻인데 한 언어가 우연히 같은 말을 쓰는 것이다(`하지 않음`이 스케일링과
 * 인코딩 양쪽에 있는 것처럼). 뒤쪽은 정당하므로 목록에 적어 두고, **적는 행위가 곧
 * 언어들을 나란히 읽었다는 기록이다.**
 */
/**
 * 문구가 버튼을 이름으로 부르는 자리 — `값을 입력하고 [예측하기]를 누르면`.
 *
 * **버튼 이름이 바뀌면 이 인용이 조용히 거짓말이 된다.** 화면에는 없는 버튼을 누르라고
 * 말하게 되는데, 로케일 검사도 타입도 이것을 못 본다 — 실제로 영어 쪽이 있지도 않은
 * `[Clean up the data]`를 가리키고 있었다(2026-08-14).
 */
function quotedLabels(strings: ReadonlyMap<string, string>): [string, string][] {
  // 대괄호는 반각만 본다 — 일본어도 단추 이름을 `[...]`로 인용한다 (`docs/copy.md` §7.1).
  const found: [string, string][] = []
  for (const [key, text] of strings) {
    for (const match of text.matchAll(/\[([^[\]]+)\]/g)) {
      const quoted = match[1]
      if (quoted !== undefined) found.push([key, quoted])
    }
  }
  return found
}

describe('버튼을 이름으로 부르는 문구', () => {
  it('검사기가 없는 이름을 잡는다', () => {
    const strings = new Map([
      ['a', '[없는 버튼]을 누르세요.'],
      ['b', '있는 버튼'],
    ])
    const labels = new Set([...strings.values()])
    expect(quotedLabels(strings).filter(([, name]) => !labels.has(name))).toEqual([
      ['a', '없는 버튼'],
    ])
  })

  it('검사기가 대괄호가 없는 문구는 안 본다', () => {
    expect(quotedLabels(new Map([['a', '누르세요.']]))).toEqual([])
  })

  for (const [locale, strings] of LOCALE_MESSAGES) {
    it(`${locale}이 부르는 이름이 전부 로케일에 있다`, () => {
      const labels = new Set([...strings.values()])
      expect(quotedLabels(strings).filter(([, name]) => !labels.has(name))).toEqual([])
    })
  }

  /**
   * **전각 대괄호로 쓴 인용은 위 검사를 빠져나간다** (0.33.3 최종 감사 J-code C-4). 위 검사기는 반각
   * `[...]`만 보므로, `［없는 이름］`은 아무 검사에도 안 걸렸다. 인용은 반각으로만 쓴다(`docs/copy.md` §7.1).
   */
  it('단추 인용에 전각 대괄호를 쓰지 않는다', () => {
    const fullwidth = [...LOCALE_MESSAGES].flatMap(([locale, strings]) =>
      [...strings]
        .filter(([, text]) => /[\uff3b\uff3d]/u.test(text))
        .map(([key]) => `${locale}:${key}`),
    )
    expect(fullwidth).toEqual([])
  })
})

describe('언어들이 나란히 말한다', () => {
  /**
   * `same`에서 값이 같은데 `other`에서는 갈리는 키 묶음들.
   *
   * 값이 하나뿐인 키는 비교할 짝이 없으므로 보지 않는다.
   */
  function divergentTwins(
    same: ReadonlyMap<string, string>,
    other: ReadonlyMap<string, string>,
  ): readonly (readonly string[])[] {
    const byValue = new Map<string, string[]>()
    for (const [key, value] of same) {
      byValue.set(value, [...(byValue.get(value) ?? []), key])
    }
    return [...byValue.values()]
      .filter((keys) => keys.length > 1)
      .filter((keys) => new Set(keys.map((key) => other.get(key))).size > 1)
      .map((keys) => [...keys].sort())
      .sort((left, right) => (left[0] ?? '').localeCompare(right[0] ?? ''))
  }

  function fingerprint(keys: readonly string[]): string {
    return [...keys].sort().join(' + ')
  }

  /**
   * 갈려도 되는 묶음. **줄마다 왜 갈리는지가 있어야 한다.**
   *
   * 아래 `죽은 줄이 없다`가 이 목록을 지켜본다 - 문구를 고쳐서 더 이상 안 갈리는 줄은
   * 검사가 지우라고 말한다. 그래야 목록이 "예전에 한 번 봐줬다"의 무덤이 되지 않는다.
   */
  const ALLOWED: readonly (readonly string[])[] = [
    // 한국어는 세는 것을 앞 문장이 말해서 `{count}개` 하나로 되지만, 영어는 단위 낱말이
    // 붙고 복수형이 갈린다.
    ['meta.countUnit', 'preprocess.tabular.summaryFeatureUnit'],
    // 프로젝트 흐름도의 칩과 이름표 (`flow.*`). 한국어는 짧은 이름(`특성 {count}개`·`분류`)이 기존 문구와 같은 글자지만,
    // 영어의 이름표는 괄호 없이 이름 그대로이고 칩은 복수형이 갈린다(`{count} features`).
    ['flow.tabular.features', 'preprocess.tabular.summaryFeatureUnit'],
    ['flow.task.classification', 'taskTypes.classification'],
    ['flow.task.clustering', 'taskTypes.clustering'],
    ['flow.task.regression', 'taskTypes.regression'],
    // 한국어는 세는 것마다 단위가 다르다(`개`·`번`·`장`). 영어는 이름을 배지가 말하므로
    // 값 쪽에 붙일 낱말이 없어 셋 다 숫자만 남는다.
    ['meta.countUnit', 'meta.image.countUnit', 'results.experimentCount'],
    // 한국어의 `장`은 세는 단위라 이름 옆에서도 붙지만, 영어의 `photos`는 이름 그
    // 자체라 배지가 이미 말한 낱말이 된다. 혼자 서는 배지는 낱말이 있어야 하고
    // (`1001 photos`), 이름 옆의 값은 숫자만 남아야 한다 (`Photos 1001`).
    // 그리기 창의 "추가할 그림" 옆 수도 세는 단위 `장`이지만, 영어는 세는 것이 사진이 아니라
    // 그림이라 `drawings`다 (#38). 흐름도의 전체 데이터 카드도 혼자 서는 수라(파일 이름이 없다) 낱말이 있어야 한다
    // (`flow.image.count`, `28 photos`).
    ['data.image.sketch.trayCount', 'flow.image.count', 'meta.image.count', 'meta.image.countUnit'],
    /**
     * **아래 셋은 한 가지 이유다 — 한국어가 확인 버튼을 어미로 표시한다.**
     * 화면의 버튼은 명사(`삭제`·`해제`·`추가`)이고 대화상자의 확인 버튼은
     * `-하기`(`삭제하기`·`해제하기`·`추가하기`)다. 옛 문구도 전부 `-기`였다
     * (`지우고 바꾸기`·`다시 뽑기`).
     *
     * **영어에는 그 자리를 표시할 어미가 없다.** 명령형 하나가 버튼과 확인을 다
     * 덮으므로 여기서 짝이 모인다. 한국어 쪽을 영어에 맞춰 뭉개면 **어느 것이
     * 되돌릴 수 없는 확인인지가 화면에서 사라진다.**
     */
    [
      'portfolio.removeConfirm',
      'predict.image.remove',
      'predict.tabular.fileRemove',
      'preprocess.testImagesRemoveConfirm',
      'projects.delete',
      'results.deleteConfirm',
    ],
    ['preprocess.tabular.testDataRemove', 'preprocess.tabular.testDataRemoveConfirm'],
    // 그리기 창의 확인 단추는 코드 소유자가 `추가`로 정했다(#38, open-decisions.md 67 결정 5) —
    // 갈리는 것은 `-하기`인 테스트 사진 확인 하나다.
    ['data.image.sketch.add', 'preprocess.testImagesAttachConfirm', 'train.addModel'],
    // 레일의 단계 이름에는 줄바꿈 자리를 심어 두었다(`StepRail`). 같은 낱말이지만
    // 글자가 다르다.
    ['preprocess.tabular.effect', 'steps.preprocess.label'],
    // 영어 `None`이 셋을 덮는다. 한국어는 `하지 않음`(전처리를 안 한다)과
    // `없음`(값이 없다)이 다른 말이다.
    ['categoricalEncoding.none', 'meta.none', 'scalingMethod.none'],
    // 체크리스트 항목만 `~하기`다. 영어는 항목도 버튼도 명령형이라 같아진다.
    ['data.image.add', 'predict.image.add', 'tasks.image.datasetReady'],
    // 데이터 화면에서 지우는 것은 **고른 여러 장**이고 포트폴리오에서는 **그 한 장**이다.
    // 한국어는 수를 표시하지 않아 한 낱말로 모인다.
    ['data.image.deletePhotos', 'portfolio.removePhoto'],
    // 병기는 그 화면에서 처음 마주치는 자리에만 붙는다(docs/copy.md §2). 영어에는
    // 병기가 없으므로 짝이 하나로 모인다.
    ['meta.tabular.target', 'preprocess.tabular.roleTarget'],
    ['meta.taskType', 'train.taskTitle'],
    // 모델 선택 카드의 축 이름은 유형 축과 나란히 병기한다(코드 소유자 결정, 2026-12-17).
    ['inspect.model', 'predict.filterAlgorithms', 'results.model', 'train.pickModel'],
    // 한국어에 복수 표시가 없어 한 낱말로 모인다. 결과 화면의 배지는 **개수를 세는
    // 자리**(`Experiments 3`)라 복수이고, 예측 필터의 축 이름은 **무엇으로 거르는지**를
    // 가리키는 자리라 옆의 `Model`과 같이 단수다. **점검 요약의 줄은 세는 자리**라
    // 결과 화면과 같은 쪽이다 (2026-09-18).
    ['inspect.experiments', 'predict.filterExperiments', 'results.experiment'],
  ]

  /**
   * 일본어와 한국어 사이에서 갈려도 되는 묶음. `ALLOWED`와 같은 규칙이다 — 줄마다 이유가
   * 있고, 안 갈리게 된 줄은 아래 `죽은 줄이 없다`가 지우라고 말한다.
   *
   * **일본어를 영어가 아니라 한국어에 대는 이유**는 일본어가 한국어와 함께 읽혀 옮겨졌기
   * 때문이다(`docs/copy.md` §7). 영어와 대면 영어 쪽 사정(복수형·명령형)이 한 번 더 섞인다.
   */
  const ALLOWED_JA_KO: readonly (readonly string[])[] = [
    /**
     * **아래 넷은 한 가지 이유다 — 한국어는 확인 단추를 `-하기`로 표시하고, 일본어 단추는
     * 명사로 끝난다** (`docs/copy.md` §7.1 "단추·탭·메뉴는 명사로 끝낸다"). 화면의 단추와
     * 대화상자의 확인 단추가 일본어에서 한 낱말(`削除`·`解除`·`追加`·`適用`)로 모인다.
     */
    [
      'portfolio.removeConfirm',
      'predict.image.remove',
      'predict.tabular.fileRemove',
      'preprocess.testImagesRemoveConfirm',
      'projects.delete',
      'results.deleteConfirm',
    ],
    ['preprocess.tabular.testDataRemove', 'preprocess.tabular.testDataRemoveConfirm'],
    // 그리기 창의 확인 단추 `추가`도 같은 `追加`다(`ALLOWED`의 같은 줄).
    ['data.image.sketch.add', 'preprocess.testImagesAttachConfirm', 'train.addModel'],
    [
      'data.charts.histogram.binApply',
      'preprocess.columnEncoding.apply',
      'preprocess.tabular.testDataAttachConfirm',
    ],
    // 일본어 `なし`가 셋을 덮는다 — 영어 `None`과 같은 이유다(`ALLOWED`의 같은 줄).
    // 한국어는 `하지 않음`(전처리를 안 한다)과 `없음`(값이 없다)이 다른 말이다.
    ['categoricalEncoding.none', 'meta.none', 'scalingMethod.none'],
    // 한국어는 프로젝트 파일의 `제목`과 목록의 `이름`을 가르지만 일본어는 `プロジェクト名`
    // 하나다. 점검 화면에서 옆에 서는 학생 이름은 `氏名`이라 겹치지 않는다.
    ['inspect.projectName', 'projects.name'],
    // 한국어는 두 화면에서 동사만 달리 골랐고(`사용되는`·`들어가는`) 뜻은 같다.
    // 일본어는 같은 뜻을 같은 말로 적었다.
    ['meta.tabular.usableFeatures', 'preprocess.tabular.summaryFeatures'],
    // 한국어 `실제 값`·`예측한 값`은 분류의 답과 회귀의 답을 함께 덮는다. 일본어는 분류의
    // 답을 `クラス`, 회귀의 답을 `実測値`·`予測値`로 가른다 (`docs/copy.md` §7.3).
    ['results.actual', 'results.cellActual', 'results.regression.axisActual'],
    ['results.cellPredicted', 'results.regression.axisPredicted'],
  ]

  /**
   * **나란히 대는 짝.** 짝마다 양방향으로 본다 — 한쪽에서 같은 문장이 다른 쪽에서 갈리는가.
   * 로케일이 늘면 아래 `모든 로케일이 어느 짝에든 든다`가 짝을 하나 더 세우라고 말한다.
   */
  const PAIRS = [
    { left: 'ko', right: 'en', allowed: ALLOWED },
    { left: 'ja', right: 'ko', allowed: ALLOWED_JA_KO },
  ] as const

  /** 한 짝에서 갈리는 묶음 전부. 양방향을 합친다. */
  function twinsOf(left: string, right: string): readonly (readonly string[])[] {
    const one = messagesOf(left)
    const other = messagesOf(right)
    return [...divergentTwins(one, other), ...divergentTwins(other, one)]
  }

  it('모든 로케일이 어느 짝에든 든다', () => {
    const paired = new Set<string>(PAIRS.flatMap((pair) => [pair.left, pair.right]))
    expect(LOCALE_TAGS.filter((tag) => !paired.has(tag))).toEqual([])
  })

  it('검사기가 한쪽만 고쳐진 묶음을 잡는다', () => {
    const same = new Map([
      ['a', '사진 준비 중'],
      ['b', '사진 준비 중'],
    ])
    const other = new Map([
      ['a', 'Preparing'],
      ['b', 'Preparing photos'],
    ])
    expect(divergentTwins(same, other)).toEqual([['a', 'b']])
  })

  it('검사기가 양쪽 다 같은 묶음은 안 잡는다', () => {
    const same = new Map([
      ['a', '완료'],
      ['b', '완료'],
    ])
    const other = new Map([
      ['a', 'Done'],
      ['b', 'Done'],
    ])
    expect(divergentTwins(same, other)).toEqual([])
  })

  it('검사기가 짝 없는 키는 안 본다 - 비교할 것이 없다', () => {
    const same = new Map([
      ['a', '하나'],
      ['b', '둘'],
    ])
    const other = new Map([
      ['a', 'One'],
      ['b', 'Two'],
    ])
    expect(divergentTwins(same, other)).toEqual([])
  })

  for (const { left, right, allowed } of PAIRS) {
    it(`${left}↔${right}: 허용 목록 밖에서 갈리는 묶음이 없다`, () => {
      const known = new Set(allowed.map(fingerprint))
      const unexpected = twinsOf(left, right).filter((keys) => !known.has(fingerprint(keys)))
      expect(unexpected).toEqual([])
    })

    it(`${left}↔${right}: 허용 목록에 죽은 줄이 없다`, () => {
      const live = new Set(twinsOf(left, right).map(fingerprint))
      expect(allowed.map(fingerprint).filter((entry) => !live.has(entry))).toEqual([])
    })
  }
})

/**
 * **번역이 빠진 값이 없다.**
 *
 * 키를 새로 만들 때 두 파일에 같은 문장을 넣어 두고 한쪽을 나중에 고치려다 잊는다.
 * 키 집합 검사도 보간 변수 검사도 이것을 못 본다 - 값이 멀쩡히 들어 있기 때문이다.
 * 실제로 `project.done`과 `project.locked`가 한국어 파일에서 `Done`·`Locked`인 채로
 * 남아 있었다. **아직 화면에 안 뜨는 문장이라 아무도 못 봤다.**
 */
describe('번역이 빠진 값이 없다', () => {
  /** 자리표시자와 기호만으로 이루어진 값. 번역할 낱말이 애초에 없다. */
  function hasWords(message: string): boolean {
    return /[A-Za-z]/.test(message.replaceAll(/\{\w+\}/g, ''))
  }

  /** 로케일마다 그 언어의 글자. 앱 밖의 공개 페이지도 같은 표로 재므로 픽스처에 있다. */
  const SCRIPTS = LOCALE_SCRIPTS

  /** 그 언어의 글자가 없어도 되는 자리. **줄마다 왜인지 적는다.** */
  const NOT_TRANSLATED: readonly string[] = [
    // 제품 이름. 언어를 가리지 않는다.
    'app.name',
    // 언어 이름은 그 언어로 적는다 - 한국어 화면에서도 English를 찾을 수 있어야 한다.
    'language.en',
    'language.ko',
    'language.ja',
    // 서비스 이름. `ml.js`·`scikit-learn`을 로마자로 적는 것과 같다 (`runtimes.*`).
    'legal.source',
  ]

  /**
   * **새 언어는 그대로 뚫린다** (`docs/cases/i18n.md`) — 영어를 채운 파일은 키도 변수도 맞아서
   * 아무 검사에도 안 걸린다. 그래서 로케일 파일이 늘면 여기서 그 언어의 글자를 적으라고 운다.
   */
  it('모든 로케일이 그 언어의 글자를 밝힌다', () => {
    expect(Object.keys(SCRIPTS).sort()).toEqual([...LOCALE_TAGS].sort())
  })

  for (const tag of LOCALE_TAGS) {
    const own = SCRIPTS[tag] ?? null
    const foreign = Object.entries(SCRIPTS).flatMap(([other, script]) =>
      other !== tag && script !== null && script !== own ? [script] : [],
    )
    const messages = [...messagesOf(tag)].filter(([key]) => !NOT_TRANSLATED.includes(key))

    if (own !== null) {
      it(`${tag} 값에 그 언어의 글자가 있다`, () => {
        const missing = messages
          .filter(([, value]) => hasWords(value) && !own.test(value))
          .map(([key]) => key)
        expect(missing).toEqual([])
      })
    }

    it(`${tag} 값에 다른 로케일의 글자가 없다`, () => {
      const leftover = messages
        .filter(([, value]) => foreign.some((script) => script.test(value)))
        .map(([key]) => key)
      expect(leftover).toEqual([])
    })
  }

  it('검사기가 다른 로케일의 글자를 잡는다 - 한국어로 남은 일본어 값', () => {
    const ja = SCRIPTS.ja ?? null
    const ko = SCRIPTS.ko ?? null
    expect(ko?.test('学習中です。')).toBe(false)
    expect(ko?.test('학습 중')).toBe(true)
    expect(ja?.test('学習中')).toBe(true)
    expect(ja?.test('Training')).toBe(false)
  })

  it('검사기가 기호와 자리표시자만 남은 값은 안 잡는다', () => {
    expect(hasWords('{min} ~ {max}')).toBe(false)
    expect(hasWords('{algorithm} · {runtime}')).toBe(false)
    expect(hasWords('Done')).toBe(true)
  })
})

/**
 * **수렴하지 않았다는 경고는 스케일링을 가리킨다** (2026-08-31).
 *
 * `LOGISTIC_NOT_CONVERGED`가 `maxIter`를 늘리라고만 말하고 있었다. 실물 `.mlpx`에서
 * 그 처방이 **막다른 길**이었다 — 기압(986~1033)과 기온(−19.6~36.3)이 함께 있는
 * 3,652행에서 반복을 20배(20,000회)로 늘려도 기울기가 소수점까지 같았고, 눈금의 위쪽
 * 끝(1000)을 넘겨 3000을 넣은 run은 `HYPERPARAM_OUT_OF_RANGE`로 실패했다. 표준화하면
 * 같은 데이터가 41회·11밀리초에 수렴한다
 * (`open-decisions.md` "로지스틱 회귀 솔버를 sklearn과 같은 구조로 바꾼다"의 "실물이
 * 꺼낸 것").
 *
 * **세 경고를 함께 본다.** SVM·K-평균은 처음부터 스케일링을 말하고 있었고, 로지스틱만
 * 빠져 있었다 — 한 자리만 고치고 이웃을 안 보면 다음에 또 갈린다.
 *
 * **그런데 이름으로 세면 안 된다** (2026-09-03). 이 검사는 `_NOT_CONVERGED`로 끝나는
 * 코드를 전부 훑고 있었고, 그러면 **처방이 다른 새 코드가 들어와도 조용히 이 규칙을
 * 뒤집어쓴다.** 실제로 인공신경망 회귀가 그랬다 — 같은 조건인데 **스케일링을 켜면
 * 되레 나빠진다**(같은 데이터에서 R² −0.20 → −10.2 실측, 분류는 0.40 → 1.00).
 * 그래서 **처방이 실제로 스케일링인 것만 이름을 적는다.**
 */
describe('수렴 경고는 전처리 스케일링을 가리킨다', () => {
  /**
   * **손으로 적은 목록이다.** 여기 이름이 있다는 것은 *"이 코드에서 스케일링이 답이라는
   * 것을 재 봤다"*는 뜻이고, 재 보지 않은 코드가 이름 모양만으로 끼어들지 못하게 한다.
   */
  const SCALING_HELPS = [
    'SVM_NOT_CONVERGED',
    'LOGISTIC_NOT_CONVERGED',
    'KMEANS_NOT_CONVERGED',
    'NEURAL_NOT_CONVERGED',
  ] as const

  /** 스케일링이 답이 **아닌** 수렴 경고. 문구가 그것을 권하면 막다른 길이 된다. */
  const SCALING_HURTS = ['NEURAL_REGRESSION_NOT_CONVERGED'] as const

  it('수렴 경고가 둘 중 한 목록에 반드시 든다', () => {
    // **새 엔진이 같은 종류의 경고를 들고 오면 여기서 멈춘다** — 그때 물어야 하는 것은
    // "이 코드에서 스케일링이 답인가"이고, 그건 재 봐야 아는 것이다.
    const named: readonly string[] = [...SCALING_HELPS, ...SCALING_HURTS]
    const unplaced = CLIENT_WARNING_CODES.filter(
      (code) => code.endsWith('_NOT_CONVERGED') && !named.includes(code),
    )
    expect(unplaced, 'measure whether scaling is the fix, then add it to a list').toEqual([])
    expect(named.length).toBe(5)
  })

  /**
   * 로케일마다 그 두 낱말. **버튼 이름이 아니라 낱말이라 로케일에서 읽을 수 없다** — 그래서
   * 여기 적고, 로케일이 늘면 아래 `모든 로케일이 낱말을 밝힌다`가 한 줄을 요구한다.
   * 일본어는 `docs/copy.md` §7.3 용어표의 `スケーリング`이다.
   */
  const WORDS: Readonly<Record<string, { readonly scaling: string; readonly lossCurve: string }>> =
    {
      en: { scaling: 'Scaling', lossCurve: 'loss curve' },
      ko: { scaling: '스케일링', lossCurve: '손실 곡선' },
      ja: { scaling: 'スケーリング', lossCurve: '損失曲線' },
    }

  it('모든 로케일이 낱말을 밝힌다', () => {
    expect(Object.keys(WORDS).sort()).toEqual([...LOCALE_TAGS].sort())
  })

  for (const [tag, words] of Object.entries(WORDS)) {
    it(`${tag}이 스케일링을 말한다`, () => {
      const messages = messagesOf(tag)
      const silent = SCALING_HELPS.filter(
        (code) => !(messages.get(`client.${code}`) ?? '').includes(words.scaling),
      )
      expect(silent).toEqual([])
    })

    /**
     * **권하지 않는 것까지 못 박는다.** 안 그러면 다음 사람이 "이웃과 같은 문장을 쓰자"고
     * 스케일링을 넣고, 그 문장은 실측과 반대다.
     */
    it(`${tag}의 회귀 쪽은 스케일링을 권하지 않고 손실 곡선을 가리킨다`, () => {
      const messages = messagesOf(tag)
      for (const code of SCALING_HURTS) {
        const message = messages.get(`client.${code}`) ?? ''
        expect(message, code).not.toContain(words.scaling)
        expect(message, code).toContain(words.lossCurve)
      }
    })
  }
})

/**
 * **`C`는 규제 강도의 역수라고 말한다** (`docs/cases/terms.md` "규제 강도의 역수 (C)").
 *
 * 이름이 `규제 강도(C)`였던 동안 수렴 경고의 "C를 낮추면"이 학생에게 "규제를 약하게"로
 * 읽혔다 — 실제로는 규제를 강하게 하는 처방이다. 이름만으로 방향이 서야 한다.
 */
describe('C는 규제 강도의 역수라고 말한다', () => {
  /** 로케일마다 "역수"를 말하는 낱말. sklearn의 "Inverse of regularization strength"다. */
  const INVERSE: Readonly<Record<string, string>> = {
    en: 'Inverse of regularization strength',
    ko: '규제 강도의 역수',
    ja: '正則化の強さの逆数',
  }

  it('모든 로케일이 낱말을 밝힌다', () => {
    expect(Object.keys(INVERSE).sort()).toEqual([...LOCALE_TAGS].sort())
  })

  for (const [tag, word] of Object.entries(INVERSE)) {
    it(`${tag}의 C 이름이 역수를 말한다`, () => {
      expect(messagesOf(tag).get('hyperparams.C') ?? '').toContain(word)
    })
  }
})

/**
 * 상한이 막았으면 푸는 자리를 함께 말한다 (`copy.md` §5).
 *
 * **이름이 실재하는지는 위 `버튼을 이름으로 부르는 문구`가 이미 본다** — 여기가 보는 것은
 * 그 말을 **하고 있는가**다. 문장을 다듬다 절이 빠지면 학생은 다시 있는 길을 모른 채
 * 데이터를 줄인다 (2026-09-22).
 *
 * **위치(`화면 오른쪽 하단`)가 맞는지는 이 스펙도 다른 무엇도 못 본다.** CSS 뒤에 있고,
 * 그 자리에 글자 없는 아이콘이 둘이다 — **사람 확인이다** (`copy.md` §5).
 */
describe('상한이 막으면 푸는 자리를 함께 말한다', () => {
  /**
   * **손으로 적은 목록이다.** 여기 이름이 있다는 것은 둘을 확인했다는 뜻이다 —
   * ① `limits-switch.ts`가 그 상한을 푼다 ② 그 상한이 학생의 다음 걸음을 막는다.
   *
   * **닮았지만 안 드는 것이 있다.** 히스토그램 구간 수·모델 예산은 스위치가 안 풀고,
   * 기기의 남은 공간과 서버 상한은 우리 것이 아니며, 산점도 표본은 막지 않고 줄이기만
   * 한다. 모양만 보고 여기 끼워 넣으면 **누르면 풀린다고 거짓말을 한다.**
   */
  const RELEASABLE = [
    'DATASET_TOO_MANY_ROWS',
    'DATASET_TOO_MANY_COLUMNS',
    'IMAGE_TOO_MANY_PHOTOS',
    'PORTFOLIO_TOO_LARGE',
    'DATASET_TOO_LARGE_FOR_BROWSER',
    'IMAGE_TOO_LARGE_FOR_BROWSER',
  ] as const

  for (const [locale, strings] of LOCALE_MESSAGES) {
    it(`${locale}이 여섯 곳에서 [상한 해제]를 부른다`, () => {
      // **버튼의 이름을 여기에 다시 쓰지 않는다.** 로케일에서 읽어야 이름을 바꿨을 때
      // 이 스펙이 함께 따라간다 — 박아 두면 이름이 갈린 것을 못 본다.
      const label = strings.get('shell.limitsRelease') ?? ''
      expect(label).not.toBe('')

      const silent = RELEASABLE.filter(
        (code) => !(strings.get(errorMessageKey(code)) ?? '').includes(`[${label}]`),
      )
      expect(silent, 'name the release switch in messages the switch can lift').toEqual([])
    })
  }
})

/**
 * **판정하지 못한 CSV의 문구는 할 일을 말한다** (`open-decisions.md` 102, `copy.md` §5).
 *
 * 할 일은 엑셀의 "CSV UTF-8"로 다시 저장하는 것이다. 메뉴 이름은 언어판마다 다르게 옮겨지지만
 * `CSV UTF-8`이라는 글자는 언어마다 같다 — 그래서 그 글자만 본다. 문장을 다듬다 그 절이 빠지면
 * 학생은 "읽지 못했다"만 듣고 할 수 있는 일이 없다. 메뉴 이름의 나머지(괄호 안)가 그 언어판의
 * 엑셀과 글자 그대로 같은지는 **사람 확인이다**.
 */
describe('판정하지 못한 CSV의 문구가 다시 저장할 형식을 말한다', () => {
  for (const [locale, strings] of LOCALE_MESSAGES) {
    it(`${locale}의 DATASET_ENCODING_UNKNOWN이 CSV UTF-8을 말한다`, () => {
      const message = strings.get(errorMessageKey('DATASET_ENCODING_UNKNOWN')) ?? ''
      expect(message, 'tell the student to re-save as CSV UTF-8').toContain('CSV UTF-8')
    })
  }
})
