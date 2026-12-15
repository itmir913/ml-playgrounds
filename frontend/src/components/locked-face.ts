/**
 * **잠긴 단추의 모양 하나** (`open-decisions.md` 123). `AppButton`과 `AppChoices`가 같은 것을 쓴다 —
 * 부품마다 적으면 한쪽만 고쳐져 잠긴 것이 화면마다 다르게 보인다.
 *
 * 면은 `surface-sunken`이 아니라 잠금 전용 `locked`다. 유리에서 `surface-sunken`은 반투명한 흰색이라
 * 살아 있는 단추(`surface`)와 눈으로 안 갈린다.
 */
export const LOCKED_FACE = 'lock-outline border border-locked-line bg-locked text-locked-ink'
