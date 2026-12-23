# v0.1.3 release review / 发布核对

## Included

- One Herdr layout, 12 Nexus Mods, scoped keys, 4 rounded launcher SVGs, original Noto CJK SC OTF and an optional OpenCode TUI adapter.
- Install and archive-removal scripts for Windows. No compiled clipboard helper or terminal-font binary.
- MIT-licensed Git Graph 0.1.2 with Nexus adaptations; Apache-2.0 Editor integration; three Revive icons. Consult THIRD-PARTY-NOTICES.md for evidence and scope.
- A reconstructed sample preview using only the standard window controls and sample content. Sample project and Agent text are fictitious.

## Checked before publication

- Compared license texts and source identifiers, including history of the Git Graph license.
- Removed machine-specific shell overrides, personal paths, runtime terminal cards and active Git folders from the export.
- Ran Herdr App 0.1.21 official load checks against all 12 Mod folders with an isolated home. Repeated after rebasing Git Graph. All passed.
- Reviewed the preview image and prepared separate Chinese and English documentation.

## Not yet verified

- Installation, activation and restoration on a fresh Windows account.
- Behavior of modified Git Graph 0.1.2, editing, equalization, transfers, optional clipboard and terminal-font installation on a recipient machine.
- Real Agent commands, status integrations, SSH interactions and non-Windows desktop clients.
- Gallery inclusion. The current preview is illustrative; replace it with a clean live screenshot if required for submission.

## v0.1.1

- Repeated all 12 isolated Herdr App 0.1.21 checks. Each exited with code 0.
- Inspected the 1920 × 868 sample PNG. Checked the palette function on light and dark backgrounds.
- This is a community preview by HyprRion. The sample image is illustrative; live Git Graph interactions and theme rendering on a receiving machine remain unverified.

## v0.1.2 licensing adoption

- Added the fixed MITNC-1.0 text from `the-shop/mitnc` commit `c60939f0d38bcd3368c16680de33d2cf96adb87a`.
- Limited MITNC to new HyprRion-owned material after baseline 226c36a and preserved all upstream component licenses.
- Left the published v0.1.0 and v0.1.1 tags unchanged.
- Added `CLAUDE.md` as a repository policy statement. The license remains the authoritative legal text.

## v0.1.3 branch icons

- Restored the original Git Graph launcher, title and selector icons from v0.1.0. The graph palette and file status indicators are unchanged.
- The sample image uses fictitious data. Live SSH interactions on a receiving machine remain unverified.
