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

function probe(state: string): Finding[] {
  const out: Finding[] = []
  const root = document.querySelector('main')
  if (!root) return out
  if (document.documentElement.scrollWidth > window.innerWidth + 1) {
    out.push({ state, kind: 'overflow', where: 'document', detail: `${document.documentElement.scrollWidth}>${window.innerWidth}` })
  }
  // 할 일 카드는 한 줄(소유자): 보이는 자식끼리 세로 범위가 겹쳐야 한다
  const task = root.querySelector<HTMLElement>('[data-probe="task"]')
  if (task) {
    const kids = [...task.children].map((c) => c.getBoundingClientRect()).filter((q) => q.height > 0)
    const wrapped = kids.some((a) => kids.some((b) => a.bottom <= b.top + 1))
    if (wrapped) out.push({ state, kind: 'task-wrap', where: label(task), detail: kids.map((q) => Math.round(q.top)).join(',') })
    // 배지·문구 블록·단추 줄의 세로 중심이 1px 안에서 같다
    const mid = (q: DOMRect) => (q.top + q.bottom) / 2
    const parts = [task.firstElementChild, task.querySelector('[data-probe="sentence"]'), task.querySelector('[data-probe="actions"]')]
      .map((x) => x?.getBoundingClientRect())
      .filter((q): q is DOMRect => !!q && q.height > 0)
    if (parts.some((q) => Math.abs(mid(q) - mid(parts[0]!)) > 1)) {
      out.push({ state, kind: 'task-center', where: label(task), detail: parts.map((q) => Math.round(mid(q))).join(',') })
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
      if (Math.abs(tt - hb - gapY) > 1) out.push({ state, kind: 'head-gap', where: label(task), detail: `head→task ${Math.round(tt - hb)} ≠ gap ${gapY}` })
      // 머리 안의 마지막 글줄 아래 ~ 머리 아래: 0이어야(빈 예약 높이 없음)
      const last = head.lastElementChild?.getBoundingClientRect()
      if (last && hb - last.bottom > 1) out.push({ state, kind: 'head-gap', where: 'header', detail: `reserved ${Math.round(hb - last.bottom)}px below text` })
    }
  }
  // 아이콘(그림·aria-hidden 표시)과 글이 나란한 줄: 둘의 세로 중심이 1px 안
  for (const row of root.querySelectorAll<HTMLElement>('*')) {
    if (row.closest('[data-mock-strip], svg')) continue
    const rcs = getComputedStyle(row)
    if (!rcs.display.includes('flex') || rcs.flexDirection !== 'row') continue
    const kids = [...row.children].filter((c) => c.getBoundingClientRect().height > 0)
    const icon = kids.find((c) => c.tagName.toLowerCase() === 'svg' || (c.getAttribute('aria-hidden') === 'true' && (c as HTMLElement).innerText?.trim().length <= 2))
    const textKid = kids.find((c) => c !== icon && ((c as HTMLElement).innerText ?? '').trim().length > 2)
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
      out.push({ state, kind: 'icon-center', where: label(row), detail: `icon ${Math.round(ir.top)}..${Math.round(ir.bottom)} text ${Math.round(tr.top)}..${Math.round(tr.bottom)}` })
    }
  }
  const scope = [root,...document.querySelectorAll('dialog[open], .popover-panel')]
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
          for (const q of range.getClientRects()) if (q.width > 0) tops.add(Math.round(q.top / (lh / 2)))
        }
        const lines = Math.max(tops.size, 1)
        const perLine = r.width / fs
        if (t.length > 5 && lines >= 2 && perLine < Math.min(8, t.length / 2)) {
          out.push({ state, kind: 'squeeze', where: label(el), detail: `w=${Math.round(r.width)} lines=${lines}` })
        }
        const sc = scrollerOf(el)
        const scOx = sc ? getComputedStyle(sc).overflowX : ''
        if (el.scrollWidth > el.clientWidth + 1 && !['auto', 'scroll'].includes(cs.overflowX) && scOx !== 'auto' && scOx !== 'scroll') {
          out.push({ state, kind: 'clip', where: label(el), detail: `${el.scrollWidth}>${el.clientWidth}${cs.textOverflow === 'ellipsis' ? ' (말줄임)' : ''}` })
        }
      }
      // 행에 붙는 경고·이유 문장은 한 칸에 갇히지 않고 표 전체 폭의 줄(colspan)로 선다(소유자)
      if (el.tagName === 'TD' && (el as HTMLTableCellElement).colSpan === 1 && (el.parentElement?.children.length ?? 0) > 1) {
        const note = [el, ...el.querySelectorAll<HTMLElement>('*')].find((x) => /\btext-(danger|caution)\b/.test(x.className) && (x.innerText ?? '').trim().length > 20)
        if (note) out.push({ state, kind: 'row-note', where: label(el), detail: text(note) })
      }
      // 표는 머리와 몸통 전부 왼쪽 정렬(소유자: 숫자라고 오른쪽 정렬하지 않는다)
      if ((el.tagName === 'TH' || el.tagName === 'TD') && !['left', 'start'].includes(cs.textAlign)) {
        out.push({ state, kind: 'align', where: label(el), detail: cs.textAlign })
      }
      if (isBox(el, cs)) {
        const parent = el.parentElement
        const pcs = parent ? getComputedStyle(parent) : null
        const between = pcs && /flex|grid/.test(pcs.display) ? `${pcs.rowGap}/${pcs.columnGap}` : '-'
        // 카드 안 가로 줄(flex 행)의 세로 맞춤 — 종류별로 몇 가지인지 본다
        const rows = [...el.children]
          .map((c) => getComputedStyle(c))
          .filter((c) => c.display.includes('flex') && c.flexDirection === 'row')
          .map((c) => c.alignItems)
        // 실제 앱 부품이 그린 상자는 목업에서 못 고친다 — 표시해서 변형 문제에서 빼고 보고만 한다
        const file = (el as HTMLElement & { __vueParentComponent?: { type?: { __file?: string } } }).__vueParentComponent?.type?.__file ?? ''
        // 모서리 여백(inset): 테두리 안쪽에서 보이는 내용(글자는 **글줄 상자**, 단추·입력·그림·면/선 있는 상자는 그 상자)까지.
        // 글자를 글자 상자(글꼴 윤곽)로 재면 줄 높이가 넓은 본문은 늘 위·아래가 몇 px 넓게 나온다 — 글이 서는 자리는 글줄이다.
        // 위 = 왼쪽, 아래 = 왼쪽, 그리고 오른쪽 끝에 상자형 요소(단추 등)가 있으면 오른쪽 = 위. 글줄은 오른쪽 끝까지 안 가므로 오른쪽 글자는 안 본다.
        // 움직임을 막으려 잡아 둔 자리(data-probe-reserve)는 그 상자 전체를 내용으로 본다. grid·flex가 이웃 높이에 맞춰
        // 늘린 카드는 늘어난 만큼을 아래 여백에서 뺀다(내용은 위에 붙는다) — 자기 높이일 때의 아래 여백을 잰다.
        const kind = boxKind(el, cs)
        // 잰다: 여백을 두는 종류(task·panel·choice·fact·dialog·popover)와 종류를 밝히지 않은 상자(inner). 표를 가장자리까지 담는
        // panel-table, 점선 상자(empty·drop·lock-line — 예전에도 재지 않았다), 그림 칸(thumb)·알약(chip), 엄지 바(thumb)는 뺀다. 실제 앱 부품이 그린 상자도 목업에서 못 고치므로 뺀다(box로 보고만).
        if (!['panel-table', 'empty', 'drop', 'thumb', 'thumb-bar', 'chip', 'dashed', 'lock-line'].includes(kind) && !['auto', 'scroll'].includes(cs.overflowX) && !(file && !file.includes('/mockups/'))) {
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
          let T = Infinity, L = Infinity, B = Infinity, R = Infinity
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
              const visible: Element[] = [...p.children].filter((k) => k.getBoundingClientRect().width > 0)
              if (ps.display.includes('flex') && ps.flexDirection === 'row' && /end|space-between/.test(ps.justifyContent) && visible[visible.length - 1] === c) return true
              if (getComputedStyle(c).marginLeft !== '0px' && p && getComputedStyle(p).display.includes('flex') && Math.abs(cr.right - p.getBoundingClientRect().right) <= 1) return true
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
                for (const q of range.getClientRects()) {
                  const mid = (q.top + q.bottom) / 2
                  take(new DOMRect(q.left, mid - lh / 2, q.width, lh), false)
                }
                continue
              }
              if (!(n instanceof Element)) continue
              const ecs = getComputedStyle(n)
              if (ecs.display === 'none' || ecs.visibility === 'hidden' || n.matches('.sr-only, [data-mock-strip]') || ecs.position === 'fixed') continue
              // 닫힌 <details>의 내용은 보이지 않는다(접힌 슬롯) — 좌표는 남아 있어 예전엔 아래 여백이 음수로 나왔다(오판)
              if (!n.checkVisibility()) continue
              const q = n.getBoundingClientRect()
              const control = ['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'IMG'].includes(n.tagName) || n.tagName.toLowerCase() === 'svg'
              const surface = ecs.backgroundColor !== 'rgba(0, 0, 0, 0)' || parseFloat(ecs.borderTopWidth) > 0 || parseFloat(ecs.borderBottomWidth) > 0
              // 스크롤·잘림 상자(overflow auto/scroll/hidden)는 그 상자까지만 보인다 — 안의 넓은 표가 테두리 밖 좌표를 갖는다(예전 오판: 오른쪽·아래 음수)
              const clips = /auto|scroll|hidden/.test(ecs.overflowX + ecs.overflowY)
              if (control || surface || clips || n.hasAttribute('data-probe-reserve')) take(q, endPlaced(n))
              // 접는 손잡이(<summary>)의 ▸ 표시는 글자 노드가 아니라 ::marker다 — 손잡이 왼쪽 끝부터 보이는 내용이다(예전엔 표시를 빼고 글자부터 재서 왼쪽이 넓게 나왔다)
              if (n.tagName === 'SUMMARY' && ecs.display === 'list-item') take(new DOMRect(q.left, q.top + parseFloat(ecs.paddingTop), 1, q.height - parseFloat(ecs.paddingTop) - parseFloat(ecs.paddingBottom)), false)
              if (!control && !clips) walk(n)
            }
          }
          walk(el)
          if (Number.isFinite(T)) {
            const bad: string[] = []
            if (Math.abs(T - L) > 1) bad.push(`top ${T.toFixed(1)} ≠ left ${L.toFixed(1)}`)
            // 늘어난 카드: 자기 높이일 때 아래 여백이 맞거나(내용이 위에 붙음), 늘어난 채로 맞거나(맨 끝 단추를 아래로 민 카드) 둘 중 하나
            const bottomOk = Math.abs(B - L) <= 1 || (stretch > 1 && Math.abs(B + stretch - L) <= 1)
            if (!reservedSelf && !bottomOk) bad.push(`bottom ${B.toFixed(1)} ≠ left ${L.toFixed(1)}`)
            if (rightIsBox && Math.abs(R - T) > 1) bad.push(`right ${R.toFixed(1)} ≠ top ${T.toFixed(1)}`)
            if (bad.length) out.push({ state, kind: 'inset', where: `${kind} ${label(el)}`, detail: bad.join('; ') })
          }
        }
        // 카드 제목: 카드 안쪽 시작점에서 제목 글자 윗면까지, 그리고 글자 크기(카드 안의 첫 제목만, 안쪽 상자의 제목은 그 상자 몫)
        let titleOffset: number | null = null
        let titleSize = ''
        const h = [...el.querySelectorAll<HTMLElement>('h3')].find((x) => x.getBoundingClientRect().height > 0 && x.closest('[data-mock-strip]') === null)
        if (h) {
          let owner: HTMLElement | null = h.parentElement
          while (owner && owner !== el && !isBox(owner, getComputedStyle(owner))) owner = owner.parentElement
          if (owner === el) {
            const range = document.createRange()
            range.selectNodeContents(h)
            const rects = [...range.getClientRects()].filter((q) => q.height > 0)
            const textTop = rects.length ? Math.min(...rects.map((q) => q.top)) : h.getBoundingClientRect().top
            titleOffset = Math.round(textTop - (r.top + parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop)))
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
            gap: cs.display.includes('flex') || cs.display.includes('grid') ? `${cs.rowGap}/${cs.columnGap}` : '-',
            between,
            rows: [...new Set(rows)].sort().join(','),
            app: file && !file.includes('/mockups/') ? file.split('/').pop() : '',
            titleOffset,
            titleSize,
          }),
        })
        // 상자 밖으로 삐져나온 자식(가로 스크롤 상자 안은 뺀다)
        const br = r
        for (const c of el.querySelectorAll<HTMLElement>('*')) {
          const cr = c.getBoundingClientRect()
          if (cr.width === 0 || c.closest('svg, .sr-only, .popover-panel, dialog') !== el.closest('svg, .sr-only, .popover-panel, dialog')) continue
          const sc = scrollerOf(c)
          if (sc && el.contains(sc) && sc !== el) continue
          // 상자 자신이 스크롤 상자면 넘친 자식은 상자 안에서 잘려 스크롤된다 — 테두리 밖으로 나가 보이지 않는다
          if (sc === el && ['auto', 'scroll'].includes(cs.overflowX)) continue
          if (cr.right > br.right + 1.5 || cr.left < br.left - 1.5) {
            out.push({ state, kind: 'escape', where: `${label(c)} in ${label(el)}`, detail: `child ${Math.round(cr.left)}..${Math.round(cr.right)} box ${Math.round(br.left)}..${Math.round(br.right)}` })
            break
          }
        }
      }
    }
  }
  return out
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const strip = () => document.querySelector<HTMLElement>('[data-mock-strip]')
const stripButtons = () => [...(strip()?.querySelectorAll<HTMLButtonElement>('button') ?? [])].filter((b) => !/알림 예시/.test(b.innerText))
const name = (b: HTMLElement) => b.innerText.trim().replace(/\s+/g, ' ')

/** 이 상태에서 팝오버를 하나씩 열어 잰다. */
async function probePopovers(state: string): Promise<Finding[]> {
  const out: Finding[] = []
  const triggers = [...document.querySelectorAll<HTMLElement>('main [aria-expanded="false"]')].filter((b) => b.getBoundingClientRect().width > 0)
  for (const tr of triggers.slice(0, 20)) {
    tr.click()
    await wait(120)
    if (document.querySelector('.popover-panel')) out.push(...probe(`${state} › 팝오버 "${name(tr).slice(0, 20)}"`))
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
  out[`${prefix} content left`] = Math.round(r.left - origin.x + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft))
  out[`${prefix} content top`] = Math.round(r.top - origin.y + parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop))
  const first = [...el.children].find((c) => c.getBoundingClientRect().height > 0)
  if (first) {
    const fr = first.getBoundingClientRect()
    out[`${prefix} first-child left`] = Math.round(fr.left - origin.x)
    out[`${prefix} first-child top`] = Math.round(fr.top - origin.y)
  }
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
  if (thumb && thumb.classList.contains('sticky') && thumb.getBoundingClientRect().height > 0) f['thumb height'] = Math.round(thumb.getBoundingClientRect().height)
  let work: Element | null = task.nextElementSibling
  while (work && (work.tagName === 'UL' || work.tagName === 'DL')) work = work.nextElementSibling
  if (work && work.getBoundingClientRect().height > 0) {
    const wr = work.getBoundingClientRect()
    f['work top'] = Math.round(wr.top - origin.y)
    f['work left'] = Math.round(wr.left - origin.x)
    contentStart(work, 'work', f)
  }
  // 틀의 켜(할 일 카드·할 일 목록·숫자 칸 줄·작업판 첫 요소)마다 왼쪽·폭·위 켜와의 간격 — 화면끼리 같아야 한다
  const layers: [string, Element | null][] = [['task', task], ['facts', task.parentElement!.querySelector(':scope > dl')], ['work', work]]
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
/** 화면을 넘겨도 같은 자리에 서야 하는 것 — 러너가 화면끼리 비교한다. */
// 세로 위치(제목·할 일 카드의 top)는 화면끼리 맞추지 않는다 — 소유자: 간격 균일이 화면 간 위치 일치보다 우선.
// 머리 높이를 예약해 위치를 맞추면 목적이 한 줄인 화면에서 머리~카드 간격이 다른 간격보다 길어진다(head-gap이 잰다).
const CROSS_SCREEN = ['title left', 'task left', 'task content left', 'task first-child left', 'task width', 'task gap above', 'facts left', 'facts width', 'facts gap above', 'work left', 'work width', 'work gap above']
/**
 * 비교(1px 넘게 다르면 shift): 할 일 카드는 늘 전부. 작업판 첫 요소는 같은 큰 분기 안(하위 분기 ↔ 그 부모)에서만 —
 * 큰 분기는 다른 화면 전체가 바뀐다.
 */
function shift(state: string, ref: Frame | null, now: Frame | null, withWork: boolean): Finding[] {
  if (!ref || !now) return []
  const out: Finding[] = []
  for (const k of Object.keys(ref)) {
    if (!withWork && k.startsWith('work')) continue
    if (now[k] === undefined) continue
    if (Math.abs(ref[k]! - now[k]!) > 1) out.push({ state, kind: 'shift', where: k, detail: `${ref[k]}→${now[k]}` })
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
      out.push({ state, kind: 'see-through', where: label(el), detail: `background ${cs.backgroundColor}` })
      continue
    }
    const x = r.left + r.width / 2
    const y = r.top + r.height / 2
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue
    const top = document.elementFromPoint(x, y)
    // 대화상자·팝오버·고정 알림처럼 일부러 위에 뜨는 층은 비침이 아니다
    const overlay = (x: Element) => { for (let q: Element | null = x; q; q = q.parentElement) { if (q.tagName === 'DIALOG' || q.classList.contains('popover-panel') || getComputedStyle(q).position === 'fixed') return true } return false }
    if (top && !el.contains(top) && !top.contains(el) && !overlay(top) && el.compareDocumentPosition(top) & Node.DOCUMENT_POSITION_FOLLOWING && ownsText(top)) {
      out.push({ state, kind: 'see-through', where: label(el), detail: `covered by ${label(top)}` })
    }
  }
  return out
}
/** 스크롤 상자를 끝까지 밀고 비침을 잰 뒤 되돌린다. */
async function seeThroughScrolled(state: string): Promise<Finding[]> {
  const boxes = [...document.querySelectorAll<HTMLElement>('main *')].filter((b) => {
    const cs = getComputedStyle(b)
    return /auto|scroll/.test(cs.overflowX + cs.overflowY) && (b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1)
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
/**
 * 붙는 할 일 카드의 위 간격(sticky-gap): 넓은 화면에서 스크롤한 뒤 카드 위 − 셸 아래 == 카드 왼쪽 − 틀 왼쪽(1px).
 * 휴대폰 엄지 바: 아래 단계 바와의 간격 == 좌우 간격(둘 다 0, 가장자리까지).
 */
async function stickyGap(state: string): Promise<Finding[]> {
  const task = document.querySelector<HTMLElement>('main [data-probe="task"]')
  if (!task) return []
  const out: Finding[] = []
  const shellTop = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--shell-top')) || 0
  const shellBottom = innerHeight - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--shell-bottom')) || 0)
  const frameLeft = task.parentElement!.getBoundingClientRect().left
  let scroller: HTMLElement | null = task.parentElement
  while (scroller && !(/auto|scroll/.test(getComputedStyle(scroller).overflowY) && scroller.scrollHeight > scroller.clientHeight)) scroller = scroller.parentElement
  // 셸 헤더의 아래선: 셸이 덮는 높이(--shell-top)와 스크롤 상자의 윗변 중 아래쪽. 넓은 화면은 본문(main)만 스크롤하고
  // 그 상자가 헤더 아래에서 시작한다 — --shell-top은 0이고 붙는 기준은 스크롤 상자의 윗변이다(예전엔 0으로 재서 92px로 오판).
  const shellLine = Math.max(shellTop, scroller ? scroller.getBoundingClientRect().top : 0)
  const before = scroller ? scroller.scrollTop : scrollY
  if (scroller) scroller.scrollTop = scroller.scrollHeight
  else scrollTo(0, document.documentElement.scrollHeight)
  await wait(80)
  // 실제로 붙었을 때만(틀이 셸 위로 올라갔을 때) 잰다 — 내용이 짧아 안 붙는 화면은 붙는 간격이 없다
  if (getComputedStyle(task).position === 'sticky' && task.parentElement!.getBoundingClientRect().top < shellLine) {
    const r = task.getBoundingClientRect()
    const side = r.left - frameLeft
    if (Math.abs(r.top - shellLine - side) > 1) out.push({ state, kind: 'sticky-gap', where: 'task card', detail: `top gap ${Math.round(r.top - shellLine)} ≠ side ${Math.round(side)}` })
  }
  const thumb = task.parentElement!.lastElementChild as HTMLElement | null
  if (thumb && getComputedStyle(thumb).position === 'sticky' && thumb.getBoundingClientRect().height > 0 && task.parentElement!.getBoundingClientRect().bottom > shellBottom + 1) {
    const tr = thumb.getBoundingClientRect()
    const side = tr.left - 0
    if (Math.abs(shellBottom - tr.bottom - side) > 1) out.push({ state, kind: 'sticky-gap', where: 'thumb bar', detail: `bottom gap ${Math.round(shellBottom - tr.bottom)} ≠ side ${Math.round(side)}` })
  }
  if (scroller) scroller.scrollTop = before
  else scrollTo(0, before)
  await wait(40)
  return out
}

async function probeScreen(screen: string): Promise<Finding[]> {
  const base = location.hash.split('?')[0]
  location.hash = `${base}?screen=${screen}`
  await wait(1500)
  const all: Finding[] = [...probe('(기본)'), ...(await seeThroughScrolled('(기본)')), ...(await stickyGap('(기본)')), ...(await probePopovers('(기본)'))]
  const home = frame()
  if (home) all.push({ state: '(기본)', kind: 'frame', where: 'home', detail: JSON.stringify(Object.fromEntries(CROSS_SCREEN.filter((k) => k in home).map((k) => [k, home[k]]))) })
  const top = stripButtons().map(name)
  for (const a of top) {
    const ba = stripButtons().find((b) => name(b) === a)
    if (!ba) continue
    ba.click()
    await wait(200)
    const parent = frame()
    all.push(...shift(a, home, parent, false))
    all.push(...probe(a), ...(await seeThroughScrolled(a)), ...(await probePopovers(a)))
    // 이 상태에서 새로 생긴 하위 분기
    const sub = stripButtons().map(name).filter((n) => !top.includes(n))
    for (const s of sub) {
      const bs = stripButtons().find((b) => name(b) === s)
      if (!bs) continue
      bs.click()
      await wait(200)
      all.push(...shift(`${a} › ${s}`, parent, frame(), true))
      all.push(...(await seeThroughScrolled(`${a} › ${s}`)), ...probe(`${a} › ${s}`), ...(await probePopovers(`${a} › ${s}`)))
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
