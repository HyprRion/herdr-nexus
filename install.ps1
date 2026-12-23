#requires -Version 7.2
[CmdletBinding(SupportsShouldProcess)]
param(
  [string]$AppHome = $(if ($env:HERDR_APP_HOME) {$env:HERDR_APP_HOME} else {Join-Path $HOME '.config\herdr-app'}),
  [switch]$SkipKeys, [switch]$ClaudePaste, [switch]$TerminalFont
)
$ErrorActionPreference = 'Stop'
if (!$IsWindows) { throw 'This installer targets Windows and PowerShell 7.' }
$AppHome = [IO.Path]::GetFullPath($AppHome)
$layout = 'layouts\herdr-nexus.json'
$dirs = @(Get-ChildItem -LiteralPath "$PSScriptRoot\mods" -Directory -Filter 'nexus-*' | ForEach-Object {"mods\$($_.Name)"})
if ($dirs.Count -ne 12 -or !(Test-Path -LiteralPath "$AppHome\herdr.d.ts")) { throw 'Start Herdr once and use a complete Nexus release.' }
foreach ($rel in @($layout) + $dirs) {
  if (Test-Path -LiteralPath (Join-Path $AppHome $rel)) {throw "Already exists: $rel. Archive or uninstall that copy first."}
}
$keys = Join-Path $AppHome 'keys.json'
$original = if (!$SkipKeys -and (Test-Path -LiteralPath $keys)) { [IO.File]::ReadAllText($keys) }
$bindings = if ($original) {ConvertFrom-Json -InputObject $original -AsHashtable} else {@{}}
$added = @()
if (!$SkipKeys) {
  $extra = Get-Content "$PSScriptRoot\keys.json" -Raw | ConvertFrom-Json -AsHashtable
  foreach ($group in $extra.Keys) {
    if ($bindings.Contains($group)) { throw "Key section $group exists. Use -SkipKeys or merge manually." }
    $bindings[$group] = $extra[$group]
    $added += $group
  }
}
$cli = Get-Command herdr-app.exe -ErrorAction SilentlyContinue
$exe = if ($cli) {$cli.Source} else {"$env:LOCALAPPDATA\Programs\herdr-app\herdr-app.exe"}
if (!(Test-Path -LiteralPath $exe)) { throw 'Cannot find herdr-app.exe.' }
if (!$PSCmdlet.ShouldProcess($AppHome, "Install Herdr Nexus v0.1.0; keys: $added; paste: $ClaudePaste; terminal font: $TerminalFont")) {return}
$save = Join-Path $AppHome ('backups\nexus-' + [guid]::NewGuid().ToString('N'))
$stage = Join-Path $save 'stage'
[IO.Directory]::CreateDirectory($stage) | Out-Null
Copy-Item -LiteralPath "$PSScriptRoot\mods","$PSScriptRoot\layouts" -Destination $stage -Recurse
$doc = Get-Content (Join-Path $stage $layout) -Raw | ConvertFrom-Json -AsHashtable
if ($ClaudePaste) {
  $compiler = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
  $dir = "$stage\mods\nexus-status"
  & $compiler /nologo /target:exe /optimize+ /r:System.Drawing.dll /r:System.Windows.Forms.dll "/out:$dir\ClipboardPng.exe" "$dir\ClipboardPng.cs"
  if ($LASTEXITCODE) {throw 'Unable to compile the clipboard helper.'}
  $doc.children[1].children[-1].content['props'] = @{nexusPaste=$true}
}
if ($TerminalFont) {
  $file = 'JetBrainsLxgwNerdMono-Regular.ttf'
  $target = "$stage\mods\nexus-chrome\fonts\$file"
  Invoke-WebRequest "https://github.com/lvbibir/JetBrainsLxgwNerdMono/releases/download/v1.3/$file" -OutFile $target
  if ((Get-FileHash -LiteralPath $target).Hash -ne '6E9E3BC2201311C09196F4E2682F496AD772ECD90E48FB4799629DF21BC0D5F1') {throw 'Font checksum mismatch.'}
}
[IO.File]::WriteAllText((Join-Path $stage $layout), ($doc | ConvertTo-Json -Depth 64))
foreach ($rel in $dirs) {
  $result = & $exe check (Join-Path $stage $rel) 2>&1 | Out-String
  if ($LASTEXITCODE -ne 0 -or $result -notmatch 'check passed:') {throw "$rel failed: $result"}
}
$installed = @()
try {
  if ($added.Count) {
    if ($null -ne $original) {[IO.File]::Copy($keys,"$save\keys.before.json")}
    [IO.File]::WriteAllText("$save\keys.next", ($bindings | ConvertTo-Json -Depth 80))
  }
  foreach ($rel in $dirs) {
    [IO.Directory]::Move((Join-Path $stage $rel),(Join-Path $AppHome $rel))
    $installed += $rel
  }
  [IO.File]::Move((Join-Path $stage $layout),(Join-Path $AppHome $layout))
  $installed += $layout
  if ($added.Count) {
    $now = if (Test-Path -LiteralPath $keys) { [IO.File]::ReadAllText($keys) }
    if ($now -cne $original) {throw 'Keys changed during installation.'}
    [IO.File]::Move("$save\keys.next",$keys,$true)
  }
} catch {
  foreach ($rel in $installed) {Move-Item -LiteralPath (Join-Path $AppHome $rel) -Destination (Join-Path $stage $rel)}
  throw
}
"Backup: $save"
'Choose herdr-nexus in the layout picker, or run: herdr-app do layout.switch --name herdr-nexus'
