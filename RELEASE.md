# Herdr Nexus v0.1.1 — Git Graph preview

左下角的橙色 Git 图标可打开右侧 Git Graph。新版样图展示分支合并、标签和工作区变更。深浅主题分别配色，保留 A / M / D / U 标记；文件树修复了双方新增或双方删除同一文件时的冲突识别。

Open Git Graph from the orange Git icon. The illustrated preview shows branch history and working-tree changes. New light and dark palettes distinguish branch lanes and file states. Files now reports both-added and both-deleted conflicts as U.

**Windows preview** · Download herdr-nexus-v0.1.1.zip, extract it and read docs/INSTALL.md before using PowerShell 7.2+. Existing Nexus installs must be archived before reinstalling. For an unmodified v0.1.0 install, the changed runtime files are mods/nexus-git/main.js, mods/nexus-git/git-logic.js, mods/nexus-tools/main.js and mods/nexus-files/main.js.

All 12 Mods passed isolated load checks on Herdr App 0.1.21. A clean-machine installation and live SSH interactions remain unverified. See docs/RELEASE-REVIEW.md and THIRD-PARTY-NOTICES.md.
