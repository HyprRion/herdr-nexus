// Herdr Nexus distribution (HyprRion): adapted for the Nexus layout. See THIRD-PARTY-NOTICES.md.
// Opens a file in the person's external editor (the Editor pane's "External" button), on this computer.
//
// The editor: `"nexus-editor"` in ~/.config/herdr-app/editor.json (or quick-open.json) when set, as an argv the
// file is appended to (e.g. ["cursor"], ["code", "--reuse-window"], ["zed"]); otherwise
// the first of cursor, code, zed, subl on PATH that opens it (a command that fails, like
// the `cursor` shim Cursor's CLI leaves behind once the app is gone, passes to the next);
// otherwise the system's default app (open on macOS, xdg-open on Linux).

import { exec, readTextFile, appHome } from "herdr";

const OPEN = String.raw`
f=$1; shift
if [ $# -gt 0 ]; then exec "$@" "$f"; fi
for e in cursor code zed subl; do
  command -v "$e" >/dev/null 2>&1 || continue
  "$e" "$f" >/dev/null 2>&1 && exit 0
done
case "$(uname)" in Darwin) exec open "$f" ;; *) exec xdg-open "$f" ;; esac
`;

export async function editorCommand() {
  for (const name of ["nexus-editor.json", "quick-open.json"]) {
    try {
      const text = await readTextFile(`${appHome()}/${name}`);
      const cmd = text ? JSON.parse(text)?.editor : null;
      if (Array.isArray(cmd) && cmd.length && cmd.every((a) => typeof a === "string")) return cmd;
    } catch {}
  }
  return [];
}

export async function openExternally(path) {
  const cmd = await editorCommand();
  return exec("sh", ["-c", OPEN, "sh", path, ...cmd]).catch((e) => ({ code: 1, stderr: String(e) }));
}
