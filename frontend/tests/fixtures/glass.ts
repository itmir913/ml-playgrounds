/**
 * **유리 토큰을 읽는다** (`styles/glass.css`, `open-decisions.md` 123).
 *
 * 화면에 나오는 색은 `theme.css` → (`dark.css`) → 유리의 밝은 쪽 블록 → (유리의 어두운 쪽 블록) 차례로 덮인
 * 값이다. 밝은 쪽 블록(`:root[data-glass]`)은 `[data-theme='dark']`와 특정도가 같고 뒤에 실리므로 **어두운
 * 배색에서도 먼저 먹는다** — 어두운 유리 블록이 되돌리지 않은 토큰은 밝은 값이 새어 든다.
 *
 * 면은 반투명하므로 바탕 위에 합성해서 잰다(`contrast.ts`의 `over`). 바탕은 번짐 셋이 겹친 그림이라 한 색이
 * 아니다 — 번짐마다 세기를 0·반·끝까지 바꾼 조합 전부를 후보로 잰다. **번짐의 자리는 안 잰다.**
 *
 * **못 보는 것** — 그림자·위쪽 빛줄·`backdrop-filter`는 색이 아니라서 안 잰다. 실제로 그려진 픽셀은 사람이 본다.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { over, parseColor } from './contrast'

export type GlassTheme = 'light' | 'dark'

const read = (...path: string[]): string =>
  readFileSync(join(process.cwd(), 'src', ...path), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '')

export const glassCss = (): string => read('styles', 'glass.css')

const tidy = (selector: string): string => selector.replace(/\s+/g, ' ').trim()

/** `선택자 { … }` 규칙 전부. 중첩된 `@media`의 안쪽 규칙도 잡는다. */
export function rules(css: string): { selector: string; body: string }[] {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((found) => ({
    selector: tidy(found[1] ?? ''),
    body: found[2] ?? '',
  }))
}

/** 몸통의 `속성: 값` 줄. 같은 속성은 뒤가 이긴다. */
export function declarations(body: string): Record<string, string> {
  const found: Record<string, string> = {}
  // `:`이 없는 조각(끝의 빈 줄 등)은 선언이 아니다 — 걸러서 센다.
  const pieces = body
    .split(';')
    .map((line) => ({ line, at: line.indexOf(':') }))
    .filter((piece) => piece.at >= 0)
  for (const { line, at } of pieces) {
    found[line.slice(0, at).trim()] = tidy(line.slice(at + 1))
  }
  return found
}

/** 선택자가 `match`를 만족하는 규칙의 선언을 차례로 합친다. 하나도 없으면 던진다. */
export function block(css: string, match: (selector: string) => boolean): Record<string, string> {
  const found = rules(css).filter((rule) => match(rule.selector))
  if (found.length === 0) throw new Error('no glass rule matches')
  return Object.assign({}, ...found.map((rule) => declarations(rule.body)))
}

export const LIGHT = ':root[data-glass]'
export const DARK = ":root[data-glass][data-theme='dark']"

/** `--color-x`를 `x`로 옮긴 토큰 표. */
function colors(from: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(from)
      .filter(([name]) => name.startsWith('--color-'))
      .map(([name, value]) => [name.slice('--color-'.length), value]),
  )
}

/** 유리가 켜진 배색에서 본문(`main`)의 토큰. */
export function glassTokens(theme: GlassTheme): Record<string, string> {
  const css = glassCss()
  const base = (file: string): Record<string, string> =>
    colors(declarations(read('styles', file).replace(/[{}]/g, ';')))
  return {
    ...base('theme.css'),
    ...(theme === 'dark' ? base('dark.css') : {}),
    ...colors(block(css, (selector) => selector === LIGHT)),
    ...(theme === 'dark' ? colors(block(css, (selector) => selector === DARK)) : {}),
  }
}

/** 붙는 것·뜨는 것(대화상자·팝오버·알림·sticky)의 불투명한 층. */
export function glassSolidTokens(theme: GlassTheme): Record<string, string> {
  const css = glassCss()
  const solid = (dark: boolean) =>
    block(
      css,
      (selector) =>
        selector.includes('[data-solid]') && selector.includes("[data-theme='dark']") === dark,
    )
  return {
    ...glassTokens(theme),
    ...colors(solid(false)),
    ...(theme === 'dark' ? colors(solid(true)) : {}),
  }
}

/** 왼쪽 레일(`nav`)의 띠. */
export function glassNavGround(theme: GlassTheme): string {
  const selector = `${theme === 'dark' ? DARK : LIGHT} nav:not(main *)`
  const found = block(glassCss(), (one) => one === selector)['background-color']
  if (!found) throw new Error('no nav ground')
  return found
}

/** 본문 뒤에 깔리는 바탕의 후보색 전부. */
export function glassBackdrops(theme: GlassTheme): string[] {
  const root = block(glassCss(), (selector) => selector === (theme === 'dark' ? DARK : LIGHT))
  const background = root.background
  if (!background) throw new Error('no glass background')
  const stops = [...background.matchAll(/radial-gradient\([^,]*,\s*(oklch\([^()]*\)),/g)].map(
    (found) => parseColor(found[1] ?? ''),
  )
  const base = /(#[0-9a-f]{6})\s*$/i.exec(background)?.[1]
  if (!base || stops.length === 0) throw new Error('unreadable glass background')
  // CSS의 배경 층은 앞에 적은 것이 위다. 아래(뒤)에서부터 얹는다.
  return stops
    .reduceRight<string[]>(
      (grounds, stop) =>
        grounds.flatMap((ground) =>
          [0, 0.5, 1].map((share) =>
            over(ground, `rgb(${stop.rgb.join(' ')} / ${stop.alpha * share})`),
          ),
        ),
      [base],
    )
    .filter((color, at, all) => all.indexOf(color) === at)
}
