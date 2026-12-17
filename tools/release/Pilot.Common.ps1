$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$pilotUtf8 = [System.Text.UTF8Encoding]::new($false, $true)
$pluginFiles = @('main.js', 'manifest.json', 'styles.css')

function Assert-PlainPath([string] $Path, [bool] $Directory) {
    $item = Get-Item -LiteralPath $Path -Force
    if ($item.PSIsContainer -ne $Directory -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "일반 파일 또는 폴더가 필요합니다. 경로를 확인하세요. $Path"
    }
    $parent = [IO.Path]::GetDirectoryName($item.FullName)
    if ($parent) { Assert-PlainPath $parent $true }
}

function Assert-PlainTree([string] $Path) {
    Assert-PlainPath $Path $true
    foreach ($item in Get-ChildItem -LiteralPath $Path -Force) {
        Assert-PlainPath $item.FullName $item.PSIsContainer
        if ($item.PSIsContainer) { Assert-PlainTree $item.FullName }
    }
}

function Read-PilotJson([string] $Path) {
    Assert-PlainPath $Path $false
    [IO.File]::ReadAllText($Path, $pilotUtf8) | ConvertFrom-Json
}

function Get-PilotPlugin([string] $Root) {
    $plugin = Join-Path $Root 'MI-Vault\.obsidian\plugins\mi-planner'
    Assert-PlainPath $plugin $true
    $manifest = Read-PilotJson (Join-Path $plugin 'manifest.json')
    if ($manifest.id -cne 'mi-planner' -or $manifest.version -cnotmatch '^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-beta)?$') {
        throw 'MI-Planner 플러그인 또는 버전을 확인하세요.'
    }
    [pscustomobject] @{ Path = $plugin; Version = [string] $manifest.version; Numeric = [version] ($manifest.version -replace '-beta$', ''); Beta = $manifest.version.EndsWith('-beta') }
}

function Enter-PilotLock([string] $Root) {
    $provider = [Security.Cryptography.SHA256]::Create()
    try { $id = [BitConverter]::ToString($provider.ComputeHash($pilotUtf8.GetBytes($Root.ToUpperInvariant()))) }
    finally { $provider.Dispose() }
    $lock = [Threading.Mutex]::new($false, "Local\MI-Planner-$id")
    try {
        try { $entered = $lock.WaitOne(0) }
        catch [Threading.AbandonedMutexException] { $entered = $true }
        if (!$entered) { throw '이 설치에서 실행 또는 업데이트가 진행 중입니다. 종료한 뒤 다시 시도하세요.' }
        return $lock
    } catch {
        $lock.Dispose()
        throw
    }
}

function Assert-ObsidianClosed {
    if (Get-Process -Name Obsidian -ErrorAction SilentlyContinue) {
        throw '실행 중인 Obsidian을 모두 종료한 뒤 다시 시도하세요.'
    }
}

function Get-ObsidianProtocolCommand {
    [Microsoft.Win32.Registry]::GetValue('HKEY_CLASSES_ROOT\obsidian\shell\open\command', '', $null)
}

function Get-ObsidianProtocolExecutable {
    $command = Get-ObsidianProtocolCommand
    if ($command -match '^\s*"(?<exe>[A-Z]:\\[^"]+\\Obsidian\.exe)"(?:\s|$)' -or
        $command -match '^\s*(?<exe>[A-Z]:\\[^\s"]+\\Obsidian\.exe)(?:\s|$)') {
        return $Matches.exe
    }
}

function Get-ObsidianExecutable {
    $candidates = @(
        $env:MI_OBSIDIAN_EXE
        if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA 'Programs\Obsidian\Obsidian.exe' }
        if ($env:ProgramFiles) { Join-Path $env:ProgramFiles 'Obsidian\Obsidian.exe' }
    )
    foreach ($path in $candidates) {
        if ($path -match '^[A-Z]:[\\/].+\.exe$' -and [IO.File]::Exists($path)) {
            return [IO.Path]::GetFullPath($path)
        }
    }
    $path = Get-ObsidianProtocolExecutable
    if ($path -and [IO.File]::Exists($path)) { return $path }
    throw 'Obsidian을 찾지 못했으니 공식 사이트(obsidian.md/download)에서 Windows용 Obsidian을 설치하세요.'
}

function Register-PilotVault([string] $Vault) {
    if (Get-Process -Name Obsidian -ErrorAction SilentlyContinue) { return $false }
    if (!$env:APPDATA) { throw '사용자 설정 경로가 없습니다. Windows 계정을 확인하세요.' }
    $directory = Join-Path $env:APPDATA 'obsidian'
    $null = [IO.Directory]::CreateDirectory($directory)
    Assert-PlainPath $directory $true
    $registry = Join-Path $directory 'obsidian.json'
    $lock = Enter-PilotLock $directory
    try {
        Add-Type -AssemblyName System.Web.Extensions
        $json = [Web.Script.Serialization.JavaScriptSerializer]::new()
        $prior = Test-Path -LiteralPath $registry
        $registration = @{}
        if ($prior) {
            Assert-PlainPath $registry $false
            $original = [IO.File]::ReadAllText($registry, $pilotUtf8)
            try { $registration = $json.DeserializeObject($original) }
            catch { throw 'obsidian.json을 읽지 못했습니다. 설정 파일을 확인한 뒤 다시 시도하세요.' }
        }
        if ($registration -isnot [Collections.IDictionary] -or
            ($registration.ContainsKey('vaults') -and $registration['vaults'] -isnot [Collections.IDictionary])) {
            throw 'obsidian.json의 볼트 목록 형식이 잘못됐습니다. 설정 파일을 확인하세요.'
        }
        if (!$registration.ContainsKey('vaults')) { $registration['vaults'] = @{} }
        $vaults = $registration['vaults']
        $entry = $null
        foreach ($value in $vaults.Values) {
            if ($value -isnot [Collections.IDictionary] -or $value['path'] -isnot [string]) {
                throw 'obsidian.json에 잘못된 볼트 경로가 있습니다. 등록된 볼트를 확인하세요.'
            }
            if ($value['path'].Replace('/', '\').TrimEnd('\') -eq $Vault) { $entry = $value }
        }
        if ($null -eq $entry) {
            $entry = @{ path = $Vault }
            $vaults[[guid]::NewGuid().ToString('N').Substring(0, 16)] = $entry
        }
        $entry['open'] = $true
        $entry['ts'] = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $pending = Join-Path $directory ('.mi-registration-' + [guid]::NewGuid().ToString('N'))
        [IO.File]::WriteAllText($pending, $json.Serialize($registration), $pilotUtf8)
        try {
            # The running app owns its registry. Hand off through the URI if it started meanwhile.
            if (Get-Process -Name Obsidian -ErrorAction SilentlyContinue) { return $false }
            if ($prior) {
                if ([IO.File]::ReadAllText($registry, $pilotUtf8) -cne $original) {
                    throw 'Obsidian 설정이 변경됐습니다. 잠시 후 다시 실행하세요.'
                }
                [IO.File]::Replace($pending, $registry, "$registry.mi-backup")
            } else { [IO.File]::Move($pending, $registry) }
            return $true
        } finally {
            if ([IO.File]::Exists($pending)) { [IO.File]::Delete($pending) }
        }
    } finally {
        $lock.ReleaseMutex()
        $lock.Dispose()
    }
}

function Assert-PilotPayload([string] $Plugin, $Release) {
    foreach ($name in $pluginFiles) {
        $path = Join-Path $Plugin $name
        Assert-PlainPath $path $false
        $file = [IO.File]::OpenRead($path)
        $provider = [Security.Cryptography.SHA256]::Create()
        try { $hash = [BitConverter]::ToString($provider.ComputeHash($file)).Replace('-', '') }
        finally {
            $provider.Dispose()
            $file.Dispose()
        }
        if ($hash -ne $Release.plugin.$name) { throw "배포 파일 해시가 다릅니다. ZIP을 다시 푸세요. $name" }
    }
}

function Install-PilotStage([string] $Installed, [string] $Stage, [string] $Backup) {
    [IO.Directory]::Move($Installed, $Backup)
    try {
        [IO.Directory]::Move($Stage, $Installed)
    } catch {
        $installError = $_.Exception.Message
        try { [IO.Directory]::Move($Backup, $Installed) }
        catch { throw "교체와 복원이 중단됐습니다. 기존 폴더를 $Backup 에서 $Installed 로 복원하세요. $installError / $($_.Exception.Message)" }
        throw "교체가 중단되어 기존 플러그인을 복원했습니다. 파일 잠금을 해제한 뒤 다시 시도하세요. $installError"
    }
}
