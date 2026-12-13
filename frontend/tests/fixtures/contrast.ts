/**
 * 색 대비를 재는 계산.
 *
 * **CSS 두 파일에서 값을 읽어 WCAG 식으로 잰다.** 값의 사본을 검사에 적지 않는다 - 사본은 CSS가
 * 바뀌어도 초록으로 남는다. `theme.spec.ts`(흐린 글자)와 `flow-contrast.spec.ts`(흐름도의 색)가
 * 같은 계산을 부른다.
 *
 * **`color-mix(in srgb, …)`의 계산기를 함께 둔다.** 흐름도의 색은 토큰을 섞어 만들므로(`utilities.css`의
 * `flow-*`) 토큰만 재서는 화면에 나오는 색을 못 잰다. `in srgb`는 감마가 입혀진 채널 값을 그대로
 * 섞는다 - 선형으로 바꾸지 않는다.
 *
 * **반투명한 색은 바탕 위에 합성해서 잰다** (`open-decisions.md` 123의 유리 토큰). `contrast`는 불투명한
 * hex만 받는다 - 반투명을 그대로 넘기면 던진다. 합성하지 않은 면의 대비는 화면에 없는 색의 대비다.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** 색 하나. 채널은 0~255. */
export type Rgb = readonly [number, number, number]

/** `src/styles/<file>`에서 `--color-<name>: #rrggbb;` 한 줄의 값을 읽는다. 없으면 던진다. */
export function token(file: string, name: string): string {
  const css = readFileSync(join(process.cwd(), 'src', 'styles', file), 'utf-8')
  const found = new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6});`).exec(css)
  if (!found?.[1]) throw new Error(`token not found: ${file} ${name}`)
  return found[1]
}

export function parseHex(hex: string): Rgb {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`not a #rrggbb color: ${hex}`)
  return [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as unknown as Rgb
}

export function toHex(color: Rgb): string {
  return `#${color.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`
}

/** WCAG 2.x 상대 휘도. */
export function luminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map((raw) => {
    const channel = raw / 255
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

/** 두 색의 대비 비. 순서는 상관없다. */
export function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light! + 0.05) / (dark! + 0.05)
}

/**
 * `color-mix(in srgb, <first> <firstPercent>%, <second>)`의 결과.
 *
 * 둘째 색의 몫은 `100 - firstPercent`다. 채널은 감마가 입혀진 값 그대로 섞고, 브라우저가 8비트로
 * 내릴 때처럼 반올림한다.
 */
export function mixSrgb(first: string, firstPercent: number, second: string): string {
  if (firstPercent < 0 || firstPercent > 100)
    throw new Error(`percent out of range: ${firstPercent}`)
  const share = firstPercent / 100
  const a = parseHex(first)
  const b = parseHex(second)
  return toHex([0, 1, 2].map((at) => a[at]! * share + b[at]! * (1 - share)) as unknown as Rgb)
}

/** 알파를 가진 색. 채널은 0~255, `alpha`는 0~1. */
export interface Rgba {
  readonly rgb: Rgb
  readonly alpha: number
}

/** `in oklab`의 상수는 CSS Color 4의 것이다. 색역 밖은 채널마다 자른다. */
function oklchToRgb(lightness: number, chroma: number, hue: number): Rgb {
  const radian = (hue * Math.PI) / 180
  const a = chroma * Math.cos(radian)
  const b = chroma * Math.sin(radian)
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
  return linear.map((value) => {
    const clipped = Math.min(1, Math.max(0, value))
    const gamma = clipped <= 0.0031308 ? 12.92 * clipped : 1.055 * clipped ** (1 / 2.4) - 0.055
    return Math.round(gamma * 255)
  }) as unknown as Rgb
}

function numberOf(text: string): number {
  const value = Number(text.replace(/%$/, ''))
  if (text === '' || Number.isNaN(value)) throw new Error(`not a number: ${text}`)
  return text.endsWith('%') ? value / 100 : value
}

/**
 * CSS 색 표기 하나를 읽는다. 아는 것은 `#rrggbb`, `rgb(r g b [/ a])`, `oklch(L C H [/ a])`,
 * `transparent`뿐이다 - **모르는 표기는 던진다**(조용히 넘기면 못 잰 색이 초록이 된다).
 */
export function parseColor(text: string): Rgba {
  const value = text.trim()
  if (value === 'transparent') return { rgb: [0, 0, 0], alpha: 0 }
  if (value.startsWith('#')) return { rgb: parseHex(value), alpha: 1 }
  const call = /^(rgb|oklch)\(\s*([^()]*?)\s*\)$/.exec(value)
  if (!call) throw new Error(`cannot read the color: ${value}`)
  const [body, alphaText, ...rest] = call[2]!.split('/').map((part) => part.trim())
  const parts = body!.split(/\s+/)
  if (rest.length > 0 || parts.length !== 3) throw new Error(`unexpected form: ${value}`)
  const alpha = alphaText === undefined ? 1 : numberOf(alphaText)
  if (alpha < 0 || alpha > 1) throw new Error(`alpha out of range: ${value}`)
  const numbers = parts.map(numberOf)
  if (call[1] === 'rgb') {
    if (numbers.some((n) => n < 0 || n > 255)) throw new Error(`channel out of range: ${value}`)
    return { rgb: numbers as unknown as Rgb, alpha }
  }
  return { rgb: oklchToRgb(numbers[0]!, numbers[1]!, numbers[2]!), alpha }
}

/** 불투명한 바탕 위에 반투명한 색을 얹는다(source-over, 감마가 입혀진 채널 그대로). */
export function composite(top: Rgba, below: string): string {
  const under = parseHex(below)
  return toHex(
    [0, 1, 2].map(
      (at) => top.rgb[at]! * top.alpha + under[at]! * (1 - top.alpha),
    ) as unknown as Rgb,
  )
}

/** `bottom` 위에 층을 아래에서부터 차례로 얹은 색. 층은 CSS 표기다. */
export function over(bottom: string, ...layers: readonly string[]): string {
  return layers.reduce((below, layer) => composite(parseColor(layer), below), bottom)
}

/**
 * `color-mix(in srgb, A p%, B)`을 반투명까지 계산한다. CSS처럼 **알파를 먼저 곱해** 섞고 나눠 되돌린다.
 * 둘 다 불투명하면 `mixSrgb`와 같다.
 */
export function mixRgba(first: Rgba, firstPercent: number, second: Rgba): Rgba {
  if (firstPercent < 0 || firstPercent > 100)
    throw new Error(`percent out of range: ${firstPercent}`)
  const share = firstPercent / 100
  const alpha = first.alpha * share + second.alpha * (1 - share)
  if (alpha === 0) return { rgb: [0, 0, 0], alpha: 0 }
  const rgb = [0, 1, 2].map((at) =>
    Math.round(
      (first.rgb[at]! * first.alpha * share + second.rgb[at]! * second.alpha * (1 - share)) / alpha,
    ),
  ) as unknown as Rgb
  return { rgb, alpha }
}
