# WP-48 D · 수식·클립보드 통합
공통 규칙: AGENTS.md와 docs/superpowers/plans/2026-12-22-ppt-editor.md를 먼저 읽고 Global Constraints를 지킨다. TDD, `cd plugin && npx tsc && npm test`로 확인. git 커밋·브랜치·push, 패키지 설치, Office·Obsidian 실행 금지. GPL·AGPL 코드를 찾거나 읽지 않는다. 최종 보고 25줄 이내.

`plugin/src/office/math`, `plugin/src/office/clipboard`, `plugin/src/office/ooxml/zip.ts`는 완성된 모듈이다. 뷰에 연결한다.

1. **수식.** 슬라이드의 `a14:m`(mc:AlternateContent 안 포함)을 MathML로 그린다. 글자 크기·색을 따른다. 삽입 > 수식과 Alt+= 로 입력 창을 연다: LaTeX 입력, 실시간 미리보기, 자주 쓰는 구조 버튼(분수, 첨자, 근호, 합, 적분, 행렬, cases, 괄호, 그리스 문자). 확인하면 텍스트 상자 안에 넣고, 글자 편집 중이면 커서 위치에 인라인으로 넣는다. 기존 수식을 두 번 누르면 LaTeX로 다시 연다. 수식이 있는 글상자의 다른 글자를 편집해도 수식이 사라지지 않는다. 실행 취소는 한 번. PowerPoint가 만든 mc:Fallback 그림은 수식을 고치면 제거한다. 정렬식(aligned)은 `&` 위치로 맞춰지게 한다(현재 PowerPoint에서 가운데 정렬로 보임; m:eqArr의 m:t 안 `&` 표기).
   `src/office/math/math.test.mjs`를 `plugin/test/office-math.test.ts`로 옮긴다.
2. **붙여넣기.** `office/clipboard/system.ts`가 `require('electron').clipboard`를 감싸는 유일한 파일이다(readBuffer, writeBuffer, readHTML, readImage, readText). 접근이 안 되면 앱 내부 복사로 물러난다. 실제 확인한 사실: `readBuffer(format)`과 `has(format)`이 동작하고 `availableFormats()`는 빈 배열을 돌려주므로 쓰지 않는다. 우선순위: 우리 앱의 최신 복사 표식 > SLIDES_FORMAT > GVML_FORMAT > HTML 표 > 이미지 > 글자. 글자 편집 중에는 글자가 먼저다.
   - 슬라이드: 썸네일이나 슬라이드 어디서든 현재 슬라이드 뒤에 들어간다. 기본은 원본 서식 유지: 레이아웃·마스터·테마·이미지·차트를 이름 충돌 없이 함께 가져오고, presentation.xml의 sldMasterIdLst와 sldIdLst, content types, id 범위(마스터·레이아웃 id는 2147483648 이상이며 서로 겹치지 않음)를 맞춘다. 같은 내용의 마스터가 이미 있으면 다시 쓴다. "대상 테마 사용"도 고를 수 있다. 슬라이드 크기가 다르면 비율로 맞춘다. 노트와 하이퍼링크를 처리하고, 끊어진 관계를 남기지 않는다.
   - 개체: 원래 좌표에 넣고, 같은 자리에 되풀이하면 조금씩 옮긴다. 새 도형 id를 주고 연결선의 연결 번호도 새 id로 바꾼다. 원본 서식 유지가 기본이다(resolveThemeColors). 그룹, 그림, 차트, 수식, 연결선, 표를 그대로 편집할 수 있어야 한다. PowerPoint 표는 HTML로, Excel 범위는 병합·배경·굵기·정렬·글자색을 가진 진짜 표로 넣는다. Excel 차트는 차트로 넣는다.
   - 붙여넣기 직후 작은 옵션 버튼: 원본 서식 유지 / 대상 테마 사용 / 그림 / 텍스트만.
3. **복사·잘라내기.** 개체는 GVML_FORMAT, 슬라이드는 SLIDES_FORMAT으로 시스템 클립보드에 쓴다. 두 형식 모두 이렇게 쓴 것을 PowerPoint가 받아들이는 것을 확인했다. 앱 안에서도 같은 바이트를 쓴다. writeBuffer 한 번이 다른 형식을 지울 수 있다고 보고 한 형식만 쓴다. Ctrl+D 복제도 같은 경로로 한다.
4. **권한.** 문서 policy.copy가 false면 개체·슬라이드·글자 복사와 잘라내기, 드래그로 빼내기, "그림으로 복사"를 막고 이유를 짧게 알린다. 앱 내부 복사로도 다른 문서에 옮길 수 없다. edit false면 붙여넣기를 막는다. export false면 PDF·PNG·Markdown·다른 이름으로 저장을 막는다. 시험용 가짜 소스로 각각 시험한다.
5. **시험.** fixture 5종 붙여넣기 → 저장 → 다시 열기 후 관계·content type·id 유일성 검사. `qa/office.spec.ts`에 수식 삽입, clip fixture를 writeBuffer로 올린 뒤 Ctrl+V, 복사 후 readBuffer 확인을 추가한다. 결과 파일을 `qa/results/office/`에 남겨 Claude가 PowerPoint로 열어 볼 수 있게 한다.
