# 후보안 — 사진 데이터·전처리·학습 (머지 전 소유자 검토용)

APPROVED.md "2026-12-14 새벽" 결정에 따라 목업은 main대로 되돌렸다. 아래는 되돌리기 전의 목업 디자인을
원래 코드 조각 그대로 보관한 것이다. 라우터에 걸려 있지 않고 빌드에도 안 들어간다(`.vue.txt`).
줄 번호는 되돌리기 직전 작업 트리 기준.

| 파일 | 무엇 | 원래 자리 | main과 차이 |
|---|---|---|---|
| `data-facts-unlabeled-and-category-bars.vue.txt` | 숫자 칸 '범주 없음 N장'(주의색) + 범주별 사진 수 막대 칸 | `DataImageMockup.vue` 279-304 | main 머리 문맥은 사진 수·범주 수 둘뿐. 범주 없는 수는 맨 아래 칸 배지로만. 막대는 APPROVED가 금지(범주 폭발) |
| `data-reading-batch-cards.vue.txt` | 읽는 중 묶음을 범주별 안쪽 카드 + 색 칸으로, 굽기 진행은 안 붙는 판 맨 아래 | `DataImageMockup.vue` 323-341 | main은 동작 바 한 줄 목록 + `#end`의 진행·[취소]·[사용](붙는다) |
| `data-category-header-ghost-remove.vue.txt` | 범주 머리줄 단추, [범주 삭제]가 `ghost` | `DataImageMockup.vue` 355-373 | main `ImageGrid`는 `ghost-danger`(셋 중 되돌릴 수 없는 하나) |
| `data-chart-scatter-lock-and-bin-auto-button.vue.txt` | 열 시각화: 산점도를 범주 열에서 잠금(`needsNumeric`), 구간 수 [자동] 단추, 상한 50 | `DataImageMockup.vue` 175-187·539-569 | main `data/charts.ts`는 산점도에 `needsAnotherColumn`만, [자동]은 체크박스(자동이면 칸 읽기 전용·[적용] 없음), 상한 `HISTOGRAM_BIN_LIMIT` |
| `data-sketch-dialog.vue.txt` | 그리기 창: 점만 있는 붓 단추, 테마색 캔버스, 글자 ✕, 버리기 확인이 그리기 창을 대신함, [추가] 실패 문장 없음 | `DataImageMockup.vue` 466-517 | main `SketchDialog`는 붓 이름 글자, 흰 캔버스·고정 글자색, 아이콘, 확인 창을 위에 쌓음, 창 안 실패 문장 |
| `prep-facts-train-test-bar.vue.txt` | 숫자 칸 훈련/테스트 장수 막대 | `PreprocessImageMockup.vue` 82-83·141-152 | main에 없는 집계(유형 전 `null`, 테스트 몫은 `ceil`). 어느 쪽이 훈련인지 글자 없음 |
| `prep-test-choice-role-radio-cards.vue.txt` | 테스트 데이터 양자택일을 `button role="radio"` 카드 2열 + 미니 막대 그림으로 | `PreprocessImageMockup.vue` 162-174 | main은 진짜 라디오(`name="image-test-data-choice"`, `useRadioGroupGuard`) — 스펙 여럿이 이 input을 쥔다 |
| `prep-category-split-bars.vue.txt` | 분할 상자 안 범주별 훈련/테스트 막대 | `PreprocessImageMockup.vue` 195-204 | main에 없음. APPROVED가 금지 |
| `prep-test-folder-pictures.vue.txt` | 별도 테스트 사진 칸의 범주 폴더 그림 | `PreprocessImageMockup.vue` 216-222 | main에 없음. APPROVED가 금지 |
| `prep-loaded-category-chips.vue.txt` | 올린 뒤 줄의 범주 색 칸 | `PreprocessImageMockup.vue` 236-240 | main은 문장 + [테스트용 사진 삭제]뿐 |
| `train-facts-five-and-preparing-panel.vue.txt` | 숫자 칸 다섯(사진·범주·유형·추가한 모델·백본 'MobileNet' 리터럴) + 학습 중 '사진 준비' 판(돌이 + 경과 시간) | `TrainImageMockup.vue` 209-226 | main `ImageTrainContext`는 사진·범주 둘. 백본 표시 이름은 등록부에 없다. 준비 문구는 동작 바 한 줄 |
| `train-lock-line.vue.txt` | 학습 중 '🔒 학습 중 — 진행' 잠금 줄(조각 잇기) | `TrainImageMockup.vue` 233-234 | main에 없음. 한 문장 두 키 + 그림 글자 |
| `train-category-bars.vue.txt` | 유형 카드 아래 범주별 사진 막대 | `TrainImageMockup.vue` 243-255 | main에 없음. 새 결정으로 금지 |
| `train-prep-stop-gauge-row-badges.vue.txt` | 사진 준비(세기) 국면에 [멈추기]·게이지·줄 배지, 준비 국면 줄 배지(시작·다운로드) | `TrainImageMockup.vue` 50-53·140-146·183-207·322-328 | main은 준비 전부가 [취소](묻지 않음)·게이지 없음·줄 배지 없음. 배지·게이지는 `training.running`에만 |
| `train-locked-choice-reason-always.vue.txt` | 잠긴 모델·실행 방법 카드가 `disabled` + 🔒 이유 상시 표시, engineCost는 카드 밖 줄 | `TrainImageMockup.vue` 265-299 | main `AppChoices`는 `aria-disabled` + 누르면 이유. engineCost는 APPROVED대로 카드 안으로 옮겼다 |
