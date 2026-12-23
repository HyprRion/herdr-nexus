// Herdr Nexus distribution (HyprRion): adapted for the Nexus layout. See THIRD-PARTY-NOTICES.md.
import { focusPendingShell, newShell, startFolder, renderShellSidebar, syncShellLayout } from "./shell-sidebar.js";
import { View, div, svg, image } from "gpui-kit";
import { splitAgentArgv } from "./split-agent.js";
import { h_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, run, openOverlay, closeOverlay, theme, window, shared, layout, settings, knownAgents, checking, focused, props, nextCommand, hc, exec, appHome, notify } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Same as the agents mod: drops a status glyph, keeps a leading bracket or quote.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

// A tab Herdr named (unnamed, or after its program) follows its agent's live
// title, as the agents list does; a name the person gave stays.
function label(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

export default class Tabs extends View {
  init(_props, cx) {
    this.pressed = null;
    this.shellResize = {};
    this.scroll = ScrollHandle.new();
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    if (!this.panels || typeof this.panels !== "object" || Array.isArray(this.panels)) this.panels = {};
    this.swipe = { acc: 0, steps: 0, at: 0, last: 0 };
    this.launchAgents = { ...(shared("new-menu.agents") ?? {}) };
    this.launchChecks = {};
    this.starting = new Set();
    if (props()?.toolbar && !props()?.popup && !checking()) {
      cx.spawn(async cx => {
        for (;;) {
          const command = await nextCommand();
          if (command === "equalize") await this.equalizePanes();
          if (command === "shell") await newShell();
          if (command.startsWith("agent-tab:")) {
            const request = JSON.parse(command.slice("agent-tab:".length));
            cx.spawn(async task => this.openAgentTab(request, task));
          }
        }
      });
    }
    if (props()?.toolbar && !checking()) {
      this.syncLaunchAgents(cx);
      cx.timer.every(1000, cx => this.syncLaunchAgents(cx));
      if (!props()?.popup) cx.timer.every(250, () => focusPendingShell());
    }
  }

  // One tab per wheel notch. A touchpad or smooth-scrolling mouse sends many
  // small events per gesture: a short swipe or one smoothed notch (about
  // 25 px) switches one tab, a longer swipe keeps going a tab per 60 px, at
  // most one every 100 ms so each shows.
  wheel(e) {
    if (e.delta_lines) {
      if (e.delta_lines.y) run(e.delta_lines.y > 0 ? "tab.prev" : "tab.next");
      return;
    }
    const s = this.swipe, now = Date.now();
    // Phases often arrive only as moves (a macOS touchpad included): a pause
    // or a turn starts a new gesture.
    if (e.touch_phase === "started" || now - s.at > 250 || e.delta.y * s.acc < 0) Object.assign(s, { acc: 0, steps: 0 });
    s.at = now;
    s.acc += e.delta.y;
    const need = s.steps ? 60 : 20;
    if (Math.abs(s.acc) < need || now - s.last < 100) return;
    s.acc -= Math.sign(s.acc) * need;
    s.steps++;
    s.last = now;
    run(e.delta.y > 0 ? "tab.prev" : "tab.next");
  }

  // The side panel is remembered per space: switching shows that space's choice
  // (closed if it never had one), and opening or closing it records it.
  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  syncLaunchAgents(cx) {
    const machine = spaces().find(s => s.active)?.machine ?? null;
    const key = machine ?? "";
    const last = this.launchChecks[key];
    if (last && (last.pending || Date.now() - last.at < 60000)) return;
    this.launchChecks[key] = { pending: true, at: Date.now() };
    cx.spawn(async cx => {
      try {
        this.launchAgents[key] = await knownAgents({ on: machine });
      } catch {
        this.launchAgents[key] = [];
      } finally {
        this.launchChecks[key] = { pending: false, at: Date.now() };
        cx.notify();
      }
    });
  }

  render() {
    if (props()?.shellSidebar) return renderShellSidebar(this.shellResize);
    if (props()?.toolbar) return this.renderTools();
    const t = theme();
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    const active = shown.findIndex(tab => tab.active);
    const selected = shown[active]?.id;
    if (selected !== this.selected || active !== this.selectedIndex) {
      this.selected = selected;
      this.selectedIndex = active;
      if (active >= 0) this.scroll.scroll_to_item(active);
    }
    const stop = (_e, cx) => cx.stop_propagation();
    const item = (c, i) => {
      const lead = panes().find(p => p.tab === c.id && p.program?.agent) ?? panes().find(p => p.tab === c.id);
      const program = lead?.program;
      const name = label(c, lead);
      return h_flex().id(`tab-${c.id}`).h(29).px(10).gap(7).rounded(7).items_center().flex_none().text_size(12.8)
        // A rename or status dot on this or an earlier tab can push the active one out.
        .when(i <= active, el => el.on_size_change((_size, cx) => { this.scroll.scroll_to_item(active); cx.notify(); }))
        .border(1).border_color(c.active ? t.border : t.chrome).bg(c.active ? t.raised : t.chrome).text_color(c.active ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex(x => x.id === c.id) + 1 });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(program?.icon), el => el.child(program.tint ? svg(program.icon).size(14).text_color(t.muted) : image(program.icon).size(14)))
        .child(div().max_w(170).truncate().child(c.zoomed ? `${name} Z` : name))
        .when(c.status === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
        .when(c.status === "blocked" || c.status === "done", el => el.child(div().size(6).rounded(3).bg(t[c.status])))
        .when(c.active, el => el.child(div().id(`close-${c.id}`).text_color(t.dim).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/pane/close.svg").size(12))));
    };
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    const enabled = [...new Set([...(shared("workspace.panels") ?? ["files", "changes"]), "reader", "git-graph", "shells", "editor-panel", "git-detail"])];
    this.syncPanel(space, panel, body, enabled);
    return h_flex().size_full().min_w(0).px(10).pl(lightsPadding).gap(3).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .on_mouse_up("left", () => { this.pressed = null; })
      .on_scroll_wheel(e => this.wheel(e))
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(3).overflow_x_scrollbar().track_scroll(this.scroll)
        .on_size_change((_size, cx) => { if (active >= 0) { this.scroll.scroll_to_item(active); cx.notify(); } })
        .children(shown.map(item)));
  }


  async equalizePanes() {
    const space = spaces().find(item => item.active);
    const tab = space?.tabs.find(item => item.active);
    if (!tab || tab.panes < 2) return;
    const paneIds = () => panes().filter(pane => pane.tab === tab.id).map(pane => pane.pane).sort();
    try {
      const reply = await exec("node", [
        appHome() + "/mods/nexus-tools/equalize.mjs", space.machine ?? "", space.id, tab.id,
      ], { timeout: 6500 });
      if (reply.code !== 0) throw new Error("Could not read the current split layout.");
      if (!spaces().some(item => item.id === space.id && item.active && item.tabs.some(t => t.id === tab.id && t.active))) return;
      const plan = JSON.parse(reply.stdout);
      if (JSON.stringify(plan.paneIds.sort()) !== JSON.stringify(paneIds())) {
        throw new Error("The split layout changed. Press the shortcut again.");
      }
      const zoomed = panes().find(pane => pane.tab === tab.id && pane.zoomed);
      if (zoomed) run("pane.zoom", { pane: zoomed.pane });
      for (const args of plan.changes) run("layout.resize", args);
    } catch (error) {
      notify({ title: "Equalize panes", body: error.message, level: "warning" });
    }
  }

  async openAgentTab({ name, space: id, argv, folder }, cx) {
    if (!Array.isArray(argv) || !argv.length) return;
    const key = JSON.stringify([id, argv]);
    if (this.starting.has(key)) {
      notify({ title: name, body: "Already starting…", level: "info" });
      return;
    }
    this.starting.add(key);
    cx.notify();
    let pending = true;
    try {
      const active = spaces().find(s => s.active);
      if ((active?.id ?? null) !== (id ?? null)) return;
      cx.spawn(async task => {
        await task.sleep(1200);
        if (pending) notify({ title: name, body: "Starting…", level: "info" });
      });
      const machine = active?.machine;
      const originalTab = active?.tabs.find(t => t.active)?.id;
      const from = focused();
      const cwd = folder || startFolder(active);
      // A Core terminal labelled with only its space gets its own native tab.
      const prefix = machine ? machine + "/" : "";
      const localSpace = id ? (prefix && id.startsWith(prefix) ? id.slice(prefix.length) : id)
        : "sp-agent-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
      const args = ["run", "--json", "--bg", "--keep", "--no-parent", "--no-notify",
        "--label", "herdr.space=" + localSpace];
      if (machine) args.push("--on", machine);
      if (cwd) args.push("--cwd", cwd);
      const launch = splitAgentArgv(argv, machine);
      let result = await hc([...args, "--", ...launch]);
      // A Windows SSH host can lack sh. Retry only a definite missing sh executable.
      if (machine && result.code && /(?:could not find|not found|cannot find)[^\n]{0,48}\bsh\b|\bsh\b[^\n]{0,48}(?:not found|os error 2)/i.test(result.stderr + result.stdout))
        result = await hc([...args, "--", ...argv]);
      if (result.code) throw Error(result.stderr || result.stdout || "Could not start the Agent.");
      let { address } = JSON.parse(result.stdout);
      if (!address) throw Error("Core did not return a terminal address.");
      if (machine && !address.includes("/")) address = prefix + address;
      const started = Date.now();
      let reported = false;
      while (Date.now() - started < 30000) {
        const pane = panes().find(p => p.terminal === address);
        if (pane) {
          if (name) run("tab.rename", { id: pane.tab, name });
          const shown = spaces().find(s => s.active);
          const tab = shown?.tabs.find(t => t.active)?.id;
          if (!reported && ((!id && shown?.id === localSpace) || (shown?.id === id &&
              ((tab === originalTab && focused()?.terminal === from?.terminal) || tab === pane.tab))))
            run("pane.focus", { pane: pane.pane });
          else if (reported) notify({ title: name, body: "Session ready: " + address, level: "info" });
          return;
        }
        if (!reported && Date.now() - started >= 6000) {
          const state = await hc(["get", address, "--json"]).catch(() => null);
          if (state?.code === 0 && JSON.parse(state.stdout).state === "finished")
            throw Error("The Agent exited during startup: " + address);
          reported = true;
          notify({ title: name, body: "Waiting for the session: " + address, level: "info" });
        }
        await cx.sleep(reported ? 750 : 150);
      }
      notify({ title: name, body: "No pane appeared. Check terminal " + address + " before retrying.", level: "warning" });
    } catch (error) {
      notify({ title: "Could not open Agent", body: String(error.message || error), level: "error" });
    } finally {
      pending = false;
      this.starting.delete(key);
      cx.notify();
    }
  }

  renderTools() {
    const t = theme(), root = layout();
    const space = spaces().find(s => s.active);
    const panel = find(root, "panel"), body = find(root, "panel-body");
    const enabled = shared("workspace.panels") ?? ["files", "changes"];
    if (!props()?.popup) {
      this.syncPanel(space, panel, body, [...new Set([...enabled, "reader", "git-graph", "shells", "editor-panel", "git-detail"])]);
      syncShellLayout(space);
    }
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, icon, tip, click, { ready = true, on = false } = {}) => div().id(id).size(24).flex_none().flex().items_center().justify_center().rounded(5)
      .text_color(on ? t.foreground : t.muted).bg(on ? t.selected : t.chrome).opacity(ready ? 1 : 0.35).tooltip(tip)
      .when(ready, el => el.cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground)))
      .on_mouse_down("left", stop).on_click(() => {
        if (!ready) return;
        const overlay = props()?.overlay;
        if (overlay && props()?.popup) closeOverlay(overlay);
        click();
      }).child(icon);
    const launchInSplit = (name, argv) => {
      const activeTab = space?.tabs.find(t => t.active);
      const targets = panes().filter(p => p.tab === activeTab?.id && p.terminal && (p.program?.agent || p.status));
      const target = targets.find(p => p.pane === focused()?.pane) ?? targets[0];
      if (target) {
        const command = splitAgentArgv(argv, space?.machine);
        const folder = startFolder(space);
        if (folder && target.pane === focused()?.pane && folder !== target.cwd) {
          run("terminal.open", { place: "right", folder, argv: command });
          return;
        }
        run("pane.split", { pane: target.pane, direction: "right", ...(command ? { argv: command } : {}) });
      } else {
        const folder = startFolder(space);
        run("nexus-tools.agent-tab:" + JSON.stringify({ name, space: space?.id, argv, folder }));
      }
    };
    const launchEntries = this.launchAgents[space?.machine ?? ""] ?? [];
    const launchButton = key => {
      const agent = launchEntries.find(a => a.key === key);
      const busy = this.starting.has(JSON.stringify([space?.id, agent?.run]));
      const ready = Boolean(agent?.installed) && !busy;
      const names = { claude: "Claude Code", codex: "Codex", opencode: "OpenCode", antigravity: "Antigravity" };
      const icon = image("mods/nexus-tools/launchers/" + key + ".svg").size(16);
      return button("launch-" + key, icon, busy ? "Starting " + agent.name + "…" : ready ? "New " + agent.name + " split" : names[key] + " is unavailable on this machine",
        () => launchInSplit(agent.name, agent.run), { ready });
    };
    const panelButton = (id, label, icon) => {
      const on = panel && !panel.hidden && body?.active === id;
      const glyph = id === "git-graph" ? image(icon).size(18) : svg(icon).size(15);
      return button(`panel-${id}`, glyph, label, () => {
          if (on) run("layout.hide", { id: "panel" });
          else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
        }, { on });
    };
    const row = h_flex().size_full().min_w(0).items_center().bg(t.chrome);
    if (!props()?.popup && (find(root, "sidebar")?.size?.px ?? 268) < 256) {
      return row.justify_center().child(button("sidebar-tools", svg("icons/shell.svg").size(16), "Workspace tools", () =>
        openOverlay({ mod: "nexus-tools", kind: "popup", width: 268, height: 34, props: { toolbar: true, popup: true } })));
    }
    return row.justify_evenly()
      .child(button("tab-new", svg("mods/workspace-chrome/plus.svg").size(14), "New menu", () => openOverlay({ mod: "nexus-menu", kind: "popup", width: 250, height: 512 })))
      .child(panelButton("shells", "Terminal", "icons/shell.svg"))
      .when(enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))
      .child(panelButton("reader", "Markdown Reader", "mods/nexus-reader/book.svg"))
      .when(enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")))
      .child(panelButton("git-graph", "Git Graph", "mods/nexus-git/icons/git.svg"))
      .children(["claude", "codex", "opencode", "antigravity"].map(launchButton));
  }
}
