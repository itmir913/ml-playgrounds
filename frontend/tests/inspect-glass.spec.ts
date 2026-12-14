/**
 * **점검·포트폴리오 화면의 겉은 유리 질감의 판과 숫자 칸이다** (#52, `open-decisions.md` 123).
 *
 * 로직은 그대로고 겉만 바뀐 자리라, 겉이 옛 모양으로 돌아가면 이 스펙이 운다.
 * - 점검: 머리에 맥락 슬롯이 없고 숫자 칸 하나(제출물 n/m)가 선다. 할 일 카드는 없다. 판은 모두 `AppPanel`이고
 *   점검 화면이 카드 클래스 문자열을 복사하지 않는다. 결과의 부품(`ExperimentDetail`·`ExperimentList`)은 그대로 쓴다.
 * - 포트폴리오: 문항 카드·완성본·이전 문항의 답은 `AppPanel`이다. 엄지 바에 서는 단추는 [미리보기] 하나이고
 *   가져오기·[문항 추가]는 `more`다.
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

/** `<template #name>` 하나의 안쪽. */
function slot(code: string, name: string): string {
  const open = code.indexOf(`<template #${name}>`)
  expect(open, `#${name} slot`).toBeGreaterThan(-1)
  return code.slice(open, code.indexOf('</template>', open))
}

describe('점검 화면의 겉', () => {
  const inspect = template(source('views/InspectView.vue'))

  it('머리에 맥락 슬롯이 없고 숫자 칸 하나가 제출물 n/m을 말한다', () => {
    expect(inspect).not.toContain('#context')
    const facts = inspect.slice(inspect.indexOf('<StepFacts'), inspect.indexOf('</StepFacts>'))
    expect(facts.match(/<StepFact\b/g)?.length, 'one cell').toBe(1)
    expect(facts).toContain('inspect.submissions')
    expect(facts).toContain('inspect.readOf')
  })

  it('할 일 카드가 없다 — 동작 바에는 step도 current도 안 준다', () => {
    const bar = /<StepActionBar\b[^>]*>/.exec(inspect)?.[0] ?? ''
    expect(bar).not.toMatch(/\bstep=|:step=|:current=/)
  })

  it('판은 AppPanel이고 카드 클래스 문자열(PANEL)이나 직접 그린 카드를 복사하지 않는다', () => {
    expect(inspect).not.toContain('PANEL')
    expect(inspect).not.toMatch(
      /<(div|aside|section|p)[^>]*rounded-panel border border-line bg-surface/,
    )
    // 요약·같은 프로젝트(부품 안)·무결성·대조·실험 기록·상세·빈 상태·못 여는 사유
    expect(inspect.match(/<AppPanel\b/g)?.length).toBeGreaterThanOrEqual(5)
  })

  /** 모드 스위치·학번 수정은 머리줄의 제 크기 단추다. `card-head`는 단추 위아래 여백을 0으로 깎는다(소유자 실측). */
  it('점검 화면의 머리줄은 card-head가 아니다 — 모드·학번 단추가 쪼그라들지 않는다', () => {
    const header = inspect.match(/<header class="([^"]*)">[\s\S]*?inspect\.viewMode/)
    expect(header?.[1]).toBe('flex flex-wrap items-center justify-between gap-3')
  })

  it('왼쪽 판 셋은 스스로 AppPanel이다 — 화면이 한 번 더 두르지 않는다', () => {
    for (const file of ['IntegrityPanel', 'SameProjectPanel', 'ReproducePanel']) {
      const code = template(source(`views/inspect/${file}.vue`))
      expect(code, file).toMatch(/^<template>\s*(<!--[\s\S]*?-->\s*)?<AppPanel\b/)
      expect(code, file).toContain('card-head')
      expect(code, file).not.toContain('<section')
    }
  })

  it('포트폴리오 모드의 빈 상태도 판이다', () => {
    expect(template(source('views/inspect/PortfolioPanel.vue'))).toMatch(/<AppPanel v-else/)
  })

  it('결과 화면의 부품을 그대로 쓴다 — 사본을 만들지 않는다', () => {
    expect(inspect).toContain('<ExperimentDetail')
    expect(inspect).toContain('<ExperimentList')
  })
})

describe('포트폴리오 화면의 겉', () => {
  const view = source('views/PortfolioView.vue')
  const portfolio = template(view)

  it('엄지 바에 서는 것은 [미리보기] 하나이고 가져오기·[문항 추가]는 more다', () => {
    const more = slot(portfolio, 'more')
    expect(more).toContain('TemplateSourceMenu')
    expect(more).toContain('portfolio.addSection')
    const end = slot(portfolio, 'end')
    expect(end.match(/<AppButton\b/g)?.length, 'one button').toBe(1)
    expect(end).not.toContain('TemplateSourceMenu')
    expect(end).not.toContain('addSection')
  })

  it('할 일 카드가 없다 — 진행은 목차 한 곳에서만 말한다', () => {
    expect(portfolio).not.toMatch(/<StepActionBar\b[^>]*(:step=|:current=)/)
    expect(portfolio).toContain('<SectionIndex')
  })

  it('양식 없음 빈 상태·문항 카드·완성본·이전 문항의 답이 모두 AppPanel이다', () => {
    expect(portfolio).toContain('<AppPanel v-else>')
    expect(portfolio).not.toContain('AppCard')
    for (const file of ['SectionCard', 'PortfolioPreview', 'OrphanAnswers']) {
      const code = source(`views/portfolio/${file}.vue`)
      expect(code, file).toContain('<AppPanel')
      expect(code, file).not.toContain('AppCard')
    }
  })

  it('문항 카드의 머리줄은 세로 가운데이고 제목은 카드 제목 크기다', () => {
    const card = template(source('views/portfolio/SectionCard.vue'))
    expect(card).toMatch(/<header class="flex flex-wrap items-center gap-3 card-head">/)
    expect(card).toContain('text-xl leading-tight font-bold')
    expect(card).toContain('size-6')
  })
})
