// Herdr Nexus distribution (HyprRion): adapted for the Nexus layout. See THIRD-PARTY-NOTICES.md.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { checking, focused, panes, readTextFile, shared, spaces, theme, window, run } from "herdr";
import { openInEditor } from "./open.js";

const DOCUMENTS = "nexus-reader.documents";

function selection() {
  const space = spaces().find(item => item.active);
  if (!space) return null;
  const chosen = shared(DOCUMENTS)?.[space.id];
  if (chosen?.file && chosen.machine === (space.machine ?? null)) return chosen;
  const focus = focused();
  const pane = panes().find(item => item.pane === focus?.pane && item.terminal);
  const root = pane?.cwd || focus?.cwd || space.folder;
  return root ? { root, machine: space.machine ?? null } : null;
}

async function readDocument(target) {
  const candidates = target.file ? [target.file] :
    ["README.md", "readme.md", "README.markdown"].map(name => target.root + "/" + name);
  for (const file of candidates) {
    const text = await readTextFile(file, { on: target.machine });
    if (text !== null) return { ...target, file, text };
  }
  return null;
}

export default class MarkdownReader extends View {
  init() {
    this.key = undefined;
    this.document = null;
    this.message = "Choose a Markdown file in Files.";
  }

  sync(cx) {
    const target = selection();
    const saved = shared("nexus-reader.last-save");
    const relevant = !!target && saved && (saved.machine ?? null) === (target.machine ?? null) &&
      (target.file ? saved.file === target.file : ["README.md", "readme.md", "README.markdown"].some(name => target.root + "/" + name === saved.file));
    const key = JSON.stringify(target);
    const revision = relevant ? saved.nonce : this.revision;
    if (this.key === key && this.revision === revision) return;
    this.revision = revision;
    const request = this.request = (this.request ?? 0) + 1;
    this.key = key;
    this.document = null;
    this.message = target ? "Loading…" : "Choose a Markdown file in Files.";
    if (!target) return;
    cx.spawn(async cx => {
      try {
        const doc = await readDocument(target);
        if (this.request !== request || this.key !== key || JSON.stringify(selection()) !== key) return;
        this.document = doc;
        this.message = target.file ? "File unavailable." : "Choose a Markdown file in Files.";
      } catch {
        if (this.request !== request || this.key !== key || JSON.stringify(selection()) !== key) return;
        this.message = "Could not read this file.";
      }
      cx.notify();
    });
  }

  render(cx) {
    if (!checking()) this.sync(cx);
    const colors = theme(), doc = this.document;
    const name = doc?.file.split(/[\\/]/).pop() || "Reader";
    return v_flex().id("nexus-reader").size_full().min_h(0).rounded(10).overflow_hidden()
      .bg(colors.background).border_1().border_color(colors.border).text_color(colors.foreground)
      .child(h_flex().h(36).flex_none().pl(14).pr(9).gap(6).items_center().text_size(12)
        .border_b(1).border_color(colors.border)
        .child(svg("mods/nexus-reader/book.svg").size(14).flex_none().text_color(colors.muted))
        .child(div().flex_1().min_w(0).truncate().child(name))
        .when(Boolean(doc && (!doc.machine || window()?.platform === "windows")), el => el.child(
          div().id("reader-edit").size(23).flex_none().flex().items_center().justify_center()
            .rounded(4).text_color(colors.muted).cursor_pointer().tooltip("Edit Markdown")
            .hover(style => style.bg(colors.hover).text_color(colors.foreground))
            .on_click(() => openInEditor({ ...doc, preview: false }))
            .child(svg("mods/nexus-reader/pencil.svg").size(14))
        ))
        .when(Boolean(doc), el => el.child(
          div().id("reader-close").size(24).flex_none().flex().items_center().justify_center()
            .rounded(4).text_color(colors.muted).cursor_pointer().tooltip("Back to Files")
            .hover(style => style.bg(colors.hover).text_color(colors.foreground))
            .on_click(() => run("layout.select", { stack: "panel-body", child: "files" }))
            .child(svg("mods/pane/close.svg").size(15).relative().top(1))
        )))
      .child(doc
        ? div().id("reader-scroll").flex_1().min_h(0).overflow_y_scrollbar()
          .px(14).py(12).text_size(13)
          .child(TextView.markdown("reader-content", doc.text))
        : div().p(14).text_size(12).text_color(colors.dim).child(this.message));
  }
}
