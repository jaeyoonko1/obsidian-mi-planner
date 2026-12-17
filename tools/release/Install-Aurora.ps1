# The updater stages all UI assets before changing the existing installation.
function Install-AuroraStage {
    $relative = 'MI-Vault\.obsidian'
    $prefs = Join-Path $root "$relative\appearance.json"
    $appearance = Read-PilotJson $prefs
    $themes = Join-Path $root "$relative\themes"
    Assert-PlainPath $themes $true
    $theme = Join-Path $themes 'MI Aurora'
    $nextTheme = Join-Path $transaction 'incoming-theme'
    $oldTheme = Join-Path $transaction 'MI Aurora'
    $oldPrefs = Join-Path $transaction 'appearance.json'
    $nextPrefs = Join-Path $transaction 'next-appearance.json'
    $null = [IO.Directory]::CreateDirectory($nextTheme)
    foreach ($name in @('theme.css','manifest.json')) {
        $from = Join-Path $sourceRoot "$relative\themes\MI Aurora\$name"
        Assert-PlainPath $from $false
        $to = Join-Path $nextTheme $name
        Copy-Item -LiteralPath $from -Destination $to
        $provider = [Security.Cryptography.SHA256]::Create()
        try { $hash = [BitConverter]::ToString($provider.ComputeHash([IO.File]::ReadAllBytes($to))).Replace('-', '') }
        finally { $provider.Dispose() }
        if ($hash -ne $release.aurora.$name) {
            throw 'MI Aurora 테마 해시가 다릅니다. ZIP을 다시 푸세요.'
        }
    }
    $useDefault = $appearance.PSObject.Properties['cssTheme'] -and $appearance.cssTheme -ceq 'MI Graphite'
    if ($useDefault) {
        $appearance.cssTheme = 'MI Aurora'
        [IO.File]::WriteAllText($nextPrefs, ($appearance | ConvertTo-Json -Depth 100), $pilotUtf8)
    }
    $installedTheme = $false
    try {
        if (Test-Path -LiteralPath $theme) {
            Assert-PlainTree $theme
            [IO.Directory]::Move($theme, $oldTheme)
        }
        [IO.Directory]::Move($nextTheme, $theme)
        $installedTheme = $true
        if ($useDefault) { [IO.File]::Replace($nextPrefs, $prefs, $oldPrefs) }
        Install-PilotStage $installed.Path $stage $backup
    } catch {
        if ([IO.File]::Exists($oldPrefs)) { [IO.File]::Replace($oldPrefs, $prefs, $nextPrefs) }
        if ($installedTheme) { [IO.Directory]::Move($theme, $nextTheme) }
        if ([IO.Directory]::Exists($oldTheme)) { [IO.Directory]::Move($oldTheme, $theme) }
        throw
    }
}
