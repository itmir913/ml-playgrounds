/**
 * **첫 화면과 대시보드의 겉은 유리 질감의 판이다** (#52, `open-decisions.md` 123).
 *
 * - 첫 화면: 제목·소개·단추·예시 링크가 유리 판 없이 한 묶음(`data-welcome-intro`)에 담기고(소유자 실측 결정),
 *   법적 링크는 그 밖 맨 아래다. 좁은 화면(sm 미만)에서는
 *   링크가 아이콘이고 이름은 `aria-label`·`title`이 말한다. 프로젝트 목록 팝오버는 main의 popover 그대로 겉만 바뀌어
 *   lg에서 넓고 md부터 2열이다.
 * - 대시보드: 머리 아래에 할 일 카드(`StepActionBar`의 `current`)와 숫자 칸 셋(데이터 종류·학습한 모델·크기)이 서고,
 *   단계는 카드이며 요약은 `AppPanel`이다. '모두 마침' 문장은 없다.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

function source(path: string): string {
  return readFileSync(resolve(__dirname, '..', 'src', path), 'utf8')
}

function template(code: string): string {
  const start = code.indexOf('<template>')
  expect(start, 'template found').toBeGreaterThan(-1)
  return code.slice(start)
}

describe('첫 화면의 겉', () => {
  const welcome = template(source('views/WelcomeView.vue'))

  it('제목·소개·단추·예시 링크는 유리 판 없이 한 묶음에 담기고 법적 링크는 그 밖의 푸터다', () => {
    expect(welcome).not.toContain('AppPanel')
    const start = welcome.search(/<section\s+data-welcome-intro/)
    expect(start).toBeGreaterThan(-1)
    const panel = welcome.slice(start, welcome.indexOf('</section>', start))
    expect(panel).toContain('app.name')
    expect(panel).toContain('app.tagline')
    expect(panel).toContain('projects.new')
    expect(panel).toContain('datasets.demo')
    expect(panel).not.toContain('legal.')
    expect(welcome.indexOf('<footer')).toBeGreaterThan(welcome.indexOf('</section>', start))
  })

  it('소개문은 lead 조합이고 제목은 페이지 제목 조합이다', () => {
    expect(welcome).toContain('text-lg leading-relaxed')
    expect(welcome).toContain('text-2xl leading-tight font-bold tracking-tight')
    expect(welcome).not.toContain('text-3xl')
  })

  it('법적 링크 셋은 너비와 상관없이 아이콘이고 이름을 aria-label과 title이 말한다', () => {
    const footer = welcome.slice(welcome.indexOf('<footer'))
    for (const key of ['legal.privacy', 'legal.notices', 'legal.source']) {
      expect(footer, key).toContain(`:aria-label="t('${key}')"`)
      expect(footer, key).toContain(`:title="t('${key}')"`)
    }
    expect(footer.match(/:size="22" aria-hidden="true" \/>/g)?.length, 'three icons').toBe(3)
    expect(footer, 'no text labels').not.toContain('sm:inline')
    expect(footer).toContain('<GitHubMark')
  })

  it('프로젝트 목록 팝오버는 main의 popover이고 넓은 화면에서 넓으며 md부터 2열이다', () => {
    const picker = template(source('components/ProjectPicker.vue'))
    expect(picker).toContain('popover="auto"')
    expect(picker).toContain('lg:max-w-3xl')
    expect(picker).toContain('md:grid-cols-2')
    // 뜨는 판은 유리가 아니다 — 뒤가 비쳐 글자가 겹쳐 읽히지 않게 불투명 토큰을 받는다(styles/glass.css의 data-solid)
    expect(picker).toMatch(/popover="auto"\s+data-solid/)
  })

  it('공식 마크의 출처·라이선스·상표·바꾼 것이 파일 머리에 있다', () => {
    const mark = source('components/GitHubMark.ts')
    const head = mark.slice(0, mark.indexOf('import'))
    for (const word of ['Octicons', 'MIT', '상표', '바꾼 것']) expect(head, word).toContain(word)
  })
})

describe('대시보드의 겉', () => {
  const home = template(source('views/ProjectHomeView.vue'))

  it('머리 아래에 할 일 카드가 서고 지금 할 일이 없으면 카드도 모두 마침 문장도 없다', () => {
    expect(home).toMatch(/<StepActionBar v-if="now !== null" :current=/)
    expect(home).not.toContain('tasks.allDone')
    expect(home).not.toContain('#actions')
  })

  it('숫자 칸은 셋이고 요약이 이미 계산하는 뜻의 값이다', () => {
    const facts = home.slice(home.indexOf('<StepFacts'), home.indexOf('</StepFacts>'))
    expect(facts.match(/<StepFact\b/g)?.length, 'three cells').toBe(3)
    for (const key of ['meta.dataType', 'meta.runs', 'meta.size']) expect(facts).toContain(key)
    expect(facts).not.toContain('meta.algorithms')
  })

  it('단계는 카드이고 요약은 AppPanel이며 범주별 막대는 없다', () => {
    expect(home).toContain('data-kind="choice"')
    expect(home).toMatch(/<aside v-if="project.file"[^>]*>\s*<AppPanel :title="t\('meta.title'\)"/)
    // 휴대폰 툴바에서 잘린 이름을 읽는 자리다 (open-decisions.md 127).
    expect(home).toContain('<ProjectSummary :file="project.file" with-name />')
    expect(home).not.toMatch(/<aside[^>]*rounded-/)
    expect(home).not.toMatch(/category|categories|분포/)
  })

  it('동작 바는 카드 없는 값을 못 준다 — current가 있으면 모두 마침이 아니고 ☑ 줄은 안 선다', () => {
    const bar = source('components/StepActionBar.vue')
    expect(bar).toContain('props.current === undefined &&')
    expect(bar).toMatch(/<ul\s+v-if="tasks.length > 0 && !guided"/)
  })
})
