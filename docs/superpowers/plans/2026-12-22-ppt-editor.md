# MI-Planner PPT 편집기 구현 계획 (WP-48)

> **For agentic workers:** 작업별 브리프는 `tools/orchestra/briefs/WP-48-*.md`. 구현은 Codex, 통합·검증·커밋은 Claude.

**Goal:** `.pptx` 링크나 노트 안의 삽입 개체를 누르면 옵시디언 탭에서 바로 편집한다. 플러그인은 MI-Planner 하나, 라이선스는 MIT 그대로다.

**Architecture:** MIT 코드인 PPTX Studio(커밋 5bb16e49)를 `plugin/src/office/`로 이식해 기반으로 쓰고, 압축은 `node:zlib`로 바꿔 필요한 파트만 푼다. 파일 읽기·쓰기는 `OfficeSource` 하나만 거친다. 수식과 Office 클립보드는 독립된 순수 모듈로 새로 만든다.

**Spec:** 2026-12-22 오너 요청. 라이선스 유지, 성능 최우선(기존 PowerPoint보다 빨라야 함), 플러그인 하나, 수식, 외부 PowerPoint의 슬라이드·개체를 그대로 붙여넣기, 사내 DRM 파일을 위한 확장 지점.

## 측정값 (개발 PC, PowerPoint 16.0.20625, 합성 파일)

| 항목 | PowerPoint | 목표 |
|---|---|---|
| 5장 154KB 열기 (이미 실행 중) | 109~203ms, 중앙값 135ms | 첫 슬라이드 표시 중앙값 70ms 이하 |
| 50장 4.1MB 열기 (이미 실행 중) | 1772~2236ms, 중앙값 1876ms | 첫 슬라이드 표시 중앙값 300ms 이하 |
| PowerPoint 자체 시작 | 5501ms (1회) | 해당 없음 |

추가 목표: 슬라이드 전환 p95 50ms 이하, 글자 입력 p95 16ms 이하, PPT를 열지 않을 때 시작 시간 증가 없음. PowerPoint 값은 COM `Open`부터 `GotoSlide` 반환까지다. 화면 그리기는 포함하지 않으므로 우리 쪽을 그리기까지 재는 비교는 우리에게 불리한 조건이다.

클립보드 확인(격리 옵시디언 1.13.7, `electron.clipboard`):
- `Art::GVML ClipFormat`(도형, 그룹, 그림, 수식 상자, Excel 차트)과 `PowerPoint 14.0 Slides Package`(슬라이드)를 `readBuffer`로 바이트까지 같게 읽는다.
- `writeBuffer`로 쓴 GVML을 PowerPoint가 도형 3개로 붙여넣었다.
- 표는 `Art::Table ClipFormat`과 `HTML Format`, Excel 범위는 `HTML Format`으로 온다.
- 미확인: 슬라이드 패키지를 PowerPoint로 되돌려 붙여넣기(`Shapes.Paste`는 거부, `Slides.Paste`는 시험 전).

## Global Constraints

- MIT 유지. GPL·AGPL 코드(Doc Works, ONLYOFFICE 등)를 열어 보거나 옮기지 않는다. 기능 목록만 참고한다. PPTX Studio의 저작권 고지는 `NOTICE.md`에 남긴다.
- 런타임 의존성 0(O-16). `fflate`를 가져오지 않는다. 배포 파일은 `main.js` 하나.
- PPT 코드는 첫 PPT를 열 때 실행한다.
- 모르는 XML은 보존한다. 고치지 않은 파트는 압축된 바이트 그대로 저장한다.
- UI 문구는 한국어, 색·치수는 `--mi-*`, 조용한 호버, 라이트·다크.
- 네트워크 코드와 회사 데이터 금지.

## DRM 확장 지점

`plugin/src/office/source/`가 파일 바이트를 다루는 유일한 곳이다.

```ts
export interface OfficePolicy { edit: boolean; copy: boolean; export: boolean; cache: boolean }
export interface OfficeOpenResult { bytes: Uint8Array; policy: OfficePolicy; revision: string }
export interface OfficeSource {
  id: string;
  label: string;
  matches(file: OfficeFileRef, head: Uint8Array): boolean;
  open(file: OfficeFileRef): Promise<OfficeOpenResult>;
  save(file: OfficeFileRef, bytes: Uint8Array, revision: string): Promise<{ revision: string }>;
}
export interface OfficeFileRef { path: string; name: string; size: number; mtime: number }
```

- 기본 `vaultSource`는 일반 pptx·potx만 연다. ZIP이 아닌 파일은 "보호된 문서" 화면을 보이고 해독을 시도하지 않는다.
- 사내 소스는 회사가 허용한 DRM 에이전트나 공식 API만 호출한다. 우회 코드는 넣지 않는다.
- 권한은 닫힌 쪽이 기본이다. `copy: false`면 복사와 잘라내기, `export: false`면 내보내기, `cache: false`면 닫을 때 메모리 해제, `edit: false`면 읽기 전용이다. 보호 문서의 평문은 임시 파일, 백업, 로그, 볼트에 쓰지 않는다. 저장은 연 소스로만 한다.

## 작업

1. **A 기반** (`wp/48-ppt`): 이식, 지연 압축 해제, `OfficeSource`, 탭 뷰, 노트 링크·삽입, .potx, 성능 시험.
2. **B 수식** (`wp/48-math`): OMML↔LaTeX, MathML 표시. 순수 모듈.
3. **C 클립보드** (`wp/48-clip`): ZIP, GVML·슬라이드 패키지 읽기와 쓰기, HTML 표. 순수 모듈.
4. **D 통합** (A에 B·C 병합 뒤): 수식 입력 창, 붙여넣기·복사 연결, 권한 적용.
5. **E 검증**: 격리 옵시디언 QA, PowerPoint·Excel 왕복, 같은 PC 속도 비교, 라이트·다크 화면.

## Review Focus

- PowerPoint가 저장한 파일을 고쳐 저장한 뒤 PowerPoint가 복구 창 없이 연다.
- 다른 테마의 슬라이드를 붙여넣어도 원본 모양이 남는다(레이아웃·마스터·테마를 함께 가져온다).
- 열린 동안 밖에서 바뀐 파일은 덮어쓰지 않고 알린다.
- 한글 IME 조합 중 단축키가 동작하지 않는다.
- 손상된 ZIP, 지나치게 큰 압축 해제 크기, 암호화된 파일은 이유를 알리고 원본을 건드리지 않는다.
