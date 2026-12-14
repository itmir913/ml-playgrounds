# 후보안 — 표 데이터·전처리·학습 (StepsMockup.vue)

머지 전 소유자 검토용. 라우터에 걸지 않았다. 조각은 2026-12-14 되돌리기 직전의 `StepsMockup.vue`에서 그대로 떼어 왔다(그 파일의 `<script>` 값에 기대므로 단독으로는 안 돈다).
목업 본문은 APPROVED.md "2026-12-14 새벽" 절에 따라 main(555e1c0)대로 되돌렸다.

| 파일 | 무엇 | 원래 자리 | main과의 차이 |
|---|---|---|---|
| `01-data-column-cards-minibars.vue.txt` | 데이터 요약 = 열 카드 + 미니 분포 막대, 결측 0이면 초록, 보이는 [시각화 열기] | 데이터 ③ 본문 | main `ColumnInspector`는 다섯 칸 표, 손잡이는 열 이름. `ColumnSummary`에 분포가 없어 모든 열을 미리 계산해야 한다(H4) |
| `02-preprocess-facts.vue.txt` | 전처리 숫자 칸: 타깃·학습 특성 수·훈련 행·테스트 행 | 전처리 `#facts` | main `TabularPrepContext`는 행 개수·열 개수. 훈련/테스트 행은 계획이 `pending`/막힘이면 값이 없다(H4, M3) |
| `03-column-picker-target-lock-and-cards.vue.txt` | 타깃 열 특성 칸을 `🔒 타깃` 글자로 대체 + 좁은 폭 카드 목록(두 벌 DOM) + 행 경고 colspan | 전처리 ① | main은 켜진 채 잠긴 체크박스(결정 55), 표 한 벌(`column-picker.spec.ts`의 라디오 개수)(H7). 행 경고 colspan은 APPROVED "표" 절로 승인돼 본문에도 남겼다 |
| `04-feature-summary-targetrule-rowsusable.vue.txt` | 특성 요약 초록/주의 굵게, `targetRule`을 막혔을 때만 빨강+⚠, `rowsUsable` 늘 회색(0행도) | 전처리 ① 끝 | main: 안 골랐으면 회색·못 쓰면 빨강 굵게·나머지 회색 / `targetRule`은 회귀면 미리 회색 / `rowsUsable`은 빠진 행이 있을 때만 주의색(H8) |
| `05-split-ratio-bar.vue.txt` | 훈련·테스트·안 쓰는 행 비율 막대 | 전처리 ② 맨 위 | main에 없음. 계획이 없을 때의 모양 미정(H4) |
| `06-choice-buttons-sampling-testdata.vue.txt` | 뽑기·테스트 갈래를 `<button>` 카드로, 잠금은 날 `disabled` + 🔒 | 전처리 ② | main은 `input[type=radio]`(`name="sampling"`·`"test-data-choice"`) + `AppInput :lock`, `useRadioGroupGuard`(H7) |
| `07-train-row-status-after-run.vue.txt` | 학습이 끝난 뒤 줄 배지(완료/실패)·끝난 줄 경과 시간·줄별 실패 사유·카드 머리 전체 경과 시간·마지막 학습 줄 | 학습 '추가한 모델' | main `useTraining`은 끝나면 상태를 비우고, 시계는 도는 줄만, 줄별 실패 사유·전체 시계 없음(H4) |
| `08-train-lock-line-and-task-issue.vue.txt` | 학습 중 `🔒 stages.TRAINING — train.progress` 잠금 줄, 회귀 유형 카드 안 경고 | 학습 모델 카드 | main은 `AppLockZone`(흐림+inert, 문장 없음), 유형 축에 경고 없음(조각 잇기 M1 포함) |
| `09-train-model-cards-reason-always-and-add.vue.txt` | 모델 카드에 잠김 이유 상시 표시(날 `disabled`), 중복이면 [추가]가 subtle + ⚠ 주의색 | 학습 모델 고르기 | main `AppChoices`는 `aria-disabled` + 누르면 축 아래 이유 한 줄, [추가]는 잠그지도 모양을 바꾸지도 않고 막힌 이유는 회색(H7) |
| `10-train-facts.vue.txt` | 학습 숫자 칸에 유형·추가한 모델 수 추가, 군집이면 타깃 칸 없음 | 학습 `#facts` | main `TabularTrainContext`는 타깃(늘, 없으면 '없음')·학습에 사용하는 특성 수 둘(M3) |
