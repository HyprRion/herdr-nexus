#requires -Version 7.2
[CmdletBinding(SupportsShouldProcess)]
param([string]$AppHome = $(if ($env:HERDR_APP_HOME) {$env:HERDR_APP_HOME} else {Join-Path $HOME '.config\herdr-app'}),[switch]$SkipKeys)
$ErrorActionPreference = 'Stop'
$AppHome = [IO.Path]::GetFullPath($AppHome)
$layout = 'layouts\herdr-nexus.json'
if (!(Test-Path -LiteralPath (Join-Path $AppHome $layout))) { throw 'Nexus layout not found.' }
$cli = Get-Command herdr-app.exe -ErrorAction SilentlyContinue
$exe = if ($cli) {$cli.Source} else {"$env:LOCALAPPDATA\Programs\herdr-app\herdr-app.exe"}
$previous = $env:HERDR_APP_HOME
try {
  $env:HERDR_APP_HOME = $AppHome
  $state = & $exe status | ConvertFrom-Json
  if (!$state.layout -or $state.layout -eq 'herdr-nexus') {throw 'Open Herdr and switch to another layout first.'}
} finally { $env:HERDR_APP_HOME = $previous }
$keys = Join-Path $AppHome 'keys.json'
$changed = $false
if (!$SkipKeys -and (Test-Path -LiteralPath $keys)) {
  $before = [IO.File]::ReadAllText($keys)
  $current = $before | ConvertFrom-Json -AsHashtable
  $extra = Get-Content "$PSScriptRoot\keys.json" -Raw | ConvertFrom-Json -AsHashtable
  foreach ($group in $extra.Keys) {
    if (!$current.Contains($group)) {continue}
    foreach ($key in $extra[$group].Keys) {
      if ($current[$group][$key] -ceq $extra[$group][$key]) { $current[$group].Remove($key); $changed = $true }
    }
    if (!$current[$group].Count) { $current.Remove($group) }
  }
}
$archive = Join-Path $AppHome ('backups\nexus-removed-' + [guid]::NewGuid().ToString('N'))
if (!$PSCmdlet.ShouldProcess($AppHome, "Move the Nexus layout and its mods to $archive")) {return}
[IO.Directory]::CreateDirectory("$archive\mods") | Out-Null
[IO.Directory]::CreateDirectory("$archive\layouts") | Out-Null
if ($changed) {
  [IO.File]::Copy($keys,"$archive\keys.before.json")
  [IO.File]::WriteAllText("$archive\keys.next", ($current | ConvertTo-Json -Depth 80))
  if ([IO.File]::ReadAllText($keys) -cne $before) { throw 'Keys changed. Retry.' }
  [IO.File]::Move("$archive\keys.next",$keys,$true)
}
[IO.File]::Move((Join-Path $AppHome $layout),(Join-Path $archive $layout))
foreach ($item in Get-ChildItem "$PSScriptRoot\mods" -Directory -Filter 'nexus-*') {
  $dir = Join-Path "$AppHome\mods" $item.Name
  if (Test-Path -LiteralPath $dir) { [IO.Directory]::Move($dir,(Join-Path "$archive\mods" $item.Name)) }
}
"Archived in $archive. Optional external hooks and terminal sessions are untouched."
