# 후보안 — 점검·포트폴리오 (머지 전 소유자 검토용)

APPROVED.md "2026-12-14 새벽 소유자 결정"에 따라 목업을 main대로 되돌리기 **전의** 원본을 보관한다.
라우터에 걸리지 않고 빌드·타입 검사에도 안 들어가도록 확장자를 `.vue.txt`로 바꿨다.

| 파일 | 원본 |
|---|---|
| `InspectMockup.before.vue.txt` | `src/mockups/InspectMockup.vue` (되돌리기 직전) |
| `PortfolioMockup.before.vue.txt` | `src/mockups/PortfolioMockup.vue` (되돌리기 직전) |
| `MockChangeList.before.vue.txt` | `src/mockups/MockChangeList.vue` (되돌리기 직전) |

줄 번호는 위 `.before.vue.txt` 기준이다.

## 점검 (InspectMockup)

| 항목 | 어디 | main과 차이 |
|---|---|---|
| 할 일 카드(채점 자료 다운로드를 할 일 문장으로) | 200–205 | main 점검에는 할 일이 없다. `inspect.grading`(단추 이름)을 할 일 문장으로 썼다 |
| [멈추기] 자리 상시 예약 + 포트폴리오 묶기도 멈춤 | 214 | main은 채점 자료 묶기 중에만 [멈추기]가 서고(`InspectView.vue` `v-if="grading"`), 포트폴리오 묶기는 못 끊는다 |
| 숫자 칸 넷(제출물+막대·같은 프로젝트 수(주의색)·마감 지남(빨강)·못 여는 파일 수) | 227–245 | main은 머리 맥락의 제출물 n/m 하나뿐. 나머지 셋은 main 어디에도 없는 집계 |
| 동작 바 단추를 본문 판으로 내림 + 묶는 진행 막대 + `⤓ 채점 자료 · 포트폴리오` 줄 | 251–271 | main은 모두 `StepActionBar` 한 줄, 진행은 단추 글자만, 파일 이름은 화면에 안 쓴다(조각 잇기) |
| CSV 경고에 ⚠, 주의색 | 248 | main은 `StepHeader`의 note(그림 글자 없음) |
| 빈 상태 입구를 엄지 바/카드로 | 207–210, 274–282 | main은 `AppEmpty` 안에 lg 단추 둘 |
| 같은 프로젝트 줄 앞 배지 `A` | 289 | main은 문장만 |
| 상태 열 색 점(초록/빨강/노랑), 마감 이내 초록 | 307–310 | main은 값 없는 줄만 회색, 마감은 지난 줄만 빨강(이내는 평문) |
| 못 여는 파일 사유를 일반 문구로(빨강) | 322 | main `reasonOf(code)` — 코드별 문장 |
| 무결성 '변경 없음' 초록, 변경 목록에 '변경 없음' 엔트리 포함 | 382–390 | main은 주의색만, 그대로인 엔트리는 거른다(`IntegrityPanel.vue`) |
| 대조 판정 색(재현 초록·불일치 빨강), 막힌 이유에 🔒 | 404, 428 | main은 판정에 색 없음("베꼈다는 말은 화면이 하지 않는다"), 이유는 평문 |
| 대조 진행 막대(준비 중 10%) | 421 | main은 진행 문장만, 막대 없음 |
| 실험 기록을 손으로 다시 그린 고르는 카드 | 444–465 | main은 결과 화면 부품 `ExperimentList` 그대로 |
| 점수 표: 모델 이름을 단추로, 학습한 곳을 배지로, 지표 머리 글자+TermPopover(이중 표기) | 488–499 | main은 줄 클릭(`pickRun`), 학습한 곳은 평문, 머리는 `TermPopover` 하나 |
| 포트폴리오 모드 완성본을 손으로 다시 그림(번호 01·미작성 문장·사진 자리에 `portfolio.removePhoto` title) | 527–548 | main은 `PortfolioPanel` → `PortfolioPreview` 그대로. 읽기 전용이라 삭제 말이 없다 |

## 포트폴리오 (PortfolioMockup)

| 항목 | 어디 | main과 차이 |
|---|---|---|
| 할 일 카드(`portfolio.progress`를 할 일 문장으로) | 92–97 | main 포트폴리오에 할 일 카드 없음. 진행은 목차 한 곳(`SectionIndex.vue` "진행을 말하는 자리는 여기 하나다") |
| 숫자 칸 넷(작성 n/m·남은 문항·사진 총수·담긴 양 막대) | 121–144 | main에 없다(사진 총수는 어디에도 없음). 문장·단추 이름을 이름표로 씀(`portfolio.unanswered`·`addPhoto`·`contents`) |
| 손으로 그린 목차(진행 막대 + 답 미리보기) | 162–187 | main `SectionIndex` |
| 양식 가져오기·문항 추가를 목차 아래로 | 188–206 | main은 동작 바 왼쪽 |
| 양식 메뉴: 손으로 적은 세 줄, 첫 줄 primary | 64–68, 109, 202 | main `TemplateSourceMenu`(등록부 `project/portfolio-sources.ts` 순서·앞서는 줄) |
| 담긴 양 상한 해제 토글(`portfolio.sizeOpen`) | 55–63 | main `SizeMeter`가 맡는다 |
| 문항 카드 '다 썼다 ✓' 배지 | 237 | 사용자가 뺀 배지(main에 없음) |
| 위/아래 단추에 끝 잠금 없음, 도구 상시 표시 | 238–240 | main은 `lockFor('listTop'/'listBottom')`, `tools-on-demand` |
| 안내문 마크다운을 평문으로 | 251 | main `GuidanceText`(살균의 유일한 문) — 평문이면 `**문제**`가 기호째 보인다 |
| 완성본을 손으로 다시 그림 | 210–223 | main `PortfolioPreview` |
| 이전 문항의 답 판 주의색 테두리 | 267 | main `OrphanAnswers`(AppCard) |

## 바뀐 설정 목록 (MockChangeList)

| 항목 | 어디 | main과 차이 |
|---|---|---|
| [무엇이 바뀌었나] 뒤 `ⓘ` 글자 | 37, 48 | main은 `ACTION_ICONS.explainTerm` 그림 |
| 들어온 것/빠진 것을 `+`/`−` 기호와 초록·빨강 테두리 2열로 | 50–59 | main은 굵은 이름표 둘을 차례로, 색·기호 없음 |
