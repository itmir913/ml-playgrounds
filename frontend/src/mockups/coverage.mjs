// 목업 요소 대조 (#52). 앱 코드도 CI 검사도 아니다 — 목업이 기존 화면의 요소를 하나도 빼지 않았는지
// 기계적으로 센다.
//
// 기준: 실제 화면 파일(뷰 + 그 하위 폴더 + 화면이 쓰는 공용 컴포넌트)에 나오는 로케일 키 전부.
//   - t('a.b')            → 키 'a.b'
//   - t(`a.b.${x}`)        → 접두 'a.b.*' (목업에 같은 접두로 시작하는 키가 하나라도 있으면 덮인 것)
//   - <TermPopover ...>    → 용어 설명 (i)의 수
// 목업 파일에 같은 키 문자열이 나오면 덮인 것이다. 일부러 빼는 키는 coverage-exclude.json에
// 이유와 함께 적는다 — 이유 없는 제외는 없다.
//
// 실행: node src/mockups/coverage.mjs [screen]   (frontend 폴더에서)

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const here = dirname(fileURLToPath(import.meta.url))
const src = join(here, '..')

/** 화면 → 실제 파일들과 목업 파일들 */
const SCREENS = {
  welcome: { real: ['views/WelcomeView.vue'], mock: ['mockups/WelcomeMockup.vue'] },
  dashboard: {
    real: ['views/ProjectHomeView.vue', 'components/ProjectSummary.vue', 'components/summary'],
    mock: ['mockups/DashboardMockup.vue'],
  },
  data: {
    real: ['views/DataView.vue', 'views/data'],
    mock: ['mockups/StepsMockup.vue', 'mockups/DataImageMockup.vue'],
  },
  preprocess: {
    real: ['views/PreprocessView.vue', 'views/preprocess'],
    mock: ['mockups/StepsMockup.vue', 'mockups/PreprocessImageMockup.vue'],
  },
  train: {
    real: ['views/TrainView.vue', 'views/train'],
    mock: ['mockups/StepsMockup.vue', 'mockups/TrainImageMockup.vue'],
  },
  results: {
    real: ['views/ResultsView.vue', 'views/results'],
    mock: ['mockups/ResultsMockup.vue', 'mockups/MockChangeList.vue'],
  },
  predict: {
    real: ['views/PredictView.vue', 'views/predict'],
    mock: [
      'mockups/PredictMockup.vue',
      'mockups/MockAnswerList.vue',
      'mockups/MockPredictFilters.vue',
    ],
  },
  portfolio: {
    real: ['views/PortfolioView.vue', 'views/portfolio'],
    mock: ['mockups/PortfolioMockup.vue'],
  },
  inspect: {
    real: [
      'views/InspectView.vue',
      'views/inspect',
      'components/ProjectSummary.vue',
      'components/summary',
    ],
    // 요약은 목업이 실제 ProjectSummary를 가짜 파일로 그린다 — 그 부품이 목업 쪽 요소다.
    mock: [
      'mockups/InspectMockup.vue',
      'mockups/MockChangeList.vue',
      'components/ProjectSummary.vue',
      'components/summary',
    ],
  },
}

function files(rel) {
  const p = join(src, rel)
  if (!existsSync(p)) return []
  if (statSync(p).isFile()) return [p]
  return readdirSync(p, { recursive: true })
    .map((f) => join(p, String(f)))
    .filter((f) => /\.(vue|ts)$/.test(f) && statSync(f).isFile())
}

/**
 * 화면이 다른 화면 폴더의 부품을 빌려 쓰면(예: 예측이 data/ImageSourceMenu) 그것도 그 화면의 요소다.
 * views/ 아래 .vue를 import로 따라간다. 공용 components/는 따라가지 않는다 — 셸 부품까지 세게 된다.
 */
function withImports(paths) {
  const seen = new Set(paths)
  const queue = [...paths]
  while (queue.length) {
    const f = queue.pop()
    const text = readFileSync(f, 'utf8')
    for (const m of text.matchAll(/from\s+'(@\/views\/[^']+\.vue|\.{1,2}\/[^']+\.vue)'/g)) {
      const p = m[1].startsWith('@/') ? join(src, m[1].slice(2)) : join(dirname(f), m[1])
      if (existsSync(p) && !seen.has(p)) {
        seen.add(p)
        queue.push(p)
      }
    }
  }
  return [...seen]
}

/** 로케일에 실재하는 키 전부(ko.json을 펼친 것). `t(변수)`로 쓰이는 키를 문자열 리터럴에서 찾을 때 쓴다. */
const LOCALE_KEYS = new Set()
;(function flatten(obj, pre) {
  for (const [k, v] of Object.entries(obj)) {
    const key = pre ? `${pre}.${k}` : k
    if (v && typeof v === 'object') flatten(v, key)
    else LOCALE_KEYS.add(key)
  }
})(JSON.parse(readFileSync(join(src, 'locales/ko.json'), 'utf8')), '')

/** i번째 글자가 아직 닫히지 않은 <th> 안인가 — (i)가 표 머리글에 붙어 있는지 본다. */
function insideTh(text, i) {
  return text.lastIndexOf('<th', i) > text.lastIndexOf('</th>', i)
}

function scan(paths) {
  const keys = new Set()
  const prefixes = new Set()
  let terms = 0
  let termsInTh = 0
  let popovers = 0
  for (const f of paths) {
    const text = readFileSync(f, 'utf8')
    for (const m of text.matchAll(/\bt\(\s*'([A-Za-z0-9_.]+)'/g)) keys.add(m[1])
    // t(변수)의 변수는 대개 표나 등록부의 문자열 리터럴이다 — 로케일에 실재하는 키와 같은 리터럴은 키로 센다.
    for (const m of text.matchAll(/['"]([A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+)['"]/g)) {
      if (LOCALE_KEYS.has(m[1])) keys.add(m[1])
    }
    for (const m of text.matchAll(/\bt\(\s*`([A-Za-z0-9_.]+)\.\$\{/g)) prefixes.add(m[1] + '.')
    for (const m of text.matchAll(/<TermPopover\b/g)) {
      terms += 1
      if (insideTh(text, m.index)) termsInTh += 1
    }
    popovers += (text.match(/<AppPopover\b/g) ?? []).length
  }
  return { keys, prefixes, terms, termsInTh, popovers }
}

// 제외 목록: coverage-exclude/<screen>.<누가>.json = { "키": "이유", "접두.*": "이유" }. 여럿이면 합친다.
const exclude = {}
const exDir = join(here, 'coverage-exclude')
if (existsSync(exDir)) {
  for (const f of readdirSync(exDir)) {
    const screen = f.split('.')[0]
    exclude[screen] = { ...exclude[screen], ...JSON.parse(readFileSync(join(exDir, f), 'utf8')) }
  }
}
for (const [screen, ex] of Object.entries(exclude)) {
  for (const [k, why] of Object.entries(ex)) {
    if (typeof why !== 'string' || why.trim().length < 4) {
      console.log(`BAD  ${screen}: 제외 '${k}'에 이유가 없다`)
      process.exitCode = 1
    }
  }
}

// 템플릿이 깨지면 문자열 대조는 그래도 초록이다 — 화면이 죽은 채 OK가 났다(감사). 목업 .vue를 전부 파싱한다.
{
  const { parse, compileTemplate } = createRequire(import.meta.url)('vue/compiler-sfc')
  for (const f of readdirSync(here).filter((f) => f.endsWith('.vue'))) {
    const { descriptor, errors: parsed } = parse(readFileSync(join(here, f), 'utf8'))
    // parse는 v-if 사슬이 끊긴 것(v-else-if has no adjacent v-if)을 못 잡는다 — 템플릿까지 컴파일한다.
    const compiled = descriptor.template
      ? compileTemplate({ source: descriptor.template.content, filename: f, id: f }).errors
      : []
    const errors = [...parsed, ...compiled.map((e) => (typeof e === 'string' ? { message: e } : e))]
    if (errors.length) {
      console.log(
        `BAD  ${f}: ${errors.map((e) => `${e.message} @${e.loc?.start.line}`).join('; ')}`,
      )
      process.exitCode = 1
    }
  }
}

// 같은 사실은 모든 단계·경로에서 같은 키·같은 단위다(소유자: 전처리 숫자 칸과 학습 숫자 칸의 문구가 갈렸다).
// (1) 숫자 칸(data-kind="fact")의 dt 키끼리 한국어 문구가 같으면 갈림이다 — 하나로 모은다.
// (2) 값 뒤에 단위 리터럴(개·행·장·칸)을 붙이지 않는다 — 단위는 로케일 키(meta.countUnit 등)로만.
{
  const ko = {}
  ;(function flatten(obj, pre) {
    for (const [k, v] of Object.entries(obj)) {
      const key = pre ? `${pre}.${k}` : k
      if (v && typeof v === 'object') flatten(v, key)
      else ko[key] = String(v)
    }
  })(JSON.parse(readFileSync(join(src, 'locales/ko.json'), 'utf8')), '')
  const byText = new Map()
  for (const f of readdirSync(here).filter((f) => f.endsWith('.vue'))) {
    const text = readFileSync(join(here, f), 'utf8')
    for (const m of text.matchAll(
      /data-kind="fact"[^>]*>\s*<dt[^>]*>\{\{\s*t\('([A-Za-z0-9_.]+)'/g,
    )) {
      const said = ko[m[1]]
      if (said === undefined) continue
      if (!byText.has(said)) byText.set(said, new Set())
      byText.get(said).add(m[1])
    }
    // 값 칸(<dd>) 안만 본다 — 목업 상태 띠의 단추('프로젝트 N개')는 예외다.
    for (const m of text.matchAll(/<dd\b[^>]*>[^<]*\}\}\s*(개|행|장|칸)\s*</g)) {
      const line = text.slice(0, m.index).split('\n').length
      console.log(`BAD  ${f}:${line}: 단위 리터럴 '${m[1]}' — 로케일 단위 키를 써라`)
      process.exitCode = 1
    }
  }
  // 앱이 이미 두 키에 같은 문구를 둔 것 — 목업이 고칠 수 없다(앱 로케일 정리 몫). 이유 없는 항목은 두지 않는다.
  const appSplit = {
    'meta.algorithms|train.chosenTitle':
      '대시보드 요약(ProjectSummary)과 학습의 선택한 모델 제목(ChosenModels)이 앱에서 따로 쓰고, 학습 목업은 coverage상 train.chosenTitle이 필요하다',
  }
  for (const [said, keys] of byText) {
    if (keys.size > 1 && !appSplit[[...keys].sort().join('|')]) {
      console.log(`BAD  숫자 칸 '${said}'가 키 여럿으로 갈린다: ${[...keys].join(', ')}`)
      process.exitCode = 1
    }
  }
}

const only = process.argv.slice(2).find((a) => !a.startsWith('-'))
let failed = false
for (const [name, cfg] of Object.entries(SCREENS)) {
  if (only && only !== name) continue
  const real = scan(withImports(cfg.real.flatMap(files)))
  // 목업이 실제 부품을 import해 그리면 그 부품의 키도 목업이 덮은 것이다
  const mockPaths = withImports(cfg.mock.flatMap(files))
  const mockText = mockPaths.map((f) => readFileSync(f, 'utf8')).join('\n')
  const mock = scan(mockPaths)
  const ex = exclude[name] ?? {}
  // 목업이 동적 키(t(`a.b.${x}`))로 쓰는 접두 아래의 키는 덮인 것으로 본다 — 같은 묶음을 값마다 돈다.
  const missing = [...real.keys].filter(
    (k) =>
      !mockText.includes(`'${k}'`) &&
      ![...mock.prefixes].some((p) => k.startsWith(p)) &&
      !(k in ex),
  )
  const missingPrefix = [...real.prefixes].filter(
    (p) => !mockText.includes(`'${p}`) && !mockText.includes(`\`${p}`) && !(p + '*' in ex),
  )
  const termGap = Math.max(0, real.terms - mock.terms)
  // (i)의 자리: 실제가 표 머리글(<th>)에 단 (i)는 목업에서도 머리글에 있어야 한다(소유자 결정).
  const thGap = Math.max(0, real.termsInTh - mock.termsInTh)
  // 팝오버: 실제의 AppPopover는 목업에서도 AppPopover거나, 이유와 함께 제외한다("AppPopover": "이유").
  const popGap = 'AppPopover' in ex ? 0 : Math.max(0, real.popovers - mock.popovers)
  const ok =
    missing.length === 0 &&
    missingPrefix.length === 0 &&
    termGap === 0 &&
    thGap === 0 &&
    popGap === 0 &&
    mockPaths.length > 0
  if (!ok) failed = true
  console.log(
    `${ok ? 'OK  ' : 'MISS'} ${name}: keys ${real.keys.size - missing.length}/${real.keys.size}, ` +
      `prefixes ${real.prefixes.size - missingPrefix.length}/${real.prefixes.size}, ` +
      `(i) ${mock.terms}/${real.terms}, (i)@th ${mock.termsInTh}/${real.termsInTh}, ` +
      `popover ${mock.popovers}/${real.popovers}, excluded ${Object.keys(ex).length}` +
      (mockPaths.length ? '' : ' — no mockup file'),
  )
  if (!ok && (only || process.argv.includes('-v'))) {
    for (const k of missing) console.log(`     - ${k}`)
    for (const p of missingPrefix) console.log(`     - ${p}*`)
  }
}
process.exit(failed || process.exitCode ? 1 : 0)
