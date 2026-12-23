// Herdr Nexus distribution (HyprRion): adapted for the Nexus layout. See THIRD-PARTY-NOTICES.md.
// Editor for the Herdr app: an editor pane beside your terminals, with file tabs.
//
// Open files from any mod with the protocol in open.js (Files Editor's clicks, Quick Open's
// ⌘Enter). The pane keeps one file tab per open file.
//
//   ⌘S save · ⌥Z word wrap · ⇧⌥F format document · ⌃G go to line · ⇧⌘V Markdown preview
//
// Saving is safe against agents editing the same file: Herdr's writeTextFile only writes
// when the file still holds what this pane loaded, so a save after an outside change is
// refused (Reload takes theirs, Overwrite keeps yours) instead of silently clobbering it.
// A file with no unsaved edits follows outside changes by itself.
//
// Text over 1 MiB is outside the editor limit. Remote saves compare the original bytes before replacing a file.
//
// Props: { tab, file?, root?, machine? }. Open files are remembered per tab in shared
// state "nexus-editor.session" and come back after a restart; word wrap is "nexus-editor.prefs".

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, InputState, Input, TextView } from "gpui-base";
import { props, theme, settings, readTextFile, writeTextFile, exec, home, notify, shared, setShared, panes, focused, run, nextCommand, checking, layout, spaces, window, appHome } from "herdr";
import { language } from "./lang.js";
import { OPEN_KEY } from "./open.js";
import { openExternally } from "./external.js";
import { formatText } from "./format.js";

const MAX_BYTES = 1024 * 1024;
const SESSION_KEY = "nexus-editor.session";
const PREFS_KEY = "nexus-editor.prefs";
const TICK_MS = 2000;      // how often the shown file is compared with the disk
const REMOTE_EVERY = 3;    // ... every 3rd tick for a file on another machine

const base = (p) => p.split("/").pop();
const isMarkdown = (p) => /\.(md|mdx|markdown)$/i.test(p);
const prefs = () => shared(PREFS_KEY) ?? {};

async function writeRemoteText(machine, file, text, expected) {
  if (expected === null) throw new Error("The original file is missing. Reload before saving.");
  const helper = appHome() + "/mods/nexus-files/file-operations.mjs";
  const draft = appHome() + "/.herdr-edit-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
  const original = draft + ".original";
  const updated = draft + ".updated";
  try {
    await writeTextFile(original, expected, null);
    await writeTextFile(updated, text, null);
    const result = await exec("node", [helper, "save", machine, file, original, updated], { timeout: 45000 });
    if (result.code !== 0) throw new Error(result.stderr || "Remote save failed");
    return JSON.parse(result.stdout).backup;
  } finally {
    await exec("node", [helper, "clean-edit", "", "", original, updated], { timeout: 5000 }).catch(() => {});
  }
}
export default class EditorPane extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.tab = p.tab ?? focused()?.tab ?? null;
    this.docs = [];          // { file, root, machine, state, wrap, original, dirty, readonly, note, error, conflict, gone, loading, preview }
    this.active = -1;
    this.confirm = null;     // index of a dirty doc whose close asks "discard?"
    this.goto = null;        // the Go to line input while it's open
    this.ticks = 0;
    this.handle = cx.focus_handle();
    this.seen = p.sidebar ? null : (shared(OPEN_KEY)?.nonce ?? null);
    if (checking()) return;

    const saved = (shared(SESSION_KEY) ?? {})[this.tab];
    for (const d of saved?.files ?? []) this.open(d, cx, false);
    if (saved && this.docs.length) this.active = Math.min(saved.active ?? 0, this.docs.length - 1);
    if (p.file) this.open({ file: p.file, root: p.root ?? null, machine: p.machine ?? null, preview: p.preview }, cx);

    cx.timer.every(TICK_MS, (cx) => this.follow(cx));
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        const doc = this.doc();
        if (c === "save") this.save(doc, cx);
        else if (c === "revert") this.revert(doc, cx);
        else if (c === "close") this.close(this.active, cx);
        else if (c === "next" || c === "prev") this.select(this.active + (c === "next" ? 1 : -1), cx);
        else if (c === "wrap") this.toggleWrap(cx);
        else if (c === "format") this.format(doc, cx);
        else if (c === "preview") this.togglePreview(doc, cx);
        else if (c === "goto") this.openGoto(cx);
        else if (c === "focus") {
          if (doc?.state && !doc.preview) doc.state.focus();
          else this.handle.focus();
        }
        cx.notify();
      }
    });
  }

  doc() { return this.docs[this.active] ?? null; }

  persist() {
    const all = { ...(shared(SESSION_KEY) ?? {}) };
    if (this.docs.length) all[this.tab] = { files: this.docs.map(({ file, root, machine }) => ({ file, root, machine })), active: this.active };
    else delete all[this.tab];
    setShared(SESSION_KEY, all);
  }

  open(spec, cx, activate = true) {
    const machine = spec.machine ?? null;
    let i = this.docs.findIndex((d) => d.file === spec.file && d.machine === machine);
    if (i < 0) {
      const doc = { file: spec.file, root: spec.root ?? null, machine, state: null, wrap: false, original: null, dirty: false, readonly: false, note: null, error: null, conflict: false, gone: false, loading: true, preview: spec.preview ?? isMarkdown(spec.file) };
      this.docs.push(doc);
      i = this.docs.length - 1;
      this.load(doc, cx);
    }
    if (activate) {
      this.active = i;
      if (typeof spec.preview === "boolean") { this.docs[i].preview = spec.preview; if (!spec.preview) this.docs[i].state?.focus(); }
    }
    else if (this.active < 0) this.active = i;
    this.confirm = null;
    this.persist();
    cx.notify();
  }

  // A fresh EditorState for `doc` holding `value`. Word wrap is fixed when a state is made,
  // so changing it means making a new state (see rebuild).
  makeState(doc, value) {
    const t = theme();
    doc.wrap = Boolean(prefs().wrap);
    const options = {
      value, readonly: doc.readonly, font_size: 13, soft_wrap: doc.wrap,
      ...(settings()?.font_family ? { font_family: settings().font_family } : {}),
      syntax: {
        keyword: t.ansi5, string: t.ansi2, "string.escape": t.ansi6, comment: t.dim,
        function: t.ansi4, type: t.ansi3, number: t.ansi6, constant: t.ansi6,
        boolean: t.ansi6, variable: t.foreground, operator: t.muted, punctuation: t.muted,
      },
    };
    let state;
    try { state = EditorState.new({ ...options, language: language(doc.file) }); }
    catch { state = EditorState.new({ ...options, language: "text" }); }
    state.on("change", (_e, cx) => {
      const dirty = !doc.readonly && state.value() !== doc.original;
      if (dirty !== doc.dirty) { doc.dirty = dirty; cx.notify(); }
    });
    return state;
  }

  rebuild(doc) {
    if (!doc?.state) return;
    const value = doc.state.value(), sel = doc.state.selected_range();
    doc.state.release();
    doc.state = this.makeState(doc, value);
    try { doc.state.set_selected_range(sel); } catch {}
    doc.state.focus();
  }

  load(doc, cx) {
    cx.spawn(async (cx) => {
      const on = doc.machine ?? undefined;
      let size = 0, text = null;
      if (on || window()?.platform !== "windows") {
        try {
          const r = await exec("wc", ["-c", doc.file], { on, timeout: 10000 });
          size = parseInt((r.stdout ?? "").trim(), 10) || 0;
        } catch {}
      }
      try { text = await readTextFile(doc.file, { on }); } catch (e) { doc.error = size > MAX_BYTES || /exceeds 1 MiB/i.test(String(e)) ? "Too large to open (over 1 MB)." : `Can't read this file: ${e?.message ?? e}`; }
      if (!doc.error && text === null) doc.error = "This file doesn't exist.";
      if (!doc.error && text.includes("\u0000")) doc.error = "Binary file: nothing to show.";
      if (doc.error) { doc.loading = false; cx.notify(); return; }

      doc.readonly = size > MAX_BYTES || (Boolean(doc.machine) && window()?.platform !== "windows");
      doc.note = doc.readonly && doc.machine ? `Read-only: on ${doc.machine}` : size > MAX_BYTES ? "Read-only: over 1 MB, showing the first 1 MB" : null;
      doc.original = text;
      doc.state = this.makeState(doc, text);
      doc.loading = false;
      if (this.doc() === doc && !doc.preview) doc.state.focus();
      cx.notify();
    });
  }

  // Keeps the shown file in step with the disk: a clean buffer takes outside changes (an
  // agent's edit) at once; a dirty one is only marked, so the person decides at save time.
  visible() {
    if (window()?.visible === false || window()?.active === false) return false;
    if (!props()?.sidebar) return spaces().some(s => s.active && s.tabs.some(t => t.active && t.id === this.tab));
    const visit = node => node && !node.hidden && (node.id === "editor-panel" ||
      (node.children ?? []).some(child => (node.type !== "stack" || !node.active || child.id === node.active) && visit(child)));
    return visit(layout());
  }

  follow(cx, immediate = false) {
    const visible = this.visible();
    immediate ||= visible && !this.followVisible;
    this.followVisible = visible;
    if (!visible) return;
    const doc = this.doc();
    if (!doc || doc.loading || doc.saving || doc.error || !doc.state) return;
    if (doc.followPending || (!immediate && doc.machine && ++this.ticks % REMOTE_EVERY)) return;
    doc.followPending = true;
    const original = doc.original;
    cx.spawn(async (cx) => {
      let text;
      try { text = await readTextFile(doc.file, { on: doc.machine ?? undefined }); } catch { return; }
      finally { doc.followPending = false; }
      if (this.doc() !== doc || doc.loading || !doc.state || doc.saving || doc.original !== original) return;
      const gone = text === null;
      if (gone !== doc.gone) { doc.gone = gone; cx.notify(); }
      if (gone || text === doc.original) return;
      if (doc.dirty) { if (!doc.conflict) { doc.conflict = true; cx.notify(); } return; }
      doc.original = text;     // first, so the change event below doesn't mark it dirty
      doc.state.set_value(text);
      cx.notify();
    });
  }

  save(doc, cx, overwrite = false) {
    if (!doc?.state || doc.readonly || doc.saving || (!doc.dirty && !overwrite)) return;
    const text = doc.state.value();
    const on = doc.machine ?? undefined;
    doc.saving = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const expected = overwrite ? await readTextFile(doc.file, { on }) : doc.original;
        if (on) {
          doc.backup = await writeRemoteText(on, doc.file, text, expected);
        }
        else await writeTextFile(doc.file, text, expected);
        doc.original = text;
        doc.dirty = doc.state.value() !== text;
        if (isMarkdown(doc.file)) {
          const machine = doc.machine ?? null;
          const selected = shared("nexus-reader.documents") ?? {};
          const changed = Object.entries(selected).filter(([, d]) => d?.file === doc.file && (d.machine ?? null) === machine);
          if (changed.length) {
            const next = { ...selected };
            for (const [id, d] of changed) next[id] = { ...d, nonce: Date.now() + ":" + Math.random() };
            setShared("nexus-reader.documents", next);
          }
          setShared("nexus-reader.last-save", { file: doc.file, machine, nonce: Date.now() });
        }
        doc.conflict = false;
        doc.gone = false;
      } catch (e) {
        let disk;
        try { disk = await readTextFile(doc.file, { on }); } catch {}
        if (disk !== undefined && disk !== doc.original) {
          doc.conflict = true;
          notify({ title: "Not saved", body: `${base(doc.file)} changed on disk since it was opened. Reload takes the new version; Overwrite keeps yours.`, level: "warning" });
        } else {
          notify({ title: "Not saved", body: `${base(doc.file)}: ${e?.message ?? e}`, level: "error" });
        }
      } finally {
        doc.saving = false;
        cx.notify();
      }
    });
  }

  revert(doc, cx) {
    if (!doc?.state || !doc.dirty) return;
    doc.state.set_value(doc.original);
    doc.dirty = false;
    cx.notify();
  }

  reload(doc, cx) {
    if (!doc || doc.saving) return;
    doc.state?.release();
    Object.assign(doc, { state: null, original: null, dirty: false, note: null, error: null, conflict: false, gone: false, loading: true });
    this.load(doc, cx);
    cx.notify();
  }

  select(i, cx) {
    if (!this.docs.length) return;
    this.active = (i + this.docs.length) % this.docs.length;
    this.confirm = null;
    this.goto = null;
    const doc = this.doc();
    if (doc?.state && doc.wrap !== Boolean(prefs().wrap)) this.rebuild(doc);
    else doc?.state?.focus();
    this.persist();
    this.follow(cx, true);
  }

  close(i, cx, discard = false) {
    const doc = this.docs[i];
    if (!doc || doc.saving) return;
    if (doc.dirty && !discard) { this.confirm = i; this.active = i; cx.notify(); return; }
    const request = shared(OPEN_KEY);
    if (props()?.sidebar && request?.tab === this.tab && request.file === doc.file &&
        (request.machine ?? null) === doc.machine && request.nonce === this.seen) {
      setShared(OPEN_KEY, null);
    }
    doc.state?.release();
    this.docs.splice(i, 1);
    this.confirm = null;
    this.goto = null;
    if (this.active >= this.docs.length) this.active = this.docs.length - 1;
    else if (i < this.active) this.active--;
    this.persist();
    if (!this.docs.length) {
      if (props()?.sidebar && isMarkdown(doc.file)) {
        run("layout.select", { stack: "panel-body", child: "files" });
      } else {
        const me = panes().find((p) => p.mod === "nexus-editor" && p.tab === this.tab);
        if (me) run("pane.close", { pane: me.pane });
      }
    }
    cx.notify();
  }

  // ── Word wrap, format, preview, go to line ─────────────────────────────────

  toggleWrap(cx) {
    setShared(PREFS_KEY, { ...prefs(), wrap: !prefs().wrap });
    this.rebuild(this.doc()); // the others follow when they're shown (select)
    cx.notify();
  }

  format(doc, cx) {
    if (!doc?.state || doc.readonly || doc.formatting || window()?.platform === "windows") return;
    doc.formatting = true;
    cx.notify();
    const before = doc.state.value();
    cx.spawn(async (cx) => {
      const r = await formatText(doc.file, before);
      doc.formatting = false;
      if (!r.ok) notify({ title: "Not formatted", body: `${base(doc.file)}: ${r.message}`, level: "warning" });
      else if (doc.state.value() !== before) notify({ title: "Not formatted", body: `${base(doc.file)} changed while formatting; try again.`, level: "warning" });
      else if (r.text === before) notify({ title: "Already formatted", body: base(doc.file), level: "info" });
      else {
        const sel = doc.state.selected_range();
        doc.state.set_value(r.text); // marks it dirty through the change event; ⌘S saves
        const at = Math.min(sel.start, r.text.length);
        try { doc.state.set_selected_range({ start: at, end: at }); } catch {}
      }
      cx.notify();
    });
  }

  togglePreview(doc, cx) {
    if (!doc || !isMarkdown(doc.file)) return;
    doc.preview = !doc.preview;
    if (!doc.preview) doc.state?.focus();
    cx.notify();
  }

  openGoto(cx) {
    const doc = this.doc();
    if (!doc?.state) return;
    this.goto = InputState.new({ placeholder: "Go to line… (line or line:column)" });
    this.goto.on("submit", (_e, cx) => { this.jump(this.goto?.value() ?? "", cx); });
    this.goto.focus();
    cx.notify();
  }

  // "214" or "214:9": puts the cursor there (1-based, clamped to the file).
  jump(text, cx) {
    const doc = this.doc();
    this.goto = null;
    const m = /^\s*(\d+)(?:\s*[:,]\s*(\d+))?\s*$/.exec(text);
    if (doc?.state && m) {
      const value = doc.state.value();
      let line = Math.max(1, parseInt(m[1], 10)), at = 0;
      while (--line > 0) { const nl = value.indexOf("\n", at); if (nl < 0) break; at = nl + 1; }
      const end = value.indexOf("\n", at);
      const lineEnd = end < 0 ? value.length : end;
      at = Math.min(lineEnd, at + Math.max(0, (parseInt(m[2] ?? "1", 10) || 1) - 1));
      doc.preview = false;
      try { doc.state.set_selected_range({ start: at, end: at }); } catch {}
    }
    doc?.state?.focus();
    cx.notify();
  }

  // ── UI ──────────────────────────────────────────────────────────────────────

  button(t, id, icon, label, onClick, tone) {
    return h_flex().id(id).flex_none().gap(5).px(7).h(22).items_center().rounded(5)
      .text_color(tone ?? t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
      .when(Boolean(icon), (el) => el.child(svg(`mods/nexus-editor/icons/${icon}.svg`).size(13)))
      .child(label);
  }

  toggle(t, id, label, on, onClick) {
    return h_flex().id(id).flex_none().px(7).h(22).items_center().rounded(5).cursor_pointer()
      .text_color(on ? t.foreground : t.dim).when(on, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
      .child(label);
  }

  sidebarHeading(t, doc) {
    const markdown = isMarkdown(doc.file);
    const title = doc.machine ? doc.machine + " · " + doc.file + (doc.backup ? "\nPrevious version: " + doc.backup : "") : doc.file;
    return h_flex().id("editor-document-heading").h(36).flex_none().pl(14).pr(9).gap(6).items_center()
      .bg(t.background).border_b(1).border_color(t.border).text_size(12)
      .child(svg(markdown ? "mods/nexus-reader/book.svg" : "mods/nexus-editor/icons/file.svg").size(14).flex_none().text_color(t.muted))
      .child(div().id("editor-document-name").flex_1().min_w(0).truncate().tooltip(title).child(base(doc.file)))
      .when(doc.readonly, el => el.child(svg("mods/nexus-editor/icons/lock.svg").size(11).flex_none().text_color(t.dim)))
      .when(markdown, el => el.child(
        div().id("editor-document-mode").size(23).flex_none().flex().items_center().justify_center()
          .rounded(4).text_color(t.muted)
          .when(Boolean(doc.state), button => button.cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
            .tooltip(doc.preview ? (doc.readonly ? "Show source" : "Edit Markdown") : "Preview Markdown")
            .on_click((_e, cx) => this.togglePreview(doc, cx)))
          .child(svg(doc.preview ? "mods/nexus-reader/pencil.svg" : "mods/nexus-reader/book.svg").size(14))))
      .child(div().id("editor-document-close").size(24).flex_none().flex().items_center().justify_center()
        .rounded(4).text_color(t.muted).cursor_pointer().tooltip("Close file")
        .hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => this.close(this.active, cx))
        .child(doc.dirty ? div().size(6).rounded_full().bg(doc.conflict ? t.ansi3 : t.foreground) : svg("mods/pane/close.svg").size(15).relative().top(1)));
  }

  tabStrip(t) {
    return h_flex().id("editor-tabs").h(36).flex_none().px(6).gap(2).items_center().bg(t.chrome).border_b(1).border_color(t.border).overflow_x_scroll()
      .children(this.docs.map((d, i) => {
        const on = i === this.active;
        return h_flex().id(`editor-tab-${i}`).h(28).flex_none().pl(10).pr(4).gap(6).items_center().rounded(5)
          .text_size(12).cursor_pointer()
          .bg(on ? t.background : t.chrome).text_color(on ? t.foreground : t.muted)
          .when(on, (el) => el.border_1().border_color(t.border))
          .hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => this.select(i, cx))
          .when(d.readonly, (el) => el.child(svg("mods/nexus-editor/icons/lock.svg").size(11).text_color(t.dim)))
          .child(div().max_w(180).truncate().child(base(d.file)))
          .child(h_flex().id(`editor-tab-x-${i}`).size(18).items_center().justify_center().rounded(4)
            .hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => { cx.stop_propagation(); this.close(i, cx); })
            .child(d.dirty
              ? div().size(8).rounded(4).bg(d.conflict ? t.ansi3 : t.foreground)
              : svg("mods/nexus-editor/icons/close.svg").size(11).text_color(t.dim)));
      }));
  }

  bar(t, doc, sidebar) {
    const h = home();
    const rel = doc.root && doc.file.startsWith(doc.root + "/") ? doc.file.slice(doc.root.length + 1)
      : doc.file.startsWith(h + "/") ? "~" + doc.file.slice(h.length) : doc.file;
    const i = this.active;
    const bare = () => h_flex().h(30).flex_none().px(10).gap(4).items_center().border_b(1).border_color(t.border).text_size(11.5);
    if (this.goto) {
      return bare().child(div().flex_none().text_color(t.dim).child("Go to line"))
        .child(h_flex().flex_1().h(22).px(6).items_center().rounded(5).border_1().border_color(t.accent).bg(t.background)
          .child(Input.new(this.goto).flex_1().h_full().text_size(11.5).text_color(t.foreground)))
        .child(this.button(t, "ed-goto-x", null, "Cancel", (cx) => { this.goto = null; doc.state?.focus(); cx.notify(); }));
    }
    const row = bare()
      .when(!sidebar, el => el.child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(doc.machine ? doc.machine + " · " + rel : rel)));
    if (doc.saving) return row.child(div().flex_none().text_color(t.dim).child("Saving…"));
    if (this.confirm === i) {
      return row.child(div().flex_none().text_color(t.ansi3).child("Unsaved changes."))
        .child(this.button(t, "ed-discard", null, "Discard", (cx) => this.close(i, cx, true), t.ansi1))
        .child(this.button(t, "ed-keep", null, "Keep editing", (cx) => { this.confirm = null; cx.notify(); }))
        .child(this.button(t, "ed-save-close", "save", "Save", (cx) => this.save(doc, cx)));
    }
    if (doc.conflict) {
      return row.child(div().flex_none().text_color(t.ansi3).child("Changed on disk"))
        .child(this.button(t, "ed-reload", "refresh", "Reload", (cx) => this.reload(doc, cx)))
        .child(this.button(t, "ed-overwrite", "save", "Overwrite", (cx) => this.save(doc, cx, true), t.ansi3));
    }
    const ready = Boolean(doc.state);
    return row
      .when(doc.gone, (el) => el.child(div().flex_none().text_color(t.ansi3).child("Deleted on disk")))
      .when(Boolean(doc.note), (el) => el.child(div().flex_none().text_color(t.dim).child(doc.note)))
      .when(!sidebar && ready && isMarkdown(doc.file), (el) => el.child(this.toggle(t, "ed-preview", doc.preview ? (doc.readonly ? "Source" : "Edit") : "Preview", doc.preview, (cx) => this.togglePreview(doc, cx))))
      .when(ready && !doc.preview, (el) => el.child(this.toggle(t, "ed-wrap", "Wrap", doc.wrap, (cx) => this.toggleWrap(cx))))
      .when(ready && !doc.readonly && !doc.preview && window()?.platform !== "windows", (el) => el.child(this.button(t, "ed-format", null, doc.formatting ? "Formatting…" : "Format", (cx) => this.format(doc, cx))))
      .when(doc.dirty, (el) => el
        .child(this.button(t, "ed-revert", null, "Revert", (cx) => this.revert(doc, cx)))
        .child(this.button(t, "ed-save", "save", "Save", (cx) => this.save(doc, cx), t.foreground)))
      .when(!doc.dirty, (el) => el.child(this.button(t, "ed-reload", "refresh", "Reload", (cx) => this.reload(doc, cx))))
      .when(!doc.machine && window()?.platform !== "windows", (el) => el.child(this.button(t, "ed-external", "external", "External", (cx) => cx.spawn(async () => {
        const r = await openExternally(doc.file);
        if (r?.code) notify({ title: "Editor", body: `Couldn't open an external editor: ${(r.stderr ?? "").trim().split("\n").pop() || `exit ${r.code}`}`, level: "error" });
      }))));
  }

  body(t, doc, sidebar) {
    if (doc.error) return div().p(14).text_color(t.dim).child(doc.error);
    if (!doc.state) return div().p(14).text_color(t.dim).child("Loading…");
    if (doc.preview) {
      return div().id(`editor-md-${this.active}`).flex_1().min_h(0).overflow_y_scrollbar().px(sidebar ? 14 : 24).py(sidebar ? 12 : 18).text_size(sidebar ? 13 : 13.5)
        .child(TextView.markdown(`editor-md-view-${this.active}`, doc.state.value()));
    }
    return div().flex_1().min_h(0).child(Editor.new(doc.state).size_full());
  }

  render(cx) {
    // Reading shared state here subscribes this view to requests. Opening a
    // file can focus the editor and notify the view, so defer it past render.
    const req = shared(OPEN_KEY);
    if (!checking() && req && req.nonce !== this.seen && req.tab === this.tab && req.file) {
      this.seen = req.nonce;
      cx.timer.after(0, (cx) => {
        if (this.seen === req.nonce && shared(OPEN_KEY)?.nonce === req.nonce) {
          this.open(req, cx);
        }
      });
    }

    const t = theme();
    const doc = this.doc();
    const sidebar = Boolean(props()?.sidebar);
    const showTools = doc && (!sidebar || !doc.preview || this.goto || this.confirm === this.active ||
      doc.dirty || doc.saving || doc.conflict || doc.gone || doc.note);
    return v_flex().id("nexus-editor").track_focus(this.handle).size_full().min_h(0).bg(t.background).text_color(t.foreground)
      .when(sidebar, el => el.rounded(10).overflow_hidden().border_1().border_color(t.border))
      .on_key_down((e, cx) => {
        // ⌘S / Ctrl+S also work without the keys.json entry; Esc leaves Go to line.
        if ((e.modifiers.platform || e.modifiers.control) && e.key === "s") { this.save(this.doc(), cx); cx.stop_propagation(); }
        else if (e.key === "escape" && this.goto) { this.goto = null; this.doc()?.state?.focus(); cx.stop_propagation(); cx.notify(); }
      })
      .when(Boolean(doc && sidebar), el => el.child(this.sidebarHeading(t, doc)))
      .when(this.docs.length > (sidebar ? 1 : 0), el => el.child(this.tabStrip(t)))
      .child(!doc
        ? div().p(14).text_color(t.dim).child("No file open. Open one from the Files panel or Quick Open.")
                : v_flex().flex_1().min_h(0)
          .when(Boolean(showTools), el => el.child(this.bar(t, doc, sidebar)))
          .child(this.body(t, doc, sidebar)));
  }
}
