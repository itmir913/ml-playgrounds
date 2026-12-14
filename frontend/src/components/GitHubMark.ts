/**
 * GitHub mark — 첫 화면(휴대폰)의 소스 코드 링크 아이콘.
 *
 * 출처: Primer Octicons 저장소(https://github.com/primer/octicons)의 `icons/mark-github-16.svg`.
 *   버전: 19.43.0(npm 패키지 `@primer/octicons`) — 경로 데이터는 그 패키지의 `build/svg/mark-github-16.svg`와 글자까지 대조했다.
 *   `@primer/octicons` 의존성이 아니라 경로 하나만 벤더링한 이유는 `docs/open-decisions.md` 결정 123.
 * 라이선스: MIT License, Copyright (c) 2026 GitHub Inc. (전문은 `scripts/licenses/primer-octicons.txt`,
 *   빌드가 `third-party-notices.txt`에 싣는다 — `scripts/notices.ts`의 `VENDORED`)
 * 상표: GitHub mark는 GitHub의 상표다 — GitHub로 가는 링크에만 쓴다(github.com/logos).
 * 바꾼 것: path·viewBox는 원본 그대로. 색은 `fill="currentColor"`로 글자색을 따르고, 크기는 `size`로 받는다.
 */
import { defineComponent, h } from 'vue'

const PATH =
  'M6.766 11.328c-2.063-.25-3.516-1.734-3.516-3.656 0-.781.281-1.625.75-2.188-.203-.515-.172-1.609.063-2.062.625-.078 1.468.25 1.968.703.594-.187 1.219-.281 1.985-.281.765 0 1.39.094 1.953.265.484-.437 1.344-.765 1.969-.687.218.422.25 1.515.046 2.047.5.593.766 1.39.766 2.203 0 1.922-1.453 3.375-3.547 3.64.531.344.89 1.094.89 1.954v1.625c0 .468.391.734.86.547C13.781 14.359 16 11.53 16 8.03 16 3.61 12.406 0 7.984 0 3.563 0 0 3.61 0 8.031a7.88 7.88 0 0 0 5.172 7.422c.422.156.828-.125.828-.547v-1.25c-.219.094-.5.156-.75.156-1.031 0-1.64-.562-2.078-1.609-.172-.422-.36-.672-.719-.719-.187-.015-.25-.093-.25-.187 0-.188.313-.328.625-.328.453 0 .844.281 1.25.86.313.452.64.655 1.031.655s.641-.14 1-.5c.266-.265.47-.5.657-.656'

export default defineComponent({
  name: 'GitHubMark',
  props: { size: { type: Number, default: 16 } },
  setup(props) {
    return () =>
      h(
        'svg',
        {
          xmlns: 'http://www.w3.org/2000/svg',
          width: props.size,
          height: props.size,
          viewBox: '0 0 16 16',
          fill: 'currentColor',
        },
        [h('path', { d: PATH })],
      )
  },
})
