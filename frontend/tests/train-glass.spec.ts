/**
 * **학습 화면의 몸통은 유리 질감의 판과 숫자 칸이다** (#52, `open-decisions.md` 123).
 *
 * 로직은 그대로고 겉만 바뀐 자리라, 겉이 옛 모양으로 돌아가면 이 스펙이 운다.
 * - 머리에는 맥락 줄이 없다 — 숫자 칸(`StepFacts`)이 동작 바 뒤에 선다.
 * - 종류별 문맥은 `StepFact`만 쓴다(옛 `AppBadge` 이름표 줄이 아니다).
 * - 세 축과 담은 목록은 각자 `AppPanel` 카드다. 카드 클래스를 복사하지 않는다.
 * - 엄지 바에 설 단추는 [취소]와 [멈추기]·[학습하기]뿐이다(`end` 자리), [결과 보기]는 `more`다.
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

describe('학습 화면의 겉', () => {
  const train = template(source('views/TrainView.vue'))

  it('머리에 맥락 슬롯을 채우지 않고, 숫자 칸은 동작 바 뒤에 선다', () => {
    expect(train).not.toContain('#context')
    const bar = train.indexOf('</StepActionBar>')
    const facts = train.indexOf('<StepFacts ')
    expect(bar).toBeGreaterThan(-1)
    expect(facts, 'StepFacts after the action bar').toBeGreaterThan(bar)
    expect(train.slice(facts, train.indexOf('</StepFacts>'))).toContain('kind.trainContext')
  })

  it('종류별 문맥은 숫자 칸만 쓰고 이름표(AppBadge) 줄을 짓지 않는다', () => {
    for (const file of [
      'views/train/TabularTrainContext.vue',
      'views/train/ImageTrainContext.vue',
    ]) {
      const code = source(file)
      expect(code, file).not.toContain('AppBadge')
      expect(template(code), file).toContain('<StepFact')
    }
  })

  it('고르는 카드와 담은 목록은 각자 AppPanel이고 카드 클래스를 베끼지 않는다', () => {
    expect(train).toContain('<AppPanel')
    expect(train).not.toMatch(/<section[^>]*rounded-/)
    const chosen = template(source('views/train/ChosenModels.vue'))
    expect(chosen).toContain('<AppPanel')
    expect(chosen).not.toMatch(/<section[^>]*rounded-/)
  })

  it('엄지 바 자리(기본·end)에는 [취소]·[멈추기]·[학습하기]만 서고 [결과 보기]는 more다', () => {
    const more = /<template[^>]*#more[^>]*>([\s\S]*?)<\/template>/.exec(train)?.[1] ?? ''
    expect(more).toContain('train.seeResults')
    const end =
      /<template[^>]*#end>([\s\S]*?)(?:<template\s+v-if="[^"]*"\s*#below|<template #below>)/.exec(
        train,
      )?.[1] ?? ''
    expect(end).not.toContain('train.seeResults')
    for (const key of ['common.cancel', 'train.stop', 'train.start']) expect(end).toContain(key)
  })
})
