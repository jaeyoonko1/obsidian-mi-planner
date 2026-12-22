# WP-48 B · 수식 모듈
공통 규칙: AGENTS.md와 docs/superpowers/plans/2026-12-22-ppt-editor.md를 먼저 읽고 Global Constraints를 지킨다. TDD로 진행하고 `cd plugin && npx tsc && npm test`로 확인한다. git 명령으로 커밋·브랜치·push를 하지 않는다. 패키지를 설치하지 않는다. Office나 Obsidian을 실행하지 않는다. 다른 작업의 파일은 고치지 않는다. GPL·AGPL 프로젝트의 코드를 찾거나 읽지 않는다. 합성 데이터만 쓴다. 마지막 답변은 바뀐 파일, 공개 함수 시그니처, 시험 결과, 못 한 것을 25줄 안으로 쓴다. WORKLOG·CURRENT·decisions는 통합 때 Claude가 쓴다.

`plugin/src/office/math/`만 만든다. obsidian을 import하지 않는다. DOM은 표준 Document API만 쓴다.
```ts
export function latexToOmml(latex: string, display: boolean): string;  // <a14:m> 안에 넣을 m:oMathPara 또는 m:oMath XML. 실패하면 LatexError(position, 한국어 message)
export function ommlToLatex(omml: Element): string;                     // 모르는 요소는 글자를 잃지 않는다
export function ommlToMathml(omml: Element): string;                    // Chromium 기본 MathML로 그린다. 신뢰할 수 없는 글자는 이스케이프
export class LatexError extends Error { position: number }
```
범위: 분수, 위·아래 첨자(앞첨자 포함), 근호, 합·적분·곱(한계 포함), 괄호 크기 조절, 행렬과 cases, 정렬식, 함수 이름, 극한, 악센트, 윗줄·아랫줄, 그리스 문자와 흔한 연산자·화살표, \text, \mathrm, \mathbf. PowerPoint 수식 run은 `a:rPr`과 수학 이탤릭 유니코드(𝐸, 𝑚)를 쓰므로 읽을 때 일반 글자로 되돌리고, 쓸 때 PowerPoint가 여는 형식(run마다 Cambria Math latin 글꼴)을 만든다. 왕복 시험을 구조마다 넣고, basic.pptx의 slide5 수식을 읽는 시험을 넣는다. 100글자 수식 변환은 5ms 이하여야 한다.
