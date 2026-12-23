// Herdr Nexus distribution (HyprRion): adapted for the Nexus layout. See THIRD-PARTY-NOTICES.md.
// Files Editor: Herdr's Files panel, where clicking a file opens it in the Editor mod's
// pane (with file tabs and saving) instead of a read-only preview inside the panel.
// Without the Editor mod installed, it falls back to the original in-panel preview.
//
// Modified from the Herdr app's shipped `files` mod (Apache-2.0, https://github.com/herdrdev/herdr-app).
// Changes: the file-click handler (`open` below) and the import of ./open.js. Nexus adds SSH transfers, Markdown routing and path copying.
//
// A lazy file browser for the focused pane's folder, with bounded read-only previews.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, Popover } from "gpui-base";
import { layout, spaces, panes, focused, exec, hc, appHome, notify, readTextFile, watchFolder, theme, settings, window, checking, shared, setShared, run } from "herdr";
import { openInEditor, editorInstalled } from "./open.js";

// The panels share data in one VM, but their host tasks belong to separate copies.
const scans = globalThis[Symbol.for("herdr.repoStatus.v2")] ??= new Map();

async function repoStatus(root, on, { after, visiting, urgent, allowInactive }, cx, current) {
  const repo = JSON.stringify([on, root]), now = Date.now();
  for (const [key, scan] of scans) {
    if (scan.pollAt <= now || (!scan.pollAt && scan.task.is_done())) scans.delete(key);
  }
  while (current()) {
    let scan = scans.get(repo);
    const pending = scan && !scan.pollAt && !scan.task.is_done();
    const reusable = scan?.status?.code === 0 && Date.now() < scan.pollAt
      && (scan.started >= after || (!urgent && Date.now() < scan.watchAt));
    if (!reusable && (!pending || (visiting && scan.started !== undefined && scan.started < after))) {
      if (!allowInactive && window()?.active === false) return null;
      const next = {};
      next.task = cx.spawn(async cx => {
        await cx.sleep(25); // Let both listeners for a watch batch join before starting Git.
        if (!allowInactive && window()?.active === false) return;
        next.started = Date.now();
        try {
          next.status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: root, on });
        } catch (error) {
          next.error = error;
        } finally {
          const finished = Date.now(), duration = finished - next.started;
          const delay = duration < 500 ? 0 : Math.min(60000, 5 * duration);
          next.watchAt = finished + delay;
          next.pollAt = finished + Math.max(10000, delay);
          if (next.status?.code !== 0 && scans.get(repo) === next) scans.delete(repo);
        }
      });
      scans.set(repo, next);
      scan = next;
    }
    // Resume through our own host task, so another copy's close cannot cancel our follow-up work.
    while (current() && !scan.pollAt && !scan.task.is_done()) await cx.sleep(50);
    if (!current()) return null;
    if (!scan.pollAt) continue; // The scanning copy closed or reloaded.
    return scan;
  }
  return null;
}

function filesVisible() {
  if (window()?.active === false || window()?.visible === false) return false;
  function visible(node) {
    return node && !node.hidden && (node.content?.mod === "nexus-files" ||
      (node.children ?? []).some(child => (node.type !== "stack" || !node.active || node.active === child.id) && visible(child)));
  }
  return visible(layout());
}
function location() {
  const space = spaces().find(s => s.active), f = focused();
  const mine = f && f.space === space?.id;
  const ps = panes();
  const pane = mine && f.pane ? ps.find(p => p.pane === f.pane) : null;
  const on = space?.machine ?? null;
  const live = pane?.cwd || (mine && f.terminal && f.cwd);
  const pinned = ps.some(p => p.mod === "nexus-pin" && space?.tabs.some(t => t.id === p.tab)) && shared("nexus.pin-folders")?.[space.id];
  const norm = path => (on ? path : path.replace(/\\/g, "/").toLowerCase()).replace(/\/+$/, "");
  const inProject = live && (!pinned || norm(live) === norm(pinned) || norm(live).startsWith(norm(pinned) + "/"));
  return { cwd: inProject ? live : pinned || space?.folder, on, space: space?.id };
}
const key = () => JSON.stringify(location());
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };
const PER_FOLDER = 500, TOTAL = 5000;

const LIST_DIRECTORY = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';

async function directory(path, on) {
  const windowsDirectory = async () => {
    // Windows PowerShell otherwise uses the console code page; exec decodes UTF-8.
    // Links keep directory attributes even when dangling; check their target.
    // Other reparse points (OneDrive's folders) have no LinkType and are folders.
    // PowerShell reads curly single quotes as quotes too, so they're doubled like '.
    const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))) } }) | ConvertTo-Json -Compress } '" + path.replace(/['‘’‚‛]/g, "$&$&") + "'"], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const result = JSON.parse(r.stdout || "[]");
    return Array.isArray(result) ? result : [result];
  };
  if (!on && window()?.platform === "windows") return windowsDirectory();
  const script = LIST_DIRECTORY;
  let r;
  try { r = await exec("sh", ["-c", script, "files", path], { on }); }
  catch (e) {
    if (on && String(e).includes("cannot start sh: program not found")) return windowsDirectory();
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

export default class Files extends View {
  init(_props, cx) {
    this.saved = new Map();
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set(); this.marks = {};
    if (checking()) return;
    this.refreshIfDue(cx);
    cx.timer.every(500, cx => this.refreshIfDue(cx));
  }

  refreshIfDue(cx) {
    const active = filesVisible(), context = this.context;
    const refocused = active && this.windowActive === false;
    this.windowActive = active;
    if (!active) {
      if (context?.watch) { context.watch.pending?.cancel(); context.watch = null; }
      return;
    }
    if (!context || key() !== context.key) { this.refresh(cx); return; }
    if (refocused) { context.catchUp = true; context.transferDue = 0; }
    if (context.on) this.checkTransfer(context, cx);
    if (this.loading) return;
    const now = Date.now();
    if (context.catchUp || (context.dirtyAt && now >= context.watchAt) || now >= context.pollAt) this.refresh(cx);
  }

  watch(root, context, cx) {
    if (context.on || context.watch?.root === root) return;
    context.watch?.pending?.cancel();
    const watch = { root };
    context.watch = watch;
    cx.spawn(async cx => {
      try {
        while (this.context === context && context.watch === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
          if (paths.length && context.watch === watch && this.current(context)) {
            context.dirtyAt = Date.now() + 1;
            this.refreshIfDue(cx);
          }
        }
      } catch {
        if (context.watch === watch) context.watch = null;
      }
    });
  }

  current(context) {
    return this.context === context && key() === context.key;
  }

  async loadExpanded(context) {
    const paths = ["", ...this.folders];
    const current = () => this.current(context) && filesVisible();
    if (!current()) return;
    if (context.on && paths.length > 1 && context.batchSupported !== false) {
      const script = 'for dir do printf "%s\\0" D; (set -- "$dir"; ' + LIST_DIRECTORY + ') || exit 1; done; printf "END\\0"';
      try {
        const dirs = paths.map(key => key ? context.cwd + "/" + key : context.cwd);
        const result = await exec("sh", ["-c", script, "files", ...dirs], { on: context.on });
        const fields = result.stdout.split("\0");
        if (result.code === 0 && fields.pop() === "" && fields.pop() === "END") {
          const groups = [];
          for (let i = 0; i < fields.length;) {
            const kind = fields[i++];
            if (kind === "D") groups.push([]);
            else if ((kind === "f" || kind === "d") && groups.length && i < fields.length)
              groups[groups.length - 1].push({ name: fields[i++], dir: kind === "d" });
            else throw new Error("Incomplete directory listing");
          }
          if (groups.length === paths.length) {
            if (current()) paths.forEach((key, i) => this.storeFolder(key, context, groups[i]));
            return;
          }
        }
      } catch (error) {
        if (String(error).includes("cannot start sh: program not found")) context.batchSupported = false;
      }
    }
    for (const key of paths) {
      if (!current()) return;
      await this.loadFolder(key, context);
    }
  }

  async loadFolder(path, context) {
    const { on, cwd: root } = context;
    const entries = await directory(path ? `${root}/${path}` : root, on);
    this.storeFolder(path, context, entries);
  }

  storeFolder(path, context, entries) {
    if (!this.current(context) || (path && !this.folders.has(path))) return;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
  }

  refresh(cx) {
    const { cwd, on } = location(), next = key();
    const visiting = next !== this.context?.key;
    if (visiting) {
      if (this.context) {
        this.saved.set(this.context.key, { folders: this.folders, file: this.file });
        this.context.watch?.pending?.cancel();
      }
      const saved = this.saved.get(next);
      this.context = { key: next, cwd, on, space: JSON.parse(next).space, dirtyAt: 0 }; this.root = cwd; this.on = on; this.entries = new Map(); this.folders = new Set(saved?.folders);
      this.pending = new Set(); this.marks = {}; this.show(null); this.error = null; this.limited = false;
      this.loading = false;
      this.uploadOpen = false;
      if (saved?.file) this.show(saved.file, cx);
    }
    const context = this.context;
    const now = Date.now();
    if (!cwd) {
      context.catchUp = false;
      context.dirtyAt = 0;
      context.pollAt = now + 10000;
      return;
    }
    if (this.loading || !filesVisible()) return;
    if (context.on) this.checkTransfer(context, cx);
    if (context.catchUp && !context.dirtyAt) context.dirtyAt = now + 1;
    const request = {
      after: visiting ? now + 1 : context.dirtyAt || (context.lastStatus ?? -1) + 1,
      visiting,
      urgent: visiting || context.catchUp,
      allowInactive: visiting,
    };
    context.catchUp = false;
    context.pollAt = context.watchAt = now + 10000;
    this.loading = true;
    this.limited = false;
    cx.spawn(async cx => {
      try {
        this.watch(cwd, context, cx);
        const dirtyAtListing = context.dirtyAt;
        await this.loadExpanded(context);
        if (!filesVisible()) return;
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
        if (!this.current(context)) return;
        const marks = {};
        let covered = dirtyAtListing;
        if (top?.code === 0) {
          const root = top.stdout.trim();
          const scan = await repoStatus(root, on, request, cx, () => this.context === context);
          if (!scan || !this.current(context)) return;
          const { status, started, pollAt, watchAt } = scan;
          context.lastStatus = started;
          context.pollAt = pollAt;
          context.watchAt = watchAt;
          covered = Math.min(dirtyAtListing, started);
          if (request.urgent && request.after > started) context.catchUp = true;
          if (status?.code === 0) for (const entry of status.stdout.split("\0").filter(Boolean).slice(0, TOTAL)) {
            const xy = entry.slice(0, 2);
            marks[`${root}/${entry.slice(3)}`] = xy.includes("U") || xy === "AA" || xy === "DD" ? "U" :
              xy.includes("D") ? "D" : xy === "??" || xy.includes("A") ? "A" : "M";
          }
        } else {
          context.watchAt = Date.now();
        }
        if (!this.current(context)) return;
        if (context.dirtyAt <= covered) context.dirtyAt = 0;
        this.marks = marks; this.error = null;
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally {
        if (this.context === context) {
          this.loading = false;
          if (this.refreshAfterLoad === context) { this.refreshAfterLoad = null; context.catchUp = true; }
        }
        cx.notify();
      }
    });
  }

  toggle(path, cx) {
    if (this.folders.has(path)) {
      for (const folder of [...this.folders]) if (folder === path || folder.startsWith(path + "/")) {
        this.folders.delete(folder);
        this.entries.delete(folder);
      }
    } else {
      this.folders.add(path);
      if (!this.entries.has(path) && !this.pending.has(path)) {
        const context = this.context;
        this.pending.add(path);
        cx.spawn(async cx => {
          try { await this.loadFolder(path, context); }
          catch (e) { if (this.current(context)) this.error = String(e); }
          finally { if (this.context === context) this.pending.delete(path); cx.notify(); }
        });
      }
    }
    cx.notify();
  }

  // A file click: into the Editor pane when the Editor mod is installed, else Herdr's preview.
  open(path, cx) {
    const context = this.context, target = focused();
    const root = this.root, on = this.on;
    if (context?.space && root && /\.(md|mdx|markdown)$/i.test(path)) {
      setShared("nexus-reader.documents", {
        ...(shared("nexus-reader.documents") ?? {}),
        [context.space]: { file: root + "/" + path, root, machine: on ?? null, nonce: Date.now() },
      });
      run("layout.select", { stack: "panel-body", child: "reader" });
      run("layout.show", { id: "panel" });
      return;
    }
    cx.spawn(async (cx) => {
      const available = await editorInstalled();
      if (!this.current(context) || focused()?.tab !== target?.tab) return;
      if (available) openInEditor({ file: `${root}/${path}`, root, machine: on ?? null, pane: target?.pane });
      else this.show(path, cx);
      cx.notify();
    });
  }

  show(path, cx) {
    this.code?.release(); this.code = null; this.file = path; this.fileError = null;
    if (!path || !cx) return;
    const context = this.context, root = this.root, on = this.on;
    cx.spawn(async cx => {
      try {
        const text = await readTextFile(`${root}/${path}`, { on });
        if (this.file !== path || !this.current(context)) return;
        if (text === null) { this.fileError = "This file is no longer available"; return; }
        if (text.includes("\0")) { this.fileError = "Binary file · no text preview"; return; }
        const t = theme(), ext = path.includes(".") ? path.split(".").pop() : "txt";
        this.code = EditorState.new({ language: LANG[ext] ?? ext, readonly: true,
          value: text.length > 400000 ? text.slice(0, 400000) + "\n… (file truncated)" : text,
          font_family: settings().font_family, font_size: 12,
          syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
      } catch { if (this.file === path && this.current(context)) this.fileError = "Cannot preview this file (binary, too large, or unreadable)"; }
      finally { cx.notify(); }
    });
  }

  action(t, id, label, icon, click, enabled = true) {
    return div().id(id).size(24).flex_none().flex().items_center().justify_center()
      .rounded(4).text_color(t.muted).tooltip(label).cursor_pointer()
      .when(enabled, el => el.hover(s => s.bg(t.hover).text_color(t.foreground)))
      .on_click((_event, cx) => { cx.stop_propagation(); if (enabled) click(cx); })
      .child(svg(icon).size(14));
  }

  checkTransfer(context, cx) {
    if (!context.on || context.transferCheck || Date.now() < (context.transferDue || 0)) return;
    context.transferCheck = true;
    context.transferHint ??= "Checking SSH transfer…";
    cx.spawn(async cx => {
      let reason = "Cannot verify SSH file transfer";
      try {
        const result = await hc(["machine", "ls", "--json"]);
        const device = JSON.parse(result.stdout).machines.find(m => m.name === context.on);
        if (device?.state !== "connected") reason = "SSH disconnected";
        else if (device.via || !/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(device.target || "")) reason = "Transfer requires a direct SSH alias";
        else if (!context.cwd?.startsWith("/")) reason = "Transfer requires a Unix path";
        else reason = "";
      } catch {}
      context.transferDue = Date.now() + (reason ? 10000 : 60000);
      context.transferCheck = false;
      context.transferHint = reason;
      if (this.context === context) cx.notify();
    });
  }

  uploadMenu(t) {
    if (this.context?.transferHint) return this.action(t, "files-upload-button", this.context.transferHint,
      "mods/nexus-files/upload.svg", () => {}, false).opacity(0.45);
    const label = this.on ? "Upload" : "Import";
    const item = (type, text) => h_flex().id("files-upload-" + type).h(30).px(8).gap(8)
      .items_center().rounded(4).cursor_pointer().hover(s => s.bg(t.hover))
      .child(svg("mods/nexus-files/" + (type === "folder" ? "folder" : "file") + ".svg").size(14).text_color(t.muted))
      .child(text)
      .on_click((_e, cx) => {
        this.uploadOpen = false;
        this.transfer("import", "", type, cx);
        cx.notify();
      });
    return Popover.new().id("files-upload")
      .open(Boolean(this.uploadOpen))
      .on_open_change((open, cx) => { this.uploadOpen = open && !this.transferring; cx.notify(); })
      .trigger(div().id("files-upload-button").size(24).flex_none().flex().items_center().justify_center()
        .rounded(4).text_color(t.muted).cursor_pointer()
        .when(!this.uploadOpen, el => el.tooltip(label))
        .when(Boolean(this.uploadOpen), el => el.bg(t.hover).text_color(t.foreground))
        .hover(s => s.bg(t.hover).text_color(t.foreground))
        .child(svg("mods/nexus-files/upload.svg").size(14)))
      .content(v_flex().min_w(150).p(5).gap(2).rounded(8)
        .bg(t.popover).border_1().border_color(t.border).shadow_md()
        .text_color(t.foreground).text_size(12)
        .child(item("file", "Select files…"))
        .child(item("folder", "Select folder…")));
  }

  transfer(kind, relative, type, cx) {
    const context = this.context;
    if (context?.transferHint) return;
    if (!context?.cwd || this.transferring || !this.current(context)) return;
    const target = relative ? context.cwd + "/" + relative : context.cwd;
    this.transferring = true;
    cx.notify();
    cx.spawn(async cx => {
      try {
        const result = await exec("node", [
          appHome() + "/mods/nexus-files/file-operations.mjs",
          kind, context.on ?? "", target, type,
        ], { timeout: 600000 });
        if (result.code !== 0) throw new Error(result.stderr || result.stdout);
        const report = JSON.parse(result.stdout);
        if (report.cancelled) return;
        if (kind === "download") {
          notify({ title: context.on ? "Download complete" : "Copy saved", body: report.saved, level: "info" });
        } else {
          const notices = [report.added.length + (context.on ? " uploaded" : " imported")];
          if (report.skipped.length) notices.push("Already exists: " + report.skipped.join(", "));
          for (const failure of report.failed) notices.push(failure.name + " — " + failure.reason);
          notify({
            title: context.on ? "Upload finished" : "Import finished",
            body: notices.join("\n"),
            level: report.skipped.length || report.failed.length ? "warning" : "info",
          });
          if (this.current(context) && report.added.length) {
            if (this.loading) this.refreshAfterLoad = context;
            else { this.context.catchUp = true; this.refresh(cx); }
          }
        }
      } catch (error) {
        notify({ title: kind === "download" && context.on ? "Could not download" : "Could not copy files", body: error.message, level: "error" });
      } finally {
        this.transferring = false;
        cx.notify();
      }
    });
  }
  copyPathButton(t, path) {
    const context = this.context, root = this.root;
    const copied = this.copiedPath?.context === context && this.copiedPath?.path === path;
    return this.action(t, `copy-path-${path}`, copied ? "Path copied" : "Copy path",
      copied ? "mods/nexus-files/icons/check.svg" : "mods/nexus-files/icons/copy.svg", cx => {
        if (!root || this.context !== context) return;
        const windows = !context.on && window()?.platform === "windows";
        const full = windows
          ? `${root.replace(/[\\/]+$/, "")}/${path}`.replaceAll("/", "\\")
          : `${root.replace(/\/+$/, "")}/${path}`;
        cx.write_to_clipboard(full);
        this.copiedPath?.timer.cancel();
        this.copiedPath = { context, path, timer: cx.timer.after(1200, next => {
          this.copiedPath = null;
          next.notify();
        }) };
        cx.notify();
      });
  }

  rows(prefix, depth, out, t) {
    if (out.length >= TOTAL || depth > 40) return out;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path), mark = this.marks[`${this.root}/${path}`];
      out.push(h_flex().id(`file-${path}`).h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center().rounded(7).cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => entry.dir ? this.toggle(path, cx) : this.open(path, cx))
        .child(entry.dir ? svg(`mods/nexus-files/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim) : div().w(12).flex_none())
        .child(svg(`mods/nexus-files/${entry.dir ? "folder" : "file"}.svg`).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().child(entry.name))
        .when(Boolean(mark), el => el.child(div().flex_none().text_size(11).text_color(t.gitStatus[mark] ?? t.muted).child(mark)))
        .child(this.copyPathButton(t, path))
        .when(window()?.platform === "windows", el =>
          el.child(this.action(t, "file-transfer-" + path,
            this.context?.transferHint || (entry.dir ? "Download folder" : "Download file"),
            "mods/nexus-files/icons/download.svg",
            cx => this.transfer("download", path, entry.dir ? "folder" : "file", cx),
            !this.transferring && !this.context?.transferHint).opacity(this.context?.transferHint ? 0.45 : 1))));
      if (entry.dir && open) this.rows(path, depth + 1, out, t);
    }
    return out;
  }

  render(cx) {
    if (!checking() && filesVisible() && key() !== this.context?.key) this.refresh(cx);
    // Standalone Mods cannot share imports. Match nexus-git for porcelain marks.
    const base = theme();
    const rgb = base.background.slice(1, 7);
    const light = [0, 2, 4].reduce((sum, i, n) => {
      const c = parseInt(rgb.slice(i, i + 2), 16) / 255;
      return sum + [0.2126, 0.7152, 0.0722][n] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    }, 0) > 0.5;
    const t = { ...base, gitStatus: light
      ? { A: "#007640", M: "#965100", D: "#CC2337", U: "#B42082" }
      : { A: "#38DF87", M: "#FFB342", D: "#FF6274", U: "#FF70C1" } };
    return v_flex().id("files").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .child(h_flex().h(36).flex_none().pl(14).pr(9).gap(6).items_center().text_size(12).border_b(1).border_color(t.border)
        .child(div().font_semibold().child("Files"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim)
          .child(this.transferring ? "Transferring…" : (this.file || this.context?.transferHint || "")))
        .when(Boolean(this.root) && !this.file && window()?.platform === "windows", el => el.child(this.uploadMenu(t)))
        .when(Boolean(this.root) && !this.file, el =>
          el.child(this.action(t, "files-refresh", "Refresh files", "mods/nexus-editor/icons/refresh.svg", cx => {
            this.context.transferDue = 0;
            this.checkTransfer(this.context, cx);
            if (this.loading) this.refreshAfterLoad = this.context;
            else { this.context.catchUp = true; this.refresh(cx); }
          })))
        .when(Boolean(this.file), el =>
          el.child(this.action(t, "files-back", "Back to Files", "mods/pane/close.svg", cx => {
            this.show(null);
            cx.notify();
          }))))
      .when(!this.file, el => el.child(v_flex().id("files-tree").flex_1().min_h(0).overflow_y_scrollbar().p(6).children(this.rows("", 0, [], t))
        .when(Boolean(this.error) || !this.entries.get("")?.length, el => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.error || (this.loading ? "Loading files…" : this.root ? "No files" : "No folder"))))
        .when(this.limited, el => el.child(div().p(8).text_size(11).text_color(t.dim).child("File list limited to 500 entries per folder and 5,000 total")))))
      .when(Boolean(this.file), el => el.child(this.code ? Editor.new(this.code).flex_1().min_h(0) : div().p(12).text_color(t.dim).child(this.fileError || "Loading file…")));
  }
}
