# WP-48 C · ZIP과 Office 클립보드 모듈
공통 규칙: AGENTS.md와 docs/superpowers/plans/2026-12-22-ppt-editor.md를 먼저 읽고 Global Constraints를 지킨다. TDD로 진행하고 `cd plugin && npx tsc && npm test`로 확인한다. git 명령으로 커밋·브랜치·push를 하지 않는다. 패키지를 설치하지 않는다. Office나 Obsidian을 실행하지 않는다. 다른 작업의 파일은 고치지 않는다. GPL·AGPL 프로젝트의 코드를 찾거나 읽지 않는다. 합성 데이터만 쓴다. 마지막 답변은 바뀐 파일, 공개 함수 시그니처, 시험 결과, 못 한 것을 25줄 안으로 쓴다. WORKLOG·CURRENT·decisions는 통합 때 Claude가 쓴다.

`plugin/src/office/ooxml/zip.ts`와 `plugin/src/office/clipboard/`만 만든다. obsidian과 electron을 import하지 않는다(바이트를 받고 바이트를 돌려준다).

zip.ts는 node:zlib만 쓴다.
```ts
export interface ZipArchive { names(): string[]; has(name: string): boolean; read(name: string): Uint8Array | null }
export function openZip(bytes: Uint8Array): ZipArchive;           // 중앙 디렉터리만 읽고 read 때 동기로 푼다. 이름 앞 '/' 제거
export function writeZip(base: ZipArchive | null, changes: ReadonlyMap<string, Uint8Array | null>): Uint8Array; // 안 바뀐 항목은 압축 바이트 그대로, null은 삭제, [Content_Types].xml이 맨 앞
```
손상, 중복 이름, 암호화 플래그, 크기 거짓말, 압축 폭탄(항목 256MB, 전체 1GB 제한), data descriptor, ZIP64를 처리하거나 한국어 이유가 있는 오류로 거절한다.

클립보드. 실제 PowerPoint·Excel에서 받은 fixture가 `plugin/test/fixtures/office/clip-*.zip`에 있다.
```ts
export const GVML_FORMAT = 'Art::GVML ClipFormat';
export const SLIDES_FORMAT = 'PowerPoint 14.0 Slides Package';
export const TABLE_FORMAT = 'Art::Table ClipFormat';
export interface ClipPart { path: string; contentType: string; bytes: Uint8Array; rels: ClipRel[] }
export interface ClipRel { id: string; type: string; target: string; external: boolean }
export interface ShapeClip { shapes: string[]; rels: ClipRel[]; parts: ClipPart[]; themeXml: string | null; width: number; height: number } // shapes는 슬라이드 spTree에 넣을 p:* XML, 좌표는 EMU 원래 위치
export function readGvml(bytes: Uint8Array): ShapeClip;
export function writeGvml(clip: ShapeClip): Uint8Array;
export interface SlidesClip { archive: ZipArchive; presentationPath: string; slides: string[]; slideWidth: number; slideHeight: number }
export function readSlidesPackage(bytes: Uint8Array): SlidesClip;
export function writeSlidesPackage(source: ZipArchive, slidePaths: string[]): Uint8Array; // 고른 슬라이드와 닿는 파트만
export function readHtmlTable(html: string): { rows: { text: string; bold: boolean; fill: string | null; color: string | null; align: string | null; colSpan: number; rowSpan: number }[][] } | null; // Excel·PowerPoint의 CF_HTML. 스크립트 실행·외부 자원 로드 금지
```
GVML은 lc:lockedCanvas 안의 a:sp, a:grpSp, a:pic, a:cxnSp, a:graphicFrame이고 글자는 a:txSp/a:txBody다. 이를 슬라이드의 p:sp/p:txBody 등으로 바꾸고 반대로도 바꾼다. 스타일(a:style), 그라데이션, 그룹 좌표, 회전, 자르기, 연결선의 도형 연결 번호, 수식(a14:m, mc:AlternateContent), 차트와 그 하위 파트, 이미지를 잃지 않는다. 모르는 확장은 보존한다. 테마가 다른 곳에 붙일 때 원본 색을 유지하도록 `resolveThemeColors(clip: ShapeClip): ShapeClip`(schemeClr을 clip 테마의 srgbClr로)를 만든다. 각 fixture에 읽기 시험과 읽기→쓰기→읽기 동일 시험을 넣는다.
