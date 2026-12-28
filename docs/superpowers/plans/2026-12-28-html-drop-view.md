# HTML·PPT를 노트 트리로 끌어 넣기, HTML 전체 보기 계획 (0.8.1)

**목표:** Windows 탐색기의 파일을 노트 트리의 원하는 자리에 넣고, HTML을 탭에 꽉 차게 쓰며, HTML 안의 저장값이 남는다.
**구조:** 끌어 넣기는 `views/navigator.ts`의 기존 노트 끌기 위치 계산을 그대로 쓴다. HTML은 지금의 이중 sandbox iframe을 유지하고 부모와 postMessage로만 이야기한다.

## 결정
- 놓는 곳: 노트 위는 하위, 사이는 그 자리. 놓은 뒤 창에서 옮기기(기본)와 복사하기를 고른다.
- 옮기기: 복사 → 다시 읽어 바이트 대조 → 그 뒤에만 원본을 Windows 휴지통으로. 하나라도 어긋나면 원본을 그대로 둔다.
- 보호된 PPT도 바이트 그대로 옮긴다. 보호를 풀지 않는다.
- HTML 탭은 본문만 보인다. 수정과 새로고침은 트리 우클릭과 탭 메뉴에 둔다.
- F11은 HTML이 활성일 때 그 본문을 전체화면으로 한다. 다른 화면의 F11은 바꾸지 않는다.
- 저장소: `allow-same-origin`을 쓰지 않는다. localStorage 대체품이 부모에게 값을 보내고 부모가 문서별 파일에 남긴다.

## Review Focus
1. 옮기는 중 실패, 원본이 읽기 전용, 네트워크 드라이브: 원본이 남는다.
2. 같은 이름, 볼트 안의 파일을 다시 끌어 놓기: 덮어쓰지 않고 자기 자신을 지우지 않는다.
3. 악성 HTML: 다른 문서의 저장값이나 볼트를 읽지 못한다. 큰 값은 거절한다.
4. 포커스가 iframe 안에 있을 때의 F11과 Esc.
5. EUC-KR 또는 BOM이 있는 HTML을 보고 수정해도 원본이 깨지지 않는다.

## 작업
- [ ] M: 트리로 끌어 넣기 (`views/navigator.ts`, 새 `views/fileDrop.ts`, 단위 시험, `qa/tree-drop.spec.ts`)
- [ ] N: HTML 보기, 수정, F11, 저장소 (`views/htmlPage.ts`, `host.ts`의 `HtmlFileView`, `views/pageMenu.ts`, 단위 시험, `qa/html-view.spec.ts`)
