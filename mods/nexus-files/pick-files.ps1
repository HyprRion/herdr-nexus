# Herdr Nexus distribution (HyprRion): adapted for the Nexus layout. See THIRD-PARTY-NOTICES.md.
$Mode = $env:HERDR_PICK_MODE
$Suggestion = $env:HERDR_PICK_SUGGESTION
if ($Mode -notin 'open','save','folder') { throw 'Unknown file dialog mode.' }
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Windows.Forms

$owner = [Windows.Forms.Form]::new()
$owner.TopMost = $true
$owner.ShowInTaskbar = $false
$owner.Opacity = 0
$owner.Show()
try {
    if ($Mode -eq 'open') {
        $dialog = [Windows.Forms.OpenFileDialog]::new()
        $dialog.Title = $env:HERDR_PICK_TITLE
        $dialog.Multiselect = $true
        $dialog.CheckFileExists = $true
    } elseif ($Mode -eq 'folder') {
        $dialog = [Windows.Forms.FolderBrowserDialog]::new()
        $dialog.Description = $env:HERDR_PICK_TITLE
        $dialog.ShowNewFolderButton = $true
    } else {
        $dialog = [Windows.Forms.SaveFileDialog]::new()
        $dialog.Title = $env:HERDR_PICK_TITLE
        $dialog.FileName = $Suggestion
        $dialog.OverwritePrompt = $false
        $dialog.AddExtension = $false
    }
    try {
        $accepted = $dialog.ShowDialog($owner) -eq [Windows.Forms.DialogResult]::OK
        if ($Mode -eq 'open') {
            $data = if ($accepted) { $dialog.FileNames } else { $null }
            [Console]::WriteLine((ConvertTo-Json -Compress -InputObject @($data | Where-Object { $_ })))
        } elseif ($Mode -eq 'folder') {
            $data = if ($accepted) { $dialog.SelectedPath } else { '' }
            [Console]::WriteLine((ConvertTo-Json -Compress -InputObject $data))
        } else {
            $data = if ($accepted) { $dialog.FileName } else { '' }
            [Console]::WriteLine((ConvertTo-Json -Compress -InputObject $data))
        }
    } finally {
        $dialog.Dispose()
    }
} finally {
    $owner.Dispose()
}