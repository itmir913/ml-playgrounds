// 목업 화면 사진 러너 (#52). 개발 서버(5173) 필요. 앱 코드도 CI도 아니다.
//   node src/mockups/shot-run.mjs <출력 폴더> <screen> <폭> <테마> <누를 단추 이름들(|로 구분, 묶음은 ;)>
//   예: node src/mockups/shot-run.mjs out welcome-variants 1280 dark "A 2열 카드|프로젝트 12개;B 2열 표|프로젝트 12개"
// 묶음마다 사진 한 장(전체 페이지가 아니라 뷰포트 = 사용자가 보는 한 화면).
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [out, screen, width, theme, combos] = process.argv.slice(2)
const W = Number(width)
const H = W < 768 ? 812 : 800
const PORT = 9334
mkdirSync(out, { recursive: true })
const profile = mkdtempSync(join(tmpdir(), 'mockshot-'))
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  '--no-first-run',
  'about:blank',
])
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let url
for (let i = 0; i < 50 && !url; i++) {
  try {
    url = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(
      (t) => t.type === 'page',
    )?.webSocketDebuggerUrl
  } catch {}
  await sleep(200)
}
const ws = new WebSocket(url)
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
const send = (method, params = {}) =>
  new Promise((r) => {
    const id = ++seq
    pending.set(id, r)
    ws.send(JSON.stringify({ id, method, params }))
  })
const evaluate = async (expression) =>
  (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result
    ?.result?.value

await send('Page.enable')
await send('Emulation.setDeviceMetricsOverride', {
  width: W,
  height: H,
  deviceScaleFactor: 1,
  mobile: W < 768,
})
await send('Page.navigate', { url: 'http://localhost:5173/#/' })
await sleep(2500)
const id = await evaluate(`(async () => {
  const { newProjectDocument, newProjectSeed } = await import('/src/project/create.ts')
  const { saveProject } = await import('/src/project/storage.ts')
  const document = newProjectDocument({ name: 'shot', locale: 'ko', dataType: 'tabular' }, newProjectSeed())
  await saveProject({ document, models: new Map(), images: new Map(), attachments: new Map(), embeddings: new Map() })
  return document.manifest.projectId
})()`)
let n = 0
for (const combo of combos.split(';')) {
  await send('Page.navigate', {
    url: `http://localhost:5173/#/project/${id}/mockup?screen=${screen}`,
  })
  await sleep(2500)
  await evaluate(`document.documentElement.dataset.theme = '${theme}'; 1`)
  for (const name of combo.split('|').filter(Boolean)) {
    await evaluate(
      `[...document.querySelectorAll('[data-mock-strip] button')].find((b) => b.textContent.trim() === ${JSON.stringify(name)})?.click(); 1`,
    )
    await sleep(400)
  }
  // 목업 도구 띠는 사진에서 접는다 — 학생이 보는 화면만.
  await evaluate(
    `document.querySelectorAll('[data-mock-strip]').forEach((e) => (e.style.display = 'none')); window.scrollTo(0, 0); 1`,
  )
  await sleep(300)
  const shot = await send('Page.captureScreenshot', { format: 'png' })
  const file = join(out, `${screen}-${W}-${theme}-${++n}.png`)
  writeFileSync(file, Buffer.from(shot.result.data, 'base64'))
  console.log(file, '<=', combo)
}
ws.close()
chrome.kill()
