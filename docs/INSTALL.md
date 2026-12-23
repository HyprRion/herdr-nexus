# Install / 安装与集成

## 1. Before installing / 安装前

Windows + PowerShell 7.2 or later. Start Herdr Desktop once and locate its actual home. The default is `~/.config/herdr-app`, unless HERDR_APP_HOME is set. Install Git and Node.js (22.13+ recommended). The Herdr CLI and hc should be on PATH.

先打开一次 Herdr 桌面端。检查安装包里的 PowerShell、JavaScript 和命令行工具。Mod 在本机执行，能读写所选项目、通过 hc 调用目标设备、执行 Git 命令和访问剪贴板。只有你选择相关功能时才应对仓库、会话和远端进行实际操作。Git Graph 自带提交、推送、远程仓库、OpenCode 和可选后台工作流入口，使用前请查看相应命令。

Herdr Mods are trusted local code. They can inspect projects and Agent status, read local context snapshots, use Git, call hc and run commands on selected machines. Some Git Graph actions use gh, OpenCode or network access. File transfers use SFTP, and optional font installation connects to GitHub. Review these capabilities before installing.

## 2. Choose one installation command / 选择一条安装命令

In PowerShell 7, first preview the changes with `.\install.ps1 -WhatIf`. This only reports installation intent. It is not a complete execution test.

```powershell
# Basic / 基础安装
.\install.ps1

# Or choose optional features on first install / 或在首装时选配
.\install.ps1 -TerminalFont -ClaudePaste

# Or keep your keys.json byte-for-byte / 或完全跳过按键文件
.\install.ps1 -SkipKeys
```

脚本不会替换同名布局或目录。正常安装会新增 layout:herdr-nexus 和 mod:nexus-editor 两个快捷键区段，并在 backups 下保留原 keys.json。PowerShell 会重新排版 JSON。若使用手写注释、特殊按键方案或已有同名区段，使用 -SkipKeys 后手动合并。Herdr 的终端按键区段优先于布局区段，Windows 或第三方软件也可能占用 Alt+Space。

Activate only after reviewing the result / 选好切换时机后执行：

```powershell
herdr-app do layout.switch --name herdr-nexus
herdr-app status
```

The layout picker can switch back. Keep the source directory for uninstallation.

### Optional features / 可选功能

- `-TerminalFont` downloads the unmodified Regular file from the author's v1.3 release into this Mod's fonts folder. SHA-256 is checked before installation. Review the [upstream terms](https://github.com/lvbibir/JetBrainsLxgwNerdMono/tree/v1.3) first. Nothing is installed system-wide. Without this flag Herdr uses an existing copy or its own fallback. Noto Sans CJK SC is already bundled.
- `-ClaudePaste` compiles ClipboardPng.cs locally using the Windows .NET Framework compiler. The helper writes pasted PNGs under %TEMP%/Herdr-Claude-Paste and cleans its own older temporary images on later successful saves. It is disabled by default. The helper inserts a path without pressing Enter.
- 四个白底圆角图标用于启动栏、分屏和 Agent 列表。它们仅由 Nexus 布局引用，不更改 programs.json 或用户已有的 Agent 启动参数。
- For an appearance close to the original, optionally set zoom 1.1, pane_scrollbars false and font_ligatures false in your own settings. The installer does not edit settings.json or programs.json.

## 3. Agent context / 上下文

No API keys, launcher overrides or external hooks are installed by the basic package. Start with one Agent. The script is located at `<Herdr home>/mods/nexus-pane/context.mjs`. Choose the path on the machine running the Agent. Keep the path quoted when it contains spaces. Run external setup only after reviewing it and backing up existing hooks.

- **Claude Code:** use the status line command `node "<absolute-path>/context.mjs" claude-statusline`. The helper also supports `node "<absolute-path>/context.mjs" install-claude` for an empty status line and refuses to replace a different command. If you use an existing status line, integrate the JSON input with it instead. Restore the previous settings before removing Nexus.
- **Antigravity:** configure its statusLine command as `node "<absolute-path>/context.mjs" agy-statusline`. Local snapshots are written below ~/.config/herdr-context. Title lookup uses the local Antigravity conversation_summaries.db read-only. Missing token details display as unknown. No original conversations or database files are in the distribution.
- **Codex:** this reader uses a revive.session label. Configure Revive separately for your CLI version if needed. The optional `codex-transcript-hook` mode consumes a JSON event with session_id and transcript_path and records the transcript path locally. The reader can fall back to the local session archives. A CLI with different events may not provide a count.
- **OpenCode:** the optional TUI plugin is in integrations/opencode/herdr-context. Review it and place that folder under the receiving user's OpenCode plugins directory if supported by the installed version. Do not overwrite another plugin of the same name. It uses the TUI session route and message API.
- **Revive:** install [the upstream Mod](https://github.com/dmazlum/herdr-revive) and follow its setup for the desired Agent. Only three UI symbols from Revive are bundled. No existing restoration settings are imported.

## 4. SSH

Connect each machine through your own Herdr setup. For SSH reads the renderer expects Node and `~/.config/herdr-context/context.mjs` on the target. Install the reader and matching CLI integrations separately on that machine. Do not copy histories or snapshots between machines. The local title watcher does not watch remote disks.

文件上传、下载要求可批量连接的直连 SSH 别名和 Windows OpenSSH sftp.exe。经跳板中转的 Herdr 目标不一定适用。远端文本保存依赖 Unix 工具（包括 flock、sha256sum）及写权限，保存前会在远端 ~/.config/herdr-app/remote-save-backups/ 留存上一版。先使用不含重要内容的文件检查自己的环境。

## 5. Remove / 卸载

Save edits. Remove any manual agent settings that point to this package, unpin Nexus-only placeholders and switch away from herdr-nexus. Then run `.\uninstall.ps1 -WhatIf` and `.\uninstall.ps1`. Add `-SkipKeys` if you installed without key changes. The uninstaller archives files under backups and does not kill terminals or erase shared history. To undo a removal, restore the archived layout and Mod folders and merge the archived key sections. Keep third-party license files with any redistributed copy.
