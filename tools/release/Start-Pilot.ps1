param([switch] $Isolated)
. (Join-Path $PSScriptRoot 'Pilot.Common.ps1')

try {
    $root = (Get-Item -LiteralPath $PSScriptRoot).FullName
    $lock = Enter-PilotLock $root
    try {
        $null = Get-PilotPlugin $root
        $exe = Get-ObsidianExecutable
        $vault = Join-Path $root 'MI-Vault'
        if (!$Isolated) {
            if ($env:MI_PILOT_QA -ceq '1') { throw '격리 시험은 Start-Isolated.cmd로 실행하세요.' }
            $start = [Diagnostics.ProcessStartInfo]::new($exe)
            if (!(Register-PilotVault $vault)) {
                $start.Arguments = 'obsidian://open?path=' + [uri]::EscapeDataString($vault)
            }
            $start.UseShellExecute = $false
            $process = [Diagnostics.Process]::Start($start)
            $process.Dispose()
            return
        }
        Assert-ObsidianClosed
        $pilot = Join-Path $root '.mi-pilot'
        $roaming = Join-Path $pilot 'Roaming'
        $local = Join-Path $pilot 'Local'
        $profile = Join-Path $pilot 'Profile'
        $appProfile = Join-Path $roaming 'obsidian'
        foreach ($folder in @($pilot, $roaming, $local, $profile, $appProfile)) {
            $null = [IO.Directory]::CreateDirectory($folder)
            Assert-PlainPath $folder $true
        }
        $vaultId = '6d692d70696c6f74'
        $vaults = @{ $vaultId = @{ path = $vault; ts = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); open = $true } }
        foreach ($directory in @($profile, $appProfile)) {
            $registry = Join-Path $directory 'obsidian.json'
            $prior = Get-Item -LiteralPath $registry -Force -ErrorAction SilentlyContinue
            $registration = if ($prior) { Read-PilotJson $registry } else { [pscustomobject] @{} }
            $registration | Add-Member -NotePropertyName vaults -NotePropertyValue $vaults -Force
            $registration | Add-Member -NotePropertyName updateDisabled -NotePropertyValue $true -Force
            $registration | Add-Member -NotePropertyName checkForUpdates -NotePropertyValue $false -Force
            $pending = Join-Path $directory ('.registration-' + [guid]::NewGuid().ToString('N'))
            [IO.File]::WriteAllText($pending, ($registration | ConvertTo-Json -Depth 20), $pilotUtf8)
            if ($prior) { [IO.File]::Replace($pending, $registry, [NullString]::Value) }
            else { [IO.File]::Move($pending, $registry) }
        }
        $vaultState = Join-Path $profile "$vaultId.json"
        $state = Get-Item -LiteralPath $vaultState -Force -ErrorAction SilentlyContinue
        if ($state) { Assert-PlainPath $vaultState $false }
        else { [IO.File]::WriteAllText($vaultState, '{}', $pilotUtf8) }
        $env:APPDATA = $roaming
        $env:LOCALAPPDATA = $local
        $env:HTTP_PROXY = 'http://127.0.0.1:1'
        $env:HTTPS_PROXY = $env:HTTP_PROXY
        $env:ALL_PROXY = $env:HTTP_PROXY
        $env:NO_PROXY = '127.0.0.1,localhost'
        $arguments = @(
            ('"--user-data-dir=' + $profile + '"'),
            '--proxy-server=http://127.0.0.1:1',
            '"--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost"',
            '--disable-background-networking', '--disable-component-update', '--disable-quic', '--disable-sync', '--no-first-run'
        )
        if ($env:MI_PILOT_QA -ceq '1') {
            $arguments += @('--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0')
        }
        $start = [Diagnostics.ProcessStartInfo]::new($exe, ($arguments -join ' '))
        $start.WorkingDirectory = $profile
        $start.UseShellExecute = $false
        $process = [Diagnostics.Process]::Start($start)
        if ($env:MI_PILOT_QA -ceq '1') { Write-Host "MI_PILOT_PID=$($process.Id)" }
        $process.WaitForExit()
        if ($process.ExitCode -ne 0) { throw "Obsidian이 종료 코드 $($process.ExitCode)로 중단됐습니다. 설치 버전과 경로를 확인하세요." }
    } finally {
        $lock.ReleaseMutex()
        $lock.Dispose()
    }
} catch {
    [Console]::Error.WriteLine("$($_.Exception.Message) (Start-Pilot.ps1:$($_.InvocationInfo.ScriptLineNumber))")
    if (![Console]::IsInputRedirected) { $null = Read-Host 'Enter 키를 눌러 닫으세요' }
    exit 1
}
