# 목업에 있었지만 main에 입히지 않은 디자인 — 후보군

#52 목업(지운 커밋 `0851315`의 직전 `0851315^`)과 현재 main 화면(`frontend/src/views/`, `components/`)을 화면별로 견준 결과다.
보관 후보(`redesign-candidates/*/`)와 `APPROVED.md`(뒤 절이 앞을 이긴다)를 기준으로 나눴다.

- **분류** — (a) 이미 보관됨 · (b) APPROVED가 뺌 · (c) 보관도 결정도 없이 빠짐 · (d) 실제로는 main에 들어감
- **실측 없음** — 이 표는 클래스 비교다. 간격 항목의 px는 재지 않았다. "확인 필요"는 추측하지 않고 남긴 것이다.
- **눈으로 보기** — 브랜치 `redesign/mockup-review`의 개발 서버 `/project/<id>/mockup?screen=candidates`(★ 빼 둔 디자인)에서
  목업안과 main을 나란히 본다. 목업 원본은 `?screen=steps` 등.

## 맨 위 요약

**(c) 94개** — 예측 14, 사진 단계 18, 결과 22, 표 단계 18, 첫 화면·대시보드·점검·포트폴리오·공용 22.
화면 묶음끼리 겹치는 것(빈 상태 점선 상자, 보조 문장 `ink-soft`↔`ink-faint`, `break-keep`, 실험 상세 판 분할)을 하나로 치면 약 80개다.
**모두 새 값·동작·문구가 필요 없는 시각 조정이 대부분**이고, 예외는 표에 적었다.

**먼저 볼 만한 다섯**

1. **승인됐는데 main에 빠진 것 넷** — 예측 sticky 입력 판 `data-solid`(비침), 예측 필터 좁은 폭 칩 줄바꿈(APPROVED 41),
   데이터(사진) 쪽 넘김 줄 `mt-auto`(APPROVED 46), 열 고르기 행 경고 colspan(APPROVED 12). 다 작음.
2. **전처리 하위 설정을 가라앉은 안쪽 상자로**(표·사진 공통 슬롯) — 들여쓰기만으로 구분하던 것을 면으로 묶는다. 작음.
3. **결과 고른 실험을 판 여러 장으로**(+ 제목 `text-xl`, run 카드 `rounded-card shadow-card`) — APPROVED 61이 "보관"이라 했는데 보관되지 않았다. 점검 화면과 공용. 중간.
4. **결과 실험 기록을 한 상자 + 구분선 행으로** — 실험이 많을 때 밀도. 중간.
5. **점검 명렬 표 틀**(rounded-card·그림자·sunken 머리·칸 높이 전체 누름) — `AppTable` 공용이라 앱 표 전부에 번진다. 확인 필요, 중간.

## 소유자 결정 (2026-12-17, 비교판을 보고)

| 항목 | 결정 |
|---|---|
| T1 학습 뒤 모델 카드에 완료/실패·경과 시간·실패 사유 | **목업안.** 카드 안에 둔다. 실행 위치는 기존 `runtimes.*` 이름만(지어낸 "학교 서버" 없음). 로직 필요: `useTraining`이 끝난 줄 상태를 들고 있어야 한다 |
| T2 학습 유형 고르는 카드 모양 | **main 유지**(AppChoices) |
| T3 학습 숫자 칸 | **넷: 타깃 · 학습에 사용되는 특성 수 · 유형 · 추가한 모델.** 이름표는 main 키 `meta.tabular.usableFeatures`를 쓰되 값 "학습에 사용하는 특성 수"→"학습에 사용되는 특성 수"로(로케일 값 변경, en·ja 확인 필요). APPROVED 63("main이 계산하는 값만")을 이 결정이 대체한다 — 유형·모델 수는 main이 이미 가진 값 |
| T4 잠긴 모델 카드 이유 상시 표시 | **main 유지**(누르면 이유) |
| T5 사진 준비 진행 게이지 | **게이지만 목업안.** 값은 main `preparing`(completed/total)에 이미 있다. 단추는 [취소] 그대로 — 끊고 버린다. [멈추기]·부분 임베딩 보존은 두지 않는다 |
| T6 빈 상태 점선 상자 | **목업안** |
| 데이터 전처리 카드 | **결측치·스케일링·범주형 인코딩 3열 유지.** `preprocess.tabular.missingNote`는 **결측치 처리 제목 바로 아래**로(APPROVED 53 "선택지 바로 아래"를 대체). 목업 `StepsMockup.vue`에 반영함 |

APPROVED.md "2026-12-17 소유자 결정" 절로 옮겼다.

---

## 전처리 (표·사진)

| 이름 | 분류 | 목업 | main | 차이 | 로직 | 문구 | 크기 |
|---|---|---|---|---|---|---|---|
| 숫자 칸 넷(타깃·특성·훈련 행·테스트 행) | (a) steps-tabular/02 | StepsMockup `#facts` | TabularPrepContext.vue | main은 행·열 개수 둘 | 예(계획 pending일 때 값) | 아니오 | 작음 |
| 훈련·테스트 비율 막대 | (a) steps-tabular/05, image-steps/prep-facts-train-test-bar | — | 없음 | 범례가 없었다(비교판은 범례를 붙임) | 예 | 확인 필요 | 작음 |
| 하위 설정 안쪽 상자 | **(c)** | StepsMockup 1235·1308·1365, PreprocessImageMockup 235-240 | TabularPrepPanel·ImagePrepPanel `mt-3 ml-6` | 면 없음 | 아니오 | 아니오 | 작음 |
| 뽑기·테스트를 카드 하나(fieldset 둘, lg 2열) | **(c)** | StepsMockup 1196-1442 | TabularPrepPanel 782-1066(카드 둘) | 카드 수·제목 등급 | 아니오 | 아니오 | 중간 |
| 행 경고 colspan | (a) steps-tabular/03 · **승인됐는데 빠짐**(APPROVED 12) | StepsMockup 1172-1177 | ColumnPicker.vue 이름 칸 안 span | 폭 | 아니오 | 아니오 | 작음 |
| [전체 선택][전체 해제]를 카드 머리줄로 | **(c)** | StepsMockup 1074-1087 | ColumnPicker.vue 표 위 줄 | 자리 | 아니오 | 아니오 | 작음 |
| 표 아래 문장 순서·한 간격 | **(c)** (APPROVED 13) | StepsMockup 1184-1192 | ColumnPicker·TabularPrepPanel | mt-3·mt-1·gap-3 섞임 | 아니오 | 아니오 | 작음 |
| 추출 행 수 입력 모양 | **(c)** | StepsMockup 1236-1245 | TabularPrepPanel 827-837 | 라벨 색·입력 테두리 | 아니오 | 아니오 | 작음 |
| 붙은 테스트 파일 줄 두 줄로 | **(c)** | StepsMockup 1411-1435 | TabularPrepPanel 977-997 | 한 줄 | 아니오 | 아니오 | 작음 |
| 보조 문장 색 `ink-soft` | **(c)** | StepsMockup 1276·1324, PI 230·256·288·361 | PreprocessView 188·202 등 `ink-faint` | 한 단계 | 아니오 | 아니오 | 작음 |
| 선택지 세로 목록(라벨 `px-2 py-1.5`) | **(c)** | StepsMockup 1453-1527 | TabularPrepPanel 1076-1130 가로 flex-wrap | 배치 | 아니오 | 아니오 | 작음 |
| 요약 카드 이름·값 격자, 값 굵게 | **(c)** 확인 필요(main 2열 구분이 나을 수도) | StepsMockup 1533-1615 | TabularPrepSummary.vue | 배치 | 아니오 | 아니오 | 중간 |
| 특성 요약 색·⚠ | (a) steps-tabular/04 | | | | | | |
| 라디오를 단추 카드로 | (a) steps-tabular/06, image-steps/prep-test-choice · (b) APPROVED 61 | | | | | | |
| 사진: 올린 테스트 사진 범주 칩 | (a) image-steps/prep-loaded-category-chips | | | 범주 많으면 늘어남 | | | 작음 |
| 사진: 갈래 간격 반행간 보정 | **(c)** 확인 필요(실측) | PI 215-218·275-277 | ImagePrepPanel | 생 간격 | 아니오 | 아니오 | 작음 |
| 사진: `break-keep` | **(c)** | PI 201·220·276·346 | ImagePrepPanel | 없음 | 아니오 | 아니오 | 작음 |
| 범주별 분할 막대·폴더 그림 | (a)+(b) APPROVED 45·51·64 | | | | | | |
| (d) | 세 묶음 구분선(`prep-groups`), '대체한 값…' 제목 아래, 결측치 설명 위치(→ 위 결정으로 다시 옮김) | | | | | | |

## 학습 (표·사진)

| 이름 | 분류 | 목업 | main | 차이 | 로직 | 문구 | 크기 |
|---|---|---|---|---|---|---|---|
| T1 학습 뒤 줄 상태·시계·사유 | (a) steps-tabular/07 · **소유자: 목업안** | | ChosenModels.vue | | 예 | 아니오 | 중간 |
| T2 유형 고르는 카드 | (a) steps-tabular/08 · **소유자: main** | | ModelAxes.vue | | | | |
| T3 숫자 칸 넷 | (a) steps-tabular/10, image-steps/train-facts-five · **소유자: 넷** | | TabularTrainContext.vue | | 아니오 | 로케일 값 변경 | 작음 |
| T4 잠긴 이유 상시 | (a) steps-tabular/09, image-steps/train-locked-choice · **소유자: main** | | AppChoices | | | | |
| T5 사진 준비 게이지 | (a) image-steps/train-prep-stop-gauge-row-badges · **소유자: 게이지만, [취소] 유지** | | TrainView.vue `preparing` | | 아니오 | 아니오 | 작음 |
| T6 유형 안 고름·프로젝트 없음 빈 상태 점선 | **(c)** · **소유자: 목업안** | StepsMockup 1706-1713·1825-1830, TI 379 | ModelAxes.vue AppEmpty, TrainView | 테두리 없음 | 아니오 | 아니오 | 작음 |
| 🔒 잠금 줄 | (a) steps-tabular/08, image-steps/train-lock-line | | | 조각 잇기 | | | |
| 하이퍼파라미터 입력 폭·범위 표기 | **(c)** 확인 필요 | StepsMockup 1940-1942, TI 479-490 | ChosenModels.vue `w-40`, hint 아래 | w-28, 범위 옆 | 아니오 | 아니오 | 작음 |
| 범주별 막대 | (a)+(b) APPROVED 64 | | | | | | |

## 데이터 (표·사진)

| 이름 | 분류 | 목업 | main | 차이 | 크기 |
|---|---|---|---|---|---|
| 초안을 카드 하나로(옵션·검사표·미리보기) | **(c)** | StepsMockup 899-970 | TabularPanel.vue 카드 셋 | 배치 | 중간 |
| 쪽 넘김 `justify-end`, 쪽 안내를 카드 안으로 | **(c)** | StepsMockup 969·1029·1046 | TabularPanel.vue | 자리 | 작음 |
| 표 칸 여백·머리 색(`data-table`) | **(c)** 확인 필요(공용) | StepsMockup 922-1026 | AppTable / utilities.css | 12/8 대 16/10 | 중간 |
| 사진 쪽 넘김 `mt-auto` | (c) · **승인됐는데 빠짐**(APPROVED 46) | DataImageMockup 781-783 | ImageGrid.vue | 카드 바닥 | 작음 |
| 범주 카드 간격 gap-5 | **(c)** | DI 663-664 | ImagePanel.vue gap-3 | 12↔20 | 작음 |
| 사진 열 수 고정 4/8 | **(c)** 확인 필요(main auto-fill이 의도) | DI 740 | utilities.css `photo-grid` | | 작음 |
| 고른 사진 `ring-2` | **(c)** | DI 745-749 | ImageGrid.vue | 테두리 색만 | 작음 |
| 빈 범주 받는 자리 strong/soft | **(c)** | DI 732-737 | ImageGrid.vue line/faint | 대비 | 작음 |
| 범주 머리줄 `card-head` | **(c)** 확인 필요(실측) | DI 684-688 | ImageGrid.vue 음수 여백 | | 작음 |
| 지원 안 하는 종류·사진 없음 빈 상태 | **(c)** | DI 489-508·606-614 | DataView.vue AppEmpty | 점선·그림 | 작음 |
| 읽는 중 '대기' 문구 자리 | **(c)** 확인 필요(APPROVED 73) | DI 583-603 | ImagePanel.vue | | 작음 |
| 그리기 창 붓 단추·✕·배지·트레이 | **(c)** 확인 필요(main이 더 다듬어진 곳 있음) | DI 916-1041 | SketchDialog.vue | | 작음 |
| 열 카드 미니 분포 막대 | (a) steps-tabular/01 | | | 로직 필요(H4) | 큼 |
| 범주 없음 칸·막대, 읽는 중 묶음 카드, [범주 삭제] ghost, 산점도 잠금·[자동], 그리기 옛 모양 | (a) image-steps/data-* | | | | |

## 결과

| 이름 | 분류 | 목업 | main | 차이 | 로직 | 크기 |
|---|---|---|---|---|---|---|
| 고른 실험을 판 여러 장으로 | **(c)** (APPROVED 61 보관 누락) | ResultsMockup 514-536·590·598 | ResultsView 230, ExperimentDetail.vue | 판 한 장 | 아니오(점검 공용) | 중간 |
| "바뀐 것"·"점수" 제목 `text-xl`, gap-4 | **(c)** | 528·541 | ExperimentDetail.vue | 본문 크기, gap-1.5 | 아니오 | 작음 |
| 실험 제목 머리줄 flex-wrap·card-head | **(c)** 확인 필요 | 519-520 | ExperimentDetail.vue | | 아니오 | 작음 |
| run 상세 카드 `rounded-card shadow-card`, 제목 xl | **(c)** | 600-608 | RunDetail.vue | | 아니오 | 작음 |
| 실험 기록 한 상자 + 구분선 행 | **(c)** | 487-508 | ExperimentList.vue | 줄마다 카드 | 아니오 | 중간 |
| 안내문·재현 패널 보조 문장 `ink-soft` | **(c)** | 542·1027·1105·1198 | 각 패널 `ink-faint` | | 아니오 | 작음 |
| 섹션 제목-내용 gap-2 | **(c)** 확인 필요(main gap-1.5 통일 결정) | 613 외 | RunDetail·panels | | 아니오 | 작음 |
| 회귀 그림 세 장 xl 3열 + 상자 | **(c)** | 1121-1122 | RegressionFitPanel.vue | 2+1 | 아니오 | 작음 |
| 사진 군집 카드 격자·색 점·머리줄 | **(c)** 확인 필요(APPROVED 70) | 1370-1422 | ImageClusterPanel.vue | 세로 쌓기 | 색 점만 조금 | 중간 |
| 군집 축 select 크기 | **(c)** | 1217·1229 | ClusterScatter.vue | px-2 py-1 | 아니오 | 작음 |
| 군집 산점도 sunken 바탕 | **(c)** 확인 필요 | 1244 | ClusterScatter.vue | | 아니오 | 작음 |
| 학습한 값 안내문 색(`text-muted`) | **(c)** 확인 필요 — main 쪽 토큰이 없는 이름일 수 있다 | 889 | ParameterPanel.vue | | 아니오 | 작음 |
| 삭제 대화상자 max-w-lg | (c)이나 dashboard-welcome README가 main `max-w-2xl`을 소유자 결정으로 적음 → 사실상 (b) | 1453 | AppDialog.vue | | | |
| before에만: 하이퍼파라미터 숫자 칸 격자, 혼동 행렬 팝오버 맞음/틀림 색, 실패 모델 판·위험색·배지, 모두 실패 위험색 테두리, 빈 상태 그림, 재현 불일치 주의색 | **(c)** (results/README에 항목 없음, before 본문에만) | ResultsMockup.before.vue.txt 297-305·395·414-418·481-498·751-760 | | | 아니오 | 작음 |
| 점수 4열(정밀도·재현율), 점수 칸 막대·최고값, 모델·환경 한 열, 이름 단추, 패널 순서, 차트 SVG화, ‹ ›, 기록 점수 막대, 숫자 칸 넷, 삭제를 할 일 카드로, [학습 →]/[예측 →], 회귀 축 잇기, 학습한 값 색 막대 | (a) results/README | | | | 일부 예 | |

## 예측

| 이름 | 분류 | 목업 | main | 차이 | 크기 |
|---|---|---|---|---|---|
| sticky 입력 판 `data-solid` | **(c)** · APPROVED 공통 "붙는 것은 비치지 않는다" 위반 | PredictMockup 673-680 | TabularPredictPanel 773, InputRow 86 | 유리 판 뒤로 답 카드가 비침 | 작음 |
| 필터 좁은 폭 칩을 제목 아래 줄로 | (c) · **승인됐는데 빠짐**(APPROVED 41) | MockPredictFilters 88 | PredictFilters.vue | | 작음 |
| 필터 칩 모양(높이 11.5, 켜짐 brand-soft) | **(c)** 확인 필요(original.vue.txt에만 있고 README 표엔 없음) | MockPredictFilters 71·96 | PredictFilters.vue | | 작음 |
| 필터 축 제목 xl·간격 | **(c)** | MockPredictFilters 80-84 | PredictFilters.vue | | 작음 |
| 답 글자 2xl, 카드 안 리듬, `break-keep` | **(c)** | MockAnswerList 43·76·112·137·144·171-181 | AnswerList.vue | | 작음 |
| 일괄 예측 제목 xl·끌어 놓는 상자·파일 없음/경고 상자 | **(c)** | PredictMockup 882-927 | BatchPredict.vue 712-774 | | 작음 |
| 표 아래 알림 문장 한 묶음 | **(c)** 확인 필요(소유자 요청이 목업 주석에만) | 995-1002 | BatchPredict.vue 851-858 | | 작음 |
| 군집 이웃 간격·구성원 문장 색 | **(c)** | 735·763·872 | ClusterNeighbors.vue | | 작음 |
| 사진 썸네일 테두리 | **(c)** 확인 필요 | 1097-1100 | ImagePredictPanel 983 | | 작음 |
| A~G 조각, 필터 축 조건 | (a) predict/README | | | | |

## 첫 화면·대시보드·포트폴리오·점검·공용

| 화면 | 이름 | 분류 | 목업 | main | 크기 |
|---|---|---|---|---|---|
| 첫 화면 | 프로젝트 목록 항목 세로 배치(이름 줄바꿈, 용량 아래) | **(c)** | WelcomeMockup 358-385 | ProjectPicker.vue(이름 truncate) | 작음 |
| 첫 화면 | 목록 개수 문장 색 | **(c)** | 354 | ProjectPicker.vue | 작음 |
| 첫 화면 | '더 새로운 판' 두 시각을 숫자 칸 둘로 | **(c)** | 306-317 | WelcomeView 글머리 목록 | 작음 |
| 첫 화면 | 새 프로젝트 폼 gap-4 | **(c)** | 259 | WelcomeView gap-6 | 작음 |
| 첫 화면 | 데스크톱 푸터 링크 글자/아이콘 | 확인 필요(main 주석과 APPROVED 32 어긋남) | 245-246 | WelcomeView | 작음 |
| 대시보드 | 요약 dl `-my-1`, 용량 경고 간격, 단계 카드 `pt-1` 보정 | **(c)** ×3 | DashboardMockup 273·278·290·363 | ProjectSummary, ProjectHomeView | 작음 |
| 포트폴리오 | 안내문 반행간 보정, 답 칸 행간 | **(c)** ×2 | PortfolioMockup 약 180-189 | SectionCard.vue | 작음 |
| 포트폴리오 | 사진 고정 크기, 빈 상태 판 | 확인 필요 | | PhotoCards, PortfolioView | 작음 |
| 점검 | 리드 문장 색, 같은 프로젝트 한 묶음, 무결성 목록 inner, 재실행 문장 한 묶음·세부 보정 | **(c)** ×5 | InspectMockup 626-837 | inspect/*Panel.vue | 작음 |
| 점검 | 실험 기록·실험 없음 판 없이, 못 여는 파일 inner | **(c)** ×3 | 626-633·874-983 | InspectView | 작음 |
| 점검 | 명렬 표 틀 | **(c)** 확인 필요(AppTable 공용) | 553-582 | AppTable | 중간 |
| 점검 | 마감·학번 팝오버 제목 xl·안내 색 | **(c)** | 477·482·666·677 | DeadlineSetter, StudentEditor | 작음 |
| 점검 | 빈 상태 끌어 놓는 상자 등급 | **(c)** | 524-547 | InspectView | 작음 |
| 점검 | CSV 경고 자리 | 확인 필요 | 521 | StepHeader note | 작음 |
| 공용 | 바뀐 설정: 배지+값 한 덩어리, 값 굵게, [무엇이 바뀌었나] 누름 높이 | **(c)** ×3 | MockChangeList 8-15·25-30 | results/ChangeList.vue | 작음 |
| 공용 | 할 일 문장 `break-keep`, 끝낸 할 일 취소선 | **(c)** / 확인 필요 | MockStepFrame 143-145·194-202 | StepActionBar.vue 265·317 | 작음 |
| — | 대시보드·점검·포트폴리오 보관분 | (a) dashboard-welcome/, inspect-portfolio/ README | | | |
