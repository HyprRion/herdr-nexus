# Herdr Nexus

[简体中文](README.zh-CN.md) · [License scope](LICENSE-SCOPE.md) · [Install](docs/INSTALL.md) · [Licenses](THIRD-PARTY-NOTICES.md) · [Release review](docs/RELEASE-REVIEW.md)

A Herdr Desktop layout for ultrawide displays, parallel coding agents and SSH workspaces. A community project maintained by HyprRion.

![Herdr Nexus](preview.png)

Click the orange Git icon at the bottom left to open Git Graph. Select Working Tree to see added (green A), modified (orange M), deleted (red D) and conflicted (pink U) files.

The preview is a reconstruction with sample data. It is not a screenshot of a completed installation.

## Features

- A workspace and Agent sidebar with status indicators and machine grouping.
- Parallel Agent panes, each with its own session header and native rename, history and compact actions.
- Sidebar tools for terminal cards, files, Markdown, editing, Changes and Git Graph.
- Pinned spaces, equal pane widths and Agent launch buttons that follow the workspace machine.
- Copy paths for local and SSH files. Windows import and SFTP transfers.
- Model and token usage when the required Agent integration is configured.
- Bundled Noto CJK UI font and rounded Agent launcher icons with license notices.

## Install on Windows

Requires PowerShell 7.2+, Herdr Desktop, Git and Node.js. Load checks used App 0.1.21. Other App versions and non-Windows clients need separate verification.

```powershell
.\install.ps1 -WhatIf
.\install.ps1
herdr-app do layout.switch --name herdr-nexus
```

Existing Nexus component names are refused. New key sections are merged, with a backup. The installer leaves activation to you.

Optional flags include `-ClaudePaste` to compile the local clipboard helper and `-TerminalFont` to download the original terminal font with a pinned checksum. The font is fetched from its author, not redistributed here, because its embedded OFL notice differs from its repository wording.

Agent hooks and SSH readers are optional manual setup. See [the install guide](docs/INSTALL.md).

## Scope

Headers belong to panes inside Herdr tabs. Context data depends on each CLI and may be unavailable. SSH file transfers require direct aliases. Local Antigravity database watching is local only. Revive restoration is a separate upstream installation.

This package contains no workspace history, credentials, SSH configuration or user sessions. The first distribution has passed isolated Mod load checks. Interactive installation and remote transfers on a recipient machine remain unverified. See [release review](docs/RELEASE-REVIEW.md).

## Remove

Switch to another layout before running `.\uninstall.ps1`. It archives Nexus files and removes only unchanged package key bindings. Hooks and live terminals are left intact.

## License

Starting with v0.1.2, new original contributions owned by HyprRion are source-available under [MITNC-1.0](LICENSE-MITNC-1.0). Section 2 excludes Anthropic and other defined parties. Independent users may choose their own tools for their own non-Anthropic purposes. Earlier Apache-2.0 grants and [third-party licenses](THIRD-PARTY-NOTICES.md) remain intact. See [license scope](LICENSE-SCOPE.md).
