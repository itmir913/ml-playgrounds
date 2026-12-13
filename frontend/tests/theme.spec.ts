// @vitest-environment jsdom
// documentElement의 data-theme와 matchMedia를 읽는다.
/**
 * 배색 결정.
 *
 * **사람이 고른 것이 기기 설정을 이긴다.** 이 순서가 뒤집히면 학생이 고른 화면이
 * 새로 고칠 때마다 되돌아가고, 그건 고장으로 보인다.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  FALLBACK_THEME,
  initTheme,
  isTheme,
  otherTheme,
  resolveTheme,
  setTheme,
  THEMES,
} from '../src/theme'

import { composite, contrast, mixRgba, mixSrgb, over, parseColor, token } from './fixtures/contrast'
import {
  block,
  DARK,
  glassBackdrops,
  glassCss,
  glassNavGround,
  glassSolidTokens,
  glassTokens,
  LIGHT,
} from './fixtures/glass'

/**
 * 대비 계산기가 맞는가. **틀린 자로 재면 초록불이 아무것도 안 잡는다** - 알려진 값으로 자를 먼저 잰다.
 */
describe('대비 계산기', () => {
  it('검정과 흰색은 21이고 같은 색은 1이다', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrast('#ffffff', '#000000')).toBeCloseTo(21, 5)
    expect(contrast('#336699', '#336699')).toBeCloseTo(1, 5)
  })

  it('color-mix(in srgb)는 감마가 입혀진 채널을 그대로 섞는다', () => {
    // 선형으로 섞으면 가운데가 #bcbcbc 쪽으로 간다. srgb는 채널의 평균이다.
    expect(mixSrgb('#000000', 50, '#ffffff')).toBe('#808080')
    expect(mixSrgb('#ff0000', 100, '#0000ff')).toBe('#ff0000')
    expect(mixSrgb('#ff0000', 0, '#0000ff')).toBe('#0000ff')
    expect(mixSrgb('#ff0000', 25, '#0000ff')).toBe('#4000bf')
  })

  it('rgb()와 oklch()를 알파까지 읽는다', () => {
    expect(parseColor('rgb(255 255 255 / 0.62)')).toEqual({ rgb: [255, 255, 255], alpha: 0.62 })
    expect(parseColor('rgb(79 70 229 / 8%)').alpha).toBeCloseTo(0.08, 10)
    expect(parseColor('transparent').alpha).toBe(0)
    // 알려진 값 - 흰색, 검정, 순수한 빨강(oklch(0.627955 0.257683 29.2339)).
    expect(parseColor('oklch(1 0 0)').rgb).toEqual([255, 255, 255])
    expect(parseColor('oklch(0 0 0)').rgb).toEqual([0, 0, 0])
    expect(parseColor('oklch(0.627955 0.257683 29.2339)').rgb).toEqual([255, 0, 0])
    for (const bad of ['red', 'rgb(1, 2, 3)', 'hsl(0 0% 0%)', 'rgb(1 2 3 / 2)', 'rgb(1 2)'])
      expect(() => parseColor(bad), bad).toThrow()
  })

  it('반투명한 색은 바탕 위에 얹어서 잰다', () => {
    // 흰색 50%를 검정에 얹으면 가운데 회색이다. 알파 없는 색으로 착각해 재면 21이 나온다.
    const half = composite(parseColor('rgb(255 255 255 / 0.5)'), '#000000')
    expect(half).toBe('#808080')
    expect(over('#000000', 'rgb(255 255 255 / 0.5)', 'rgb(255 255 255 / 0.5)')).toBe('#c0c0c0')
    // 합성하지 않은 반투명 표기를 대비에 넣으면 던진다.
    expect(() => contrast('rgb(255 255 255 / 0.5)', '#000000')).toThrow()
  })

  it('반투명을 섞을 때는 알파를 먼저 곱한다', () => {
    const solid = parseColor('#ff0000')
    const clear = parseColor('transparent')
    expect(mixRgba(solid, 50, clear)).toEqual({ rgb: [255, 0, 0], alpha: 0.5 })
    expect(mixRgba(solid, 25, parseColor('#0000ff'))).toEqual({ rgb: [64, 0, 191], alpha: 1 })
  })

  it('범위 밖의 비율은 던진다', () => {
    expect(() => mixSrgb('#000000', 101, '#ffffff')).toThrow()
    expect(() => mixSrgb('#000000', -1, '#ffffff')).toThrow()
  })
})

/**
 * **흐린 글자도 바탕 위에서 읽힌다** (`open-decisions.md` 64). `ink-faint`가 붙은 자리는 하필
 * 정보다(원본 행 번호, 학습에서 빠진 열) — 한 배색을 고치며 다른 배색을 같은 값으로 맞췄다가
 * 어두운 카드 위에서 3.07이 됐다. 값을 두 CSS에서 읽어 WCAG 식으로 잰다. 카드(`surface`)는
 * AA(4.5), 그 밖의 바탕은 `theme.css`가 적은 줄무늬의 하한(4.3)이다.
 */
describe('흐린 글자도 바탕 위에서 읽힌다', () => {
  for (const file of ['theme.css', 'dark.css']) {
    it(`${file}`, () => {
      const faint = token(file, 'ink-faint')
      expect(contrast(faint, token(file, 'surface')), `${file} on surface`).toBeGreaterThanOrEqual(
        4.5,
      )
      for (const ground of ['canvas', 'surface-sunken']) {
        expect(contrast(faint, token(file, ground)), `${file} on ${ground}`).toBeGreaterThanOrEqual(
          4.3,
        )
      }
    })
  }
})

/**
 * **유리 토큰은 바탕 위에 합성해서 읽는다** (`mockups/glass.css`, `open-decisions.md` 123). 면이 반투명이라
 * 토큰 값만 재면 화면에 없는 색을 재는 것이다. 바탕의 번짐 조합 전부와, 그 위의 면·가라앉은 면·
 * 옅은 강조면·불투명 층·레일 띠에서 잰다.
 */
describe.each(['light', 'dark'] as const)('유리 %s의 대비', (theme) => {
  const tokens = glassTokens(theme)
  const solid = glassSolidTokens(theme)
  const backs = glassBackdrops(theme)
  const value = (name: string, from = tokens): string => {
    const found = from[name]
    if (!found) throw new Error(`no token: ${name}`)
    return found
  }
  const onBacks = (...layers: string[]) => backs.map((back) => over(back, ...layers))
  const grounds: Record<string, string[]> = {
    canvas: backs,
    surface: onBacks(value('surface')),
    sunkenOnCanvas: onBacks(value('surface-sunken')),
    sunkenInCard: onBacks(value('surface'), value('surface-sunken')),
    softInCard: onBacks(value('surface'), value('brand-soft')),
    solid: [value('surface', solid)],
    solidSunken: [value('surface-sunken', solid)],
    solidSoft: [value('brand-soft', solid)],
    nav: [glassNavGround(theme)],
  }

  /** 글자 색이 바탕 전부에서 가장 나쁜 대비. 반투명 글자는 바탕에 얹어 잰다. */
  const worst = (color: string, list: readonly string[]) =>
    Math.min(...list.map((ground) => contrast(over(ground, color), ground)))

  it('바탕 후보가 번짐 때문에 여럿이다', () => {
    expect(backs.length).toBeGreaterThan(8)
  })

  it('글자 색 전부가 모든 면에서 4.5 이상이다', () => {
    const names = ['ink', 'ink-soft', 'ink-faint', 'brand', 'positive', 'caution', 'danger', 'info']
    for (const name of names) {
      for (const [ground, list] of Object.entries(grounds)) {
        expect(worst(value(name), list), `${name} on ${ground}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('주 단추의 흰 글자가 그러데이션의 두 끝에서 4.5 이상이다', () => {
    const stops = [...glassCss().matchAll(/linear-gradient\([^;]*\)/g)].flatMap((found) =>
      [...found[0].matchAll(/#[0-9a-f]{6}/g)].map((hex) => hex[0]),
    )
    expect(stops.length, 'primary and its hover, two stops each').toBe(4)
    for (const stop of stops) expect(contrast('#ffffff', stop), stop).toBeGreaterThanOrEqual(4.5)
  })

  it('잠긴 단추의 글자는 4.5, 점선은 3 이상이다', () => {
    for (const ground of ['sunkenInCard', 'sunkenOnCanvas', 'solidSunken'] as const) {
      const list = grounds[ground]!
      expect(worst(value('ink-soft'), list), `text on ${ground}`).toBeGreaterThanOrEqual(4.5)
      expect(worst(value('ink-faint'), list), `line on ${ground}`).toBeGreaterThanOrEqual(3)
    }
  })
})

describe('유리의 밝은 값이 어두운 배색에 새지 않는다', () => {
  /** 밝은 쪽 블록은 어두운 배색에도 먹는다. 어두운 쪽이 되돌리지 않은 토큰은 밝은 값이 남는다. */
  it('밝은 블록이 덮은 색 토큰은 어두운 블록도 전부 덮는다', () => {
    const names = (selector: string) =>
      Object.keys(block(glassCss(), (one) => one === selector)).filter((name) =>
        name.startsWith('--color-'),
      )
    expect(names(LIGHT).length).toBeGreaterThan(10)
    expect(names(LIGHT).filter((name) => !names(DARK).includes(name))).toEqual([])
  })
})

describe('배색을 정한다', () => {
  it('고른 값이 있으면 기기 설정과 무관하게 그것이다', () => {
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })

  it('고른 값이 없으면 기기 설정을 따른다', () => {
    expect(resolveTheme(null, true)).toBe('dark')
    expect(resolveTheme(null, false)).toBe('light')
  })

  it('모르는 값은 고른 적 없는 것으로 본다', () => {
    // 저장소에 옛 값이나 손으로 고친 값이 들어 있을 수 있다. 던지지 않고 기기 설정으로 간다.
    expect(resolveTheme('sepia', true)).toBe('dark')
    expect(resolveTheme(undefined, false)).toBe(FALLBACK_THEME)
  })

  it('어떤 조합에서도 아는 배색만 나온다', () => {
    for (const stored of ['light', 'dark', 'sepia', '', null, undefined]) {
      for (const prefersDark of [true, false]) {
        expect(THEMES, `${String(stored)}/${prefersDark}`).toContain(
          resolveTheme(stored, prefersDark),
        )
      }
    }
  })
})

describe('반대쪽 배색', () => {
  it('둘을 오간다', () => {
    expect(otherTheme('light')).toBe('dark')
    expect(otherTheme('dark')).toBe('light')
  })

  it('두 번 뒤집으면 제자리다 - 스위치를 두 번 누른 학생이 돌아와야 한다', () => {
    for (const theme of THEMES) {
      expect(otherTheme(otherTheme(theme))).toBe(theme)
    }
  })
})

// **스텅을 되돌린다.** 지금은 뒤따르는 describe가 matchMedia를 안 봐서 무해하고
// vitest가 파일마다 격리하므로 다른 파일로도 안 샐다. **다음 검사가 밟을 자리라 닫아 둔다**
// (R9 감사 C-1).
afterEach(() => {
  vi.unstubAllGlobals()
})

/** 기기가 어두운 배색을 선호한다고 답하게 한다. jsdom에는 matchMedia가 없다. */
/**
 * 기기 설정을 흉내 낸다.
 *
 * **붙는 리스너를 붙들어 둔다.** 빈 함수로 두던 때는 `initTheme`이 거는 구독 안이
 * 한 번도 안 돌았고, 그래서 `if (!chosenByUser)`를 뒤집어도 저장소가 조용했다
 * (R14-5 감사 A-3). 그 구독이 이 모듈에서 `resolveTheme`이 안 하는 유일한 일이다.
 */
function pretendSystem(prefersDark: boolean): void {
  listeners.length = 0
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: prefersDark && query.includes('dark'),
    addEventListener: (_type: string, listener: (event: { matches: boolean }) => void) => {
      listeners.push(listener)
    },
    removeEventListener: () => {},
  }))
}

const listeners: ((event: { matches: boolean }) => void)[] = []

/** 기기 설정이 바뀐 것처럼 알린다. */
function systemChangesTo(prefersDark: boolean): void {
  for (const listener of listeners) listener({ matches: prefersDark })
}

describe('선택이 새로 고침을 넘어 남는다', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
  })

  it('고른 것이 없으면 기기 설정을 따른다', () => {
    pretendSystem(true)
    expect(initTheme()).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('고르면 저장되고, 다시 시작해도 그것이다', () => {
    pretendSystem(true)
    initTheme()
    setTheme('light')

    // 새로 고침을 흉내 낸다. 기기는 여전히 어두운 배색을 선호한다.
    document.documentElement.removeAttribute('data-theme')
    expect(initTheme()).toBe('light')
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('저장소가 막혀 있어도 앱이 뜬다', () => {
    // 사파리 사생활 보호 모드에서는 접근 자체가 던진다. 배색 때문에 앱이 죽으면 안 된다.
    pretendSystem(false)
    const blocked = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    expect(() => initTheme()).not.toThrow()
    expect(THEMES).toContain(initTheme())
    blocked.mockRestore()
  })
})

describe('배색 이름을 알아본다', () => {
  it('아는 것만 참이다', () => {
    expect(THEMES.every(isTheme)).toBe(true)
    for (const value of ['sepia', '', null, undefined, 0, {}]) {
      expect(isTheme(value), String(value)).toBe(false)
    }
  })
})

/**
 * **사람이 고른 것이 기기 설정을 이긴다** — 이 파일의 머리말이 자기 주제로 내세운 것인데,
 * 실제로 태우던 것은 불러올 때의 갈래뿐이었다. 구독 안은 한 번도 안 돌았다.
 *
 * 뒤집히면 학생이 겪는 일이 둘이다. 배색을 고른 학생은 밤에 OS가 다크로 넘어가는 순간
 * 골라 둔 화면이 뒤집히고(소스가 *"고장으로 보인다"*고 적은 그것), 한 번도 안 고른
 * 학생은 OS가 바뀌어도 안 따라간다.
 */
describe('기기 설정이 바뀔 때', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
  })

  it('안 골랐으면 따라간다', () => {
    pretendSystem(false)
    expect(initTheme()).toBe('light')

    systemChangesTo(true)
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('고른 뒤에는 안 따라간다 - 고른 화면이 혼자 뒤집히면 고장으로 보인다', () => {
    pretendSystem(false)
    initTheme()
    setTheme('light')

    systemChangesTo(true)
    expect(document.documentElement.dataset.theme).toBe('light')
  })
})
