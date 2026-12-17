. (Join-Path $PSScriptRoot 'Pilot.Common.ps1')

try {
    $sourceRoot = (Get-Item -LiteralPath $PSScriptRoot).FullName
    $source = Get-PilotPlugin $sourceRoot
    $release = Read-PilotJson (Join-Path $sourceRoot 'pilot-release.json')
    if ($source.Version.ToString() -cne $release.version) { throw '배포 버전이 일치하지 않습니다. ZIP을 다시 푸세요.' }
    Assert-PilotPayload $source.Path $release

    $target = $env:MI_PILOT_TARGET
    if (!$target) { $target = Read-Host '기존 Start.cmd가 있는 설치 폴더의 전체 경로' }
    $target = $target.Trim().Trim('"')
    if (!$target -or ![IO.Path]::IsPathRooted($target)) { throw '설치 폴더의 전체 경로를 입력하세요.' }
    $root = (Get-Item -LiteralPath $target -Force).FullName
    if ($root -eq $sourceRoot) { throw '새 ZIP은 기존 설치와 다른 폴더에 푸세요.' }
    Assert-PlainPath (Join-Path $root 'Start.cmd') $false
    $null = Read-PilotJson (Join-Path $root 'pilot-release.json')
    $lock = Enter-PilotLock $root
    try {
        Assert-ObsidianClosed
        $installed = Get-PilotPlugin $root
        if ($source.Numeric -lt $installed.Numeric -or ($source.Numeric -eq $installed.Numeric -and ($source.Beta -or -not $installed.Beta))) { throw '설치된 버전보다 새 버전의 ZIP을 사용하세요.' }
        Assert-PlainTree $installed.Path
        $rollback = Join-Path $root '_rollback'
        $null = [IO.Directory]::CreateDirectory($rollback)
        Assert-PlainPath $rollback $true
        $transaction = Join-Path $rollback ([guid]::NewGuid().ToString('N'))
        $null = [IO.Directory]::CreateDirectory($transaction)
        $stage = Join-Path $transaction 'staged'
        $backup = Join-Path $transaction "mi-planner-$($installed.Version)"

        Copy-Item -LiteralPath $installed.Path -Destination $stage -Recurse -Force
        foreach ($name in $pluginFiles) {
            Copy-Item -LiteralPath (Join-Path $source.Path $name) -Destination (Join-Path $stage $name) -Force
        }
        Assert-PilotPayload $stage $release
        # Pre-beta launchers reject prerelease manifest versions before starting Obsidian.
        $common = Join-Path $root 'Pilot.Common.ps1'
        $savedCommon = Join-Path $transaction 'Pilot.Common.ps1'
        if ($source.Beta) {
            Assert-PlainPath $common $false
            $copy = Join-Path $transaction 'incoming.ps1'
            $payload = Join-Path $sourceRoot 'Pilot.Common.ps1'
            Assert-PlainPath $payload $false
            Copy-Item -LiteralPath $payload -Destination $copy
            $provider = [Security.Cryptography.SHA256]::Create()
            try { $hash = [BitConverter]::ToString($provider.ComputeHash([IO.File]::ReadAllBytes($copy))).Replace('-', '') }
            finally { $provider.Dispose() }
            if ($hash -ne $release.commonSha256) {
                throw '실행기 해시가 다릅니다. ZIP을 다시 푸세요.'
            }
            [IO.File]::Replace($copy, $common, $savedCommon)
        }
        try {
            Install-PilotStage $installed.Path $stage $backup
        } catch {
            if ($source.Beta) {
                [IO.File]::Replace($savedCommon, $common, (Join-Path $transaction 'failed-common.ps1'))
            }
            throw
        }
        Write-Host "MI-Planner $($source.Version) 설치 완료. 이전 폴더 $backup"
    } finally {
        $lock.ReleaseMutex()
        $lock.Dispose()
    }
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
