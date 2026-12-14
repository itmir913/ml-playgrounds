// 목업 배치 측정 러너 (#52). 개발 서버(5173)가 떠 있어야 한다. 앱 코드도 CI도 아니다.
//
//   node src/mockups/probe-run.mjs [출력.json]        (frontend 폴더에서)
//   일부만: PROBE_SCREENS=steps,results PROBE_WIDTHS=375 PROBE_THEMES=light (전부 재야 최종 판정)
//
// 헤드리스 Chrome을 새 임시 프로필로 띄워(사용자 프로젝트와 무관) 빈 프로젝트를 하나 만들고,
// 폭 375·768·1280 × 밝음·어두움마다 열 목업 화면의 모든 분기를 `window.__probeScreen`으로 잰다.
// 요약을 찍고, 문제가 하나라도 있으면 종료 코드 1.

import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const ORIGIN = 'http://localhost:5173'
const SCREENS = process.env.PROBE_SCREENS
  ? process.env.PROBE_SCREENS.split(',')
  : [
      'welcome',
      'dashboard',
      'steps',
      'data-image',
      'preprocess-image',
      'train-image',
      'results',
      'predict',
      'portfolio',
      'inspect',
    ]
const WIDTHS = process.env.PROBE_WIDTHS
  ? process.env.PROBE_WIDTHS.split(',').map(Number)
  : [375, 768, 1280]
const THEMES = process.env.PROBE_THEMES ? process.env.PROBE_THEMES.split(',') : ['light', 'dark']
const PORT = 9333

const profile = mkdtempSync(join(tmpdir(), 'mockprobe-'))
const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  '--no-first-run',
  '--window-size=1280,900',
  'about:blank',
])
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function target() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()
      const page = list.find((t) => t.type === 'page')
      if (page) return page.webSocketDebuggerUrl
    } catch {}
    await sleep(200)
  }
  throw new Error('chrome did not start')
}

const ws = new WebSocket(await target())
await new Promise((r) => ws.addEventListener('open', r))
let seq = 0
const pending = new Map()
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data)
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m)
    pending.delete(m.id)
  }
})
function send(method, params = {}) {
  const id = ++seq
  ws.send(JSON.stringify({ id, method, params }))
  return new Promise((r) => pending.set(id, r))
}
async function evaluate(expression) {
  const m = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
    timeout: 600000,
  })
  if (m.error) throw new Error(JSON.stringify(m.error).slice(0, 600))
  if (m.result?.exceptionDetails)
    throw new Error(JSON.stringify(m.result.exceptionDetails).slice(0, 600))
  return m.result?.result?.value
}
async function go(url) {
  await send('Page.navigate', { url })
  await sleep(2500)
}

await send('Page.enable')
await send('Runtime.enable')
await go(`${ORIGIN}/#/`)

// 빈 프로젝트 하나 — 앱의 생성 함수와 저장소를 그대로 쓴다(WelcomeView와 같은 순서).
const projectId = await evaluate(`(async () => {
  const { newProjectDocument, newProjectSeed } = await import('/src/project/create.ts')
  const { saveProject } = await import('/src/project/storage.ts')
  const document = newProjectDocument({ name: 'probe', locale: 'ko', dataType: 'tabular' }, newProjectSeed())
  await saveProject({ document, models: new Map(), images: new Map(), attachments: new Map(), embeddings: new Map() })
  return document.manifest.projectId
})()`)

// 화면마다 새로 연다. 예전엔 한 번 연 페이지에서 화면만 바꿔 가며 쟀는데, 처음 여는 화면의 모듈이 새 의존성을 끌어오면
// Vite가 의존성을 다시 묶고 페이지를 통째로 다시 싣는다(full reload) — 그 사이 다음 호출이 `__probeScreen is not a function`으로
// 죽었고, 테마 속성도 날아갔다. 그래서 화면마다: 열고 → `__probeScreen`이 생길 때까지 기다리고 → 테마를 입히고 → 잰다.
// 재는 도중 페이지가 다시 실리면(실행 문맥이 사라짐) 한 번 더 한다. 그래도 안 되면 그 화면을 FAIL로 적고 다음으로 간다.
const READY_MS = 20000
async function ready(url, theme) {
  await go(url)
  const t0 = Date.now()
  while (Date.now() - t0 < READY_MS) {
    try {
      if (
        await evaluate(
          `typeof window.__probeScreen === 'function' && !!document.querySelector('main')`,
        )
      ) {
        await evaluate(`document.documentElement.dataset.theme = '${theme}'; 1`)
        await sleep(300)
        return true
      }
    } catch {}
    await sleep(250)
  }
  return false
}
const all = []
const fails = []
for (const width of WIDTHS) {
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height: 900,
    deviceScaleFactor: 1,
    mobile: width < 768,
  })
  for (const theme of THEMES) {
    for (const screen of SCREENS) {
      let found = null
      let why = ''
      for (let attempt = 0; attempt < 3 && found === null; attempt++) {
        if (!(await ready(`${ORIGIN}/#/project/${projectId}/mockup?screen=${screen}`, theme))) {
          why = `__probeScreen not ready in ${READY_MS}ms`
          continue
        }
        try {
          found = (await evaluate(`window.__probeScreen('${screen}')`)) ?? []
          // 재는 동안 다시 실렸으면 테마가 빠져 있다 — 그 결과는 믿지 않는다
          const t = await evaluate(`document.documentElement.getAttribute('data-theme')`)
          if (t !== theme) {
            found = null
            why = 'page reloaded during probe'
          }
        } catch (e) {
          why = String(e.message ?? e).slice(0, 300)
        }
      }
      if (found === null) {
        fails.push({ width, theme, screen, why })
        process.stdout.write('F')
        continue
      }
      for (const f of found) all.push({ width, theme, screen, ...f })
      process.stdout.write(`.`)
    }
  }
}
process.stdout.write('\n')

// ── 요약 ──
// 첫 화면 카드는 '제목↔소개문↔단추 24, 단추 사이·단추↔링크 16'이 승인 값이다(소유자 결정, APPROVED.md 첫 화면) — 그 카드의 보이는 간격 차이는 허용한다
const approvedInk = (f) =>
  f.kind === 'ink-gap' && f.screen === 'welcome' && /^panel section "Machine Learning/.test(f.where)
const problems = all.filter(
  (f) =>
    !approvedInk(f) &&
    f.kind !== 'box' &&
    f.kind !== 'frame' &&
    f.kind !== 'task-h' &&
    f.kind !== 'task-h-below' &&
    f.kind !== 'task-gap',
)
const uniq = new Map()
for (const f of problems) {
  const k = `${f.kind} | ${f.screen} | ${f.where}`
  const v = uniq.get(k) ?? { n: 0, at: new Set() }
  v.n += 1
  v.at.add(`${f.width}${f.theme === 'dark' ? 'd' : ''} ${f.state}`)
  uniq.set(k, v)
}
// 상자: 종류마다 (테두리 두께·모양, 네 여백, 안쪽 간격) 조합이 몇 가지인가.
// 목업이 그린 상자는 종류당 1가지가 아니면 문제(variant)다. 실제 앱 부품이 그린 상자(app)는 보고만 한다.
const boxes = new Map()
const closedLater = []
const extra = new Map() // kind@width → { between: Map, rows: Map }
const tally = (m, k, ex) => {
  const e = m.get(k) ?? { n: 0, ex }
  e.n += 1
  m.set(k, e)
}
for (const f of all.filter((f) => f.kind === 'box' && f.theme === 'light')) {
  const d = JSON.parse(f.detail)
  // 고르는 카드(choice)의 점선은 잠김 상태 표현이다(소유자) — 선 모양만 비교에서 뺀다. 두께·여백·간격은 같아야 한다.
  const rest = `bw=${d.bw}${d.k === 'choice' ? '' : ` ${d.bs}`} pad=${d.pt}/${d.pr}/${d.pb}/${d.pl}`
  const sig = `${rest} gap=${d.gap}${d.app ? ` [app ${d.app}]` : ''}`
  const kind = `${d.k}@${f.width}`
  const m = boxes.get(kind) ?? new Map()
  boxes.set(kind, m)
  // 닫힌 <details> 상자(결과 실험 기록)의 gap 0은 승인된 `not-open:gap-0`이다(APPROVED.md 결과) — gap만 다른 것은 열린 변형으로 센다.
  if (d.closedDetails && /^0px/.test(d.gap) && !d.app) {
    closedLater.push({ kind, rest, ex: `${f.screen}: ${f.where} (closed)` })
    continue
  }
  tally(m, sig, `${f.screen}: ${f.where}`)
  boxes.set(kind, m)
  if (!d.app) {
    const x = extra.get(kind) ?? { between: new Map(), rows: new Map() }
    tally(x.between, d.between, `${f.screen}: ${f.where}`)
    if (d.rows) tally(x.rows, d.rows, `${f.screen}: ${f.where}`)
    extra.set(kind, x)
  }
}
for (const c of closedLater) {
  const m = boxes.get(c.kind)
  const same = [...m.keys()].find((k) => !k.includes('[app ') && k.startsWith(`${c.rest} gap=`))
  tally(m, same ?? `${c.rest} gap=0px/0px (closed details)`, c.ex)
}
for (const [kind, m] of boxes) {
  const own = [...m].filter(([sig]) => !sig.includes('[app '))
  if (own.length > 1) {
    for (const [sig, e] of own)
      uniq.set(`variant | ${kind} | ${sig}`, { n: e.n, at: new Set([e.ex]) })
  }
}
// 카드 제목: 글자 크기 한 가지(폭별), 그리고 카드마다 테두리 안쪽 → 제목 글자 윗면 = 테두리 안쪽 → 제목 글자 왼쪽(±1, APPROVED.md 공통).
// 머리줄(cardHead)은 세로 가운데 + 작은 단추라 제목 위 여백이 왼쪽 여백과 같다(소유자 결정) — 화면 사이 한 값이 아니라 카드 안에서 위 = 왼쪽.
for (const width of WIDTHS) {
  const sizes = new Map()
  for (const f of all.filter((f) => f.kind === 'box' && f.width === width)) {
    const d = JSON.parse(f.detail)
    if (d.app || d.titleOffset == null) continue
    if (f.theme === 'light') tally(sizes, d.titleSize, `${f.screen}: ${f.where}`)
    // 예측의 실험·모델 필터 머리줄은 md 이상에서 제목과 46px 칩이 한 줄이다(소유자 승인, APPROVED.md 예측 필터) — 제목 위 여백이 칩 높이를 따른다
    const filterHead =
      f.screen === 'predict' && f.width >= 768 && /^section "(실험|모델)/.test(f.where)
    if (d.titleLeft != null && !filterHead && Math.abs(d.titleOffset - d.titleLeft) > 1) {
      const k = `title-offset | ${f.screen} | ${f.where}`
      const v = uniq.get(k) ?? { n: 0, at: new Set() }
      v.n += 1
      v.at.add(
        `${f.width}${f.theme === 'dark' ? 'd' : ''} ${f.state}: top ${d.titleOffset} ≠ left ${d.titleLeft}`,
      )
      uniq.set(k, v)
    }
  }
  if (sizes.size > 1)
    for (const [k, e] of sizes)
      uniq.set(`title-size | @${width} | ${k}`, { n: e.n, at: new Set([e.ex]) })
}
// 카드 사이 간격도 종류당 하나
// 그림 칸(thumb)은 사진 격자의 칸·답 줄의 그림처럼 놓이는 자리마다 이웃 간격이 다르다 — 카드 사이 간격 비교에서 뺀다
for (const [kind, x] of extra) {
  if (x.between.size > 1 && !kind.startsWith('thumb@'))
    for (const [k, e] of x.between)
      uniq.set(`variant | ${kind} | between=${k}`, { n: e.n, at: new Set([e.ex]) })
}
// 화면을 넘겨도 제목·할 일 카드·그 안쪽 시작점이 같은 자리(폭·테마마다, 다수결 값과 1px 넘게 다르면 문제)
const frames = new Map()
for (const f of all.filter((f) => f.kind === 'frame')) {
  const k = `${f.width}${f.theme === 'dark' ? 'd' : ''}`
  frames.set(k, [...(frames.get(k) ?? []), { screen: f.screen, v: JSON.parse(f.detail) }])
}
for (const [wt, list] of frames) {
  const keys = new Set(list.flatMap((x) => Object.keys(x.v)))
  for (const key of keys) {
    const counts = new Map()
    for (const x of list) if (key in x.v) counts.set(x.v[key], (counts.get(x.v[key]) ?? 0) + 1)
    const major = [...counts].sort((a, b) => b[1] - a[1])[0][0]
    for (const x of list) {
      if (key in x.v && Math.abs(x.v[key] - major) > 1) {
        const k = `geometry | ${x.screen} | ${key} ${x.v[key]} (others ${major})`
        const v = uniq.get(k) ?? { n: 0, at: new Set() }
        v.n += 1
        v.at.add(wt)
        uniq.set(k, v)
      }
    }
  }
}
// 할 일 카드 높이: 같은 폭 안에서 #below가 비어 있고 할 일 문장 줄 수가 같은 모든 화면·상태·테마가 한 값(1px 안), 폭끼리는 달라도 된다
// (APPROVED.md 할 일 카드 — 평소 슬림, 문장이 감기면 내용 따라 늘어도 된다, 찌그러짐만 금지는 squeeze·clip·task-wrap이 본다).
// #below가 뜬 상태(task-h-below)는 높이가 늘어도 된다 — 대신 layout-probe가 task-below(전체 폭)로 잰다.
// 다수결과 다른 것을 문제로 낸다.
{
  const byW = new Map()
  for (const f of all.filter((f) => f.kind === 'task-h')) {
    const k = `${f.width} ${f.where}`
    byW.set(k, [...(byW.get(k) ?? []), f])
  }
  for (const [wt, list] of byW) {
    const counts = new Map()
    for (const f of list) counts.set(f.detail, (counts.get(f.detail) ?? 0) + 1)
    const major = Number([...counts].sort((a, b) => b[1] - a[1])[0][0])
    for (const f of list) {
      if (Math.abs(Number(f.detail) - major) > 1) {
        const k = `task-height | @${wt} | ${f.screen}: ${f.state} ${f.detail} (others ${major})`
        const v = uniq.get(k) ?? { n: 0, at: new Set() }
        v.n += 1
        v.at.add(`${wt}${f.theme === 'dark' ? 'd' : ''}`)
        uniq.set(k, v)
      }
    }
  }
}
// 할 일 카드 위·아래 간격: 폭·테마마다 모든 화면·상태가 한 값(다수결과 1px 넘게 다르면 문제, 바로 아래 요소를 함께 적는다)
{
  const byW = new Map()
  for (const f of all.filter((f) => f.kind === 'task-gap')) {
    const k = `${f.width}${f.theme === 'dark' ? 'd' : ''}`
    byW.set(k, [...(byW.get(k) ?? []), f])
  }
  for (const [wt, list] of byW) {
    for (const side of ['above', 'below']) {
      const counts = new Map()
      for (const f of list) {
        const v = JSON.parse(f.detail)[side]
        if (v !== undefined) counts.set(v, (counts.get(v) ?? 0) + 1)
      }
      if (!counts.size) continue
      const major = [...counts].sort((a, b) => b[1] - a[1])[0][0]
      for (const f of list) {
        const d = JSON.parse(f.detail)
        if (d[side] !== undefined && Math.abs(d[side] - major) > 1) {
          const k = `task-gap | @${wt} | ${f.screen}: ${f.state} ${side} ${d[side]} (others ${major})${side === 'below' ? ` next ${d.next}` : ''}`
          uniq.set(k, { n: 1, at: new Set([wt]) })
        }
      }
    }
  }
}
const states = new Set(all.map((f) => `${f.width}${f.theme}${f.screen}${f.state}`)).size
console.log(`measured states (width×theme×screen×branch): ${states}`)
for (const x of fails)
  uniq.set(`FAIL | ${x.screen} | @${x.width}${x.theme === 'dark' ? 'd' : ''} | ${x.why}`, {
    n: 1,
    at: new Set(),
  })
console.log(`problems: ${uniq.size}`)
for (const [k, v] of [...uniq].sort())
  console.log(`  ${k}  ×${v.n}  [${[...v.at].slice(0, 3).join(' ; ')}]`)
console.log('box variants (kind@width → border/padding combos):')
for (const [kind, m] of [...boxes].sort()) {
  console.log(`  ${kind}: ${m.size} variant(s)`)
  for (const [sig, e] of [...m].sort((a, b) => b[1].n - a[1].n))
    console.log(`     ${sig}  ×${e.n}  e.g. ${e.ex}`)
}
console.log('gap between cards / align-items of rows inside (kind@width, mockup boxes only):')
for (const [kind, x] of [...extra].sort()) {
  console.log(`  ${kind}: between ${x.between.size} kind(s), rows ${x.rows.size} kind(s)`)
  for (const [k, e] of x.between) console.log(`     between ${k}  ×${e.n}  e.g. ${e.ex}`)
  for (const [k, e] of x.rows) console.log(`     rows ${k}  ×${e.n}  e.g. ${e.ex}`)
}
const outFile = process.argv[2]
if (outFile) {
  writeFileSync(outFile, JSON.stringify(all, null, 1))
  writeFileSync(outFile.replace(/\.json$/, '') + '.fails.json', JSON.stringify(fails, null, 1))
}

ws.close()
chrome.kill()
await sleep(500)
try {
  rmSync(profile, { recursive: true, force: true })
} catch {}
process.exit(uniq.size ? 1 : 0)
