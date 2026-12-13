/**
 * 라우터. **해시 모드다** — GitHub Pages에는 SPA 재작성 규칙이 없어서 history 모드로
 * 두면 학생이 F5를 누르는 순간 404가 난다 (architecture.md §8.1).
 *
 * 셸은 라우트가 아니라 App.vue에 있다 (§8.6). 그래서 여기 라우트는 전부 평평하고,
 * 바뀌는 것은 작업 공간 안쪽뿐이다.
 *
 * 판단은 여기 있지 않다. 단계 진입 조건은 steps.ts의 순수 함수이고 이 파일은
 * 그것을 호출하기만 한다 (§8.3).
 */

import {
  createRouter,
  createWebHashHistory,
  isNavigationFailure,
  loadRouteLocation,
  NavigationFailureType,
  type RouteRecordRaw,
  type RouteRecordSingleView,
} from 'vue-router'

import { dataKindFor, lockedNoticeFor } from '@/data/kinds'
import { ClientError, failureDetail } from '@/errors'
import { i18n } from '@/i18n'
import { refusalFor } from '@/locks'
import { useLeaveStore } from '@/stores/leave'
import { useProjectStore } from '@/stores/project'
import { useToastStore } from '@/stores/toasts'
import { ROUTE_INSPECT, ROUTE_PROJECT_HOME, ROUTE_PROJECTS } from './names'
import { isStepId, resolveStep, STEP_IDS, type StepId } from './steps'
import WelcomeView from '@/views/WelcomeView.vue'

/** 라우트 이름은 말단 파일(`./names`)이 갖는다 — 그 머리말이 이유다. */
export { ROUTE_INSPECT, ROUTE_PROJECT_HOME, ROUTE_PROJECTS }

/**
 * 단계 -> 화면. **`if`로 고르지 않는다** — 이 표 하나가 라우트 목록의 출처이고,
 * 레일도 같은 STEP_IDS를 쓰므로 둘이 어긋날 수 없다.
 *
 * 전부 지연 로딩이다. 학생이 데이터만 올리고 나가는 경우에 결과 분석 화면까지
 * 받게 할 이유가 없다 — 학교 회선에서 첫 화면이 뜨는 시간이 그만큼 늘어난다.
 */
const STEP_VIEWS: Readonly<Record<StepId, RouteRecordSingleView['component']>> = {
  data: () => import('@/views/DataView.vue'),
  preprocess: () => import('@/views/PreprocessView.vue'),
  train: () => import('@/views/TrainView.vue'),
  results: () => import('@/views/ResultsView.vue'),
  predict: () => import('@/views/PredictView.vue'),
  portfolio: () => import('@/views/PortfolioView.vue'),
}

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: ROUTE_PROJECTS,
    /**
     * **첫 화면만은 지연 로딩이 아니다.** 지연 로딩이면 앱 코드를 다 받은 **뒤에** 이 조각을
     * 받으러 한 번 더 왕복하고, 그동안 글꼴이 대역폭을 나눠 쓴다. 실제 사이트를 흉내 낸 회선
     * (요청당 300ms · 120KB/s)에서 **이 줄 하나로** 첫 화면이 3.17초 → 2.82초였다(2026-10-01, 배포본과
     * 같은 빌드끼리 — 함께 고친 두 길까지 합친 값은 `docs/cases/architecture.md` §7.4.1 아래). 컴퓨터실 PC는 차시마다 리셋되어 **매 수업이 첫 방문이다.** 사람 확인(브라우저 실측).
     */
    component: WelcomeView,
  },
  {
    path: '/inspect',
    name: ROUTE_INSPECT,
    component: () => import('@/views/InspectView.vue'),
  },
  {
    path: '/project/:projectId',
    name: ROUTE_PROJECT_HOME,
    component: () => import('@/views/ProjectHomeView.vue'),
  },
  ...STEP_IDS.map((step) => ({
    path: `/project/:projectId/${step}`,
    name: step,
    component: STEP_VIEWS[step],
  })),
  // 목업 (#52) — 개발 서버에서만 선다. 리디자인 브랜치 밖으로 나가지 않는다.
  ...(import.meta.env.DEV
    ? [
        {
          path: '/project/:projectId/mockup',
          name: 'mockup',
          component: () => import('@/mockups/MockupHub.vue'),
        },
      ]
    : []),
  // 없는 주소는 목록으로 보낸다. 학생에게 404 화면을 보여줄 이유가 없다.
  //
  // **`params: {}`가 필요하다.** 안 주면 vue-router가 이 패턴이 잡은 `pathMatch`를
  // 목적지에도 넘기려다 버리면서 경고를 낸다. 동작은 같지만 검사 로그가 매번
  // 더러워지고, **무시할 경고가 쌓이면 진짜 경고를 같이 무시하게 된다.**
  { path: '/:pathMatch(.*)*', redirect: { name: ROUTE_PROJECTS, params: {} } },
]

export const router = createRouter({
  history: createWebHashHistory(),
  routes,
  // 단계를 옮기면 위에서 시작한다. 긴 화면에서 스크롤이 남아 있으면 학생이 길을 잃는다.
  scrollBehavior: () => ({ top: 0 }),
})

/**
 * 이동이 **시작될 때** 떠 있던 알림의 수위선 (2026-08-29 화면 실측 B-8). 아래
 * `afterEach`가 이것 이하를 걷는다 — 자세한 이유는 그쪽 주석에 있다.
 *
 * **가드의 맨 앞에서 잡는다.** 이 가드가 곧이어 flush 실패 알림을 밀기 때문에, 그보다
 * 뒤에서 잡으면 방금 민 것까지 걷어 갈 대상이 된다.
 *
 * **리다이렉트로 가드가 다시 돌 때는 안 잡는다.** 두 번째 통과에서 다시 잡으면 첫
 * 통과가 민 알림이 수위선 아래로 들어간다.
 */
let toastWatermark: number | null = null

/**
 * 전역 가드가 몇 번 시작했는가. **값에 뜻이 없고 달라졌다는 것에만 뜻이 있다** — 화면을 받는 동안
 * 다음 이동이 시작했는지를 잰다(아래 가드의 "받는 사이에").
 */
let navigations = 0

router.beforeEach(async (to) => {
  if (toastWatermark === null) toastWatermark = useToastStore().highWaterMark()

  /**
   * **가는 화면을 먼저 받는다** (architecture.md §8.1). vue-router는 이 가드를 다 돈 **뒤에** 지연 화면을
   * 받는데, 아래는 저장을 비우고 프로젝트를 닫거나 갈아 끼운다 — 그 뒤에 청크를 못 받으면(배포 뒤 옛 탭,
   * 끊긴 연결) 이동은 실패했는데 가드가 한 일은 남아, 화면은 옛 프로젝트인데 스토어는 비었거나 다른
   * 프로젝트가 된다. 여기서 받으면 실패할 때 바뀐 것이 없다. 받은 것은 라우트 기록에 앉으므로 다음
   * 이동은 다시 받지 않는다(vue-router 원본을 읽어 확인 — 사람 확인). **스스로 새로고침하지 않는다** — 끊긴 연결에서는 지금 화면까지 잃는다.
   * 무는 검사: `route-chunk-failure.spec.ts`.
   *
   * **받는 사이에 학생이 다른 데로 갔으면 여기서 접는다.** 받기는 학교 회선에서 몇 초가 걸릴 수 있고, 그
   * 사이 다음 이동이 이 가드를 다시 돈다 — 이 이동은 이미 버려졌는데 아래를 계속 돌면 뒤 이동이 연
   * 프로젝트를 이 이동의 `close()`가 닫는다. 무는 검사: `route-chunk-race.spec.ts` — **다만 그 검사는 받기 실패 갈래와
   * 아래 저장 뒤의 차례 검사가 함께 문다**(0.35.2 경계 감사 A C-2). 보통 길에서는 저장 뒤의 검사가 같은 접기를 하므로
   * 이 줄은 버려진 이동의 저장 한 번을 덜 뿐이다. 이 줄이 혼자 일하는 길은 [저장하지 않고 이동]으로 허락된 목적지
   * (`leave.consume`)인데, 그 목적지는 묻기 전에 이 가드가 이미 받았으므로 받기가 바로 풀린다 — 학생의 두 번째
   * 클릭이 끼어들 틈이 없다(사람 확인 — 코드로 읽음).
   *
   * **접을 때 돌려주는 값은 `true`다** (N4 검토 B-1). 이 이동은 이미 버려져서 vue-router가 바로 뒤 검사에서
   * 취소(CANCELLED)로 접는다. `false`는 중단(ABORTED)이라, 이 이동이 [뒤로]에서 왔으면 vue-router가 주소를
   * 되돌리려 `history.go`를 부르고 되돌아갈 칸이 없어 **다음 [뒤로]를 삼킨다** — 주소와 화면이 갈린다.
   * 무는 검사: `route-chunk-race.spec.ts`의 *"뒤로 가기로 가던 화면을 받는 사이 다른 데로 가면"*.
   *
   * **받기가 실패해도 차례부터 본다** (2026-09-30 감사 a3 A-1). 버려진 이동이면 알림 없이 같은 `true`로
   * 접는다 — 학생이 이미 떠난 화면의 실패가 새 화면에 남으면 안 되고, `false`면 위와 같이 다음 [뒤로]를
   * 삼킨다. 무는 검사: `route-chunk-race.spec.ts`의 *"그 청크가 실패해도"* 둘.
   */
  const ticket = (navigations += 1)
  if (to.matched.length > 0) {
    try {
      await loadRouteLocation(to)
    } catch (error) {
      if (ticket !== navigations) return true
      useToastStore().pushError(new ClientError('SCREEN_LOAD_FAILED', failureDetail(error)))
      return false
    }
  }
  if (ticket !== navigations) return true

  const project = useProjectStore()
  const leave = useLeaveStore()
  /**
   * **이 이동이 열린 프로젝트를 떠나는가** — 목록·점검(`projectId` 없음)이나 다른 프로젝트다.
   * 같은 프로젝트 안의 단계 이동은 값이 메모리에 그대로 남으므로 떠나는 것이 아니다.
   */
  const leavingProject = project.projectId !== null && to.params.projectId !== project.projectId

  // [저장하지 않고 이동]으로 허락된 이동은 저장을 다시 기다리지 않는다 — 방금 실패했고, 학생이 잃는 것을
  // 알고 골랐다(결정 74).
  if (!leave.consume(to.fullPath)) {
    // 미뤄 둔 자동 저장을 끝내고 나간다. 화면을 옮기는 사이에 잃는 것이 없어야 한다.
    //
    // **여기서 잡지 않으면 아무 일도 안 일어난다.** flush()는 STORAGE_QUOTA_EXCEEDED를
    // 되던지는데(실제 쓰기의 QuotaExceededError) 가드가 던지면 vue-router는 이동을 취소하고,
    // 우리에게는 router.onError가 없고, 전역 오류 처리기(`app-errors.ts`)는 Vue가 부른 코드에서
    // 빠져나온 것만 받는다 - 가드의 거절은 라우터가 쥐므로 학생은 [다음]을 눌렀는데 화면이
    // 안 바뀌는 것만 볼 수 있다. storage.ts 머리말이 "저장 실패는 삼키지 않는다. 화면이 반드시
    // 알아야 한다"고 적은 자리이고, 다른 두 경로(update()의 타이머, 화면의 save())는 그 약속을 지킨다.
    //
    // **같은 프로젝트 안에서는 막지 않는다.** 값이 메모리에 그대로 있고 dirty도 그대로라
    // 다음 저장이 다시 시도한다. 못 나가게 붙들면 저장이 안 되는 학생이 갇힌다.
    //
    // **저장이 도는 중이면 기다린다.** 끝나지 않는 저장의 알려진 원인(쓰기 전 `estimate()`)은
    // 결정 73이 뺐다. 끝나지 않는 쓰기를 시간으로 끊는 것은 근거 없는 임계값이라 두지 않는다.
    try {
      await project.flush()
    } catch (error) {
      useToastStore().pushError(error)
    }
    // **저장을 기다리는 사이에도 학생이 다른 데로 갈 수 있다** (2026-09-30 감사 a3 G3). 버려진 이동이면
    // 위 받기와 같은 `true`로 접는다 — 차례를 안 보면 학생이 남기로 한 뒤에 버려진 목적지로 확인 창이 뜬다.
    // 접어도 저장 실패 알림은 남는다 — 누구의 것인지는 가르지 않는다(뒤 이동의 flush도 같은 실패를 밀고, 같은
    // 알림은 하나로 선다). 무는 검사: `leave-unsaved.spec.ts`의 *"떠나는 이동의 저장을 기다리는 사이"*.
    if (ticket !== navigations) return true

    /**
     * **떠나는 이동은 메모리에만 있는 편집을 버린다** (open-decisions.md 74, 2026-09-28 감사
     * C/A-1). 아래 `close()`가 그 값을 지운다 — 저장에 실패했고 파일로도 안 나갔으면 그 편집은
     * 어디에도 없다. 멈추고 확인 창(`LeaveGuard.vue`)에 넘긴다. 판정은 저장소가 아니라 메모리
     * 상태다(`stranded`). 무는 검사: `leave-unsaved.spec.ts`.
     */
    if (leavingProject && project.stranded) {
      leave.ask(to.fullPath)
      return false
    }
  }

  const { projectId } = to.params
  if (typeof projectId !== 'string') {
    // **프로젝트를 떠난다는 것을 아는 곳은 여기다.** 예전에는 목록 화면이 뜰 때
    // onMounted에서 닫았는데, 그러면 정리가 화면의 생명주기에 매인다 - 화면이 안
    // 뜨거나 순서가 어긋나면 열어 둔 프로젝트가 그대로 남아 툴바에 남의 이름이
    // 계속 보인다. 데이터셋 바이트도 함께 붙들려 있다.
    project.close()
    return true
  }

  const outcome = await project.open(projectId)
  /**
   * **취소는 중단이지 리다이렉트가 아니다** (2026-09-23 R37-V C-1).
   *
   * 취소는 **이 열기가 도는 동안 학생이 이미 다른 데로 갔다**는 뜻이다(`close()`나 다음
   * 열기가 세대 번호를 올렸다). 그때 목록으로 돌리면 **학생이 누른 [점검] 대신 목록이
   * 선다** — 실측으로 그렇게 섰다. 새 이동이 이미 가려는 곳으로 가고 있으니 이 이동은
   * 조용히 접는다.
   *
   * **돌려주는 값은 이 이동이 버려졌는가로 가른다** (2026-09-30 감사 a3 A-2). 버려졌으면 위 받기와 같은
   * 까닭으로 `true`다 — `false`(중단)면 [앞으로]·[뒤로]에서 온 이동의 주소를 vue-router가 되돌리려 한다.
   * 이 갈래에서 눈에 보이는 주소와 화면의 갈림은 재현되지 않았다. 무는 검사는 이동이 끝난 종류(취소)를 본다:
   * `project-open-cancel.spec.ts`의 *"앞으로 가기로 프로젝트에 들어가며 여는 사이"*.
   */
  if (outcome === 'cancelled') return ticket !== navigations
  if (outcome === 'failed') {
    return { name: ROUTE_PROJECTS }
  }

  if (!isStepId(to.name)) {
    return true
  }
  // **레일과 같은 칸이 판정한다** (`@/locks`의 `step`, 결정문 65). 레일의 잠긴 칸은 눌리지 않고
  // 이유를 세우므로, 여기 닿는 것은 주소창·뒤로 가기·북마크다 — **말없이 옮기지 않고 이유를
  // 알린다**(결정문 65 "구조 뒤 감사에서 더한 것"). 전에는 학생이 친 주소와 다른 화면이 조용히 섰다.
  // 알림은 수위선 뒤에 밀므로 아래 `afterEach`가 걷지 않는다. `router.spec.ts`의
  // *"decision 65: a locked step by address"*가 문다.
  const facts = {
    step: to.name,
    projectOpen: true,
    facts: project.facts,
    taskType: project.taskType,
    dataType: project.dataType,
  }
  const blockers = refusalFor('step', facts).filter((one) => one !== 'NO_PROJECT')
  if (blockers.length === 0) return true
  const notice = lockedNoticeFor(
    dataKindFor(project.dataType ?? ''),
    to.name,
    blockers,
    project.dataType,
    (key, params) => i18n.global.t(key, params ?? {}),
  )
  useToastStore().push('caution', notice.key, notice.params)
  const allowed = resolveStep(to.name, project.facts, project.taskType, project.dataType)
  return { name: allowed, params: to.params }
})

/**
 * **떠나는 화면의 알림을 걷는다** (2026-08-29 화면 실측 B-8).
 *
 * 오류 알림은 스스로 사라지지 않는다(`stores/toasts.ts`의 `AUTO_DISMISS`) - 학생이
 * 읽어야 하는 것이라 그게 맞다. 그런데 **자기 화면을 벗어나서까지 남아** 다음 단계의
 * 첫 선택지를 덮고 있었다. 전처리에서 오류 둘을 내고 레일로 학습에 가면 기계학습 유형
 * 버튼 줄이 가려졌다.
 *
 * **통째로 지우지 않고 수위선 이하만 걷는다.** 이 가드가 **이동 도중에도** 알림을
 * 밀기 때문이다(위 flush 실패) - 그건 방금 일어난 일이라 새 화면에서 읽혀야 한다.
 *
 * **`beforeEach`가 아니라 `afterEach`다.** 리다이렉트가 걸리면 `beforeEach`는 다시
 * 돌지만 `afterEach`는 다 풀린 뒤 한 번만 돈다.
 */
router.afterEach((_to, _from, failure) => {
  // **중복 이동도 차례를 올린다** (0.35.2 경계 감사 A A-1). 지금 주소로 가는 이동은 vue-router가 가드를 안 돌리고
  // 중복(DUPLICATED)으로 접지만, 받는 중이던 앞 이동은 그 순간 버려진다. 차례가 안 오르면 앞 이동의 가드가 끝까지
  // 돌아 프로젝트를 닫거나 연다 — 레일의 지금 칸과 툴바의 목록 링크는 지금 주소로도 눌린다.
  if (isNavigationFailure(failure, NavigationFailureType.duplicated)) navigations += 1
  // **끝나지 못한 이동 뒤 학생이 프로젝트 밖에 서 있으면 닫는다** (같은 감사의 고침 라운드 A-1, 0.35.3 최종 감사 C-2). 중복·중단
  // 이동은 화면을 안 바꾸므로 학생은 출발한 화면에 그대로 있다. 그 화면이 목록·점검인데 스토어가 프로젝트를 쥐는 것은 이 이동들이
  // 연 것뿐이다 — 중복 이동이 끼어든 열기, 리다이렉트의 첫 통과가 연 뒤 둘째 통과가 접히거나 화면을 못 받은 것. `close()`가 열기의
  // 세대를 올려 도는 열기를 취소로 돌린다. 열린 것이 없으면 빈 상태를 다시 비울 뿐이다. 서 있는 화면이 프로젝트 안이면 닫지
  // 않는다 — 학생의 프로젝트다(결정 74의 확인 창이 멈추는 이동도 여기다). 취소된 이동은 뒤 이동이 이어받으므로 손대지 않는다.
  // 무는 검사: `route-duplicate-race.spec.ts`, `route-redirect-failure.spec.ts`.
  const settledElsewhere = failure && !isNavigationFailure(failure, NavigationFailureType.cancelled)
  if (settledElsewhere && typeof router.currentRoute.value.params.projectId !== 'string') {
    useProjectStore().close()
  }
  // **다음 이동에 밀려 취소된 이동은 수위선을 건드리지 않는다** (R43-2 감사 C-1). vue-router는 취소된 이동에도
  // `afterEach`를 부른다. 여기서 수위선을 지우면, 이긴 이동이 리다이렉트로 가드를 다시 돌 때 **자기가 방금 민 잠긴
  // 단계 알림까지 포함한 수위선**을 새로 잡고 끝에서 그것을 걷는다 — 결정 65의 *"말없이 옮기지 않는다"*가 깨진다.
  // 수위선은 이긴 이동이 걷는다. 무는 검사: `route-watermark.spec.ts`의 *"겹친 이동에서 잠긴 단계 알림이 남는다"*.
  if (isNavigationFailure(failure, NavigationFailureType.cancelled)) return
  // **끝난 이동만 걷는다** (open-decisions.md 109). 중단(청크를 못 받음·결정 74의 확인 창)과 중복은 화면을 안 떠났다 —
  // 학생이 그 화면에 그대로 있는데 못 읽은 실패 알림을 걷으면 안 된다. 수위선은 취소를 뺀 어느 경우든 비운다 — 남기면 다음
  // 이동이 낡은 수위선으로 걷는다(취소는 위에서 돌아간다). 무는 검사: `route-watermark.spec.ts`의 *"끝나지 못한 이동은 그 화면의 알림을 안 걷는다"*.
  if (!failure) useToastStore().dismissUpTo(toastWatermark ?? 0)
  toastWatermark = null
})
