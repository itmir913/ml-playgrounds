/**
 * 목업 배치 측정기 (#52). 개발 서버 전용 — 앱 코드가 아니다.
 * `probe-run.mjs`가 헤드리스 Chrome에서 폭·테마마다 `await window.__probeScreen(id)`를 부른다.
 *
 * 분기: 화면 맨 위 상태 띠(`data-mock-strip`)의 단추를 하나씩 누르고, 누른 뒤 새로 생긴 띠 단추(하위 분기)도
 * 하나씩 누른다. 각 상태에서 팝오버(aria-expanded 단추)도 하나씩 열어 잰다. 열린 대화상자도 그 상태의 일부로 잰다.
 *
 * 재는 것
 *  - squeeze : 글자가 좁은 칸에 갇혀 줄마다 몇 글자 못 서는 곳
 *  - clip    : 글자가 제 칸을 넘쳐 잘리는 곳(의도한 가로 스크롤 상자는 뺀다)
 *  - escape  : 카드 안의 요소가 카드 테두리 밖으로 삐져나온 곳
 *  - overflow: 문서가 가로로 넘침
 *  - box     : 상자(둥근 모서리 + 면)의 종류·테두리·여백 — 러너가 종류별로 묶어 불일치를 본다
 */

import { lead, body, cardTitle, factValue, note, pageTitle as pageTitleClass } from './looks'

type Finding = { state: string; kind: string; where: string; detail: string }

function text(el: Element): string {
  return ((el as HTMLElement).innerText ?? '').trim().replace(/\s+/g, ' ').slice(0, 50)
}
function label(el: Element): string {
  return `${el.tagName.toLowerCase()} "${text(el)}"`
}
function scrollerOf(el: Element): Element | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowX
    if (o === 'auto' || o === 'scroll' || o === 'hidden') return p
  }
  return null
}
function ownsText(el: Element): boolean {
  return [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0)
}
function isBox(el: HTMLElement, cs: CSSStyleDeclaration): boolean {
  const r = el.getBoundingClientRect()
  return (
    parseFloat(cs.borderTopLeftRadius) >= 6 &&
    cs.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
    r.width > 100 &&
    r.height > 40 &&
    !['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName) &&
    !el.hasAttribute('data-mock-strip')
  )
}
/** 상자의 종류: 숫자 칸·작업판·고르는 카드·대화상자·기타. 여백과 테두리는 종류 안에서 같아야 한다. */
function boxKind(el: HTMLElement, cs: CSSStyleDeclaration): string {
  // 마크업이 밝힌 종류가 먼저다(panel / panel-table / task / choice / fact / dialog / empty / drop / lock-line / thumb / chip)
  const declared = el.getAttribute('data-kind')
  if (declared) return declared
  if (el.tagName === 'DIALOG') return 'dialog'
  if (el.classList.contains('popover-panel')) return 'popover'
  if (el.closest('dl') && el.parentElement?.tagName === 'DL') return 'fact'
  if (cs.borderTopStyle === 'dashed') return 'dashed'
  if (parseFloat(cs.borderTopWidth) >= 1.5) return 'choice'
  if (el.classList.contains('rounded-card')) return 'panel'
  return 'inner'
}

/** looks.ts의 글자 상수가 실제로 내는 (크기/줄 간격) — 상수를 바꾸면 검사도 따라간다. */
let typeCache: { page: string; card: string; all: Set<string> } | null = null
function typePairs(): { page: string; card: string; all: Set<string> } {
  if (typeCache) return typeCache
  const host = document.querySelector('main') ?? document.body
  const read = (cls: string) => {
    const p = document.createElement('p')
    p.className = cls
    p.textContent = '가'
    host.appendChild(p)
    const c = getComputedStyle(p)
    const v = `${c.fontSize}/${c.lineHeight}`
    p.remove()
    return v
  }
  const page = read(pageTitleClass)
  const card = read(cardTitle)
  typeCache = {
    page,
    card,
    all: new Set([page, card, read(body), read(note), read(factValue), read(lead)]),
  }
  return typeCache
}

function probe(state: string): Finding[] {
  const out: Finding[] = []
  const root = document.querySelector('main')
  if (!root) return out
  if (document.documentElement.scrollWidth > window.innerWidth + 1) {
    out.push({
      state,
      kind: 'overflow',
      where: 'document',
      detail: `${document.documentElement.scrollWidth}>${window.innerWidth}`,
    })
  }
  // 할 일 카드는 한 줄(소유자): 보이는 자식끼리 세로 범위가 겹쳐야 한다
  const task = root.querySelector<HTMLElement>('[data-probe="task"]')
  // 잇달아 서는 문장 줄은 한 묶음, 한 간격(소유자): p 다음에 (사이에 상자·표·단추 없이) 오는 p까지의 간격이
  // 한 상태 안에서 하나다. 몇 줄은 안쪽 묶음(gap-1)이고 나머지는 바깥 gap인 병을 잡는다.
  {
    const shown = (e: Element | null) => !!e && e.getBoundingClientRect().height > 0
    const textOnly = (e: Element) =>
      e.tagName === 'P' ||
      (e.tagName === 'DIV' &&
        e.children.length > 0 &&
        [...e.children].every((c) => c.tagName === 'P'))
    const nextShown = (e: Element) => {
      let n = e.nextElementSibling
      while (n && !shown(n)) n = n.nextElementSibling
      return n
    }
    const gaps: [number, string][] = []
    for (const p of root.querySelectorAll('p')) {
      if (!shown(p) || p.closest('[data-mock-strip]') || p.closest('[data-app]')) continue
      let n = nextShown(p)
      if (!n && p.parentElement && textOnly(p.parentElement)) n = nextShown(p.parentElement)
      if (!n || !textOnly(n)) continue
      // 할 일 카드의 #below(order-last basis-full)는 문장 묶음의 다음 줄이 아니라 카드 아래에 따로 붙는 한 줄이다(APPROVED.md 할 일 카드)
      if (getComputedStyle(n).order !== '0') continue
      const first = n.tagName === 'P' ? n : [...n.children].find(shown)
      if (!first) continue
      gaps.push([
        Math.round(first.getBoundingClientRect().top - p.getBoundingClientRect().bottom),
        label(p),
      ])
    }
    const count = new Map<number, number>()
    for (const [g] of gaps) count.set(g, (count.get(g) ?? 0) + 1)
    const major = [...count].sort((a, b) => b[1] - a[1])[0]?.[0]
    for (const [g, where] of gaps)
      if (major !== undefined && Math.abs(g - major) > 1)
        out.push({ state, kind: 'line-gap', where, detail: `${g}px (others ${major}px)` })
  }
  // 접히는 판 옆의 판(소유자, 결과의 실험 기록 ↔ 고른 실험): 펼치면 넓은 화면(lg~)에서 나란히, 접으면 옆 판이 틀 폭 전체.
  for (const d of root.querySelectorAll<HTMLDetailsElement>('details[data-kind="panel"]')) {
    const box = d.parentElement
    const sib =
      box && [...box.children].find((c) => c !== d && c.getBoundingClientRect().height > 0)
    if (!box || !sib) continue
    const a = d.getBoundingClientRect()
    const b = sib.getBoundingClientRect()
    const w = box.getBoundingClientRect()
    if (d.open && innerWidth >= 1024 && (Math.abs(a.top - b.top) > 1 || b.left < a.right))
      out.push({
        state,
        kind: 'fold-layout',
        where: label(d),
        detail: `open: not side by side (${Math.round(a.left)},${Math.round(a.top)} / ${Math.round(b.left)},${Math.round(b.top)})`,
      })
    if (!d.open && Math.abs(b.width - w.width) > 1)
      out.push({
        state,
        kind: 'fold-layout',
        where: label(d),
        detail: `closed: sibling ${Math.round(b.width)} ≠ frame ${Math.round(w.width)}`,
      })
  }
  // 숫자 칸 줄에 빈 칸 없음(소유자): 줄마다 첫 칸의 왼쪽·마지막 칸의 오른쪽이 dl의 양끝과 1px 안
  const facts = task?.parentElement?.querySelector(':scope > dl')
  if (facts) {
    const box = facts.getBoundingClientRect()
    const rows = new Map<number, DOMRect[]>()
    for (const c of facts.children) {
      const q = c.getBoundingClientRect()
      if (q.height === 0) continue
      const k = Math.round(q.top)
      rows.set(k, [...(rows.get(k) ?? []), q])
    }
    for (const [top, qs] of rows) {
      const left = Math.min(...qs.map((q) => q.left))
      const right = Math.max(...qs.map((q) => q.right))
      if (left - box.left > 1 || box.right - right > 1)
        out.push({
          state,
          kind: 'facts-gap',
          where: `facts row @${top - Math.round(box.top)}`,
          detail: `blank ${Math.round(box.right - right)}px of ${Math.round(box.width)}`,
        })
    }
  }
  if (task) {
    // #below(order-last basis-full)는 설계상 카드 아래 한 줄로 내려간다(APPROVED.md 할 일 카드) — 줄바꿈 판정에서 뺀다
    const kids = [...task.children]
      .filter((c) => getComputedStyle(c).order === '0')
      .map((c) => c.getBoundingClientRect())
      .filter((q) => q.height > 0)
    const wrapped = kids.some((a) => kids.some((b) => a.bottom <= b.top + 1))
    if (wrapped)
      out.push({
        state,
        kind: 'task-wrap',
        where: label(task),
        detail: kids.map((q) => Math.round(q.top)).join(','),
      })
    // 배지·문구 블록·단추 줄의 세로 중심이 1px 안에서 같다
    const mid = (q: DOMRect) => (q.top + q.bottom) / 2
    const parts = [
      task.firstElementChild,
      task.querySelector('[data-probe="sentence"]'),
      task.querySelector('[data-probe="actions"]'),
    ]
      .map((x) => x?.getBoundingClientRect())
      .filter((q): q is DOMRect => !!q && q.height > 0)
    if (parts.some((q) => Math.abs(mid(q) - mid(parts[0]!)) > 1)) {
      out.push({
        state,
        kind: 'task-center',
        where: label(task),
        detail: parts.map((q) => Math.round(mid(q))).join(','),
      })
    }
  }
  // 머리 간격(head-gap): 페이지 머리(제목·목적)의 아래 ~ 할 일 카드 위 == 틀의 간격(다른 카드 사이와 같다, 1px).
  // 예약 높이(min-h)로 머리를 늘리면 여기가 벌어진다 — 예약 때문에 보이는 간격이 균일 간격보다 커지면 안 된다(소유자).
  if (task) {
    const frameEl = task.parentElement!
    const head = frameEl.querySelector(':scope > header')
    if (head) {
      const gapY = parseFloat(getComputedStyle(frameEl).rowGap) || 0
      const hb = head.getBoundingClientRect().bottom
      const tt = task.getBoundingClientRect().top
      if (Math.abs(tt - hb - gapY) > 1)
        out.push({
          state,
          kind: 'head-gap',
          where: label(task),
          detail: `head→task ${Math.round(tt - hb)} ≠ gap ${gapY}`,
        })
      // 머리 안의 마지막 글줄 아래 ~ 머리 아래: 0이어야(빈 예약 높이 없음)
      const last = head.lastElementChild?.getBoundingClientRect()
      if (last && hb - last.bottom > 1)
        out.push({
          state,
          kind: 'head-gap',
          where: 'header',
          detail: `reserved ${Math.round(hb - last.bottom)}px below text`,
        })
    }
  }
  // 아이콘(그림·aria-hidden 표시)과 글이 나란한 줄: 둘의 세로 중심이 1px 안
  for (const row of root.querySelectorAll<HTMLElement>('*')) {
    if (row.closest('[data-mock-strip], svg')) continue
    const rcs = getComputedStyle(row)
    if (!rcs.display.includes('flex') || rcs.flexDirection !== 'row') continue
    const kids = [...row.children].filter((c) => c.getBoundingClientRect().height > 0)
    const icon = kids.find(
      (c) =>
        c.tagName.toLowerCase() === 'svg' ||
        (c.getAttribute('aria-hidden') === 'true' &&
          (c as HTMLElement).innerText?.trim().length <= 2),
    )
    const textKid = kids.find(
      (c) => c !== icon && ((c as HTMLElement).innerText ?? '').trim().length > 2,
    )
    const hasOwnText = ownsText(row)
    if (!icon || (!textKid && !hasOwnText)) continue
    const ir = icon.getBoundingClientRect()
    let tr: DOMRect | undefined = textKid?.getBoundingClientRect()
    if (!tr) {
      const range = document.createRange()
      const node = [...row.childNodes].find((n) => n.nodeType === 3 && (n.textContent ?? '').trim())
      if (node) {
        range.selectNodeContents(node)
        tr = range.getBoundingClientRect()
      }
    }
    if (!tr || tr.height === 0) continue
    if (Math.abs((ir.top + ir.bottom) / 2 - (tr.top + tr.bottom) / 2) > 1.5) {
      out.push({
        state,
        kind: 'icon-center',
        where: label(row),
        detail: `icon ${Math.round(ir.top)}..${Math.round(ir.bottom)} text ${Math.round(tr.top)}..${Math.round(tr.bottom)}`,
      })
    }
  }
  // 한 줄에 선 요소들의 세로 중심 일치(±1px, 소유자): 단추·칩이 낀 가로 줄(flex row)은 줄바꿈된 줄마다 따로 잰다.
  for (const row of root.querySelectorAll<HTMLElement>('*')) {
    if (row.closest('[data-mock-strip]')) continue
    const cs = getComputedStyle(row)
    if (!cs.display.endsWith('flex') || !cs.flexDirection.startsWith('row')) continue
    const flat = (e: Element): Element[] =>
      getComputedStyle(e).display === 'contents' ? [...e.children].flatMap(flat) : [e]
    // 한 줄 요소만 잰다: 흐름 밖(absolute·fixed — 카드 모서리에 띄운 단추 등)과, 두 줄 넘게 쌓인 블록(제목/날짜를 위아래로 쌓은 칸,
    // 사진 칸처럼 줄 높이의 두 배가 넘고 단추 높이(48px)도 넘는 것)은 '한 줄에 선 요소'가 아니다
    const oneLine = (c: Element): boolean => {
      const ccs = getComputedStyle(c)
      if (ccs.position === 'absolute' || ccs.position === 'fixed') return false
      const h = c.getBoundingClientRect().height
      const lh = parseFloat(ccs.lineHeight) || parseFloat(ccs.fontSize) * 1.5
      return !(h > 48 && h > lh * 1.9)
    }
    const kids = [...row.children]
      .flatMap(flat)
      .filter((c) => c.getBoundingClientRect().height > 0 && !c.closest('.sr-only') && oneLine(c))
    if (
      kids.length < 2 ||
      !kids.some(
        (c) => c.matches('button, a, [role=button], label') || c.querySelector(':scope > button'),
      )
    )
      continue
    const lines: DOMRect[][] = []
    for (const q of kids.map((c) => c.getBoundingClientRect())) {
      const line = lines.find((l) => l.some((o) => q.top < o.bottom - 1 && o.top < q.bottom - 1))
      if (line) line.push(q)
      else lines.push([q])
    }
    for (const l of lines) {
      if (l.length < 2) continue
      const mids = l.map((q) => (q.top + q.bottom) / 2)
      if (Math.max(...mids) - Math.min(...mids) > 1)
        out.push({
          state,
          kind: 'row-center',
          where: label(row),
          detail: `centers ${mids.map(Math.round).join(',')}`,
        })
    }
  }
  const scope = [root, ...document.querySelectorAll('dialog[open], .popover-panel')]
  for (const container of scope) {
    for (const el of container.querySelectorAll<HTMLElement>('*')) {
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) continue
      const cs = getComputedStyle(el)
      if (cs.visibility === 'hidden' || el.closest('.sr-only, svg, [data-mock-strip]')) continue
      if (el.closest('[aria-hidden="true"]') && !el.closest('dialog')) continue
      if (ownsText(el)) {
        const t = text(el)
        const fs = parseFloat(cs.fontSize)
        const lh = parseFloat(cs.lineHeight) || fs * 1.5
        // 줄 수는 제 글자(텍스트 노드)의 줄 상자 수로 센다 — 상자 높이로 세면 표 칸처럼 줄 높이를 이웃이 정하는 곳에서 틀린다
        const tops = new Set<number>()
        for (const n of el.childNodes) {
          if (n.nodeType !== 3 || !(n.textContent ?? '').trim()) continue
          const range = document.createRange()
          range.selectNodeContents(n)
          for (const q of range.getClientRects())
            if (q.width > 0) tops.add(Math.round(q.top / (lh / 2)))
        }
        const lines = Math.max(tops.size, 1)
        const perLine = r.width / fs
        if (t.length > 5 && lines >= 2 && perLine < Math.min(8, t.length / 2)) {
          out.push({
            state,
            kind: 'squeeze',
            where: label(el),
            detail: `w=${Math.round(r.width)} lines=${lines}`,
          })
        }
        // 글자 위계(type): 목업이 그린 글자는 looks.ts의 다섯 조합(크기/줄 간격) 중 하나, h2는 페이지 제목·h3은 카드 제목 조합.
        // 실제 앱 부품(단추·배지 등)이 그린 글자는 목업에서 못 고치므로 뺀다.
        const owner =
          (el as HTMLElement & { __vueParentComponent?: { type?: { __file?: string } } })
            .__vueParentComponent?.type?.__file ?? ''
        if (!(owner && !owner.includes('/mockups/'))) {
          const pair = `${cs.fontSize}/${cs.lineHeight}`
          const typeSet = typePairs()
          const want =
            el.tagName === 'H2' ? typeSet.page : el.tagName === 'H3' ? typeSet.card : null
          if (want ? pair !== want : !typeSet.all.has(pair))
            out.push({
              state,
              kind: 'type',
              where: label(el),
              detail: `${pair}${want ? ` ≠ ${want}` : ` ∉ {${[...typeSet.all].join(' , ')}}`}`,
            })
        }
        const sc = scrollerOf(el)
        const scOx = sc ? getComputedStyle(sc).overflowX : ''
        if (
          el.scrollWidth > el.clientWidth + 1 &&
          !['auto', 'scroll'].includes(cs.overflowX) &&
          scOx !== 'auto' &&
          scOx !== 'scroll'
        ) {
          out.push({
            state,
            kind: 'clip',
            where: label(el),
            detail: `${el.scrollWidth}>${el.clientWidth}${cs.textOverflow === 'ellipsis' ? ' (말줄임)' : ''}`,
          })
        }
      }
      // 행에 붙는 경고·이유 문장은 한 칸에 갇히지 않고 표 전체 폭의 줄(colspan)로 선다(소유자)
      if (
        el.tagName === 'TD' &&
        (el as HTMLTableCellElement).colSpan === 1 &&
        (el.parentElement?.children.length ?? 0) > 1
      ) {
        const note = [el, ...el.querySelectorAll<HTMLElement>('*')].find(
          (x) =>
            /\btext-(danger|caution)\b/.test(x.className) && (x.innerText ?? '').trim().length > 20,
        )
        if (note) out.push({ state, kind: 'row-note', where: label(el), detail: text(note) })
      }
      // 표는 머리와 몸통 전부 왼쪽 정렬(소유자: 숫자라고 오른쪽 정렬하지 않는다)
      if (
        (el.tagName === 'TH' || el.tagName === 'TD') &&
        !['left', 'start'].includes(cs.textAlign)
      ) {
        out.push({ state, kind: 'align', where: label(el), detail: cs.textAlign })
      }
      if (isBox(el, cs)) {
        const parent = el.parentElement
        const pcs = parent ? getComputedStyle(parent) : null
        const between =
          pcs && /flex|grid/.test(pcs.display) ? `${pcs.rowGap}/${pcs.columnGap}` : '-'
        // 카드 안 가로 줄(flex 행)의 세로 맞춤 — 종류별로 몇 가지인지 본다
        const rows = [...el.children]
          .map((c) => getComputedStyle(c))
          .filter((c) => c.display.includes('flex') && c.flexDirection === 'row')
          .map((c) => c.alignItems)
        // 실제 앱 부품이 그린 상자는 목업에서 못 고친다 — 표시해서 변형 문제에서 빼고 보고만 한다
        const file =
          (el as HTMLElement & { __vueParentComponent?: { type?: { __file?: string } } })
            .__vueParentComponent?.type?.__file ?? ''
        // 모서리 여백(inset): 테두리 안쪽에서 보이는 내용(글자는 **글줄 상자**, 단추·입력·그림·면/선 있는 상자는 그 상자)까지.
        // 글자를 글자 상자(글꼴 윤곽)로 재면 줄 높이가 넓은 본문은 늘 위·아래가 몇 px 넓게 나온다 — 글이 서는 자리는 글줄이다.
        // 위 = 왼쪽, 아래 = 왼쪽, 그리고 오른쪽 끝에 상자형 요소(단추 등)가 있으면 오른쪽 = 위. 글줄은 오른쪽 끝까지 안 가므로 오른쪽 글자는 안 본다.
        // 움직임을 막으려 잡아 둔 자리(data-probe-reserve)는 그 상자 전체를 내용으로 본다. grid·flex가 이웃 높이에 맞춰
        // 늘린 카드는 늘어난 만큼을 아래 여백에서 뺀다(내용은 위에 붙는다) — 자기 높이일 때의 아래 여백을 잰다.
        const kind = boxKind(el, cs)
        // 잰다: 여백을 두는 종류(task·panel·choice·fact·dialog·popover)와 종류를 밝히지 않은 상자(inner). 표를 가장자리까지 담는
        // panel-table, 점선 상자(empty·drop·lock-line — 예전에도 재지 않았다), 그림 칸(thumb)·알약(chip), 엄지 바(thumb)는 뺀다. 실제 앱 부품이 그린 상자도 목업에서 못 고치므로 뺀다(box로 보고만).
        if (
          ![
            'panel-table',
            'empty',
            'drop',
            'thumb',
            'thumb-bar',
            'chip',
            'dashed',
            'lock-line',
          ].includes(kind) &&
          !['auto', 'scroll'].includes(cs.overflowX) &&
          !(file && !file.includes('/mockups/'))
        ) {
          let stretch = 0
          if (pcs && /flex|grid/.test(pcs.display)) {
            const saved = el.style.alignSelf
            el.style.alignSelf = 'start'
            stretch = r.height - el.getBoundingClientRect().height
            el.style.alignSelf = saved
          }
          const inL = r.left + parseFloat(cs.borderLeftWidth)
          const inT = r.top + parseFloat(cs.borderTopWidth)
          const inR = r.right - parseFloat(cs.borderRightWidth)
          const inB = r.bottom - parseFloat(cs.borderBottomWidth) - Math.max(0, stretch)
          const reservedSelf = el.hasAttribute('data-probe-reserve')
          let T = Infinity,
            L = Infinity,
            B = Infinity,
            R = Infinity
          let rightIsBox = false
          // 오른쪽 여백은 오른쪽 끝에 **붙여 둔** 상자에서만 잰다: 폭을 다 쓰는 상자, 또는 flex가 끝으로 민 상자(justify end·between의 마지막,
          // margin-left auto). 감기는 알약 줄처럼 중간에서 끝나는 상자는 오른쪽 여백이 아니다(예전엔 이것도 재서 오판).
          const endPlaced = (x: Element): boolean => {
            for (let c: Element | null = x; c && c !== el; c = c.parentElement) {
              const cr = c.getBoundingClientRect()
              if (Math.abs(cr.left - inL) <= 1 && cr.width >= (inR - inL) * 0.5) return true
              const p: HTMLElement | null = c.parentElement
              if (!p) break
              const ps = getComputedStyle(p)
              const visible: Element[] = [...p.children].filter(
                (k) => k.getBoundingClientRect().width > 0,
              )
              if (
                ps.display.includes('flex') &&
                ps.flexDirection === 'row' &&
                /end|space-between/.test(ps.justifyContent) &&
                visible[visible.length - 1] === c
              )
                return true
              if (
                getComputedStyle(c).marginLeft !== '0px' &&
                p &&
                getComputedStyle(p).display.includes('flex') &&
                Math.abs(cr.right - p.getBoundingClientRect().right) <= 1
              )
                return true
            }
            return false
          }
          const take = (q: DOMRect, boxy: boolean) => {
            if (q.width === 0 || q.height === 0) return
            T = Math.min(T, q.top - inT)
            L = Math.min(L, q.left - inL)
            B = Math.min(B, inB - q.bottom)
            if (inR - q.right < R) {
              R = inR - q.right
              rightIsBox = boxy
            }
          }
          const walk = (node: Node) => {
            for (const n of node.childNodes) {
              if (n.nodeType === 3) {
                if (!(n.textContent ?? '').trim()) continue
                const range = document.createRange()
                range.selectNodeContents(n)
                // 글줄 상자: 글자 상자의 세로 가운데에 줄 높이만큼(반쪽 행간은 위아래로 같다)
                const pcs2 = getComputedStyle(n.parentElement!)
                const lh = parseFloat(pcs2.lineHeight) || parseFloat(pcs2.fontSize) * 1.5
                // 가운데 정렬 글(첫 화면 카드처럼 승인된 가운데 정렬)은 감긴 줄의 들쭉날쭉한 양끝이 여백이 아니다 — 가로는 글이 서는 블록의 폭으로 잰다
                const centered = pcs2.textAlign === 'center' && pcs2.display === 'block'
                const pr = n.parentElement!.getBoundingClientRect()
                for (const q of range.getClientRects()) {
                  const mid = (q.top + q.bottom) / 2
                  take(
                    centered
                      ? new DOMRect(pr.left, mid - lh / 2, pr.width, lh)
                      : new DOMRect(q.left, mid - lh / 2, q.width, lh),
                    false,
                  )
                }
                continue
              }
              if (!(n instanceof Element)) continue
              const ecs = getComputedStyle(n)
              if (
                ecs.display === 'none' ||
                ecs.visibility === 'hidden' ||
                n.matches('.sr-only, [data-mock-strip]') ||
                ecs.position === 'fixed'
              )
                continue
              // 닫힌 <details>의 내용은 보이지 않는다(접힌 슬롯) — 좌표는 남아 있어 예전엔 아래 여백이 음수로 나왔다(오판)
              if (!n.checkVisibility()) continue
              const q = n.getBoundingClientRect()
              const control =
                ['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'IMG'].includes(n.tagName) ||
                n.tagName.toLowerCase() === 'svg'
              const surface =
                ecs.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
                parseFloat(ecs.borderTopWidth) > 0 ||
                parseFloat(ecs.borderBottomWidth) > 0
              // 스크롤·잘림 상자(overflow auto/scroll/hidden)는 그 상자까지만 보인다 — 안의 넓은 표가 테두리 밖 좌표를 갖는다(예전 오판: 오른쪽·아래 음수)
              const clips = /auto|scroll|hidden/.test(ecs.overflowX + ecs.overflowY)
              if (control || surface || clips || n.hasAttribute('data-probe-reserve'))
                take(q, endPlaced(n))
              // 접는 손잡이(<summary>)의 ▸ 표시는 글자 노드가 아니라 ::marker다 — 손잡이 왼쪽 끝부터 보이는 내용이다(예전엔 표시를 빼고 글자부터 재서 왼쪽이 넓게 나왔다)
              if (n.tagName === 'SUMMARY' && ecs.display === 'list-item')
                take(
                  new DOMRect(
                    q.left,
                    q.top + parseFloat(ecs.paddingTop),
                    1,
                    q.height - parseFloat(ecs.paddingTop) - parseFloat(ecs.paddingBottom),
                  ),
                  false,
                )
              if (!control && !clips) walk(n)
            }
          }
          walk(el)
          if (Number.isFinite(T)) {
            const bad: string[] = []
            // 위·아래 여백은 보이는 글자 기준(소유자 결정)이라 ink-inset이 잰다 — 글줄 기준과 충돌해 여기서는 재지 않는다.
            // 여기서는 오른쪽 끝에 붙인 상자의 오른쪽 여백 = 왼쪽 여백만 본다.
            void T
            void B
            void reservedSelf
            if (rightIsBox && Math.abs(R - L) > 1)
              bad.push(`right ${R.toFixed(1)} ≠ left ${L.toFixed(1)}`)
            if (bad.length)
              out.push({
                state,
                kind: 'inset',
                where: `${kind} ${label(el)}`,
                detail: bad.join('; '),
              })
          }
        }
        // 카드 제목: 카드 안쪽 시작점에서 제목 글자 윗면까지, 그리고 글자 크기(카드 안의 첫 제목만, 안쪽 상자의 제목은 그 상자 몫)
        let titleOffset: number | null = null
        let titleLeft: number | null = null
        let titleSize = ''
        const h = [...el.querySelectorAll<HTMLElement>('h3')].find(
          (x) => x.getBoundingClientRect().height > 0 && x.closest('[data-mock-strip]') === null,
        )
        if (h) {
          let owner: HTMLElement | null = h.parentElement
          while (owner && owner !== el && !isBox(owner, getComputedStyle(owner)))
            owner = owner.parentElement
          if (owner === el) {
            const range = document.createRange()
            range.selectNodeContents(h)
            const rects = [...range.getClientRects()].filter((q) => q.height > 0)
            const textTop = rects.length
              ? Math.min(...rects.map((q) => q.top))
              : h.getBoundingClientRect().top
            // 카드 테두리 안쪽 → 제목 글자 윗면(위 여백)과, 테두리 안쪽 → 제목 글자 왼쪽(왼쪽 여백). 둘이 같아야 한다(APPROVED.md 공통, ±1 — probe-run)
            titleOffset = Math.round((textTop - (r.top + parseFloat(cs.borderTopWidth))) * 10) / 10
            titleLeft = parseFloat(cs.paddingLeft) // 왼쪽 여백 = 카드 안쪽 여백(제목 앞에 번호 원 등이 서도 여백은 카드의 것)
            titleSize = getComputedStyle(h).fontSize
          }
        }
        out.push({
          state,
          kind: 'box',
          where: label(el),
          detail: JSON.stringify({
            k: boxKind(el, cs),
            bw: cs.borderTopWidth,
            bs: cs.borderTopStyle,
            bc: cs.borderTopColor,
            pt: cs.paddingTop,
            pr: cs.paddingRight,
            pb: cs.paddingBottom,
            pl: cs.paddingLeft,
            gap:
              cs.display.includes('flex') || cs.display.includes('grid')
                ? `${cs.rowGap}/${cs.columnGap}`
                : '-',
            between,
            rows: [...new Set(rows)].sort().join(','),
            app: file && !file.includes('/mockups/') ? file.split('/').pop() : '',
            titleOffset,
            titleLeft,
            titleSize,
            // 닫힌 <details> 상자 — probe-run이 승인된 `not-open:gap-0`(gap만 0)을 변형으로 세지 않게 표시한다
            closedDetails: el.tagName === 'DETAILS' && !(el as HTMLDetailsElement).open,
          }),
        })
        // 상자 밖으로 삐져나온 자식(가로 스크롤 상자 안은 뺀다)
        const br = r
        for (const c of el.querySelectorAll<HTMLElement>('*')) {
          const cr = c.getBoundingClientRect()
          if (
            cr.width === 0 ||
            c.closest('svg, .sr-only, .popover-panel, dialog') !==
              el.closest('svg, .sr-only, .popover-panel, dialog')
          )
            continue
          const sc = scrollerOf(c)
          if (sc && el.contains(sc) && sc !== el) continue
          // 상자 자신이 스크롤 상자면 넘친 자식은 상자 안에서 잘려 스크롤된다 — 테두리 밖으로 나가 보이지 않는다
          if (sc === el && ['auto', 'scroll'].includes(cs.overflowX)) continue
          if (cr.right > br.right + 1.5 || cr.left < br.left - 1.5) {
            out.push({
              state,
              kind: 'escape',
              where: `${label(c)} in ${label(el)}`,
              detail: `child ${Math.round(cr.left)}..${Math.round(cr.right)} box ${Math.round(br.left)}..${Math.round(br.right)}`,
            })
            break
          }
        }
      }
    }
  }
  out.push(...inkGap(state))
  return out
}

/**
 * 보이는 간격(ink-gap): 상자 경계가 아니라 **눈에 보이는 것** 사이를 잰다. 줄 간격이 넓은 글(leading-relaxed 등)은 위아래에
 * 보이지 않는 반행간 (line-height − font-size)/2가 붙어, 상자 간격이 같아도 보이는 간격이 어긋난다(첫 화면 카드: 제목→소개문 22, 단추 사이 12).
 * 글자는 Range.getClientRects 줄마다 세로 가운데 ± font-size/2(= 글줄 상자에서 반행간을 뺀 것), 단추·입력·그림·면/선 있는 상자는 테두리 상자.
 * 카드·작업판(inset이 재는 종류)마다: 세로로 잇단 형제 쌍의 보이는 간격을 그 쌍이 받은 간격 클래스(부모 row-gap, 또는 양의 margin)로 묶어
 * 같은 묶음끼리 ±2px 넘게 다르면 기록한다(반행간 상쇄용 음수 margin은 묶음 열쇠에 넣지 않는다 — 같은 의도로 센다).
 * 그리고 카드 안쪽 위·아래 여백(보이는 것 기준)을 왼쪽 여백과 비교한다(±2).
 */
const INK_SKIP = [
  'panel-table',
  'empty',
  'drop',
  'thumb',
  'thumb-bar',
  'chip',
  'dashed',
  'lock-line',
]
type Ink = { top: number; bottom: number; left: number }
function solidInk(n: Element, ecs: CSSStyleDeclaration): boolean {
  const control =
    ['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'IMG', 'PROGRESS', 'CANVAS'].includes(n.tagName) ||
    n.tagName.toLowerCase() === 'svg'
  const surface =
    ecs.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
    parseFloat(ecs.borderTopWidth) > 0 ||
    parseFloat(ecs.borderBottomWidth) > 0
  return (
    control ||
    surface ||
    /auto|scroll|hidden/.test(ecs.overflowX + ecs.overflowY) ||
    n.hasAttribute('data-probe-reserve')
  )
}
function inkOf(el: Element): Ink | null {
  let top = Infinity,
    bottom = -Infinity,
    left = Infinity
  const add = (t: number, b: number, l: number) => {
    top = Math.min(top, t)
    bottom = Math.max(bottom, b)
    left = Math.min(left, l)
  }
  const visit = (n: Element, root: boolean) => {
    const ecs = getComputedStyle(n)
    if (
      ecs.display === 'none' ||
      ecs.visibility === 'hidden' ||
      n.matches('.sr-only, [data-mock-strip]') ||
      ecs.position === 'fixed'
    )
      return
    if (!n.checkVisibility()) return
    const q = n.getBoundingClientRect()
    if (solidInk(n, ecs) && !(root && q.height === 0)) {
      if (q.width > 0 && q.height > 0) add(q.top, q.bottom, q.left)
      // 면 있는 상자 안의 글은 상자가 감싼다 — 그 상자가 보이는 끝이다
      return
    }
    if (n.tagName === 'SUMMARY' && ecs.display === 'list-item')
      add(
        q.top +
          parseFloat(ecs.paddingTop) +
          (parseFloat(ecs.lineHeight) - parseFloat(ecs.fontSize)) / 2,
        q.bottom -
          parseFloat(ecs.paddingBottom) -
          (parseFloat(ecs.lineHeight) - parseFloat(ecs.fontSize)) / 2,
        q.left,
      )
    for (const c of n.childNodes) {
      if (c.nodeType === 3) {
        if (!(c.textContent ?? '').trim()) continue
        const range = document.createRange()
        range.selectNodeContents(c)
        const pcs = getComputedStyle(c.parentElement!)
        const fs = parseFloat(pcs.fontSize)
        // 가운데 정렬 글은 감긴 줄의 들쭉날쭉한 왼끝이 여백이 아니다 — 글이 서는 블록의 왼끝으로 잰다(inset과 같다)
        const blockLeft =
          pcs.textAlign === 'center' && pcs.display === 'block'
            ? c.parentElement!.getBoundingClientRect().left
            : null
        for (const r of range.getClientRects()) {
          if (r.width === 0 || r.height === 0) continue
          const mid = (r.top + r.bottom) / 2
          add(mid - fs / 2, mid + fs / 2, blockLeft ?? r.left)
        }
      } else if (c instanceof Element) visit(c, false)
    }
  }
  visit(el, true)
  return Number.isFinite(top) ? { top, bottom, left } : null
}
function inkGap(state: string): Finding[] {
  const out: Finding[] = []
  const boxes = [
    ...document.querySelectorAll<HTMLElement>('main *, dialog *, [data-kind="dialog"]'),
  ].filter((el) => {
    if (el.closest('[data-mock-strip]')) return false
    const cs = getComputedStyle(el)
    if (!isBox(el, cs) || !el.checkVisibility()) return false
    const file =
      (el as HTMLElement & { __vueParentComponent?: { type?: { __file?: string } } })
        .__vueParentComponent?.type?.__file ?? ''
    if (file && !file.includes('/mockups/')) return false
    return !INK_SKIP.includes(boxKind(el, cs)) && !['auto', 'scroll'].includes(cs.overflowX)
  })
  const seenBox = new Set<HTMLElement>()
  for (const box of boxes) {
    if (seenBox.has(box)) continue
    seenBox.add(box)
    const cs = getComputedStyle(box)
    const kind = boxKind(box, cs)
    const groups = new Map<string, string[]>()
    const vals = new Map<string, number[]>()
    // 상자 안의 모든 컨테이너(안쪽 상자·조작 요소 안으로는 들어가지 않는다 — 그것은 제 몫)
    const containers: Element[] = [box]
    for (let i = 0; i < containers.length; i++) {
      const c = containers[i]!
      const ccs = getComputedStyle(c)
      if (ccs.display === 'none') continue
      const kids = [...c.children].filter((k) => {
        const kcs = getComputedStyle(k)
        return (
          k.checkVisibility() &&
          k.getBoundingClientRect().height > 0 &&
          !/fixed|absolute/.test(kcs.position) &&
          !k.matches('.sr-only, [data-mock-strip]')
        )
      })
      for (const k of kids) {
        const kcs = getComputedStyle(k)
        if (!(k instanceof HTMLElement && isBox(k, kcs)) && !solidInk(k, kcs)) containers.push(k)
      }
      const col =
        /flex|grid/.test(ccs.display) &&
        !(ccs.display.includes('flex') && ccs.flexDirection.startsWith('row'))
      for (let j = 1; j < kids.length; j++) {
        const a = kids[j - 1]!,
          b = kids[j]!
        const ar = a.getBoundingClientRect(),
          br = b.getBoundingClientRect()
        // 세로로 잇단 쌍만: b가 a 아래에 서고 가로로 겹친다
        if (br.top < ar.bottom - 0.5 || br.left >= ar.right || br.right <= ar.left) continue
        const ai = inkOf(a),
          bi = inkOf(b)
        if (!ai || !bi) continue
        const amb = Math.max(0, parseFloat(getComputedStyle(a).marginBottom)),
          bmt = Math.max(0, parseFloat(getComputedStyle(b).marginTop))
        const key =
          col || ccs.display.includes('flex')
            ? `gap ${ccs.rowGap === 'normal' ? '0px' : ccs.rowGap}${amb + bmt ? ` +m ${amb + bmt}px` : ''}`
            : `m ${Math.max(amb, bmt)}px`
        if (key === 'gap 0px' || key === 'm 0px') continue // 간격을 받지 않은 쌍(글 문단 안의 줄 등)은 의도가 없다
        // 8px 미만 간격(gap-1·gap-1.5)은 이름·환경·값처럼 줄을 잇는 묶음이다 — 글 → 글이 반행간만큼 넓은 것이 줄 간격이지 어긋남이 아니다
        if (parseFloat(key.replace(/^\D+/, '')) < 8 && !key.includes('+m')) continue
        const v = Math.round((bi.top - ai.bottom) * 10) / 10
        vals.set(key, [...(vals.get(key) ?? []), v])
        groups.set(key, [
          ...(groups.get(key) ?? []),
          `${label(a).slice(0, 26)}→${label(b).slice(0, 26)}=${v}`,
        ])
      }
    }
    for (const [key, vs] of vals) {
      if (Math.max(...vs) - Math.min(...vs) > 2)
        out.push({
          state,
          kind: 'ink-gap',
          where: `${kind} ${label(box)}`,
          detail: `${key}: ${groups.get(key)!.join(' | ')}`,
        })
    }
    // 안쪽 여백(보이는 것 기준): 위·아래 = 왼쪽(±2). grid·flex가 늘린 카드는 늘어난 만큼을 아래에서 뺀다.
    const ink = (() => {
      let top = Infinity,
        bottom = -Infinity,
        left = Infinity
      for (const k of box.children) {
        const i = inkOf(k)
        if (!i) continue
        top = Math.min(top, i.top)
        bottom = Math.max(bottom, i.bottom)
        left = Math.min(left, i.left)
      }
      return Number.isFinite(top) ? { top, bottom, left } : null
    })()
    if (!ink || box.hasAttribute('data-probe-reserve')) continue
    const r = box.getBoundingClientRect()
    let stretch = 0
    const pcs = box.parentElement ? getComputedStyle(box.parentElement) : null
    if (pcs && /flex|grid/.test(pcs.display)) {
      const saved = box.style.alignSelf
      box.style.alignSelf = 'start'
      stretch = r.height - box.getBoundingClientRect().height
      box.style.alignSelf = saved
    }
    const T = ink.top - r.top - parseFloat(cs.borderTopWidth)
    const L = ink.left - r.left - parseFloat(cs.borderLeftWidth)
    const B = r.bottom - parseFloat(cs.borderBottomWidth) - Math.max(0, stretch) - ink.bottom
    const bad: string[] = []
    // 소유자 결정: 위·아래 안쪽 여백 = 왼쪽(보이는 글자 기준, ±1.5)
    if (Math.abs(T - L) > 1.5) bad.push(`top ${T.toFixed(1)} ≠ left ${L.toFixed(1)}`)
    if (Math.abs(B - L) > 1.5 && !(stretch > 1 && Math.abs(B + stretch - L) <= 1.5))
      bad.push(`bottom ${B.toFixed(1)} ≠ left ${L.toFixed(1)}`)
    if (bad.length)
      out.push({
        state,
        kind: 'ink-inset',
        where: `inset ${kind} ${label(box)}`,
        detail: bad.join('; '),
      })
  }
  return out
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const strip = () => document.querySelector<HTMLElement>('[data-mock-strip]')
const stripButtons = () =>
  [...(strip()?.querySelectorAll<HTMLButtonElement>('button') ?? [])].filter(
    (b) => !/알림 예시/.test(b.innerText),
  )
const name = (b: HTMLElement) => b.innerText.trim().replace(/\s+/g, ' ')

/** 이 상태에서 팝오버를 하나씩 열어 잰다. */
async function probePopovers(state: string): Promise<Finding[]> {
  const out: Finding[] = []
  const triggers = [
    ...document.querySelectorAll<HTMLElement>('main [aria-expanded="false"]'),
  ].filter((b) => b.getBoundingClientRect().width > 0)
  for (const tr of triggers.slice(0, 20)) {
    tr.click()
    await wait(120)
    if (document.querySelector('.popover-panel'))
      out.push(...probe(`${state} › 팝오버 "${name(tr).slice(0, 20)}"`))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    if (tr.getAttribute('aria-expanded') === 'true') tr.click()
    await wait(80)
  }
  return out
}

/**
 * 상태가 바뀌어도 화면이 움직이면 안 된다(소유자). 할 일 카드의 위·높이와, 작업판 첫 요소(할 일 목록·숫자 칸 다음)의 위를 잰다.
 * 목업 틀 기준 좌표다(스크롤·목업 띠와 무관).
 */
type Frame = Record<string, number>
/** 기준점: 목업 틀의 왼쪽 위. 틀 위의 목업 도구 띠(줄 수가 화면마다 다르다)는 재지 않는다. */
const origin = { x: 0, y: 0 }
/** 상자의 안쪽 시작점(테두리 + 여백 뒤). */
function contentStart(el: Element, prefix: string, out: Frame): void {
  const r = el.getBoundingClientRect()
  const cs = getComputedStyle(el)
  out[`${prefix} content left`] = Math.round(
    r.left - origin.x + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft),
  )
  out[`${prefix} content top`] = Math.round(
    r.top - origin.y + parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop),
  )
  const first = [...el.children].find((c) => c.getBoundingClientRect().height > 0)
  if (first) {
    const fr = first.getBoundingClientRect()
    out[`${prefix} first-child left`] = Math.round(fr.left - origin.x)
    out[`${prefix} first-child top`] = Math.round(fr.top - origin.y)
  }
}
/** 할 일 카드 문구 블록의 글줄 수(문장이 길어 감기면 늘어난다). */
function sentenceLines(task: Element): number {
  const block = task.querySelector('[data-probe="sentence"]')
  if (!block) return 0
  let n = 0
  for (const p of block.querySelectorAll('p')) {
    const tops = new Set<number>()
    const range = document.createRange()
    range.selectNodeContents(p)
    for (const q of range.getClientRects()) if (q.width > 0) tops.add(Math.round(q.top))
    n += tops.size
  }
  return n
}
function frame(): Frame | null {
  const task = document.querySelector<HTMLElement>('main [data-probe="task"]')
  if (!task || task.getBoundingClientRect().height === 0) return null
  const root = task.parentElement!.getBoundingClientRect()
  origin.x = root.left
  origin.y = root.top
  const f: Frame = {}
  const title = task.parentElement?.querySelector('header h2')
  if (title) {
    const tr = title.getBoundingClientRect()
    f['title left'] = Math.round(tr.left - origin.x)
    f['title top'] = Math.round(tr.top - origin.y)
  }
  const r = task.getBoundingClientRect()
  f['task left'] = Math.round(r.left - origin.x)
  f['task top'] = Math.round(r.top - origin.y)
  f['task height'] = Math.round(r.height)
  contentStart(task, 'task', f)
  // 단추 줄: 넓은 화면은 카드 안의 오른쪽 묶음, 휴대폰은 엄지 바 — 오른쪽 끝과 위
  const actions = task.querySelector('[data-probe="actions"]')
  if (actions && actions.getBoundingClientRect().width > 0) {
    const ar = actions.getBoundingClientRect()
    f['actions right'] = Math.round(ar.right - origin.x)
    f['actions top'] = Math.round(ar.top - origin.y)
  }
  // 휴대폰 엄지 바: 높이가 바뀌면 그 위 내용이 가려지는 폭이 바뀐다
  const thumb = task.parentElement!.lastElementChild
  if (thumb && thumb.classList.contains('sticky') && thumb.getBoundingClientRect().height > 0) {
    f['thumb height'] = Math.round(thumb.getBoundingClientRect().height)
    // 엄지 바의 #below 자리(첫 자식, empty:hidden)가 보이는가 — 보임이 바뀌면 높이가 바뀌어도 된다(소유자 결정)
    const hold = thumb.firstElementChild
    f['_thumb below'] =
      hold && hold !== thumb.lastElementChild && hold.getBoundingClientRect().height > 0 ? 1 : 0
  }
  // 할 일 카드의 #below가 보이는가, 할 일 문장이 몇 줄인가 — 높이 비교의 무리를 가른다(밑줄로 시작하는 값은 비교하지 않는다)
  f['_below'] = [...task.children].some(
    (c) => getComputedStyle(c).order !== '0' && c.getBoundingClientRect().height > 0,
  )
    ? 1
    : 0
  f['_lines'] = sentenceLines(task)
  const list = task.parentElement!.querySelector(':scope > ul')
  const factsRow = task.parentElement!.querySelector(':scope > dl')
  f['_list h'] = list ? Math.round(list.getBoundingClientRect().height) : 0
  f['_facts h'] = factsRow ? Math.round(factsRow.getBoundingClientRect().height) : 0
  let work: Element | null = task.nextElementSibling
  while (work && (work.tagName === 'UL' || work.tagName === 'DL')) work = work.nextElementSibling
  if (work && work.getBoundingClientRect().height > 0) {
    const wr = work.getBoundingClientRect()
    f['work top'] = Math.round(wr.top - origin.y)
    f['work left'] = Math.round(wr.left - origin.x)
    contentStart(work, 'work', f)
  }
  // 틀의 켜(할 일 카드·할 일 목록·숫자 칸 줄·작업판 첫 요소)마다 왼쪽·폭·위 켜와의 간격 — 화면끼리 같아야 한다
  const layers: [string, Element | null][] = [
    ['task', task],
    ['facts', task.parentElement!.querySelector(':scope > dl')],
    ['work', work],
  ]
  for (const [role, el] of layers) {
    if (!el || el.getBoundingClientRect().height === 0) continue
    const er = el.getBoundingClientRect()
    let prev = el.previousElementSibling
    while (prev && prev.getBoundingClientRect().height === 0) prev = prev.previousElementSibling
    f[role + ' width'] = Math.round(er.width)
    f[role + ' left'] = Math.round(er.left - origin.x)
    if (prev) f[role + ' gap above'] = Math.round(er.top - prev.getBoundingClientRect().bottom)
  }
  return f
}
/** 목업 틀의 머리(할 일 카드 위 페이지 제목·목적). */
function pageTitle(): string {
  const task = document.querySelector<HTMLElement>('main [data-probe="task"]')
  // 제목 + 목적 문장: 같은 단계라도 자료 종류가 다르면(표 예측 ↔ 이미지 예측) 목적이 다른 화면이다
  return (
    task?.parentElement?.querySelector('header')?.textContent?.trim().replace(/\s+/g, ' ') ?? ''
  )
}
/** 화면을 넘겨도 같은 자리에 서야 하는 것 — 러너가 화면끼리 비교한다. */
// 세로 위치(제목·할 일 카드의 top)는 화면끼리 맞추지 않는다 — 소유자: 간격 균일이 화면 간 위치 일치보다 우선.
// 머리 높이를 예약해 위치를 맞추면 목적이 한 줄인 화면에서 머리~카드 간격이 다른 간격보다 길어진다(head-gap이 잰다).
const CROSS_SCREEN = [
  'title left',
  'task left',
  'task content left',
  'task first-child left',
  'task width',
  'task gap above',
  'facts left',
  'facts width',
  'facts gap above',
  'work left',
  'work width',
  'work gap above',
]
/**
 * 비교(1px 넘게 다르면 shift): 할 일 카드는 늘 전부. 작업판 첫 요소는 같은 큰 분기 안(하위 분기 ↔ 그 부모)에서만 —
 * 큰 분기는 다른 화면 전체가 바뀐다.
 */
function shift(state: string, ref: Frame | null, now: Frame | null, withWork: boolean): Finding[] {
  if (!ref || !now) return []
  const out: Finding[] = []
  // 할 일 카드의 높이 변화(#below가 뜨고 짐, 문장이 감겨 줄 수가 바뀜)는 소유자 결정으로 허용된다 — 높이 자체는 task-height가
  // (#below 없음·같은 줄 수끼리) 잰다. 그 변화분만큼 아래 켜가 밀리는 것은 움직임으로 세지 않는다: 카드 아래 켜는 변화분을 빼고,
  // 세로 가운데로 선 카드 안 요소(배지·단추 줄)는 첫 줄이 커진 만큼의 절반까지 허용한다.
  const dH = (now['task height'] ?? 0) - (ref['task height'] ?? 0)
  // 카드 아래 켜는 할 일 영역 전체(카드 + 할 일 목록 + 숫자 칸 줄)의 높이 변화만큼 밀린다 — 학습 유형에 따라 할 일·숫자 칸 수가 달라진다(내용 변화)
  const dAll =
    dH +
    ((now['_list h'] ?? 0) - (ref['_list h'] ?? 0)) +
    ((now['_facts h'] ?? 0) - (ref['_facts h'] ?? 0))
  const below = ['work', 'facts']
  for (const k of Object.keys(ref)) {
    if (k.startsWith('_')) continue
    if (!withWork && k.startsWith('work')) continue
    if (now[k] === undefined) continue
    // #below가 있는 상태의 높이는 묶지 않는다(task-height도 #below 없는 상태만 잰다) — #below의 내용(잠김 이유 줄 수·진행 막대)에 따라 다르다
    if (
      k === 'task height' &&
      (ref['_below'] !== now['_below'] || ref['_lines'] !== now['_lines'] || now['_below'] === 1)
    )
      continue
    if (
      k === 'thumb height' &&
      (ref['_thumb below'] !== now['_thumb below'] || now['_thumb below'] === 1)
    )
      continue
    let d = now[k]! - ref[k]!
    if (
      below.some((b) => k.startsWith(b)) &&
      /top$/.test(k) &&
      [dH, dAll].some((x) => Math.abs(d - x) <= 1)
    )
      d = 0
    if ((k === 'task first-child top' || k === 'actions top') && Math.abs(d - dH / 2) <= 1) d = 0
    if (Math.abs(d) > 1)
      out.push({
        state,
        kind: 'shift',
        where: k,
        detail: `${ref[k]}→${now[k]}${dH ? ` (task Δ${dH})` : ''}`,
      })
  }
  return out
}

/** 배경색의 불투명도(0~1). rgb()/rgba()/oklch(… / a)/color(… / a) 모두. */
function alpha(color: string): number {
  if (color === 'transparent') return 0
  const slash = color.match(/\/\s*([\d.]+)(%?)\s*\)$/)
  if (slash) return slash[2] ? parseFloat(slash[1]!) / 100 : parseFloat(slash[1]!)
  const rgba = color.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)$/)
  return rgba ? parseFloat(rgba[1]!) : 1
}
/**
 * 비침(see-through): 붙는(sticky) 요소는 자기 면이 완전 불투명해야 한다 — 스크롤하면 뒤의 글자가 비친다(소유자).
 * 스크롤 상자를 끝까지 민 상태에서, 붙는 요소의 가운데 지점에 그 요소(또는 자손)가 아닌 글자 요소가 위에 서 있는지도 본다.
 */
function seeThrough(state: string): Finding[] {
  const out: Finding[] = []
  const root = document.querySelector('main')
  if (!root) return out
  for (const el of root.querySelectorAll<HTMLElement>('*')) {
    const cs = getComputedStyle(el)
    if (cs.position !== 'sticky' || el.closest('[data-mock-strip]')) continue
    const r = el.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) continue
    if (alpha(cs.backgroundColor) < 1) {
      out.push({
        state,
        kind: 'see-through',
        where: label(el),
        detail: `background ${cs.backgroundColor}`,
      })
      continue
    }
    const x = r.left + r.width / 2
    const y = r.top + r.height / 2
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue
    const top = document.elementFromPoint(x, y)
    // 대화상자·팝오버·고정 알림처럼 일부러 위에 뜨는 층은 비침이 아니다
    const overlay = (x: Element) => {
      for (let q: Element | null = x; q; q = q.parentElement) {
        if (
          q.tagName === 'DIALOG' ||
          q.classList.contains('popover-panel') ||
          getComputedStyle(q).position === 'fixed'
        )
          return true
      }
      return false
    }
    // 셸(머리 띠·단계 바)은 main 밖에서 일부러 위에 붙는 층이다 — 본문이 비치는 것이 아니다
    if (
      top &&
      root.contains(top) &&
      !el.contains(top) &&
      !top.contains(el) &&
      !overlay(top) &&
      el.compareDocumentPosition(top) & Node.DOCUMENT_POSITION_FOLLOWING &&
      ownsText(top)
    ) {
      out.push({ state, kind: 'see-through', where: label(el), detail: `covered by ${label(top)}` })
    }
  }
  return out
}
/** 스크롤 상자를 끝까지 밀고 비침을 잰 뒤 되돌린다. */
async function seeThroughScrolled(state: string): Promise<Finding[]> {
  const boxes = [...document.querySelectorAll<HTMLElement>('main *')].filter((b) => {
    const cs = getComputedStyle(b)
    return (
      /auto|scroll/.test(cs.overflowX + cs.overflowY) &&
      (b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1)
    )
  })
  const saved = boxes.map((b) => [b.scrollLeft, b.scrollTop] as const)
  const out: Finding[] = [...seeThrough(state)]
  if (boxes.length) {
    for (const b of boxes) {
      b.scrollLeft = b.scrollWidth
      b.scrollTop = b.scrollHeight
    }
    await wait(60)
    out.push(...seeThrough(`${state} (스크롤 끝)`))
    boxes.forEach((b, i) => {
      b.scrollLeft = saved[i]![0]
      b.scrollTop = saved[i]![1]
    })
  }
  return out
}
/** 붙는 요소의 기준 상자: 가장 가까운 스크롤 상자(overflow가 visible이 아닌 조상). 없으면 문서. */
function stickScroller(el: Element): Element {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const cs = getComputedStyle(p)
    if (cs.overflowY !== 'visible' || cs.overflowX !== 'visible') return p
  }
  return document.documentElement
}
/** 지금 붙어 있는가: 기준 상자의 보이는 칸 끝에서 top(또는 bottom)만큼 떨어진 자리에 서 있다(1px). */
function stuck(el: HTMLElement): boolean {
  const cs = getComputedStyle(el)
  const sc = stickScroller(el)
  const r = el.getBoundingClientRect()
  const doc = sc === document.documentElement
  const sr = sc.getBoundingClientRect()
  const top = doc ? 0 : sr.top + sc.clientTop
  const bottom = doc ? innerHeight : top + sc.clientHeight
  if (cs.top !== 'auto' && Math.abs(r.top - (top + parseFloat(cs.top))) <= 1) return true
  if (cs.bottom !== 'auto' && Math.abs(r.bottom - (bottom - parseFloat(cs.bottom))) <= 1)
    return true
  return false
}
/**
 * 붙는 할 일 카드의 위 간격(sticky-gap): 넓은 화면에서 스크롤한 뒤 카드 위 − 셸 아래 == 카드 왼쪽 − 틀 왼쪽(1px).
 * 휴대폰 엄지 바: 아래 단계 바와의 간격 == 좌우 간격(둘 다 0, 가장자리까지).
 */
async function stickyGap(state: string): Promise<Finding[]> {
  const task = document.querySelector<HTMLElement>('main [data-probe="task"]')
  if (!task) return []
  const out: Finding[] = []
  const shellTop =
    parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--shell-top')) || 0
  const shellBottom =
    innerHeight -
    (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--shell-bottom')) || 0)
  const frameLeft = task.parentElement!.getBoundingClientRect().left
  let scroller: HTMLElement | null = task.parentElement
  while (
    scroller &&
    !(
      /auto|scroll/.test(getComputedStyle(scroller).overflowY) &&
      scroller.scrollHeight > scroller.clientHeight
    )
  )
    scroller = scroller.parentElement
  // 셸 헤더의 아래선: 셸이 덮는 높이(--shell-top)와 스크롤 상자의 윗변 중 아래쪽. 넓은 화면은 본문(main)만 스크롤하고
  // 그 상자가 헤더 아래에서 시작한다 — --shell-top은 0이고 붙는 기준은 스크롤 상자의 윗변이다(예전엔 0으로 재서 92px로 오판).
  const shellLine = Math.max(shellTop, scroller ? scroller.getBoundingClientRect().top : 0)
  const before = scroller ? scroller.scrollTop : scrollY
  if (scroller) scroller.scrollTop = scroller.scrollHeight
  else scrollTo(0, document.documentElement.scrollHeight)
  await wait(80)
  // 실제로 붙었을 때만(틀이 셸 위로 올라갔을 때) 잰다 — 내용이 짧아 안 붙는 화면은 붙는 간격이 없다
  if (
    getComputedStyle(task).position === 'sticky' &&
    task.parentElement!.getBoundingClientRect().top < shellLine
  ) {
    const r = task.getBoundingClientRect()
    const side = r.left - frameLeft
    if (Math.abs(r.top - shellLine - side) > 1)
      out.push({
        state,
        kind: 'sticky-gap',
        where: 'task card',
        detail: `top gap ${Math.round(r.top - shellLine)} ≠ side ${Math.round(side)}`,
      })
  }
  const thumb = task.parentElement!.lastElementChild as HTMLElement | null
  if (
    thumb &&
    getComputedStyle(thumb).position === 'sticky' &&
    thumb.getBoundingClientRect().height > 0 &&
    task.parentElement!.getBoundingClientRect().bottom > shellBottom + 1
  ) {
    const tr = thumb.getBoundingClientRect()
    const side = tr.left - 0
    if (Math.abs(shellBottom - tr.bottom - side) > 1)
      out.push({
        state,
        kind: 'sticky-gap',
        where: 'thumb bar',
        detail: `bottom gap ${Math.round(shellBottom - tr.bottom)} ≠ side ${Math.round(side)}`,
      })
  }
  // 붙는 것끼리 겹치지 않는다(소유자, see-through와 별개): 스크롤 여러 지점에서 sticky 상자끼리 교차하면 실패.
  // 같은 열(가로가 겹침)에서 위아래로 붙어 선 판 사이 간격은 틀 gap(할 일 카드의 옆 여백과 같은 값)이다.
  const frameGap = parseFloat(getComputedStyle(task.parentElement!).rowGap) || 0
  const max = scroller
    ? scroller.scrollHeight - scroller.clientHeight
    : document.documentElement.scrollHeight - innerHeight
  for (const frac of [0.25, 0.5, 0.75, 1]) {
    if (scroller) scroller.scrollTop = max * frac
    else scrollTo(0, max * frac)
    await wait(60)
    const sticky = [...document.querySelectorAll<HTMLElement>('main *')].filter(
      (e) =>
        getComputedStyle(e).position === 'sticky' &&
        e.getBoundingClientRect().height > 0 &&
        !e.closest('[data-mock-strip]'),
    )
    for (let i = 0; i < sticky.length; i++) {
      for (let j = i + 1; j < sticky.length; j++) {
        const a = sticky[i]!.getBoundingClientRect()
        const b = sticky[j]!.getBoundingClientRect()
        if (sticky[i]!.contains(sticky[j]!) || sticky[j]!.contains(sticky[i]!)) continue
        // 붙는 기준(가장 가까운 스크롤 상자)이 다르면 같은 층이 아니다 — 표 머리(sticky top-0)는 제 표의 스크롤 상자 안에서 붙고,
        // 그 상자째 본문과 함께 할 일 카드 밑으로 지나간다(본문이 카드 밑으로 지나가는 것과 같다)
        if (stickScroller(sticky[i]!) !== stickScroller(sticky[j]!)) continue
        const xo = a.left < b.right - 1 && b.left < a.right - 1
        if (!xo) continue
        // 둘 다 실제로 붙어 있을 때만 잰다. 붙기 전(흐름 속)의 판이 아래 엄지 바 밑으로 지나가거나 위 카드와 거리가 다른 것은 본문 스크롤이다
        if (!stuck(sticky[i]!) || !stuck(sticky[j]!)) continue
        const [up, down] = a.top <= b.top ? [a, b] : [b, a]
        const gap = down.top - up.bottom
        if (gap < -1)
          out.push({
            state,
            kind: 'sticky-overlap',
            where: `${label(sticky[i]!)} × ${label(sticky[j]!)}`,
            detail: `scroll ${frac}: overlap ${Math.round(-gap)}px`,
          })
        // 위에 함께 붙은 판끼리(둘 다 top 기준)의 간격은 틀 gap
        else if (
          getComputedStyle(sticky[i]!).top !== 'auto' &&
          getComputedStyle(sticky[j]!).top !== 'auto' &&
          Math.abs(gap - frameGap) > 1
        )
          out.push({
            state,
            kind: 'sticky-overlap',
            where: `${label(sticky[i]!)} × ${label(sticky[j]!)}`,
            detail: `scroll ${frac}: gap ${Math.round(gap)} ≠ frame gap ${Math.round(frameGap)}`,
          })
      }
    }
  }
  if (scroller) scroller.scrollTop = before
  else scrollTo(0, before)
  await wait(40)
  return out
}

/**
 * 셸 겹침(shell-overlap): 본문을 처음부터 끝까지 작은 보폭으로 스크롤하며, 셸 고정 요소(위 머리 띠, 휴대폰의 아래 탐색 nav,
 * 엄지 바, lg에서 붙는 할 일 카드) 안의 여러 점에서 맨 위 요소가 그 요소 바깥이면 기록한다 — 본문이 셸 위로 올라온 것이다.
 * 대화상자·팝오버·토스트(일부러 위에 뜨는 층)는 뺀다. lg 미만의 할 일 카드는 붙지 않아야 한다(position static).
 */
const SHELL_STEP = 24
async function shellOverlap(state: string): Promise<Finding[]> {
  const out: Finding[] = []
  const task = document.querySelector<HTMLElement>('main [data-probe="task"]')
  const lg = innerWidth >= 1024
  if (task && !lg && getComputedStyle(task).position !== 'static')
    out.push({
      state,
      kind: 'shell-overlap',
      where: 'task card position',
      detail: `${getComputedStyle(task).position} at <lg (want static)`,
    })
  const fixedish = (e: Element) => /fixed|sticky/.test(getComputedStyle(e).position)
  const header = [...document.querySelectorAll<HTMLElement>('header')].find(
    (h) => !h.closest('main') && h.getBoundingClientRect().height > 0,
  )
  const nav = [...document.querySelectorAll<HTMLElement>('nav')].find(
    (n) =>
      !n.closest('main') &&
      getComputedStyle(n).position === 'fixed' &&
      n.getBoundingClientRect().height > 0,
  )
  const targets: [string, HTMLElement | null | undefined][] = [
    ['header', header],
    ['bottom nav', nav],
    ['thumb bar', document.querySelector<HTMLElement>('main [data-kind="thumb-bar"]')],
    [
      'task card (lg sticky)',
      lg && task && getComputedStyle(task).position === 'sticky' ? task : null,
    ],
  ]
  const live = targets.filter(
    (t): t is [string, HTMLElement] =>
      !!t[1] &&
      t[1].getBoundingClientRect().height > 0 &&
      getComputedStyle(t[1]).display !== 'none',
  )
  const overlay = (x: Element) => {
    for (let q: Element | null = x; q; q = q.parentElement) {
      if (
        q.tagName === 'DIALOG' ||
        q.classList.contains('popover-panel') ||
        q.classList.contains('toast-stack') ||
        q.closest('.toast-stack')
      )
        return true
      // 목업이 그린 대화상자·알림(data-kind=dialog)과 화면 전체를 덮는 fixed 오버레이(대화상자 뒷면)도 일부러 위에 뜨는 층이다
      if (q.getAttribute('data-kind') === 'dialog') return true
      // (inset-0으로 판단한다 — 유리 질감의 backdrop-filter가 fixed의 기준 상자를 바꿔 크기로는 화면 전체인지 못 잰다)
      const qs = getComputedStyle(q)
      if (
        qs.position === 'fixed' &&
        [qs.top, qs.right, qs.bottom, qs.left].every((v) => v === '0px')
      )
        return true
    }
    return false
  }
  let scroller: HTMLElement | null = task?.parentElement ?? document.querySelector('main')
  while (
    scroller &&
    !(
      /auto|scroll/.test(getComputedStyle(scroller).overflowY) &&
      scroller.scrollHeight > scroller.clientHeight
    )
  )
    scroller = scroller.parentElement
  const before = scroller ? scroller.scrollTop : scrollY
  const max = scroller
    ? scroller.scrollHeight - scroller.clientHeight
    : document.documentElement.scrollHeight - innerHeight
  const seen = new Map<string, { n: number; first: string }>()
  for (let y = 0; ; y = Math.min(max, y + SHELL_STEP)) {
    if (scroller) scroller.scrollTop = y
    else scrollTo(0, y)
    for (const [role, el] of live) {
      // 붙지 않은 판(흐름 속 엄지 바·할 일 카드)은 본문의 일부다 — 붙었을 때만 셸이다
      if (getComputedStyle(el).position === 'sticky' && !stuck(el)) continue
      if (!fixedish(el)) continue
      const r = el.getBoundingClientRect()
      const x0 = Math.max(r.left, 0) + 6
      const x1 = Math.min(r.right, innerWidth) - 6
      const y0 = Math.max(r.top, 0) + 6
      const y1 = Math.min(r.bottom, innerHeight) - 6
      if (x1 <= x0 || y1 <= y0) continue
      for (const fx of [0, 0.25, 0.5, 0.75, 1]) {
        for (const fy of [0, 0.5, 1]) {
          const px = x0 + (x1 - x0) * fx
          const py = y0 + (y1 - y0) * fy
          const top = document.elementFromPoint(px, py)
          if (!top || el.contains(top) || overlay(top)) continue
          const k = `${role} ← ${label(top)}`
          const v = seen.get(k) ?? {
            n: 0,
            first: `scroll ${Math.round(y)}/${Math.round(max)} at (${Math.round(px)},${Math.round(py)})`,
          }
          v.n += 1
          seen.set(k, v)
        }
      }
    }
    if (y >= max) break
  }
  for (const [k, v] of seen)
    out.push({ state, kind: 'shell-overlap', where: k, detail: `${v.first}, ${v.n} point(s)` })
  if (scroller) scroller.scrollTop = before
  else scrollTo(0, before)
  await wait(40)
  return out
}
/** 할 일 카드 위·아래 간격(task-gap): 화면끼리 같아야 한다 — 러너가 폭·테마마다 다수결과 비교한다. 아래 간격은 바로 아래 보이는 요소까지. */
function taskGap(state: string): Finding[] {
  const task = document.querySelector<HTMLElement>('main [data-probe="task"]')
  if (!task || task.getBoundingClientRect().height === 0) return []
  const r = task.getBoundingClientRect()
  let prev = task.previousElementSibling
  while (prev && prev.getBoundingClientRect().height === 0) prev = prev.previousElementSibling
  let next = task.nextElementSibling
  while (next && next.getBoundingClientRect().height === 0) next = next.nextElementSibling
  const d: Record<string, string | number> = {}
  if (prev) d['above'] = Math.round(r.top - prev.getBoundingClientRect().bottom)
  if (next) {
    d['below'] = Math.round(next.getBoundingClientRect().top - r.bottom)
    const cs = getComputedStyle(next)
    d['next'] =
      `${next.tagName.toLowerCase()}${next.getAttribute('data-kind') ? `[${next.getAttribute('data-kind')}]` : ''} mt=${cs.marginTop} class="${(next.getAttribute('class') ?? '').slice(0, 60)}"`
  }
  return [{ state, kind: 'task-gap', where: 'task', detail: JSON.stringify(d) }]
}

async function probeScreen(screen: string): Promise<Finding[]> {
  const base = location.hash.split('?')[0]
  location.hash = `${base}?screen=${screen}`
  await wait(1500)
  const all: Finding[] = [
    ...probe('(기본)'),
    ...taskGap('(기본)'),
    ...(await shellOverlap('(기본)')),
    ...(await seeThroughScrolled('(기본)')),
    ...(await stickyGap('(기본)')),
    ...(await probePopovers('(기본)')),
  ]
  // 모든 details를 닫은 상태도 잰다(inset 등) — 닫힌 flex details의 내용 칸에 gap이 붙어 아래 여백이 16px 컸다(감사).
  {
    const opened = [...document.querySelectorAll<HTMLDetailsElement>('main details[open]')].filter(
      (d) => !d.closest('[data-mock-strip]'),
    )
    if (opened.length) {
      for (const d of opened) d.open = false
      await wait(150)
      all.push(...probe('(기본) details 닫음'))
      for (const d of opened) d.open = true
      await wait(150)
    }
  }
  const home = frame()
  const homeTitle = pageTitle()
  // 할 일 카드 높이는 모든 화면·상태에서 폭별 한 값(소유자) — 상태마다 남기고 probe-run이 화면을 넘어 모은다.
  // 소유자 결정(APPROVED.md 할 일 카드): 평소 슬림, #below(잠김 이유·진행 막대)는 뜰 때만 카드 아래 전체 폭 한 줄(order-last basis-full)로 붙어
  // 높이가 는다. 그래서 높이 하나 검사는 #below가 보이지 않는 상태만 대상이고(probe-run이 모은다), #below가 보이면 그 줄이 카드 안쪽 전체 폭인지 잰다
  // (문장·단추가 찌그러지지 않는지는 squeeze·clip이 이미 본다).
  const taskH = (state: string, fr: Record<string, number> | null): Finding[] => {
    if (!fr || !('task height' in fr)) return []
    const task = document.querySelector<HTMLElement>('main [data-probe="task"]')
    const below = task
      ? [...task.children].find(
          (c): c is HTMLElement =>
            c instanceof HTMLElement &&
            getComputedStyle(c).order !== '0' &&
            c.getBoundingClientRect().height > 0,
        )
      : undefined
    // where = 할 일 문장 줄 수: 높이 하나 검사는 #below 없는 상태 중 줄 수가 같은 것끼리(소유자 결정 — 문장이 감겨 커지는 것은 허용)
    if (!task || !below)
      return [
        {
          state,
          kind: 'task-h',
          where: `lines ${fr['_lines'] ?? 0}`,
          detail: String(fr['task height']),
        },
      ]
    const cs = getComputedStyle(task)
    const tr = task.getBoundingClientRect()
    const inner =
      tr.width -
      parseFloat(cs.borderLeftWidth) -
      parseFloat(cs.borderRightWidth) -
      parseFloat(cs.paddingLeft) -
      parseFloat(cs.paddingRight)
    const br = below.getBoundingClientRect()
    const out: Finding[] = [
      { state, kind: 'task-h-below', where: 'task', detail: String(fr['task height']) },
    ]
    if (Math.abs(br.width - inner) > 1)
      out.push({
        state,
        kind: 'task-below',
        where: label(below),
        detail: `below width ${Math.round(br.width)} ≠ card inner ${Math.round(inner)}`,
      })
    return out
  }
  all.push(...taskH('(기본)', home))
  if (home)
    all.push({
      state: '(기본)',
      kind: 'frame',
      where: 'home',
      detail: JSON.stringify(
        Object.fromEntries(CROSS_SCREEN.filter((k) => k in home).map((k) => [k, home[k]])),
      ),
    })
  const top = stripButtons().map(name)
  for (const a of top) {
    const ba = stripButtons().find((b) => name(b) === a)
    if (!ba) continue
    ba.click()
    await wait(200)
    const parent = frame()
    // 큰 분기가 다른 화면(페이지 제목이 바뀜, 예: 데이터 → 전처리 → 학습)이면 할 일 카드 자리는 비교하지 않는다 —
    // 소유자: 간격 균일이 화면 간 위치 일치보다 우선(화면 간 차이는 CROSS_SCREEN이 본다). 같은 화면 안의 상태 전환만 비교.
    all.push(...taskH(a, parent))
    const sameScreen = pageTitle() === homeTitle
    if (sameScreen) all.push(...shift(a, home, parent, false))
    all.push(
      ...probe(a),
      ...taskGap(a),
      ...(await shellOverlap(a)),
      ...(await seeThroughScrolled(a)),
      ...(await probePopovers(a)),
    )
    // 이 상태에서 새로 생긴 하위 분기
    const sub = stripButtons()
      .map(name)
      .filter((n) => !top.includes(n))
    for (const s of sub) {
      const bs = stripButtons().find((b) => name(b) === s)
      if (!bs) continue
      bs.click()
      await wait(200)
      const subFrame = frame()
      all.push(...taskH(`${a} › ${s}`, subFrame))
      all.push(...shift(`${a} › ${s}`, parent, subFrame, true))
      all.push(
        ...(await seeThroughScrolled(`${a} › ${s}`)),
        ...probe(`${a} › ${s}`),
        ...taskGap(`${a} › ${s}`),
        ...(await shellOverlap(`${a} › ${s}`)),
        ...(await probePopovers(`${a} › ${s}`)),
      )
    }
    // 열린 목업 대화상자가 다음 상태를 덮지 않게 닫는다
    for (const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) d.close()
  }
  return all
}

declare global {
  interface Window {
    __probeScreen: typeof probeScreen
  }
}
window.__probeScreen = probeScreen
export {}
