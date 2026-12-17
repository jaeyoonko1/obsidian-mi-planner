# MI-Planner 배포

소스 저장소 루트에서 실행한다. 예시의 `../mi-dist`는 **배포 전용** `dist` 워크트리다. 최초 한 번은 `git worktree add --orphan -b dist ../mi-dist`로 만들고, 이미 브랜치가 있으면 해당 워크트리를 사용한다.

1. `npm --prefix plugin run build`와 `npm --prefix plugin test`를 실행한다. 테마 파일을 바꿨다면 해당 테마의 manifest 버전도 올린다.
2. `git -C ../mi-dist status --short --branch`로 브랜치와 미저장 변경을 확인한다. `node tools/release/dist-tree.mjs --out ../mi-dist`는 **.git을 제외한 출력 폴더 전체를 교체**한다. 소스나 사용 중인 볼트를 지정하지 않는다.
3. 배포 담당자가 `../mi-dist`에서 아래 명령을 실행한다. 커밋 메시지의 버전은 생성된 `manifest.json`에 맞춘다.

   ```sh
   git add -A
   git diff --cached --stat
   git commit -m "dist 0.5.0"
   git push origin dist
   ```

4. 소스 루트에서 `node tools/release/github-assets.mjs`를 실행하고 기존 절차대로 GitHub 릴리스에 자산과 오프라인 ZIP을 올린다. 일반 파일럿 ZIP은 `node tools/build-release.mjs`로 만든다.

복구할 때는 이전 정상 소스와 테마로 다시 빌드해 같은 절차로 새 dist 커밋을 배포한다. 기존 이력을 유지해야 사용자가 fast-forward로 받을 수 있다.
