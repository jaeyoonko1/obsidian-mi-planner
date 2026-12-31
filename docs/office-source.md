# 프레젠테이션 문서 소스

MI-Planner 설정의 **프레젠테이션 편집기**는 기본으로 켜진다. 변경 후 플러그인을 다시 켠다. 일반 PPTX는 탭에서 수정하고 Ctrl+S로 저장한다. POTX는 같은 폴더에 새 PPTX를 만들고 템플릿은 그대로 둔다. 다른 플러그인이 확장자를 등록한 경우 기존 연결을 유지한다.

## 소스 등록

계약과 기본 구현은 `plugin/src/office/source/index.ts`에 있다. 확장 모듈은 활성 MI-Planner 인스턴스의 `registerOfficeSource(source)`를 호출하고 반환된 해제 함수를 자신의 종료 처리에 등록한다. 같은 소스 ID를 중복 등록할 수 없다. 플러그인 재시작 시 새 인스턴스에 다시 등록한다.

뷰와 삽입 카드는 `loadDeck`으로 문서를 연다. 소스 계층이 파일 정보와 처음 최대 512바이트를 등록 순서대로 `matches`에 전달한다. 처음 일치한 소스 하나만 `open`을 호출한다. 등록 소스가 없거나 일치하지 않으면 기본 소스가 ZIP 서명을 가진 PPTX와 POTX만 받는다. 미지원 형식과 OLE 암호화 문서는 보호된 문서로 표시한다. 등록 소스가 열기에 실패해도 다른 소스로 재시도하지 않는다.

아래는 합성 문서 하나만 읽는 예시다. `fixture`에는 `plugin/test/fixtures/office/basic.pptx`의 바이트를 주입한다. 실제 환경에서는 회사가 승인한 에이전트나 공식 API에만 연결하고 파일별 권한과 버전을 확인한다.

```ts
import type { OfficeSource } from './source';

export function sampleSource(fixture: Uint8Array): OfficeSource {
  return {
    id: 'sample-read-only',
    label: '합성 읽기 전용',
    matches: (file, head) =>
      file.path === '합성/연습.pptx' && head[0] === 0x50 && head[1] === 0x4b,
    async open() {
      return {
        bytes: fixture.slice(),
        policy: { edit: false, copy: false, export: false, cache: false },
        revision: 'sample-1',
      };
    },
    async save() { throw new Error('읽기 전용 문서입니다.'); },
  };
}
```

## 권한과 저장

| 항목 | 구현 규칙 |
|---|---|
| `edit` | 명시적으로 허용한 문서만 변경한다. 읽기 전용 탭에서는 이동·발표·찾기가 가능하다. 저장 시 소스에서도 권한을 다시 확인한다. |
| `copy` | 금지 시 복사·잘라내기, 서식·XML·삽입 링크 복사 및 외부로 끌기를 차단한다. 새 클립보드 경로도 같은 정책을 확인한다. |
| `export` | 금지 시 PNG·PDF 출력을 실행하지 않는다. 허용된 사내 소스는 볼트에 자동 저장하지 않고 사용자 다운로드로 전달한다. 사내 정책상 이 동작을 허용할 수 없으면 반드시 거부한다. |
| `cache` | 허용되지 않으면 닫을 때 문서 모델, URL, 편집 기록과 내부 클립보드를 해제한다. 미리 보기의 문서 모델은 그림을 만든 즉시 해제한다. |

끌어 놓은 보호 문서를 사용자가 확인하고 PowerPoint로 복사하는 경우만 예외다([O-51, O-52](decisions.md)). 그 구현은 `plugin/src/office/source/powerpoint.ts`에 있다.

누락되거나 참이 아닌 권한은 거부한다. 보호 문서의 평문을 임시 파일, 백업, 볼트, 로그에 남기지 않는다. 등록 소스에서 연 템플릿은 볼트에 사본을 만들지 않는다. 미리 보기는 화면 표시만 허용하며 다른 곳으로 데이터를 내보내는 수단으로 사용하지 않는다. 플러그인의 UI 제한만으로 운영체제의 화면 캡처나 다른 플러그인의 접근까지 통제할 수는 없다.

`open`은 비어 있지 않은 불투명한 `revision`을 반환한다. `save(file, bytes, revision)`은 열린 소스에서만 호출된다. 사내 소스는 승인된 저장 API로 버전 비교와 쓰기를 하나의 연산으로 수행하고, 충돌 시 원본을 그대로 두고 거절해야 한다. 성공 시 새 버전을 반환한다. 소스를 등록 해제해도 이미 열린 세션은 처음 선택한 소스를 유지한다.

기본 소스는 파일 내용의 SHA-256을 버전으로 사용한다. 경로별로 플러그인 내부 쓰기를 직렬화하고 첫 저장 직전 원본을 `MI/.mi/archive/YYYY-MM-DD/<작업 ID>/<원래 경로>`에 보관한다. 같은 파일명도 원래 폴더와 작업 ID로 구분한다. 쓰기 직전에 내용을 다시 확인한다. Obsidian의 바이너리 쓰기는 외부 프로세스와 원자적 버전 비교를 지원하지 않으므로 마지막 확인과 쓰기 사이의 외부 변경까지 보장하지는 못한다.

## 합성 시험

1. `plugin`에서 PowerShell의 `$env:NODE_OPTIONS = '--test-skip-pattern=^Update.fast-forwards.dist'`를 설정해 별도 Git 쓰기 시험을 제외한다. `npx tsc`와 `npm test`를 실행한다. 시험 종료 후 환경 변수는 기존 값으로 복원한다.
2. `test/office.test.ts`에서 보호 문서 거부, 누락 권한, 등록 해제, 버전 전달, 충돌, 최초 보관, 템플릿 변환을 검사한다. `test/office-browser.test.ts`는 설치된 Chrome을 오프라인으로 열어 편집과 재열기, 권한, 파싱 범위와 XML 보존을 검사한다.
3. 통합 담당자는 작업 C의 ZIP 모듈로 교체한 뒤 `npm run build`와 `npm run qa -- office.spec.ts`를 실행한다. 격리 프로필에서 MI 노트, 일반 노트의 읽기·라이브 미리 보기, POTX 사본, 외부 변경과 두 파일의 첫 화면 중앙값을 확인한다. 실제 회사 파일은 사용하지 않는다.
