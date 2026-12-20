/**
 * **화면 틀(동작 바·작업판)의 겉** (#52, `open-decisions.md` 123).
 *
 * - 동작 바의 상태 줄(`#below`)은 세 자리 모두 `below-trim`이고, 그 유틸리티는 상태 문장이 한 겹 싼 줄 안에 있어도
 *   닿는다. 상태가 없으면 줄이 자리를 안 잡도록 화면이 `#below`를 조건으로 건다(`empty:hidden`이 먹으려면).
 * - `AppPanel`의 `flow`는 쌓는 간격을 안 주는 오래된 판(전처리) 전용이다. 새 판은 쓰지 않는다.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const SRC = resolve(__dirname, '..', 'src')

function source(path: string): string {
  return readFileSync(resolve(SRC, path), 'utf8')
}

function vueFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return vueFiles(path)
    return path.endsWith('.vue') ? [path] : []
  })
}

describe('동작 바의 상태 줄', () => {
  const bar = source('components/StepActionBar.vue')

  it('넓은 폭의 카드·줄, 좁은 폭의 엄지 바, 마법사의 바닥 줄 모두 below-trim으로 끝 여백을 맞춘다', () => {
    const rows = bar
      .split(/(?=data-bar-below)/)
      .slice(1)
      .map((part) => part.slice(0, 80))
    expect(rows.length, 'below rows: two in the wizard bar, three without it').toBe(5)
    expect(rows.filter((row) => !row.includes('below-trim'))).toEqual([])
  })

  it('below-trim은 한 겹 싼 문장(div > p)에도 닿되 게이지가 같이 선 줄은 건드리지 않는다', () => {
    const css = source('styles/utilities.css')
    const start = css.indexOf('@utility below-trim')
    const rule = css.slice(start, css.indexOf('}\n}', start))
    expect(rule).toContain('& > p')
    expect(rule).toContain('& > div > p:only-child')
  })

  it('학습 화면은 말할 것이 있을 때만 #below를 세운다', () => {
    expect(source('views/TrainView.vue')).toMatch(
      /<template\s+v-if="preparing \|\| training\.running\.value \|\| addedLine \|\| blockLine \|\| failure \|\| lastLine"\s+#below\s*>/,
    )
  })
})

/** 동작 바를 쓰는 화면에서 하단 셸 바 위에만 붙는 막대(`stick-above-shell`)를 쓴 파일. 좁은 폭의 엄지 바 뒤로 가려진다. */
function shellOnlyStickers(files: Record<string, string>): string[] {
  return Object.entries(files)
    .filter(([, text]) => /<StepActionBar\b/.test(text) && /\bstick-above-shell\b/.test(text))
    .map(([name]) => name)
}

describe('동작 바 화면의 붙는 막대', () => {
  it('엄지 바 높이를 더하는 stick-above-thumb을 쓴다', () => {
    const files = Object.fromEntries(
      vueFiles(SRC).map((file) => [
        relative(SRC, file).replaceAll('\\', '/'),
        readFileSync(file, 'utf8'),
      ]),
    )
    const withBar = Object.values(files).filter((text) => /<StepActionBar\b/.test(text))
    expect(withBar.length).toBeGreaterThan(0)
    expect(shellOnlyStickers(files)).toEqual([])
  })

  it('자기 검사: 동작 바와 stick-above-shell이 한 화면이면 잡고, thumb이나 동작 바 없는 화면은 안 잡는다', () => {
    const bar = '<StepActionBar step="data"></StepActionBar>'
    expect(shellOnlyStickers({ a: `${bar}<div class="sticky stick-above-shell"></div>` })).toEqual([
      'a',
    ])
    expect(shellOnlyStickers({ a: `${bar}<div class="sticky stick-above-thumb"></div>` })).toEqual(
      [],
    )
    expect(shellOnlyStickers({ a: '<div class="sticky stick-above-shell"></div>' })).toEqual([])
  })
})

describe('AppPanel의 flow', () => {
  it('전처리 화면 밖에서는 쓰지 않는다', () => {
    const users = vueFiles(SRC)
      .filter((file) => /<AppPanel\b[^>]*\bflow\b/.test(readFileSync(file, 'utf8')))
      .map((file) => relative(SRC, file).replaceAll('\\', '/'))
    expect(users.length).toBeGreaterThan(0)
    for (const user of users) expect(user, user).toMatch(/^views\/preprocess\//)
  })
})
