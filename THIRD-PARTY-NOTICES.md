# Third-party notices

Each component retains its own license. See [license scope](LICENSE-SCOPE.md) for the boundary between prior Apache-2.0 grants, new contributions and third-party material.

| Component | Source | License | Distribution and changes |
| --- | --- | --- | --- |
| Herdr default layout and Mods | https://github.com/herdrdev/herdr-app | Apache-2.0 | Adapted layout and UI behaviors, renamed to nexus-*; see licenses/Apache-2.0.txt and NOTICE |
| Herdr Editor | https://github.com/ReidenXerx/herdr-editor | Apache-2.0 | nexus-editor, editor-opening protocol and file-browser ancestry; sidebar editing and remote-save adaptations |
| Herdr Git Graph | https://github.com/werlang/herdr-git-graph/tree/d3fc8f4be72d948cee993c161447c9284030d282 | MIT | Based on the explicitly licensed 0.1.2 tree; Nexus sidebar, visibility and editor integration changes applied |
| Revive 0.11.0 icons | https://github.com/dmazlum/herdr-revive/tree/v0.11.0 | MIT | copy.svg, check.svg and download.svg; runtime restoration is a separate optional install |
| Agent launcher art | Herdr's defaults/icons and https://github.com/lobehub/lobe-icons | MIT | Claude, Codex, OpenCode and Antigravity paths wrapped in white rounded backgrounds and scaled |
| UI symbols | https://github.com/lucide-icons/lucide | ISC and MIT | Lucide/Feather-derived controls included with their notice |
| Git file-type icons | https://github.com/PKief/vscode-material-icon-theme | MIT | icons in nexus-git; upstream folder license retained |
| Noto Sans CJK SC Regular 2.004 | https://github.com/notofonts/noto-cjk/tree/main/Sans | OFL-1.1 | Original OTF unchanged; © 2014–2021 Adobe |
| JetBrainsLxgwNerdMono Regular 1.3 | https://github.com/lvbibir/JetBrainsLxgwNerdMono/tree/v1.3 | Embedded OFL-1.1; repository wording differs | Not redistributed. Optional pinned direct download from the author's release |

## License files

- LICENSE-MITNC-1.0 contains the MIT + NO CLAUDE terms for covered original Nexus material.
- [licenses/Apache-2.0.txt](licenses/Apache-2.0.txt) preserves the Apache-2.0 text for upstream components and the earlier Nexus grants.
- licenses/herdr-editor.txt retains the Editor license.
- licenses/herdr-git-graph.txt retains Pablo Werlang's MIT notice.
- licenses/herdr-revive.txt retains Devrim Mazlum's MIT notice.
- licenses/LobeHub.txt retains LobeHub's MIT notice.
- licenses/Lucide-Feather.txt retains the Lucide/Feather terms.
- mods/nexus-git/icons/LICENSE.txt retains the Material Icon Theme notice.
- licenses/Noto-CJK-OFL.txt and the bundled font folder contain the Noto OFL notice.

## Source evidence

Editor language, formatter and external-editor helper files and six UI icons matched the public Editor source before Nexus modifications. Editor's Apache-2.0 license is present at commit 9a6190a0d256bd292071ad493e3301dbff9a4721.

The installed Git Graph 0.1.1 helper matched commit ec58891850d7f2723d585eaaf487e890f34df484, which lacked a root license file. Nexus was subsequently based on the 0.1.2 tree at d3fc8f4be72d948cee993c161447c9284030d282, where the author added MIT. The existing sidebar and editor changes were merged into that licensed source. The helper includes Nexus palette changes. The unmodified bundled Git icon is reused in the toolbar, graph header and preview.

The three Revive icons match v0.11.0 blob IDs. The four Agent SVG path sets match Herdr's provided icon path sets. Our rounded backgrounds and transforms change presentation, with attribution retained.

The Noto OTF matches the official Git blob dc15562470b4f842321894787a0d066879ccff8b. SHA-256 is 2c76254f6fc379fddfce0a7e84fb5385bb135d3e399294f6eeb6680d0365b74b.

The installed JetBrainsLxgwNerdMono Regular file matches the author's v1.3 release SHA-256, 6e9e3bc2201311c09196f4e2682f496ad772ecd90e48fb4799629df21bc0d5f1. Its internal name table says SIL OFL 1.1, while the v1.3 README says the project is for personal use and lists source font licenses. Nexus therefore offers a user-selected download without hosting this binary.

## Runtime dependencies

Herdr, Git, Node.js, PowerShell, OpenSSH, Agent CLIs and the Windows framework compiler are installed separately. They are not redistributed in this repository. Font files are shipped unchanged with their license. Brand names and marks remain those of their owners.
