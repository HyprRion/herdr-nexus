// Herdr Nexus distribution (HyprRion): adapted for the Nexus layout. See THIRD-PARTY-NOTICES.md.
// Agents in grouped or priority views; parents take their most urgent sub-agent's place.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { displayStatus, statusIndicator } from "./agent-status.js";
import { sessionTitle } from "./session-title.js";
import { agents, terminals, focused, spaces, run, theme, shared, setShared, setAgentOrder, openOverlay, closeOverlay, props, window, layout, appHome, checking, exec, home, readTextFile, watchFolder } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
// A sub-agent without a pane isn't in agents(): its raw word, error counting as
// blocked. It's never done: it reports to its parent, and the parent's done is the news.
const kidStatus = (k, listed) => {
  const s = listed.get(k.address) ?? k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};
const SORTS = [
  { id: "priority", label: "Priority", icon: "clock" },
  { id: "grouped", label: "Grouped by space", icon: "layers" },
];
const sortOf = () => SORTS.find((s) => s.id === shared("agents.sort")) ?? SORTS[0];
const SECTION = { 4: "Needs you", 3: "Done", 2: "Working", 1: "Idle" };
const SECTION_STATUS = { 4: "blocked", 3: "done", 2: "working" };

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// The agent's icon from the app's program table: a one-color glyph or a picture.
function icon(p, size, color) {
  if (["claude", "codex", "opencode", "antigravity"].includes(p?.key)) {
    return image("mods/nexus-tools/launchers/" + p.key + ".svg").size(size).flex_none();
  }
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

const agyTargets = all => all.filter(t => t.state === "live" && !t.address.includes("/") &&
  t.program?.key === "antigravity").map(t => [t.address, String(t.created_ms)]);
const activeWindow = () => window()?.visible !== false && window()?.active !== false;

export default class Agents extends View {
  init(_props, cx) {
    if (props()?.sortMenu) return;
    this.folded = new Set();
    // Each agent's last state and when it changed (ms), kept across restarts.
    try { this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}"); } catch { this.changed = {}; }
    if (!this.changed || typeof this.changed !== "object" || Array.isArray(this.changed)) this.changed = {};
    try { this.pendingPins = JSON.parse(localStorage.getItem("pins") ?? "[]"); } catch { this.pendingPins = []; }
    if (!Array.isArray(this.pendingPins)) this.pendingPins = [];
    if (!this.pendingPins.length) localStorage.removeItem("pins");
    this.migratingPins = new Set();
    this.agyTitles = {};
    this.agyTitlesPending = false;
    this.renameStamp = shared("nexus.agy.rename")?.stamp;
    this.agyRevision = 0;
    if (!checking()) {
      cx.timer.every(4000, next => this.refreshAgyTitles(next));
      cx.timer.every(30000, next => next.notify());
    }
  }

  stopAgyWatch() {
    for (const watch of this.agyWatches ?? []) watch.pending?.cancel();
    this.agyWatches = null;
    this.agySwitched = null;
    this.agyFollowup?.cancel();
    this.agyFollowup = null;
  }

  close() { this.stopAgyWatch(); }

  watchAgy(cx) {
    if (this.agyWatches) return;
    // One pair of native watches for all local panes. Ignore SQLite's reader lock (-shm),
    // scratch files and context caches, including the ones written by our own reads.
    const snapshots = new Map();
    const switchedTargets = this.agySwitched = new Map();
    const watches = this.agyWatches = [
      { dir: home() + "/.gemini/antigravity-cli", file: /^conversation_summaries\.db(?:-wal)?$/i },
      { dir: home() + "/.config/herdr-context", file: /^antigravity-(t[\da-z]+)\.json$/i, snapshot: true },
    ];
    for (const watch of watches) cx.spawn(async next => {
      try {
        while (this.agyWatches === watches) {
          watch.pending = watchFolder(watch.dir);
          const paths = await watch.pending;
          if (this.agyWatches !== watches || !paths.length) return;
          if (!activeWindow()) { this.stopAgyWatch(); return; }
          const matches = paths.map(path => watch.file.exec(path.split(/[\\/]/).pop())).filter(Boolean);
          if (!matches.length) continue;
          if (watch.snapshot) {
            // Status lines can rewrite the same JSON on every tick. Only a new session
            // needs a title lookup; ordinary token updates stay on the context cadence.
            const live = new Map(agyTargets(terminals()));
            let switched = false;
            for (const [, address] of matches) {
              if (!live.has(address)) continue;
              try {
                const data = JSON.parse(await readTextFile(`${watch.dir}/antigravity-${address}.json`));
                const id = data?.sessionId;
                if (id && snapshots.get(address) !== id) {
                  if (snapshots.has(address)) switchedTargets.set(address, live.get(address));
                  snapshots.set(address, id);
                  switched = true;
                }
              } catch { /* A later write or regular poll will pick it up. */ }
            }
            if (!switched || this.agyWatches !== watches) continue;
          }
          if (this.agyFollowup || this.renameProbe) continue;
          // Coalesce database bursts, especially while an agent is streaming.
          const delay = Math.max(50, (this.agyLastRefresh || 0) + (this.agyBusy ? 3800 : 650) - Date.now());
          this.agyFollowup = next.timer.after(delay, tick => {
            this.agyFollowup = null;
            this.refreshAgyTitles(tick, true);
          });
        }
      } catch { /* The normal low-frequency poll remains available. */ }
    });
  }

  syncAgy(cx, all) {
    const targets = agyTargets(all);
    const key = JSON.stringify(targets);
    const visible = activeWindow() && targets.length > 0;
    const event = shared("nexus.agy.rename");
    const renamed = event?.stamp && event.stamp !== this.renameStamp &&
      targets.some(([address, created]) => address === event.address && created === event.created);
    this.renameStamp = event?.stamp;
    const changed = this.agyViewKey !== key || this.agyVisible !== visible;
    this.agyViewKey = key;
    this.agyVisible = visible;
    if (changed || renamed) {
      this.agyRevision++;
      this.renameProbe = null;
    }
    if (!visible) {
      this.stopAgyWatch();
      if (!targets.length && this.agyLastKey) {
        this.agyTitles = {};
        this.agyLoadedKey = this.agyLastKey = null;
      }
      return;
    }
    this.watchAgy(cx);
    if (renamed) {
      const probe = this.renameProbe = { address: event.address, before: this.agyTitles[event.address]?.title };
      this.agyFollowup?.cancel();
      this.agyFollowup = null;
      for (const delay of [0, 500, 1000, 2000]) cx.timer.after(delay, next => {
        if (this.renameProbe !== probe) return;
        this.refreshAgyTitles(next, true);
        if (delay === 2000) this.renameProbe = null;
      });
    } else if (changed) cx.timer.after(0, next => this.refreshAgyTitles(next, true));
  }

  refreshAgyTitles(cx, immediate = false) {
    if (!activeWindow()) {
      this.agyVisible = false;
      this.stopAgyWatch();
      return;
    }
    if (this.agyTitlesPending) {
      if (immediate) this.agyQueued = true;
      return;
    }
    const targets = agyTargets(terminals());
    if (!targets.length) return;
    const ids = new Set(targets.map(([address]) => address));
    this.agyBusy = agents().some(a => ids.has(a.address) && ["working", "blocked"].includes(a.status));
    const key = JSON.stringify(targets);
    if (!immediate && key === this.agyLastKey && Date.now() - this.agyLastRefresh < (this.agyBusy ? 3800 : 15500)) return;
    const sameTargets = key === this.agyLoadedKey;
    const switches = new Map(this.agySwitched ?? []);
    this.agyLastKey = key;
    this.agyLastRefresh = Date.now();
    this.agyTitlesPending = true;
    const revision = this.agyRevision;
    const probe = this.renameProbe;
    cx.spawn(async cx => {
      let titles;
      try {
        const result = await exec("node", ["--no-warnings", appHome() + "/mods/nexus-pane/context.mjs",
          "agy-titles", key], { timeout: 5000 });
        if (result.code !== 0) return;
        titles = JSON.parse(result.stdout);
      } catch { return; }
      finally {
        this.agyTitlesPending = false;
        if (this.agyQueued) {
          this.agyQueued = false;
          cx.timer.after(0, next => this.refreshAgyTitles(next, true));
        }
      }
      if (revision !== this.agyRevision || !activeWindow() || key !== JSON.stringify(agyTargets(terminals()))) return;
      this.agyLoadedKey = key;
      if (probe && titles[probe.address] && titles[probe.address] !== probe.before) this.renameProbe = null;
      const next = Object.fromEntries(targets.filter(([address]) => typeof titles[address] === "string")
        .map(([address, created]) => [address, { created, title: titles[address] }]));
      // A history switch can keep the same name. Never put titles or session IDs in shared.json.
      const dirty = targets.filter(([address, created]) => switches.get(address) === created ||
        (sameTargets && this.agyTitles[address]?.title !== next[address]?.title && address !== probe?.address));
      for (const address of switches.keys()) this.agySwitched?.delete(address);
      const changed = JSON.stringify(next) !== JSON.stringify(this.agyTitles);
      this.agyTitles = next;
      if (dirty.length) setShared("nexus.agy.changed", { targets: Object.fromEntries(dirty), stamp: Date.now() });
      else if (changed) cx.notify();
    });
  }

  // Stamps agents whose state changed. Done and idle count as one: looking at a
  // finished agent turns done into idle, and looking isn't the agent doing anything.
  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const s = a.status === "done" ? "idle" : a.status;
      if (this.changed[a.address]?.s === s) continue;
      this.changed[a.address] = { s, at: now };
      dirty = true;
    }
    if (!dirty) return;
    // Gone and old: the list alone is empty right after a start.
    const listed = new Set(list.map((a) => a.address));
    for (const [k, c] of Object.entries(this.changed)) if (!listed.has(k) && now - c.at > 30 * 86400000) delete this.changed[k];
    localStorage.setItem("changed", JSON.stringify(this.changed));
  }

  // Keep offline pins until their terminal returns, and keep each pending until
  // core echoes the label so a failed write doesn't erase the old pin.
  migratePins(all) {
    const listed = new Map(all.filter((t) => t.state === "live").map((t) => [t.address, t]));
    const pending = this.pendingPins.filter((address) => {
      const terminal = listed.get(address);
      if (!terminal) return true;
      if (terminal.labels?.["herdr.pinned"]) return false;
      if (!this.migratingPins.has(address)) {
        this.migratingPins.add(address);
        run("terminal.pin", { terminal: address, pinned: true });
      }
      return true;
    });
    if (pending.length === this.pendingPins.length) return;
    this.pendingPins = pending;
    if (pending.length) localStorage.setItem("pins", JSON.stringify(pending));
    else localStorage.removeItem("pins");
  }

  since(a) {
    return this.changed[a.address]?.at ?? 0;
  }

  rank(a) {
    return RANK[a.status] ?? 0;
  }

  sortMenu(t) {
    const on = sortOf().id;
    return v_flex()
      .w_full()
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).child("Sort agents"))
      .children(SORTS.map((s) => h_flex()
        .id(`sort-${s.id}`)
        .h(31)
        .px(8)
        .gap(9)
        .rounded(7)
        .items_center()
        .text_color(t.foreground)
        .hover((el) => el.bg(t.hover))
        .on_click(() => {
          setShared("agents.sort", s.id);
          closeOverlay(props().overlay);
        })
        .child(svg(`mods/workspace-chrome/${s.icon}.svg`).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().child(s.label))
        .when(s.id === on, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(14).flex_none().text_color(t.foreground)))));
  }

  peek(addr) {
    run("terminal.peek", { terminal: addr });
  }

  // Live sub-agents of `addr`, depth first, each with the tree lines in front of it.
  tree(all, addr, lead = []) {
    const kids = all.filter((k) => k.parent === addr && k.state === "live");
    return kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      return [
        { t: k, lines: [...lead, last ? "└" : "├"] },
        ...this.tree(all, k.address, [...lead, last ? "" : "│"]),
      ];
    });
  }

  subRow(t, s, shown) {
    const k = s.t;
    const st = kidStatus(k, this.listed);
    const pic = icon(k.program, 14, t.foreground);
    const on = k.address === shown;
    return h_flex()
      .id(`sub-${k.address}`)
      .pl(39)
      .pr(8)
      .rounded(8)
      .h(26)
      .flex_none()
      .gap(0)
      .items_center()
      .text_size(12.5)
      .when(on, (el) => el.bg(t.raised))
      .hover((s) => s.bg(t.hover))
      .on_click(() => (this.listed.has(k.address) ? run("pane.focus", { terminal: k.address }) : this.peek(k.address)))
      .children(s.lines.map(l => div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()
        .when(Boolean(l), el => el.border_l(1.5).border_color(t.input))
        .when(l === "└" || l === "├", el => el.border_b(1.5).rounded_bl(6))))
      .when(Boolean(pic), el => el.child(div().mr(8).child(pic)))
      .child(div().flex_1().truncate().text_color(on ? t.foreground : t.muted).child(k.name || k.template || k.program?.name || k.address))
      .child(statusIndicator(t, displayStatus(st, k), `sub-status-${k.address}`));
  }

  render(cx) {
    const t = theme();
    if (props()?.sortMenu) return this.sortMenu(t);
    const collapsed = narrow();
    const sort = sortOf();
    let list = agents();
    this.listed = new Map(list.map((a) => [a.address, a.status]));
    const all = terminals();
    if (!checking()) this.syncAgy(cx, all);
    const terminalsByAddress = new Map(all.map(terminal => [terminal.address, terminal]));
    this.migratePins(all);
    const shown = focused()?.agent;
    const now = Date.now();
    this.track(list, now);
    // A kept sub-agent (one with a pane) is in agents() too: where a tree shows
    // it, it gets no row of its own, unless it's pinned.
    const nested = new Set(collapsed ? [] : list.flatMap((a) => this.tree(all, a.address).map((s) => s.t.address)));
    list = list.filter((a) => a.pinned || !nested.has(a.address));
    const byPriority = sort.id === "priority";
    const urgency = new Map(list.map((a) => [a.address, Math.max(this.rank(a), ...this.tree(all, a.address).map((s) => RANK[kidStatus(s.t, this.listed)] ?? 0))]));
    const rankOf = (a) => urgency.get(a.address);
    if (byPriority) list = [...list].sort((x, y) => rankOf(y) - rankOf(x) || this.since(y) - this.since(x) || y.seq - x.seq);
    const pinned = list.filter((a) => a.pinned);
    const rest = list.filter((a) => !a.pinned);
    list = [...pinned, ...rest];
    setAgentOrder(list.map((a) => a.address));

    const withKids = (a, i) => {
      const subs = collapsed ? [] : this.tree(all, a.address);
      const r = row(a, i, subs);
      if (this.folded.has(a.address)) return [r];
      return [r, ...subs.map((s) => this.subRow(t, s, shown))];
    };

    // The fold chevron; folded, the count too, colored by the most urgent one.
    const fold = (a, subs) => {
      const sts = subs.map((s) => kidStatus(s.t, this.listed));
      const top = sts.reduce((m, s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);
      const open = !this.folded.has(a.address);
      return div()
        .id(`fold-${a.address}`)
        .h(18)
        .px(3)
        .gap(3)
        .flex()
        .items_center()
        .rounded(4)
        .text_size(11)
        .text_color(open ? t.dim : (t[top] ?? t.dim))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          open ? this.folded.add(a.address) : this.folded.delete(a.address);
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none())
        .when(!open, (el) => el.child(String(subs.length)));
    };

    const allSpaces = spaces();
    const spaceById = new Map(allSpaces.map(s => [s.id, s]));
    const tabs = new Map(allSpaces.flatMap(s => s.tabs).map(tab => [tab.id, tab]));
    const labels = new Map(list.map(a => {
      const terminal = terminalsByAddress.get(a.address);
      const cached = this.agyTitles[a.address];
      const agyTitle = cached?.created === String(terminal?.created_ms) ? cached.title : null;
      return [a.address, sessionTitle(a, tabs.get(a.tab), terminal?.cwd, spaceById.get(a.space)?.folder,
        terminal?.report, agyTitle)];
    }));

    const row = (a, i, subs = []) => {
      const pic = icon(a.program, 16, t.foreground);
      const status = displayStatus(a.status, terminalsByAddress.get(a.address));
      const indicator = statusIndicator(t, status, `status-${a.address}`);
      // Keep the device on rows that have no space header.
      const machine = a.address.includes("/") ? a.address.split("/")[0] : null;
      if (collapsed) {
        return h_flex()
          .id(`ag-${a.address}`)
          .h(26)
          .px(8)
          .flex_none()
          .items_center()
          .gap(4)
          .hover((s) => s.bg(t.hover))
          .on_click(() => run("pane.focus", { pane: a.pane }))
          .child(div().flex_1().min_w(0).whitespace_nowrap().text_right().text_color(t.muted).child(String(i + 1)))
          .child(indicator);
      }
      const when = this.since(a);
      const idle = a.status === "idle" && !a.focused;
      const isPinned = a.pinned;
      const pin = div()
        .id(`pin-${a.address}`)
        .flex_none()
        .p(2)
        .rounded(4)
        .text_color(t.dim)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(isPinned ? "Unpin" : "Pin to the top")
        .on_click((_e, cx) => {
          cx.stop_propagation();
          run("terminal.pin", { terminal: a.address, pinned: !isPinned });
          // The row moves away from under the pointer, and no hover-out comes.
          this.hovered = null;
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/${isPinned ? "pin-off" : "pin"}.svg`).size(13));
      // Grouped rows already have a space heading. Else keep the space as context.
      const full = byPriority || isPinned;
      const name = labels.get(a.address);
      const spaceName = full && a.space_name !== name ? a.space_name : null;
      return h_flex()
        .id(`ag-${a.address}`)
        .px(8)
        .h(30)
        .flex_none()
        .rounded(8)
        .items_center()
        .gap(9)
        .when(a.focused, (el) => el.bg(t.selected))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_hover((on, cx) => {
          if (on) this.hovered = a.address;
          else if (this.hovered === a.address) this.hovered = null;
          cx.notify();
        })
        .on_click(() => run("pane.focus", { pane: a.pane }))
        .when(Boolean(pic), el => el.child(div().id(`agent-fold-${a.address}`)
          .when(subs.length > 0, el => el.on_click((_e, cx) => {
            cx.stop_propagation();
            this.folded.has(a.address) ? this.folded.delete(a.address) : this.folded.add(a.address);
            cx.notify();
          })).child(pic)))
        .child(h_flex().flex_1().min_w(0).gap(5).items_center()
          .child(div().min_w(0).when(Boolean(spaceName), el => el.max_w(155)).truncate().text_color(idle ? t.muted : t.foreground).child(name))
          .when(Boolean(spaceName), el => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`\u00b7 ${spaceName}`))))
        .when(full && Boolean(machine), el => el.child(div().text_size(10).text_color(t.dim).child(machine)))
        .when(subs.length > 0, el => el.child(fold(a, subs)))
        .when(this.hovered === a.address, el => el.child(pin))
        .when(this.hovered !== a.address && Boolean(when), el => el.child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - when))))
        .child(indicator);
    };

    // Groups in list order: spaces (grouped) or priority sections. Agents of a
    // space are next to each other in agents(), so neighbours make a group.
    const groups = pinned.length ? [{ id: "pinned", label: "Pinned", status: null, members: pinned }] : [];
    for (const a of rest) {
      const r = rankOf(a) || RANK.idle;
      const id = byPriority ? `sec-${r}` : `sp-${a.space}`;
      if (groups.at(-1)?.id === id) groups.at(-1).members.push(a);
      else groups.push({
        id,
        label: byPriority ? SECTION[r] : a.space_name || "",
        status: byPriority ? SECTION_STATUS[r] : null,
        machine: byPriority ? null : spaceById.get(a.space)?.machine,
        members: [a],
      });
    }

    // Group headings label the list. All group members stay visible.
    const header = (g) => h_flex()
      .id(g.id)
      .px(8)
      .pt(8)
      .h(30)
      .flex_none()
      .gap(6)
      .items_center()
      .text_size(11)
      .font_medium()
      .child(div().min_w(0).truncate().text_color(t[g.status] ?? t.dim).child(g.label))
      .when(Boolean(g.machine), (el) => el.child(h_flex().min_w(0).gap(4)
        .child(div().flex_none().text_color(t.dim).child("\u00b7"))
        .child(div().min_w(0).truncate().text_size(10).text_color(t.dim).child(g.machine))))
      .when(byPriority, (el) => el.child(div().text_color(t.dim).child(String(g.members.length))));
    const rows = collapsed
      ? list.flatMap(withKids)
      : groups.flatMap((g) => [header(g), ...g.members.flatMap(withKids)]);

    return v_flex()
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .text_size(13)
      .when(!collapsed, (el) =>
        el.child(
          h_flex()
            .px(16)
            .h(41)
            .pt(14)
            .pb(5)
            .flex_none()
            .items_center()
            .justify_between()
            .child(div().text_size(11.5).font_medium().text_color(t.dim).child("Agents"))
            .child(
              div()
                .id("ag-sort")
                .text_size(11)
                .text_color(t.dim)
                .hover((s) => s.text_color(t.foreground))
                .on_click(() => openOverlay({ mod: "nexus-agents", kind: "popup", width: 200, height: 140, props: { sortMenu: true } }))
                .tooltip(`Sort agents: ${sort.label}`)
                .child(svg(`mods/workspace-chrome/${sort.icon}.svg`).size(14)),
            ),
        ),
      )
      .when(list.length === 0 && !collapsed, (el) =>
        el.child(div().px(12).text_size(12).text_color(t.dim).child("No agent status yet. Agents show up here when they report their status. Older versions and agents inside tmux may not.")),
      )
      .child(v_flex().id("ag-list").flex_1().min_h(0).px(collapsed ? 0 : 8).overflow_y_scroll().children(rows))
      .when(collapsed, (el) =>
        el.child(
          h_flex()
            .h(28)
            .items_center()
            .justify_center()
            .child(
              div()
                .id("collapse")
                .text_size(13)
                .text_color(t.dim)
                .hover((s) => s.text_color(t.foreground))
                .on_click(toggleSidebar)
                .child("»"),
            ),
        ),
      );
  }
}
