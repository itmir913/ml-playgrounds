/**
 * 아이콘 등록부. **화면 코드가 `lucide-vue-next`를 직접 import 하지 않는다.**
 *
 * 이유는 등록부를 쓰는 다른 자리들과 같다 — 아이콘을 바꾸려면 여기 한 줄만 고치면 되고,
 * 어떤 아이콘을 쓰고 있는지가 한눈에 보이며, 나중에 세트를 갈아치울 때 화면을
 * 안 건드린다.
 *
 * **lucide를 고른 이유.**
 * - ISC 라이선스. 아이콘마다 개별 컴포넌트라 **여기 적은 것만 번들에 들어간다.**
 * - 런타임에 아무것도 받아 오지 않는다. `@iconify`는 기본 동작이 API 호출이라
 *   학교망 CDN 차단에 그대로 걸린다 (architecture.md §8.5와 같은 이유).
 * - 24px 스트로크 그리드라 작은 크기에서도 읽힌다.
 */

import {
  CalendarClock,
  ChartColumn,
  ArrowRight,
  Check,
  Circle,
  ChevronDown,
  ChevronUp,
  Shapes,
  Download,
  Eraser,
  ExternalLink,
  FileInput,
  FileSearch,
  FileText,
  FlaskConical,
  CircleQuestionMark,
  FolderOpen,
  Gauge,
  ImagePlus,
  LayoutDashboard,
  Library,
  Lock,
  Moon,
  Pencil,
  Plus,
  Scale,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Table2,
  Trash2,
  Maximize,
  Minimize,
  Undo2,
  WandSparkles,
  Workflow,
  X,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from 'lucide-vue-next'

import type { StepId } from '@/router/steps'

/** 제품 표시. 툴바 왼쪽 끝에 있다. */
export const BRAND_ICON: LucideIcon = Shapes

/** 프로젝트 홈. 단계가 아니라 그 위에 있는 자리다. */
export const HOME_ICON: LucideIcon = LayoutDashboard

/**
 * 점검. **단계가 아니라 그 아래에 있는 자리다** (architecture.md §8.6).
 *
 * 파일을 들여다보는 그림이다 — 이 화면이 하는 일이 파일을 열어 보는 것이고, 돋보기만
 * 두면 앱 안의 검색으로 읽힌다.
 */
export const INSPECT_ICON: LucideIcon = FileSearch

/** 워크플로 단계의 그림. 레일과 상태 팝오버가 같은 것을 쓴다. */
export const STEP_ICONS: Readonly<Record<StepId, LucideIcon>> = {
  data: Table2,
  preprocess: SlidersHorizontal,
  train: FlaskConical,
  results: ChartColumn,
  predict: Sparkles,
  portfolio: FileText,
}

/** 동작의 그림. 이름은 무엇을 하는지로 짓는다 — `Plus`가 아니라 `newProject`다. */
export const ACTION_ICONS = {
  newProject: Plus,
  openFile: FolderOpen,
  savedProjects: Library,
  /** 앱 밖으로 나가는 링크. **새 탭이 열린다는 것을 이 그림이 말한다.** */
  externalLink: ExternalLink,
  /** 첫 화면 맨 아래 규정 링크의 그림(좁은 폭에서는 이 그림만 남는다). */
  privacyLink: Shield,
  noticesLink: Scale,
  exportFile: Download,
  /** 용어 설명을 여는 물음표. 눌러야 나온다는 것을 이 그림이 말한다 (§8.13). */
  explainTerm: CircleQuestionMark,
  // 스위치는 **바뀔 쪽**을 그린다. 지금 어두우면 해를 보여 준다 - 누르면 밝아진다는 뜻이다.
  toLight: Sun,
  toDark: Moon,
  /** 양식을 가져온다. 좁은 화면에서는 이 그림만 남는다 (architecture.md §8.18). */
  importForm: FileInput,
  /** 포트폴리오 문항을 고치고 옮기고 더한다. 문항은 마음대로 고친다 (mlpx-spec.md §8.3). */
  editSection: Pencil,
  /**
   * 고치기를 마친다. **`written`과 같은 그림이지만 다른 이름이다** - 하나는 동작이고
   * 하나는 상태라, 나중에 한쪽만 그림을 바꿀 수 있어야 한다.
   */
  editDone: Check,
  moveUp: ChevronUp,
  moveDown: ChevronDown,
  addSection: Plus,
  /**
   * 사진 한 장의 모델 카드를 펴고 닫는다 (architecture.md §8.13.4). **`moveUp`·`moveDown`과
   * 같은 그림이지만 다른 이름이다** — 하나는 자리를 옮기고 하나는 보이고 숨긴다.
   */
  showCards: ChevronDown,
  hideCards: ChevronUp,
  /** 범주 순서 목록에서 값이 어떤 정수가 되는지를 잇는 화살표 (`원래 값 → 숫자로 바꾼 값`, open-decisions.md 116). */
  encodedAs: ArrowRight,
  /** 답을 쓴 문항. **색만으로 말하지 않기 위한 표시다** (architecture.md §8.18). */
  written: Check,
  /** 아직 안 쓴 문항. **표시 없음과 미완료를 가른다** - 빈 자리는 아무 말도 안 한다. */
  unwritten: Circle,
  /**
   * 이 열을 그림으로 본다 (`architecture.md` §8.9.1). **결과 화면의 단계 그림과 같은
   * 아이콘이지만 다른 이름이다** — 하나는 단계의 표시이고 하나는 동작이라, 나중에
   * 한쪽만 그림을 바꿀 수 있어야 한다 (`editDone`과 `written`이 갈린 것과 같다).
   */
  visualize: ChartColumn,
  addPhoto: ImagePlus,
  /** 그리기의 마지막 획을 뺀다 (`views/data/SketchDialog.vue`). 실행 취소의 관행 그림이다. */
  undoStroke: Undo2,
  /** 그리기의 지금 장을 비운다. **`remove`(휴지통)가 아니다** — 지우는 것은 데이터가 아니라 획이다. */
  clearSketch: Eraser,
  remove: Trash2,
  dismiss: X,
  /** 지금은 못 고르는 칸(`AppChoices`). 조건이 맞으면 열린다 — 고장이나 삭제가 아니다. */
  lockedChoice: Lock,
  /**
   * 이 기기의 상한을 여는 자리 (`limits-switch.ts`). **눈금이 곧 상한이다.**
   *
   * **배색 스위치와 달리 바뀔 쪽을 그리지 않는다** — 누르면 바로 바뀌는 것이 아니라
   * 설명이 딸린 팝오버가 열리기 때문이다. 그림은 동작이 아니라 대상을 가리킨다.
   */
  limits: Gauge,
  /** 프로젝트 흐름도를 연다 (`architecture.md` §8.22). 가지가 갈라졌다 모이는 그림이다. */
  openFlow: Workflow,
  /** 마법사 모드를 켜고 끈다 (open-decisions.md 125). 상태 표시줄에서는 이 그림만 선다. */
  wizard: WandSparkles,
  /** 흐름도 창의 확대·축소와 전체 보기. 글자 이름은 번역이 갖고 이 그림은 곁들임이다. */
  zoomIn: ZoomIn,
  zoomOut: ZoomOut,
  fitAll: Maximize,
  /** 브라우저 전체 화면을 켜고 끝낸다 (open-decisions.md 127). 늘 이 그림만 선다. */
  enterFullscreen: Maximize,
  exitFullscreen: Minimize,
  /** 점검 화면의 마감을 정한다 (open-decisions.md 121). 날짜와 시각을 함께 고르는 일이다. */
  setDeadline: CalendarClock,
} as const satisfies Record<string, LucideIcon>
