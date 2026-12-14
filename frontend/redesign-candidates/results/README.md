# 후보안 — 결과 화면 (머지 전 소유자 검토용)

`ResultsMockup.before.vue.txt`는 되돌리기 직전의 `mockups/ResultsMockup.vue` 전체다(라우터에 걸지 않으려고 `.txt`).
줄 번호는 그 파일 기준이다. 구현은 main대로 했고(APPROVED.md "2026-12-14 새벽"), 아래는 검토할 개선안이다.

| 항목 | 원래 자리 | main과 차이 |
|---|---|---|
| 점수 표 분류 4열(정확도·정밀도·재현율·F1) | `displays` 62-82, 값 95-111, 표 367-393 | main `METRIC_DISPLAY.classification`은 정확도·F1 둘. 모델 단위 정밀도·재현율은 계산도 `.mlpx`에도 없다(`ml/metrics.ts` 변경 필요) |
| 점수 칸 막대 + 최고값 막대 진하게 | `best`·`barRatio` 117-128, 표 386-389 | main에 없는 정규화. 음수 R²·실루엣 규칙 없음. 모델 하나·동률일 때도 굵게 |
| 모델·학습 환경 한 열 + ⚠ 글리프 | 370, 380-384 | main은 두 열(`results.model` / `results.where`), 경고는 상세의 문장 하나 |
| 줄 클릭 → 모델 이름 단추 | 379-384 | main은 `tr` 전체 클릭(`ExperimentDetail.vue`) |
| 상세 패널 순서 | 426-646: 범주별→혼동 행렬→결정 경계→회귀→중요도→학습한 값→손실 | main 등록부(`ml/metric-panels.ts`): 혼동 행렬→범주별→학습한 값→손실→중요도→결정 경계→회귀 |
| 차트 SVG·HTML화(혼동 행렬 열지도, 범주별·중요도 가로 막대, 손실·회귀·결정 경계·군집 SVG) | 머리 주석 9-16, 각 패널 | main은 Chart.js 부품(축 제목·범례·툴팁·점 묶기 결정 94). 중요도는 `Math.max(0, m)`로 음수를 0으로 잘랐다(main은 음수 막대) |
| 실험 ‹ › 넘기기 | `step()` 155-165, 템플릿 320-325 | main에 없는 조작. `AppButton`은 `disabled`를 받지 않아 끝에서 잠그려면 `locks.ts` 칸이 필요 |
| 실험 기록 줄의 점수 막대(지표 이름 없음) | 336-339 | main `ExperimentList`는 지표 이름 + 값 하나 |
| 숫자 칸 넷: 실험 수·대표 점수(고른 실험)·모델 수(고른 실험)·`results.failedTitle` + 숫자 | 276-297 | 정본은 프로젝트 전체 값만(점수 없음). `failedTitle`은 개수를 품은 문장이라 이름표로 못 쓴다 — '학습하지 못한 모델' 칸은 맞는 기존 키가 없어 지금 목업에서 뺐다(새 키 필요 시 소유자 결정) |
| 삭제 단추를 할 일 카드로 + "이 실험 삭제 (N번째 실험)" | 273 | main은 고른 실험 제목 줄 오른쪽, `results.deleteExperiment` 하나 |
| 빈 상태 [학습 →] | 274 | main 빈 상태에는 단추가 없다. 정본 예외는 [예측 →]뿐 |
| 회귀 그림의 축 이름 한 줄 잇기 | 576 | 조각 잇기(i18n). main은 차트 축 제목 |
| 학습한 값 칸의 양·음 색 막대 | 622 | main `ParameterPanel`에 없다 |

## 다음 단계 새 단추 (APPROVED.md 추가 결정으로 제거)
- 무엇: 결과의 [예측 →] 단추(실험이 있을 때), 빈 상태의 [학습 →].
- 원래 어디: ResultsMockup.vue `#actions` — `<AppButton>{{ t('steps.predict.label') }}</AppButton>`(실험이 있을 때). 빈 상태 [학습 →]는 `ResultsMockup.before.vue.txt`.
- main과 차이: main 결과 화면에는 다음 단계 단추가 없다. 잠긴 모습·잠금 이유도 정해지지 않았다.
