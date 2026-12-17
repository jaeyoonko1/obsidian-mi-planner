# Obsidian 저장소 통합 검증

대상은 WP-04/05 저장소와 S16/S17의 데이터 경계다. Playwright가 Obsidian 1.13.7에 루프백 CDP로 연결했다. 각 테스트는 합성 Vault와 격리 프로필에서 `plugin/src/data/index.ts`를 esbuild로 직접 번들한 테스트 전용 플러그인을 사용했다.

## S16/S17

| 검증 | 확인한 내용 |
| --- | --- |
| S16 외부 수정과 충돌 | Node 파일 쓰기로 이슈 정본을 외부 수정한 뒤, 이전 원문을 기대값으로 저장했다. `Conflict`와 외부 원문을 받았고 정본은 그대로였다. 숨김 복구 기록의 초안으로 사본을 만들었고 Data 재조회에서 정본을 확인했다. |
| S17 정상 종료와 재시작 | Obsidian 창 종료와 CDP 연결 종료를 확인한 뒤 같은 Vault를 새 격리 프로필에서 열었다. 정본과 탭·선택·접힘을 나타내는 Data 상태 값이 유지됐다. |
| S17 저장 도중 프로세스 중단 | 이슈 원문을 쓴 뒤 일지 쓰기 직전에 시험 플러그인에서 호출을 멈췄다. 복구 기록의 저장 의도와 두 원문이 남은 시점에 실제 격리 프로세스를 종료했다. 재시작 후 외부 충돌 초안, 먼저 반영된 이슈, 미반영 일지를 확인했다. |
| S17 명시적 재시도와 undo/redo | 디스크 원문·초안·저장 전 원문을 비교해 일지 쓰기만 재시도했다. 같은 기대값으로 다시 시도하자 `Conflict`가 발생했고 링크와 연결 줄은 각각 하나였다. 별도의 두 파일 갱신을 한 번씩 undo/redo해 양쪽 바이트를 확인했다. |

복구 기록의 미완료 항목을 검사했고 테스트가 비교와 재시도를 수행했다. 릴리스 UI의 충돌 띠, 비교 창, 미완료 상태 표시, 실제 탭·선택·접힘 복원은 미실행이다. 프로세스 중단 지점은 두 파일 사이로 고정했다. 전원 손실, 단일 파일 쓰기 도중 중단, 디스크 flush 보장은 검증 범위 밖이다.

## O-22 TSV 저장

9,549행 Plan을 대상으로 준비 쓰기 1회 뒤 같은 셀을 바꾸어 30회 순차 저장했다. 전체 시간은 `Data.writeSteps` 호출부터 반환까지로 500ms 편집 묶음 대기, 직렬화, 원문 비교, 백업과 복구 기록 처리 등을 포함한다. `vault.process` 시간은 TSV 갱신에 해당하는 native API 호출 구간이다. p95는 정렬한 30개 중 29번째 값이다.

| 측정 구간 | 중앙값 | p95 | 최대 |
| --- | ---: | ---: | ---: |
| 전체 Data 저장 | 602.70ms | 613.90ms | 618.90ms |
| TSV `vault.process` | 7.05ms | 8.80ms | 9.60ms |

최종 TSV는 627,948바이트였고 9,549행, 양 끝 행 ID, 마지막 편집 값을 확인했다. Plan Markdown 바이트는 동일했고 해당 Plan의 메타데이터 `changed` 이벤트는 0회였다. 이 수치는 TSV 저장 후속 실측이다. [O-22의 기존 Markdown 재색인 대조](plan-control.json)와 전체 Vault 성능 시험은 별개다.

## 실행

```powershell
Set-Location plugin
node ./node_modules/@playwright/test/cli.js test storage.spec.ts --output=../qa/.tmp/storage-tests --workers=1 --reporter=list
```

실행 원본은 `qa/.tmp/storage-tests/` 아래의 `storage-recovery-evidence.json`, `storage-tsv-timings.json`, 단계별 `*-offline.json`이다. 같은 명령을 다시 실행하면 해당 출력 폴더가 갱신된다.

최종 실행은 **2건 통과**, 29.0초였다. 네 격리 실행 모두 proxy·renderer 외부 요청 시도와 수집된 renderer 예외가 각각 0건이었다.
