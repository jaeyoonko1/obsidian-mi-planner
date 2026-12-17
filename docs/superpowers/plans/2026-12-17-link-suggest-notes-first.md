# [[ 링크 추천: 노트 우선 · 키워드 추천 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 노트 편집기에서 `[[` 뒤 검색어가 노트 제목의 어느 단어·부분과도 맞으면 추천하고(여러 단어는 순서 무관), 노트를 Task보다 먼저 보여 준다.

**Architecture:** 후보 계산은 `plugin/src/editor/links.ts`의 `linkCandidates` 하나에서만 한다. 매칭(모든 단어가 `info.search`의 부분 문자열)은 이미 있다. 원인: 정렬이 "최근순"만으로 Task와 노트를 한 줄에 섞고 8개로 자르기 때문에, 최근 수정된 Task가 많으면 "hbm"처럼 짧은 키워드에서 노트가 8개 밖으로 밀려난다. 검색어를 제목 전체로 치면 맞는 Task가 줄어 노트가 보이므로 "완전 일치만 된다"처럼 보인다. 고칠 점: 종류 순위(노트 → 일지 → Task)를 정렬 첫 키로 두고, 그다음 최근순, 매칭 품질, 이름순.

**Tech Stack:** TypeScript strict, node:test (`npm test` in `plugin/`), 실제 Obsidian QA (Playwright).

**Spec:** 사용자 요청 2026-12-17 "[[ 검색할 때 완전 일치해야만 추천하는데, 키워드 중심 추천해 주고, 지금 task가 먼저 추천되는데 노트 먼저 추천되도록".

## Global Constraints
- 런타임 의존성 0. 새 패키지 금지.
- `src/core/**`는 obsidian import 금지(이번 변경은 editor 층만).
- UI 문구 한국어, 식별자·주석 영어.
- 보이는 후보 수 `limit = 8`은 유지한다.

## Review Focus
- 빈 검색어(`[[` 직후): 노트가 먼저, 그 안에서 최근순.
- 노트가 0개 맞을 때: Task·일지가 그대로 나온다(빈 목록 아님).
- 노트가 8개 넘게 맞을 때: 목록 전체가 노트이고 가장 최근 노트 8개.
- 대소문자·NFD 한글 키워드: 기존 테스트 그대로 통과.
- 큰 볼트 성능: 후보 계산은 여전히 한 번 순회 + 8칸 삽입 정렬(전체 정렬 금지).

---

### Task 1: 종류 순위를 정렬 첫 키로

**Files:**
- Modify: `plugin/src/editor/links.ts` (`linkCandidates`)
- Test: `plugin/test/editor-links.test.ts`

**Interfaces:**
- Produces: `linkCandidates(ctx: Context, query: string): LinkCandidate[]` (시그니처 불변)

- [ ] **Step 1: Write the failing tests** (`editor-links.test.ts`에 추가)

```ts
test('Notes come before newer tasks and journals for a short keyword', async t => {
  const tasks = Array.from({ length: 8 }, (_, i) => ({ path: `MI/이슈/T-${2000 + i}.md`, stat: { mtime: 100 + i },
    frontmatter: { mi_type: 'issue', mi_id: `T-${2000 + i}`, title: 'HBM 측정 ' + i, level: 'issue', status: 'todo' } }));
  const { targets } = await fixture(t, [...tasks, note('오늘 평가 hbm', 1, 1), note('HBM 정리', 2, 2)]);
  assert.deepEqual(targets('hbm').slice(0, 2), ['HBM 정리', '오늘 평가 hbm']);
  assert.equal(targets('hbm').length, 8);
  assert.deepEqual(targets('평가 HBM'), ['오늘 평가 hbm']);
  assert.ok(targets('측정').every(target => target.startsWith('T-')));
});

test('More than eight matching notes leave no room for tasks', async t => {
  const task = { path: 'MI/이슈/T-3000.md', stat: { mtime: 999 },
    frontmatter: { mi_type: 'issue', mi_id: 'T-3000', title: 'hbm 작업', level: 'issue', status: 'todo' } };
  const { targets } = await fixture(t, [task, ...Array.from({ length: 9 }, (_, i) => note('hbm ' + i, i, i))]);
  assert.deepEqual(targets('hbm'), ['hbm 8', 'hbm 7', 'hbm 6', 'hbm 5', 'hbm 4', 'hbm 3', 'hbm 2', 'hbm 1']);
});
```

- [ ] **Step 2: Run and confirm failure** — `cd plugin; npm test` → 위 두 테스트 FAIL(Task가 앞에 옴).

- [ ] **Step 3: Implement** — `consider(path, target, label, rank)`에 `rank: number`(노트 0, 일지 1, Task 2)를 넘기고 결과 항목에 저장한다. 조기 탈락 조건과 삽입 비교를 `(rank 오름차순, recent 내림차순, quality 내림차순, collator 이름순)` 하나의 비교 함수로 바꾼다. 조기 탈락은 "8칸이 찼고 마지막 항목보다 (rank, recent)가 뒤" 일 때만.

- [ ] **Step 4: Run** — `cd plugin; npm test` → 전부 PASS(기존 'Recent opens…', 'Equal timestamps…' 포함), `npx tsc --noEmit` 오류 0.

- [ ] **Step 5: 기록** — `docs/WORKLOG.md` 맨 위 항목, `docs/CURRENT.md` 갱신, `plugin/manifest.json`·`package.json`·`versions.json` 버전 0.5.1. 커밋은 Claude가 한다(Codex 샌드박스는 .git 쓰기 불가).

### Task 2: 실제 Obsidian 확인 (Claude)

- [ ] 빌드 후 격리 볼트에서 노트 열기 → `[[hbm` 입력 → 첫 후보가 노트, `[[평가 hbm`도 같은 노트가 뜨는지 스크린샷으로 확인.
- [ ] `docs/RELEASE-PROCESS.md` 순서대로 main push, GitHub release 0.5.1(오프라인 ZIP 포함), dist 브랜치 갱신.
