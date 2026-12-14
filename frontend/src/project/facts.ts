/**
 * 데이터 종류마다 "준비됐는가"를 답하는 자리.
 *
 * **`factsOf`가 표를 전제하고 있었다** — 타깃 열과 특성 열이다. 이미지에는 열이 없고,
 * 같은 질문에 범주와 사진이 답한다 (open-decisions.md "이미지에서 체크리스트 세 항목은
 * 무엇인가").
 *
 * **Vue가 없다.** 화면 등록부(`data/kinds.ts`)에 붙이면 사실을 뽑는 순수 함수의 검사가
 * 컴포넌트를 끌고 온다 (architecture.md §9.2.3의 스키마 등록부와 같은 사정).
 */

import { MIN_CLASSIFICATION_CATEGORIES } from '@/limits'
import type { ProjectFile } from '@/project/format'
import { labeledCategoryCount, readImages } from '@/project/images'
import { featuresInUse, trainableSelections, usesTarget } from '@/ml/selection'
import { isPortfolioAnswered } from '@/project/portfolio'
import { dataSettings, type DataType } from '@/project/schema'
import { NO_FACTS, type ProjectFacts } from '@/router/steps'

/**
 * 데이터 쪽이 답하는 사실들. **`ProjectFacts`의 부분집합이고 이름이 같다.**
 *
 * 이름을 종류마다 가르지 않는 이유는, 가르면 같은 자리를 뜻하는 이름이 둘이 되고
 * 잠금표(`router/steps.ts`의 `STEPS.requires`)가 종류마다 갈리기 때문이다. 갈리는 것은
 * **문구뿐**이다.
 */
export interface DataFacts {
  readonly datasetReady: boolean
  readonly targetChosen: boolean
  readonly featuresChosen: boolean
}

/**
 * 종류별 판정.
 *
 * **`Record<DataType, …>`이라 종류를 더하는 사람은 칸을 채워야 한다.** 빠뜨리면
 * 컴파일이 깨진다 (architecture.md §9.3).
 */
export const DATA_FACTS: Readonly<Record<DataType, (file: ProjectFile) => DataFacts>> = {
  tabular: (file) => {
    const data = dataSettings('tabular', file.document.settings)
    return {
      // 참조와 본체는 함께 있고 함께 없다 (mlpx-spec.md §1). 본체를 보는 이유는
      // 화면이 알고 싶은 것이 "보여줄 표가 있는가"라서다.
      datasetReady: file.dataset !== undefined,
      targetChosen: data.target !== undefined,
      // **학습이 쓰는 것으로 센다** (`open-decisions.md` 55). 특성으로 골라 둔 열을 타깃으로
      // 고르면 그 이름이 목록에 남는데 학습은 뺀다 — 그것 하나뿐이면 고른 특성이 없는 것이다.
      featuresChosen:
        featuresInUse(
          data.features,
          usesTarget(file.document.manifest.taskType) ? data.target : undefined,
        ).length > 0,
    }
  },
  image: (file) => {
    return {
      datasetReady: readImages(file).length > 0,
      /**
       * **"갈릴 것이 없다"가 판정이다.** 범주가 하나면 분류가 성립하지 않는다 —
       * 층화가 갈리는 값에서만 뜻이 있는 것과 같은 모양이다
       * (open-decisions.md "이미지 프로젝트의 데이터 화면").
       *
       * **[학습하기]의 거절이 같은 것을 센다** (`ml/training-source.ts`의
       * `IMAGE_TOO_FEW_CATEGORIES`). 그래서 세는 함수도 그 수도 하나다 —
       * `labeledCategoryCount`와 `MIN_CLASSIFICATION_CATEGORIES`.
       *
       * **한때 유형 카드가 이것으로 잠겼고, 2026-09-03에 걷어냈다**
       * (architecture.md §10.5). 이 체크리스트는 **고른 유형**으로 좁혀지므로 군집을
       * 고르면 이 항목이 사라지는데, 카드는 **제 유형**으로 좁혀 그 항목을 요구했다 —
       * 잠금을 풀 방법이 화면에서 사라진 채로 잠겼다.
       *
       * **`_unlabeled`는 안 센다.** 범주가 아니라 상태이고, 그 사진들은 분류 학습에
       * 안 들어간다.
       */
      targetChosen: labeledCategoryCount(file) >= MIN_CLASSIFICATION_CATEGORIES,
      /**
       * **학생이 특성을 안 고른다. 백본이 만든다.** 그래서 `true`인 것이 아니라
       * **항목이 아니다** — 체크리스트에서 빠지는 것은 `router/steps.ts`의 종류 축이
       * 한다. 여기서 `false`를 주면 학습 단계에 영원히 못 들어간다.
       */
      featuresChosen: true,
    }
  },
}

/** 이 프로젝트의 종류가 답하는 사실들. */
export function dataFactsOf(file: ProjectFile): DataFacts {
  return DATA_FACTS[file.document.manifest.dataType](file)
}

/**
 * 파일에서 사실들을 뽑는다. **순수 함수라 스토어 없이 테스트한다.**
 *
 * 스키마를 아는 것은 여기까지다. steps.ts는 결과인 불리언들만 보고, 체크리스트와
 * 잠금이 **둘 다 여기서 나온다** (architecture.md §8.7).
 */
export function factsOf(file: ProjectFile | null): ProjectFacts {
  if (file === null) {
    return NO_FACTS
  }
  const { settings, runs, portfolio } = file.document
  const experiments = runs.experiments
  return {
    // 참조와 본체는 함께 있고 함께 없다 (mlpx-spec.md §1). 어느 쪽을 봐도 같지만
    // 본체를 본다 - 화면이 알고 싶은 것은 "보여줄 표가 있는가"다.
    // **데이터 쪽 셋은 종류가 답한다** (`project/facts.ts`). 표는 타깃 열과 특성 열로,
    // 이미지는 사진과 범주로 같은 질문에 답한다 — 여기서 종류를 묻지 않는다.
    ...dataFactsOf(file),
    // 기본값이 없으므로 이건 진짜로 "학생이 골랐는가"다
    // (open-decisions.md "기계학습 유형은 모델을 고르는 자리에서 고른다").
    taskTypeChosen: file.document.manifest.taskType !== undefined,
    // **학습에 넘어가는 모델로 센다** (`open-decisions.md` 55, R38-D55 B-2). 유형에 안 맞는 줄은
    // 목록에 남지만 학습이 무시한다 — 그것만 담겼는데 체크하면 [학습하기]는 잠겼는데 체크리스트는
    // 끝냈다고 한다. 유형이 없으면 아무것도 안 잠기므로 목록 그대로다(특성의 `featuresInUse`와 같은 모양).
    algorithmsChosen:
      (file.document.manifest.taskType === undefined
        ? settings.selectedAlgorithms
        : trainableSelections(settings.selectedAlgorithms, file.document.manifest.taskType)
      ).length > 0,
    trainingDone: experiments.some((experiment) => experiment.runs.length > 0),
    modelReady: experiments.some((experiment) =>
      experiment.runs.some((run) => run.model !== undefined),
    ),
    // **판정은 포트폴리오가 갖는다** (`project/portfolio.ts`). 여기서 한 번 더
    // 세면 화면과 체크리스트가 갈릴 자리가 생긴다.
    portfolioAnswered: isPortfolioAnswered(portfolio),
  }
}

/**
 * 학습한 모델 수 — **실패까지 센 모든 실험의 모든 run**이다. 점검 요약(`ProjectSummary`)·대시보드·결과 화면의
 * 숫자 칸이 같은 함수를 불러 같은 뜻을 지킨다(화면마다 따로 세면 갈린다).
 */
export function runCountOf(experiments: readonly { readonly runs: readonly unknown[] }[]): number {
  return experiments.reduce((total, experiment) => total + experiment.runs.length, 0)
}
