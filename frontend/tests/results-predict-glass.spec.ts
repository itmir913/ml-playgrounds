/**
 * **결과·예측 화면의 몸통은 유리 질감의 판과 숫자 칸이다** (#52, `open-decisions.md` 123).
 *
 * 로직은 그대로고 겉만 바뀐 자리라, 겉이 옛 모양으로 돌아가면 이 스펙이 운다.
 * - 결과: 머리에 맥락 줄이 없고, 숫자 칸 둘(실험 수·학습한 모델)이 선다. 점수 칸과 할 일 카드·단추는 없다.
 *   실험 기록과 고른 실험은 각자 `AppPanel`이고, 점선 가름 클래스를 복사하지 않는다.
 * - 예측: 입력 방식·필터·입력 줄·일괄 예측은 `AppPanel`이다. 엄지 바에 설 단추는 둘까지이고
 *   사진 고르기·지우기는 `more`다.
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

describe('결과 화면의 겉', () => {
  const results = template(source('views/ResultsView.vue'))

  it('머리에 맥락 슬롯이 없고, 숫자 칸은 둘이며 점수 칸이 없다', () => {
    expect(results).not.toContain('#context')
    expect(results).not.toContain('AppBadge')
    const facts = results.slice(results.indexOf('<StepFacts'), results.indexOf('</StepFacts>'))
    expect(facts.match(/<StepFact\b/g)?.length, 'two cells').toBe(2)
    expect(facts).toContain('results.experimentCount')
    expect(facts).toContain('meta.runs')
    expect(facts).not.toMatch(/metrics\.|headline|accuracy|silhouette/)
  })

  it('이 단계에는 할 일 카드도 동작 바도 단추 줄도 없다 — 마법사의 이전·다음만 예외다', () => {
    expect(results.match(/<StepActionBar\b/g)).toHaveLength(1)
    expect(results).toMatch(/<StepActionBar v-if="wizard\.step !== undefined" :wizard="wizard" \/>/)
  })

  it('실험 기록과 고른 실험은 각자 AppPanel이고 가름 점선과 카드 클래스를 베끼지 않는다', () => {
    expect(results.match(/<AppPanel\b/g)?.length).toBe(2)
    expect(results).not.toMatch(/<section[^>]*rounded-/)
    expect(results).not.toContain('border-dashed')
    expect(results).not.toContain('detailDivider')
  })

  it('접으면 상세가 전폭이 되는 두 모양은 그대로다', () => {
    expect(results).toContain("beside ? 'lg:grid lg:grid-cols-3 lg:items-start' : ''")
    expect(results).toContain("beside ? 'lg:col-span-1 lg:sticky lg:z-10 lg:stick-task-card' : ''")
    expect(results).toContain('lg:stick-fit-list')
    expect(results).toContain("beside ? 'lg:col-span-2' : ''")
  })

  it('기록의 접이 머리글은 접힘 상태에 따라 위 여백을 맞춘다', () => {
    expect(results).toContain("expanded ? '-mt-1' : '-my-1',")
  })

  it('머리에는 맥락 슬롯이 없다 — 쓰는 화면이 없어 StepHeader가 슬롯을 지웠고 어느 화면도 #context를 안 쓴다', () => {
    const header = source('components/StepHeader.vue')
    expect(header).not.toMatch(/\bcontext\b/)
    expect(header).not.toContain('<dl')
    for (const file of ['views/InspectView.vue', 'views/ResultsView.vue', 'views/TrainView.vue']) {
      expect(source(file), file).not.toContain('#context')
    }
  })
})

describe('예측 화면의 겉', () => {
  const tabular = template(source('views/predict/TabularPredictPanel.vue'))
  const image = template(source('views/predict/ImagePredictPanel.vue'))

  it('입력 방식은 진짜 라디오 둘을 AppPanel이 감싼다', () => {
    const modes = tabular.match(/name="predict-input-mode"/g)?.length
    expect(modes, 'two radios').toBe(2)
    expect(tabular).toMatch(/<AppPanel[^>]*>\s*<div class="grid[^"]*md:grid-cols-2/)
    expect(tabular).not.toMatch(/<div[^>]*rounded-panel/)
  })

  it('일괄 예측 표는 판 안에 선다', () => {
    expect(tabular).toMatch(/<AppPanel v-else[^>]*>\s*<BatchPredict/)
  })

  it('필터와 입력 줄은 카드 클래스를 베끼지 않고 AppPanel을 쓴다', () => {
    for (const file of ['views/predict/PredictFilters.vue', 'views/predict/InputRow.vue']) {
      const code = template(source(file))
      expect(code, file).toContain('<AppPanel')
      expect(code, file).not.toMatch(/<section[^>]*rounded-/)
    }
  })

  it('사진 준비 상태는 문장(p)으로 서서 below-trim이 물리고, 조건은 바깥 한 곳에만 있다', () => {
    const start = image.indexOf('<template v-if="progress" #below>')
    expect(start, 'below slot').toBeGreaterThan(-1)
    const slot = image.slice(start, image.indexOf('</template>', start))
    expect(slot).toMatch(/<p class="[^"]*" role="status">/)
    expect(slot).not.toContain('<span')
    expect(slot.match(/v-if="progress"/g)?.length).toBe(1)
  })

  it('엄지 바에 서는 것은 [예측]과 굽기 [취소]·파일 쪽 둘뿐이고 사진 고르기·지우기는 more다', () => {
    const more = image.slice(
      image.indexOf('<template #more>'),
      image.indexOf('</template>', image.indexOf('<template #more>')),
    )
    expect(more).toContain('ImageSourceMenu')
    expect(more).toContain('predict.image.clear')
    const rest = image.slice(
      image.indexOf('</StepActionBar>') - 900,
      image.indexOf('</StepActionBar>'),
    )
    expect(rest).toContain('predict.run')
    expect(rest).not.toContain('ImageSourceMenu')
  })
})
