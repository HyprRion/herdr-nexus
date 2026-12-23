# Herdr Nexus

A dark Herdr workspace for parallel Agent panes on a wide display. Workspaces and Agents sit on the left, session panes fill the center, and utility panels live on the right.

![Herdr Nexus](preview.png)

## What you see

The root is a row. A 302 px sidebar has a 46 px window bar, weighted Spaces and Agents lists, a 34 px Settings row and a 34 px launcher row. The center has a hidden 42 px top tab bar, the workspace, and a 28 px status bar. The workspace has 8 px outer padding and 8 px gaps. A 360 px right tool panel can range from 280 to 900 px.

Each Agent pane has a 36 px header and a 10 px corner radius. The four launchers, Agent list and pane headers use matching rounded icons. Other icons follow the program table. Model, used and total tokens, percentage, usage ring and command buttons sit on the right. The UI font is Noto Sans CJK SC. Terminal text requests JetBrainsLxgwNerdMono at 13 px with weight 400 and falls back when unavailable. Colors use the paper and graphite themes.

The sample shows Git Graph open in a widened right panel. Select its orange Git icon in the launcher to open it. Blue, violet and green lanes separate branches. Changed files use green (A), orange (M), red (D) and pink (U); the letters remain visible on both light and dark backgrounds.

## How it behaves

Agent launch buttons create a split beside the focused Agent when possible. The right panel switches between files, Markdown, editor, changes, Git Graph and terminal cards. Only one terminal card is expanded at a time, with full screen and close actions. Space pins preserve empty workspaces.

Agent statuses are a gray outline for idle, a pulsing green dot for working, yellow for blocked, blue for done and red for explicit errors. Indicators are confined to the Agents list. Context rings are gray below 20%, blue at 20%, orange at 50% and red at 80%.

Rename sends /rename after checking the target and Agent state. Compact sends /compact. History sends /resume, except OpenCode uses /continue. File copy puts the absolute Windows path or remote path on the local clipboard. File transfer controls stay at the right of each row.

Alt+Space equalizes panes. Ctrl+Shift+T, Ctrl+Shift+O and Ctrl+Shift+E open the sidebar terminal. Editor keys are scoped to nexus-editor. The optional local Claude paste helper binds Ctrl+V only in this layout.

## Built from

layouts/herdr-nexus.json uses nexus-chrome, nexus-spaces, nexus-agents, nexus-tools, nexus-pane, nexus-pin, nexus-menu, nexus-status, nexus-files, nexus-reader, nexus-editor and nexus-git. Stock changes and stock icons and overlays remain dependencies.

nexus-tools has toolbar, popup and shellSidebar props. nexus-pane receives its pane ID through the pane header. nexus-editor uses the workspace-sidebar tab identity. The panel-body stack contains files, reader, changes, git-graph, shells, editor-panel and git-detail. Mod names have a nexus prefix, while stack node IDs keep the names used by their callers.

The code uses Herdr layout, pane, tab, space, window, terminal and overlay commands, shared state, native animations and cancellable watchFolder. Background refreshes pause where the existing implementations check visibility and focus. Programs used include Git, Node, hc, Windows PowerShell for the file picker, and sftp. SSH commands use the target machine and shell. The optional clipboard executable is built from source using Windows .NET Framework csc.

Noto CJK, Herdr/LobeHub launcher icons, Lucide/Feather symbols and Material Icon Theme assets are credited in THIRD-PARTY-NOTICES.md.

## Watch out

Do not copy personal shared.json, data, terminal IDs, machine aliases or launch overrides. The bundled layout starts with a neutral file panel and no preselected terminal. Keep pane header lookup, session identity guards and queued refreshes together.

Context readers need CLI-specific hooks or plugins. Antigravity watches its local snapshot and title database, ignores temporary files and shares native watches. It does not install a remote title database watcher. SSH transfers depend on a direct configured SSH alias and Unix tools. A relay target is not a supported SFTP target.

Stock overlays and icon folders must exist in the receiving Herdr installation. Fonts can be large. The optional terminal font has mixed wording upstream and is therefore a direct download option.

## Done when

Each of the 12 Mod folders passes herdr-app check. Switching to the layout presents the three regions without errors. Agent launch, pane equalization, rename, native history, file editing, Markdown and terminal card actions work on the receiving machine. SSH actions follow the correct device. Report each interaction actually exercised and keep unverified items explicit.
