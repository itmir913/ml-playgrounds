# 후보안 — 대시보드·첫 화면 (머지 전 소유자 검토용)

라우터에 걸지 않는다. 원본 목업 전체를 `*.orig.vue.txt`로 보관했다(줄 번호는 그 파일 기준).
지금 목업(`../../DashboardMockup.vue`, `../../WelcomeMockup.vue`)은 main대로 되돌렸다.

| 항목 | 어디(보관본) | main과 차이 |
|---|---|---|
| 대시보드 자체 잠금·할 일 판정 | `DashboardMockup.orig.vue.txt` 47-121 (`TASKS`·`unlockedFor`·`lockedLine`) | main은 등록부 `stepTasks`·`isStepUnlocked`·`lockedSentenceFor`. 목업 판정은 포트폴리오를 학습 전 잠그고(main `requires: []`), 학습 줄 이유를 늘 '특성 선택하기'로 말했다 |
| 단계 카드에 진행률 막대만 | 같은 파일 223-236 | main은 단계 줄마다 할 일 ☑/☐ 목록. 할 일 없는 단계(결과·예측)가 열리기만 해도 100% 초록 막대였다 |
| 숫자 칸 '할 일 n/m' 막대·'용량' 막대 | 같은 파일 177-198 | main에 없는 집계·막대. 용량 막대는 알림 문턱을 한도처럼 그린다(감사 L2) |
| 요약의 범주별 사진 막대 | 같은 파일 290-293 | 정본이 모든 범주별 막대를 뺐다 |
| 첫 화면 '여는 중' 굵은 줄(🔒) | `WelcomeMockup.orig.vue.txt` 116-118 | main에 없는 줄. 🔒로 진행을 말한다 |
| 대화상자 셋 `max-w-lg` | 같은 파일 82 | main `AppDialog`는 `max-w-2xl`(영어 줄바꿈, 소유자 결정) |
| 목록 대화상자 최신순 재정렬 | 같은 파일 80 | 저장소가 이미 최신순으로 준다. 문자열 비교 재정렬은 불필요 |
| 목록이 popover → `<dialog>` | 같은 파일 210-232 | 정본 "이 컴퓨터의 프로젝트는 대화상자"와 맞아 지금 목업에 남겼다. 다만 main `ProjectPicker`는 `popover`이고 `tests/project-picker.spec.ts`가 `[popover]`를 문다 — 모달로 바꿀지 겉모양만인지 소유자 판단 필요(감사 §3-10) |
| 목록 항목 `날짜 · 용량` 조각 잇기 | 같은 파일 221 | 한 문장 한 키 위반. 지금 목업은 두 줄로 나눴다 |
