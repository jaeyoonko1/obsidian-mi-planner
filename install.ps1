param(
    [string]$Vault = $env:MI_VAULT,
    [string]$Source = $env:MI_SOURCE
)

# Keep preferences and helper functions local when invoked via irm | iex.
& {
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'
    $utf8 = [Text.UTF8Encoding]::new($false, $true)
    # The release packager escapes these messages for charset-less HTTP responses.
    $msg = ConvertFrom-StringData @'
Extract = 먼저 압축을 푸세요 / Extract the ZIP first
Download = 회사 네트워크가 다운로드를 막았을 수 있어요. 브라우저로 https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest 에서 MI-Planner-<버전>.zip 을 받아 압축을 풀고 install.cmd 를 더블클릭하세요.\nYour company network may have blocked the download. In your browser, open https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest and download MI-Planner-<version>.zip, extract it and double-click install.cmd.
NoVault = 볼트가 없습니다. Obsidian에서 볼트를 만들거나 한 번 연 뒤 다시 실행하세요.\nNo vaults found. Create or open a vault in Obsidian, then run the installer again.
Prompt = 설치할 볼트 번호를 입력하고 Enter를 누르세요.\nEnter the vault number and press Enter
InvalidChoice = 목록에 없는 번호입니다. 다시 실행해 목록에 있는 번호를 입력하세요.\nThat number is not on the list. Run the installer again and enter a number from the list.
InvalidChecksums = checksums.txt 형식이 올바르지 않습니다. 설치 파일을 다시 받으세요.\nInvalid checksums.txt format. Download the release files again.
Mismatch = {0} SHA-256 검증에 실패했습니다. 같은 릴리스의 파일을 다시 받으세요.\n{0} failed the SHA-256 check. Download the files from the same release again.
Manifest = 플러그인 또는 테마 정보가 다릅니다. MI-Planner 릴리스를 확인하세요.\nThe plugin or theme details do not match. Check the MI-Planner release.
InvalidList = community-plugins.json 형식이 잘못됐습니다. 플러그인 ID 배열로 복구한 뒤 다시 실행하세요.\nInvalid community-plugins.json. Restore the array of plugin IDs and run the installer again.
Link = {0} 경로가 링크입니다. 실제 폴더와 파일을 확인하세요.\n{0} is a link. Check the original folders and files.
Conflict = community-plugins.json이 변경됐습니다. Obsidian을 닫고 다시 실행하세요.\ncommunity-plugins.json changed. Close Obsidian and run the installer again.
Recovery = 복원이 중단됐습니다. {0} 경로를 확인하세요.\nRecovery stopped. Check {0}.\n{1} / {2}
Rollback = 설치 변경을 되돌렸습니다. Obsidian을 닫고 community-plugins.json과 폴더 권한을 확인하세요.\nInstallation changes were undone. Close Obsidian and check community-plugins.json and folder permissions.\n{0}
Restart = Obsidian을 다시 열고 커뮤니티 플러그인과 MI-Planner를 켜세요.\nReopen Obsidian and turn on community plugins and MI-Planner.
Open = Obsidian에서 볼트를 열고 커뮤니티 플러그인과 MI-Planner를 켜세요.\nOpen your vault in Obsidian and turn on community plugins and MI-Planner.
Complete = MI-Planner {0} 설치 완료\nInstallation complete for MI-Planner {0}\n{1}
Error = MI-Planner 설치 오류입니다. 볼트와 설치 파일을 확인하세요.\nMI-Planner installation failed. Check your vault and the installation files.\n{0}
'@
    # Explorer can launch a single file from a temporary archive directory.
    if ($PSScriptRoot -match '\.zip(?:[.\\/]|$)') {
        foreach ($temp in @($env:TEMP, [IO.Path]::GetTempPath())) {
            if ($temp -and $PSScriptRoot.StartsWith($temp.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) {
                Write-Host $msg.Extract
                exit 1
            }
        }
    }
    if (-not $Source -and $PSScriptRoot -and
        [IO.File]::Exists((Join-Path $PSScriptRoot 'main.js')) -and
        [IO.File]::Exists((Join-Path $PSScriptRoot 'checksums.txt'))) {
        $Source = $PSScriptRoot
    }
    if (-not $Source) {
        $Source = 'https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest/download/'
    }

    function Find-MiVault {
        if ($Vault) {
            $candidate = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Vault)
        } else {
            $candidate = (Get-Location).ProviderPath
        }
        if ([IO.Directory]::Exists((Join-Path $candidate '.obsidian'))) { return $candidate }

        $choices = @()
        if ($env:APPDATA) {
            $registry = Join-Path $env:APPDATA 'obsidian\obsidian.json'
            if ([IO.File]::Exists($registry)) {
                $settings = ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($registry, $utf8))
                foreach ($item in $settings.vaults.PSObject.Properties) {
                    $path = $item.Value.path
                    if ($path -and [IO.Directory]::Exists((Join-Path $path '.obsidian'))) {
                        $choices += $path
                    }
                }
            }
        }
        if (-not $choices.Count) {
            throw $msg.NoVault
        }
        for ($i = 0; $i -lt $choices.Count; $i++) {
            $name = Split-Path -Leaf $choices[$i]
            Write-Host ("  {0}) {1}  ({2})" -f ($i + 1), $name, $choices[$i])
        }
        $number = 0
        Write-Host ($msg.Prompt + ": ") -NoNewline
        $answer = Read-Host
        if (-not [int]::TryParse($answer, [ref]$number) -or $number -lt 1 -or $number -gt $choices.Count) {
            throw $msg.InvalidChoice
        }
        return $choices[$number - 1]
    }

    function Get-MiRelease([string]$Directory) {
        $names = 'main.js', 'manifest.json', 'styles.css', 'theme.css', 'theme-manifest.json'
        $remote = $Source -match '^https?://'
        $previousTls = [Net.ServicePointManager]::SecurityProtocol
        try {
            if ($remote) {
                $proxy = [Net.WebRequest]::DefaultWebProxy
                if ($proxy) {
                    $previousCredentials = $proxy.Credentials
                    $proxy.Credentials = [Net.CredentialCache]::DefaultNetworkCredentials
                }
                [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
            } else {
                $local = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Source)
            }
            foreach ($name in @('checksums.txt') + $names) {
                $file = Join-Path $Directory $name
                if ($remote) {
                    try {
                        Invoke-WebRequest -UseBasicParsing -Uri ($Source.TrimEnd('/') + '/' + $name) -OutFile $file
                    } catch {
                        Write-Host $msg.Download
                        throw
                    }
                } else {
                    [IO.File]::Copy((Join-Path $local $name), $file)
                }
            }
        } finally {
            if ($remote) {
                [Net.ServicePointManager]::SecurityProtocol = $previousTls
                if ($proxy) { $proxy.Credentials = $previousCredentials }
            }
        }

        $hashes = @{}
        foreach ($line in [IO.File]::ReadAllLines((Join-Path $Directory 'checksums.txt'), $utf8)) {
            if ($line -notmatch '^([a-fA-F0-9]{64}) [ *](.+)$' -or $hashes.ContainsKey($Matches[2])) {
                throw $msg.InvalidChecksums
            }
            $hashes[$Matches[2]] = $Matches[1]
        }
        foreach ($name in $names) {
            $hash = (Get-FileHash -LiteralPath (Join-Path $Directory $name) -Algorithm SHA256).Hash
            if (-not $hash -or $hash -ne $hashes[$name]) {
                throw ($msg.Mismatch -f $name)
            }
        }
        $plugin = ConvertFrom-Json -InputObject ([IO.File]::ReadAllText((Join-Path $Directory 'manifest.json'), $utf8))
        $theme = ConvertFrom-Json -InputObject ([IO.File]::ReadAllText((Join-Path $Directory 'theme-manifest.json'), $utf8))
        if ($plugin.id -cne 'mi-planner' -or -not $plugin.version -or $theme.name -cne 'MI Aurora') {
            throw $msg.Manifest
        }
        return $plugin.version
    }

    function Get-MiPluginList([string]$Text) {
        # Wrapping the array prevents PowerShell 5.1 from unrolling a single item.
        $plugins = (ConvertFrom-Json -InputObject ('{"ids":' + $Text + '}')).ids
        if ($plugins -isnot [array] -or $Text -notmatch '(?s)^\s*\[.*\]\s*$') {
            throw $msg.InvalidList
        }
        $items = @()
        $found = $false
        foreach ($id in $plugins) {
            if ($id -isnot [string]) { throw $msg.InvalidList }
            if ($id -ceq 'mi-planner') {
                if ($found) { continue }
                $found = $true
            }
            $items += (ConvertTo-Json -InputObject $id -Compress)
        }
        if ($found -and $items.Count -eq $plugins.Count) { return $Text }
        if (-not $found) { $items += '"mi-planner"' }

        # Preserve indentation, line endings, compact arrays and trailing whitespace.
        $layout = [regex]::Match($Text, '(?s)^(\s*\[)(\s*).*?(\s*\]\s*)$')
        $indent = $layout.Groups[2].Value
        $end = $layout.Groups[3].Value
        if (-not $plugins.Count -and $indent.Contains("`n")) {
            $end = $indent + $end
            $indent += '  '
        }
        $separator = if ($indent.Contains("`n")) { ',' + $indent }
                     elseif ($Text -match ',\s+' -or $indent) { ', ' } else { ',' }
        return $layout.Groups[1].Value + $indent + ($items -join $separator) + $end
    }

    function Assert-MiPath([string]$Path) {
        if (Test-Path -LiteralPath $Path) {
            if ([IO.File]::GetAttributes($Path) -band [IO.FileAttributes]::ReparsePoint) {
                throw ($msg.Link -f $Path)
            }
        }
    }

    function Install-MiRelease([string]$Config, [string]$Download) {
        $plugins = Join-Path $Config 'plugins'
        $themes = Join-Path $Config 'themes'
        $plugin = Join-Path $plugins 'mi-planner'
        $theme = Join-Path $themes 'MI Aurora'
        $list = Join-Path $Config 'community-plugins.json'
        $data = Join-Path $plugin 'data.json'
        foreach ($path in @($Config, $plugins, $themes, $plugin, $theme, $list, $data)) {
            Assert-MiPath $path
        }

        $exists = [IO.File]::Exists($list)
        $original = if ($exists) { [IO.File]::ReadAllText($list, $utf8) } else { "[`n]" }
        $updated = Get-MiPluginList $original
        $stage = Join-Path $Config ('.mi-install-' + [Guid]::NewGuid().ToString('N'))
        $newPlugin = Join-Path $stage 'mi-planner'
        $newTheme = Join-Path $stage 'MI Aurora'
        $newList = Join-Path $stage 'community-plugins.json'
        $backup = Join-Path $plugins ('.mi-planner-backup-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
        $created = [Collections.Stack]::new()
        $moves = [Collections.Stack]::new()

        function Move-MiDirectory([string]$From, [string]$To) {
            [IO.Directory]::Move($From, $To)
            $moves.Push(@($From, $To))
        }

        $null = [IO.Directory]::CreateDirectory($stage)
        try {
            $null = [IO.Directory]::CreateDirectory($newPlugin)
            $null = [IO.Directory]::CreateDirectory($newTheme)
            foreach ($name in @('main.js', 'manifest.json', 'styles.css')) {
                [IO.File]::Copy((Join-Path $Download $name), (Join-Path $newPlugin $name))
            }
            [IO.File]::Copy((Join-Path $Download 'theme.css'), (Join-Path $newTheme 'theme.css'))
            [IO.File]::Copy((Join-Path $Download 'theme-manifest.json'), (Join-Path $newTheme 'manifest.json'))
            if ([IO.File]::Exists($data)) { [IO.File]::Copy($data, (Join-Path $newPlugin 'data.json')) }
            [IO.File]::WriteAllText($newList, $updated, $utf8)

            foreach ($dir in @($plugins, $themes)) {
                if (-not [IO.Directory]::Exists($dir)) {
                    $null = [IO.Directory]::CreateDirectory($dir)
                    $created.Push($dir)
                }
            }
            if ([IO.Directory]::Exists($plugin) -or [IO.Directory]::Exists($theme)) {
                $null = New-Item -Path $backup -ItemType Directory
                $created.Push($backup)
                foreach ($old in @($plugin, $theme)) {
                    if ([IO.Directory]::Exists($old)) {
                        Move-MiDirectory $old (Join-Path $backup ([IO.Path]::GetFileName($old)))
                    }
                }
            }
            Move-MiDirectory $newPlugin $plugin
            Move-MiDirectory $newTheme $theme

            # Commit the plugin list last, so earlier failures leave it untouched.
            if ($exists) {
                if ([IO.File]::ReadAllText($list, $utf8) -cne $original) {
                    throw $msg.Conflict
                }
                [IO.File]::Replace($newList, $list, (Join-Path $stage 'previous.json'))
            } else {
                [IO.File]::Move($newList, $list)
            }
        } catch {
            $reason = $_.Exception.Message
            $failures = @()
            foreach ($move in $moves) {
                try { [IO.Directory]::Move($move[1], $move[0]) }
                catch { $failures += $_.Exception.Message }
            }
            foreach ($dir in $created) {
                try { [IO.Directory]::Delete($dir) }
                catch { $failures += $_.Exception.Message }
            }
            if ($failures.Count) {
                throw ($msg.Recovery -f $backup, $reason, ($failures -join ' / '))
            }
            throw ($msg.Rollback -f $reason)
        } finally {
            [IO.Directory]::Delete($stage, $true)
        }
    }

    try {
        $target = Find-MiVault
        $download = Join-Path ([IO.Path]::GetTempPath()) ('mi-release-' + [Guid]::NewGuid().ToString('N'))
        $null = [IO.Directory]::CreateDirectory($download)
        try {
            $version = Get-MiRelease $download
            $config = Join-Path $target '.obsidian'
            Install-MiRelease $config $download
        } finally {
            [IO.Directory]::Delete($download, $true)
        }
        if (Get-Process -Name Obsidian -ErrorAction SilentlyContinue) {
            Write-Host $msg.Restart
        } else {
            Write-Host $msg.Open
        }
        Write-Host ($msg.Complete -f $version, (Join-Path $config 'plugins\mi-planner'))
    } catch {
        throw ($msg.Error -f $_.Exception.Message)
    }
}
