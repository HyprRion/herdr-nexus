// Herdr Nexus distribution (HyprRion): adapted for the Nexus layout. See THIRD-PARTY-NOTICES.md.
// Format document (⇧⌥F): runs the file's own formatter on the editor's buffer, not the
// file on disk, so unsaved edits are formatted too and nothing is written until ⌘S.
//
// The buffer goes through a temporary file in ~/.config/herdr-app/.editor-format/ (a
// formatter reads it on stdin), since a whole file can be too long for a command line.
// The formatter runs in the file's folder with --stdin-filepath (or its equivalent), so
// project config (.prettierrc, biome.json, pyproject.toml, rustfmt.toml...) applies.
//
// Which formatter, by extension, first found wins:
//   JS/TS/JSON/CSS/Markdown/YAML/HTML/GraphQL: the project's node_modules/.bin/prettier,
//     then its biome, then prettier or biome on PATH
//   Python: ruff, then black.  Go: gofmt.  Rust: rustfmt.  Shell: shfmt.
//   Swift: swift-format.  Lua: stylua.  TOML: taplo.
// Exit 3: no formatter for this kind of file. Exit 4: none installed (stderr says which).

import { exec, writeTextFile, appHome } from "herdr";

const RUN = String.raw`
f=$1; in=$2
d=$(dirname "$f"); while [ ! -d "$d" ] && [ "$d" != / ]; do d=$(dirname "$d"); done; cd "$d" || cd /
local_bin() { d=$PWD; while :; do [ -x "$d/node_modules/.bin/$1" ] && { echo "$d/node_modules/.bin/$1"; return 0; }; [ "$d" = / ] && return 1; d=$(dirname "$d"); done; }
have() { command -v "$1" >/dev/null 2>&1; }
web() {
  if p=$(local_bin prettier); then exec "$p" --stdin-filepath "$f" < "$in"; fi
  if b=$(local_bin biome); then exec "$b" format --stdin-file-path="$f" < "$in"; fi
  have prettier && exec prettier --stdin-filepath "$f" < "$in"
  have biome && exec biome format --stdin-file-path="$f" < "$in"
  echo "Install prettier or biome (in the project or globally)." >&2; exit 4
}
case "$f" in
  *.js|*.jsx|*.mjs|*.cjs|*.ts|*.tsx|*.mts|*.cts|*.json|*.jsonc|*.json5|*.css|*.scss|*.less|*.md|*.mdx|*.yaml|*.yml|*.html|*.htm|*.vue|*.svelte|*.astro|*.graphql|*.gql) web ;;
  *.py|*.pyi)
    have ruff && exec ruff format --stdin-filename "$f" - < "$in"
    have black && exec black -q --stdin-filename "$f" - < "$in"
    echo "Install ruff or black." >&2; exit 4 ;;
  *.go) have gofmt && exec gofmt < "$in"; echo "Install Go (gofmt)." >&2; exit 4 ;;
  *.rs) have rustfmt && exec rustfmt --emit stdout --edition 2021 < "$in"; echo "Install rustfmt." >&2; exit 4 ;;
  *.sh|*.bash|*.zsh) have shfmt && exec shfmt -filename "$f" < "$in"; echo "Install shfmt." >&2; exit 4 ;;
  *.swift) have swift-format && exec swift-format < "$in"; echo "Install swift-format." >&2; exit 4 ;;
  *.lua) have stylua && exec stylua --stdin-filepath "$f" - < "$in"; echo "Install stylua." >&2; exit 4 ;;
  *.toml) have taplo && exec taplo fmt - < "$in"; echo "Install taplo." >&2; exit 4 ;;
  *) echo "No formatter for this kind of file." >&2; exit 3 ;;
esac
`;

/**
 * Formats `text` as the file at `file` would be. Resolves to
 * { ok: true, text, tool } or { ok: false, message }.
 */
export async function formatText(file, text) {
  const dir = `${appHome()}/.editor-format`;
  const tmp = `${dir}/${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    await exec("mkdir", ["-p", dir]);
    await writeTextFile(tmp, text, null);
  } catch (e) {
    return { ok: false, message: `Couldn't stage the buffer: ${e?.message ?? e}` };
  }
  try {
    const r = await exec("sh", ["-c", RUN, "sh", file, tmp], { timeout: 30000 });
    if (r.code === 0) return { ok: true, text: r.stdout ?? "" };
    const why = (r.stderr ?? "").trim().split("\n").filter(Boolean);
    return { ok: false, message: why.slice(-3).join(" ") || `The formatter exited with ${r.code}.` };
  } catch (e) {
    return { ok: false, message: String(e?.message ?? e) };
  } finally {
    exec("rm", ["-f", tmp]).catch(() => {});
  }
}
