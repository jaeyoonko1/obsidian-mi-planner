# WP-48 A · PPT 편집기 기반
공통 규칙: AGENTS.md와 docs/superpowers/plans/2026-12-22-ppt-editor.md를 먼저 읽고 Global Constraints를 지킨다. TDD로 진행하고 `cd plugin && npx tsc && npm test`로 확인한다. git 명령으로 커밋·브랜치·push를 하지 않는다. 패키지를 설치하지 않는다. Office나 Obsidian을 실행하지 않는다. 다른 작업의 파일은 고치지 않는다. GPL·AGPL 프로젝트의 코드를 찾거나 읽지 않는다. 합성 데이터만 쓴다. 마지막 답변은 바뀐 파일, 공개 함수 시그니처, 시험 결과, 못 한 것을 25줄 안으로 쓴다. WORKLOG·CURRENT·decisions는 통합 때 Claude가 쓴다.

참고 소스(MIT, 읽기 전용): C:/CODEX/obsidian-office/reference/pptx-studio

1. src를 `plugin/src/office/`로 이식한다. MI-Planner에 필요 없는 AI/자체 설정 탭, 별도 플러그인 골격은 빼고, 편집·서식·그림·표·도형·차트 표시·애니메이션 보존·발표·PDF/PNG 내보내기·찾기는 유지한다. 저작권 고지는 저장소 루트 `NOTICE.md`에 원문 그대로 넣고, 이식한 파일 목록을 적는다. 관련 단위 시험도 옮긴다(이 저장소의 Playwright Chromium 또는 jsdom 없는 방식으로; 새 패키지 금지).
2. `plugin/src/office/ooxml/zip.ts`는 작업 C가 만든다. 서명은 아래와 같다. A는 같은 서명의 최소 임시판을 두되 통합 때 C의 파일로 교체된다.
```ts
export interface ZipArchive { names(): string[]; has(name: string): boolean; read(name: string): Uint8Array | null }
export function openZip(bytes: Uint8Array): ZipArchive;           // 중앙 디렉터리만 읽고 read 때 동기로 푼다
export function writeZip(base: ZipArchive | null, changes: ReadonlyMap<string, Uint8Array | null>): Uint8Array; // 안 바뀐 항목은 압축 바이트 그대로, null은 삭제
```
   `PptxPackage`는 이것만 쓴다. fflate는 쓰지 않는다. PDF의 zlib은 node:zlib을 쓴다.
3. 성능: 열 때 presentation, 첫 슬라이드와 그 레이아웃·마스터·테마만 파싱하고 나머지는 첫 화면을 그린 뒤 유휴 시간에 한다. 썸네일은 보이는 것만 그린다. 편집은 바뀐 슬라이드만 다시 그리고, 입력마다 전체 덱을 파싱하지 않는다. `performance.mark`로 `mi-office:open-start`, `mi-office:first-slide`(첫 슬라이드가 그려진 다음 프레임)를 남긴다.
4. `plugin/src/office/source/`에 계획의 OfficeSource 계약, `registerOfficeSource`, `resolveOfficeSource`, 기본 vaultSource를 만든다. 뷰와 캐시는 vault를 직접 읽지 않는다. 권한 4개를 뷰에 적용한다. ZIP이 아니거나 OLE 암호화 파일이면 원본을 건드리지 않고 "보호된 문서" 화면을 보인다. 저장은 열 때의 revision이 바뀌었으면 거절하고, 첫 저장 전 원본은 이 저장소 규칙대로 `MI/보관/<날짜>/`에 남긴다(보호 문서는 평문 백업 금지). 사내 개발자를 위한 `docs/office-source.md`(예시 소스 하나, 시험 방법, 지켜야 할 권한 규칙)를 쓴다.
5. MI-Planner 연결: `registerView`, `registerExtensions(['pptx','potx'])`(다른 플러그인이 이미 맡았으면 오류 없이 안내), 첫 사용 때만 실행되는 구조, MI 노트의 pptx 링크 클릭과 `![[x.pptx]]`, `![[x.pptx#3]]` 삽입 카드(보이는 때만 첫 그림 렌더, 클릭하면 그 슬라이드로 탭 열기), 일반 옵시디언 노트의 읽기·편집 보기 삽입, "새 프레젠테이션"과 "템플릿으로 새로 만들기"(.potx를 열면 새 pptx를 만든다. content type을 presentation으로 바꾼다) 명령, 설정 on/off.
6. 화면 문구는 전부 한국어. 리본은 이 저장소의 토큰과 컨트롤 높이를 쓴다. 시험용 fixture: `plugin/test/fixtures/office/basic.pptx`.
7. QA 파일 `qa/office.spec.ts`를 작성한다(실행은 Claude): 열기, 글자 수정·저장·재열기, 링크, 삽입, potx, 보호 문서, 외부 변경 충돌, 그리고 basic.pptx와 시험 중 만든 50장 파일의 first-slide 중앙값 출력.
