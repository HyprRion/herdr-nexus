// Herdr Nexus distribution (HyprRion): adapted for the Nexus layout. See THIRD-PARTY-NOTICES.md.
import { View, div, svg, image, PathBuilder } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { splitAgentArgv } from "./split-agent.js";
import { sessionTitle } from "./session-title.js";
import {
  agents, appHome, checking, closeOverlay, exec, focused, hc, knownAgents, notify, openOverlay, panes,
  props, run, shared, setShared, spaces, terminals, theme, home, readTextFile, watchFolder, window as appWindow,
} from "herdr";

const GROUPS = "nexus-pane.v1";
const AGENTS = ["claude", "codex", "opencode", "antigravity"];
const CONTEXT_AGENTS = AGENTS;
const SESSION_HISTORY = new Map([
  ["claude", "/resume"], ["codex", "/resume"], ["opencode", "/continue"], ["antigravity", "/resume"],
]);
const acceptsAgentCommand = state => state === "idle" || state === "done" || state === "error";
const numberLabel = value => value >= 1000 ? `${Number((value / 1000).toFixed(1))}k` : String(value);
const canRename = program => AGENTS.includes(program);
const stop = (_event, cx) => cx.stop_propagation();

function contextRing(colors, ratio, percent) {
  const size = 14;
  const center = size / 2;
  const radius = 5;
  const ring = div().relative().size(size).flex_none()
    .child(div().absolute().top(1).left(1).size(12).rounded(6).border(2).border_color(colors.border));
  if (ratio === 0) return ring;
  const arc = PathBuilder.stroke(2).move_to(center, center - radius);
  if (ratio === 1) {
    arc.arc_to(radius, radius, 0, false, true, center, center + radius)
      .arc_to(radius, radius, 0, false, true, center, center - radius).close();
  } else {
    const angle = ratio * 2 * Math.PI;
    arc.arc_to(radius, radius, 0, ratio > 0.5, true,
      center + radius * Math.sin(angle), center - radius * Math.cos(angle));
  }
  const color = percent >= 80 ? "#eb625f"
    : percent >= 50 ? "#f0a04b"
    : percent >= 20 ? "#6097f5"
    : colors.muted;
  return ring.child(window.paint_path(arc.build(), color)
    .absolute().top(0).left(0).size(size));
}

function terminalTitle(terminal, pane) {
  const raw = terminal?.title || pane.title || "";
  const title = raw.replace(/^[^\p{L}\p{N}~/]+/u, "").replace(/^\[ [!.] \] /, "").trim();
  const program = terminal?.program || pane.program;
  return title && !/^(?:[A-Za-z]:[\\/]|[~/])/.test(title)
    ? title : program?.name || "Terminal";
}

function icon(program) {
  if (["claude", "codex", "opencode", "antigravity"].includes(program?.key)) {
    return image("mods/nexus-tools/launchers/" + program.key + ".svg").size(14).flex_none();
  }
  if (program?.icon) {
    return (program.tint ? svg(program.icon) : image(program.icon)).size(14).flex_none();
  }
  return svg("icons/shell.svg").size(14).flex_none();
}

function displayedTerminal(pane, live) {
  const focus = focused();
  const remembered = shared(GROUPS)?.[pane.pane]?.active;
  const address = focus?.pane === pane.pane ? (focus.shown || pane.terminal) : remembered;
  return live.find(terminal => terminal.address === address) ??
    live.find(terminal => terminal.address === pane.terminal);
}

// A CLI can switch conversations without changing the terminal address.
function contextKey(terminal) {
  return JSON.stringify([terminal?.address, terminal?.program?.key, terminal?.created_ms,
    terminal?.foreground?.pid, terminal?.labels?.["revive.session"]]);
}

function isDisplayedTarget(target) {
  const pane = panes().find(pane => pane.pane === target.pane);
  const terminal = pane && displayedTerminal(pane, terminals().filter(item => item.state === "live"));
  return terminal?.address === target.address && terminal?.program?.key === target.program &&
    (!target.key || contextKey(terminal) === target.key);
}

function splitMenu(target) {
  openOverlay({ mod: "nexus-pane", kind: "popup", width: 250, height: 212,
    props: { mode: "new", pane: target.pane, machine: target.machine } });
}

function splitRight(target, argv) {
  if (!panes().some(pane => pane.pane === target.pane)) return;
  const command = splitAgentArgv(argv, target.machine);
  run("pane.split", { pane: target.pane, direction: "right", ...(command ? { argv: command } : {}) });
}

function renameSession(target) {
  openOverlay({
    mod: "nexus-pane", kind: "dialog", modal: true, width: 320,
    props: { ...target, mode: "rename" },
  });
}

function isTargetAgent(detail, program) {
  if (detail.state !== "live" || !detail.foreground?.pid) return false;
  const basename = value => String(value || "").split(/[\\/]/).pop().toLowerCase();
  const executable = basename(detail.foreground.name);
  const args = detail.foreground.argv ?? [];
  if (program === "claude") {
    return /^(claude|claude-code)(\.exe)?$/.test(executable) ||
      (/^node(\.exe)?$/.test(executable) && /[\\/]@anthropic-ai[\\/]claude-code[\\/]/i.test(args[1] ?? ""));
  }
  if (program === "codex") {
    return /^codex([.-][a-z0-9_-]+)?(\.exe)?$/.test(executable) ||
      (/^node(\.exe)?$/.test(executable) && basename(args[1]) === "codex.js");
  }
  if (program === "opencode") {
    return /^opencode(?:-(?:windows|linux|darwin)-[a-z0-9-]+)?(?:\.exe)?$/.test(executable) ||
      (/^node(\.exe)?$/.test(executable) && /[\\/]opencode-ai[\\/]bin[\\/]opencode(?:\.js)?$/i.test(args[1] ?? ""));
  }
  if (program === "antigravity") return /^(?:agy|antigravity)(?:\.exe)?$/.test(executable);
  return false;
}

function confirmClose(target) {
  const replacement = target.address !== target.original;
  const command = replacement
    ? { name: "terminal.kill", args: { terminal: target.address } }
    : { name: "pane.close", args: { pane: target.pane } };
  openOverlay({
    mod: "confirm", kind: "dialog", modal: true, width: 400, height: 180,
    props: {
      title: "Close " + target.name + "?",
      detail: replacement
        ? "This ends the selected session. The pane returns to its original terminal."
        : "This closes this pane and ends its terminal.",
      command,
    },
  });
}

export default class PaneGroups extends View {
  init(_props, cx) {
    this.agents = [];
    this.pendingCommand = null;
    this.contextUsage = null;
    this.contextPending = false;
    this.revision = 0;
    const options = props();
    if (options?.pane && !options.mode && !checking()) {
      this.renameStamp = shared("nexus.agy.rename")?.stamp;
      this.titleStamp = shared("nexus.agy.changed")?.stamp;
      // The first visible render schedules the initial read.
      cx.timer.every(12000, cx => this.refreshContext(cx, false));
    }
    if (options?.mode === "rename") {
      this.renameBusy = false;
      this.renameError = "";
      this.renameHandle = cx.focus_handle();
      this.renameInput = InputState.new({ placeholder: "New name" });
      this.renameInput.on("submit", (_event, cx) => this.saveRename(cx));
      this.renameInput.on("change", (_event, cx) => {
        if (!this.renameBusy && this.renameError) { this.renameError = ""; cx.notify(); }
      });
      if (!checking()) {
        this.renameInput.focus();
        cx.timer.after(100, () => this.renameInput.focus());
      }
    }
    if (options?.mode === "new" && !checking()) {
      cx.spawn(async cx => {
        try { this.agents = await knownAgents({ on: options.machine }); }
        catch { this.agents = []; }
        cx.notify();
      });
    }
  }

  // Only retry reads. A submitted command must never be sent a second time.
  probe(cx, key, kind, times) {
    const probe = { kind, before: this.contextUsage?.stats };
    this.probeState = probe;
    for (const delay of times) cx.timer.after(delay, next => {
      if (this.probeState !== probe || this.shownKey !== key || !this.contextVisible) return;
      this.refreshContext(next);
      if (delay === times.at(-1)) this.probeState = null;
    });
  }

  stopUsageWatch() {
    const watch = this.usageWatch;
    this.usageWatch = null;
    watch?.pending?.cancel();
    watch?.timer?.cancel();
  }

  close() { this.stopUsageWatch(); }

  // Herdr shares the native directory watcher. Each header listens only for its own snapshot.
  watchUsage(cx, key, address) {
    if (this.usageWatch?.key === key) return;
    this.stopUsageWatch();
    if (!key || !/^t[\da-z]+$/i.test(address)) return;
    const root = home() + "/.config/herdr-context";
    const file = "antigravity-" + address + ".json";
    const watch = this.usageWatch = { key, lastRead: 0 };
    cx.spawn(async next => {
      try {
        while (this.usageWatch === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
          if (this.usageWatch !== watch || !paths.length) break;
          if (appWindow()?.active === false || appWindow()?.visible === false) {
            this.contextVisible = false;
            break;
          }
          if (watch.timer || !paths.some(p => [file, "herdr-context"].includes(p.split(/[\\/]/).pop()))) continue;
          // Merge bursts; repeated status-line writes must not keep launching Node.
          const delay = Math.max(120, watch.lastRead + 900 - Date.now());
          watch.timer = next.timer.after(delay, tick => {
            watch.timer = null;
            if (this.usageWatch !== watch || !this.contextVisible || this.shownKey !== key) return;
            watch.lastRead = Date.now();
            tick.spawn(async task => {
              let snapshot;
              try { snapshot = await readTextFile(root + "/" + file); } catch { return; }
              if (!snapshot || this.usageWatch !== watch || this.shownKey !== key || !this.contextVisible) return;
              if (snapshot === watch.previous) return;
              watch.previous = snapshot;
              // Reuse target, process and creation-time checks, including the queued read.
              this.refreshContext(task);
            });
          });
        }
      } catch { /* Retry on the normal poll; missing folders do not block the header. */ }
      finally {
        if (this.usageWatch === watch) this.stopUsageWatch();
      }
    });
  }

  refreshContext(cx, immediate = true) {
    if (checking()) return;
    if (this.contextPending) {
      if (immediate) this.contextQueued = true;
      return;
    }
    const pane = panes().find(pane => pane.pane === props()?.pane);
    const terminal = pane && displayedTerminal(pane, terminals().filter(item => item.state === "live"));
    const program = terminal?.program?.key;
    if (!terminal || !CONTEXT_AGENTS.includes(program)) return;
    const space = spaces().find(space => space.tabs.some(tab => tab.id === pane.tab));
    if (!space?.active || !space.tabs.some(tab => tab.id === pane.tab && tab.active) || appWindow()?.visible === false || appWindow()?.active === false) {
      this.contextVisible = false;
      this.stopUsageWatch();
      return;
    }
    if (!immediate && program === "antigravity" && !space.machine && !this.usageWatch) {
      this.watchUsage(cx, contextKey(terminal), terminal.address);
    }
    const state = agents().find(a => a.address === terminal.address)?.status ?? terminal.status;
    const period = ["working", "blocked"].includes(state) ? 11500 : 35500;
    if (!immediate && this.lastContextAddress === terminal.address && Date.now() - (this.lastContextAt || 0) < period) return;
    this.lastContextAddress = terminal.address;
    this.lastContextAt = Date.now();
    const target = { pane: pane.pane, address: terminal.address, program, key: contextKey(terminal) };
    const probe = this.probeState;
    const revision = this.revision;
    this.contextPending = true;
    cx.spawn(async cx => {
      let stats = null;
      try {
        const info = await hc(["get", target.address, "--json"]);
        if (info.code !== 0) return;
        const detail = JSON.parse(info.stdout);
        if (!isTargetAgent(detail, program) || !isDisplayedTarget(target)) return;
        const pid = String(detail.foreground.pid);
        const identity = program === "claude" ? pid : program === "codex" ? detail.labels?.["revive.session"] : target.address.split("/").at(-1);
        if (!identity) return;
        const reader = ["read", program, identity, pid, String(detail.created_ms ?? 0)];
        const result = space.machine
          ? await exec("sh", ["-c", 'exec node "$HOME/.config/herdr-context/context.mjs" "$@"', "herdr-context", ...reader], { on: space.machine, timeout: 5000 })
          : await exec("node", [appHome() + "/mods/nexus-pane/context.mjs", ...reader], { timeout: 5000 });
        if (result.code === 0) {
          const value = JSON.parse(result.stdout);
          const model = typeof value?.model === "string"
            ? value.model.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").trim().slice(0, 160) : "";
          const hasUsage = Number.isSafeInteger(value?.total) && value.total > 0 &&
            (value.used === null || Number.isSafeInteger(value.used) && value.used >= 0);
          const title = program === "antigravity" && typeof value?.title === "string" ? value.title : "";
          if (hasUsage || model || title) stats = { used: hasUsage ? value.used : null, total: hasUsage ? value.total : null, model, title };
        }
      } catch { /* The Agent or its data source may not be available yet. */ }
      finally {
        this.contextPending = false;
        if (this.contextQueued) {
          this.contextQueued = false;
          cx.timer.after(0, next => this.refreshContext(next));
        }
        if (revision === this.revision && isDisplayedTarget(target) && spaces().some(s => s.active && s.tabs.some(t => t.active && t.id === pane.tab))) {
          if (probe && this.probeState === probe && stats) {
            const changed = probe.kind === "rename" ? stats.title && stats.title !== probe.before?.title
              : probe.kind === "compact" ? stats.used != null && stats.used !== probe.before?.used
              : JSON.stringify(stats) !== JSON.stringify(probe.before);
            if (changed) this.probeState = null;
          }
          // A temporary read failure during a fast retry should not blank the whole header.
          if (!stats && probe && this.contextUsage?.key === target.key) return;
          const next = { key: target.key, stats };
          if (JSON.stringify(next) !== JSON.stringify(this.contextUsage)) {
            this.contextUsage = next;
            cx.notify();
          }
        }
      }
    });
  }

  renderContext(colors, target) {
    if (!CONTEXT_AGENTS.includes(target.program)) return div();
    const stats = this.contextUsage?.key === target.key
      ? this.contextUsage.stats : null;
    const model = stats?.model;
    const used = stats?.used;
    const total = stats?.total;
    const ratio = used != null && total ? Math.max(0, Math.min(1, used / total)) : null;
    const percent = ratio == null ? null : Math.round(ratio * 100);
    const label = `${used == null ? "—" : numberLabel(used)}/${total ? numberLabel(total) : "—"}`;
    const title = total ? `Context: ${used == null ? "—" : used.toLocaleString()} / ${total.toLocaleString()} tokens` : "Context usage is not available yet";
    return h_flex().id("context-" + target.pane).flex_none().items_center().gap(5).text_size(11)
      .text_color(colors.muted).tooltip(model ? model + " · " + title : title)
      .when(Boolean(model), el => el
        .child(div().max_w(160).min_w(0).truncate().child(model))
        .child(div().child("·")))
      .child(div().mr(8).child(percent == null ? label : label + " · " + percent + "%"))
      .when(percent != null, el => el.child(contextRing(colors, ratio, percent)));
  }

  sendSessionCommand(target, command, title, cx) {
    if (checking() || this.pendingCommand) return;
    this.pendingCommand = command;
    cx.notify();
    cx.spawn(async cx => {
      try {
        if (!isDisplayedTarget(target)) throw new Error("The selected session changed.");
        const info = await hc(["get", target.address, "--json"]);
        if (info.code !== 0) throw new Error("Could not reach the selected session.");
        const detail = JSON.parse(info.stdout);
        if (!isTargetAgent(detail, target.program)) throw new Error("Open the Agent session first.");
        const state = detail.status?.state;
        if (state === "blocked") throw new Error("Respond to the Agent's prompt first.");
        if (state === "working") throw new Error("Wait for the Agent to finish.");
        if (!acceptsAgentCommand(state)) throw new Error("The Agent is not ready for commands.");
        if (!isDisplayedTarget(target)) throw new Error("The selected session changed.");
        // Core 0.1.x only supports exact send guards for idle and working.
        const guard = state === "idle" ? ["--if", "idle"] : [];
        const result = await hc(["send", "--json", ...guard, target.address, command]);
        if (result.code === 9) throw new Error("Respond to the Agent's prompt first.");
        if (result.code === 10) throw new Error("The Agent's status changed. Try again when ready.");
        if (result.code !== 0) throw new Error(`Could not submit ${command}.`);
        if (isDisplayedTarget(target)) {
          if (command === "/compact") {
            this.probe(cx, target.key, "compact", [500, 1500, 3500, 8000]);
          } else {
            // The picker opening is not a switch. Follow actual session changes in render too.
            this.probe(cx, target.key, "history", [1500, 5000]);
            run("pane.focus", { terminal: target.address });
          }
        }
      } catch (error) {
        notify({ title, body: error instanceof Error ? error.message : `Could not submit ${command}.`, level: "warning" });
      } finally {
        this.pendingCommand = null;
        cx.notify();
      }
    });
  }

  saveRename(cx) {
    if (checking() || this.renameBusy) return;
    const target = props();
    const name = this.renameInput.value().trim();
    if (!name || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(name)) {
      this.renameError = "Enter a name on one line.";
      cx.notify();
      return;
    }

    this.renameBusy = true;
    this.renameError = "";
    cx.notify();
    cx.spawn(async cx => {
      try {
        if (!isDisplayedTarget(target)) {
          throw new Error("Session changed. Reopen Rename.");
        }
        const info = await hc(["get", target.address, "--json"]);
        if (info.code !== 0) throw new Error("Could not reach the selected session.");
        const detail = JSON.parse(info.stdout);
        if (!isTargetAgent(detail, target.program)) {
          throw new Error("Open the Agent session first.");
        }
        const state = detail.status?.state;
        if (state !== "idle" && state !== "done") {
          throw new Error("Agent is busy. Try again.");
        }
        const guard = state === "idle" ? ["--if", "idle"] : [];
        if (!isDisplayedTarget(target)) throw new Error("Session changed. Reopen Rename.");
        const result = await hc(["send", "--json", ...guard, target.address, "/rename " + name]);
        if (result.code === 9 || result.code === 10) {
          throw new Error("Agent is busy. Try again.");
        }
        if (result.code !== 0) throw new Error("Could not submit the rename command.");
        if (target.program === "antigravity" && !target.machine) {
          // This dialog closes now. Wake the header and sidebar without persisting the name.
          setShared("nexus.agy.rename", { address: target.address, created: target.created, stamp: Date.now() });
        }
        closeOverlay(target.overlay);
        if (isDisplayedTarget(target)) run("pane.focus", { pane: target.pane });
      } catch (error) {
        this.renameError = error instanceof Error ? error.message : "Could not submit the rename command.";
      } finally {
        this.renameBusy = false;
        cx.notify();
      }
    });
  }

  renderRename(target, colors) {
    const button = (id, label, primary, action) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? colors.solid : colors.input).bg(primary ? colors.solid : colors.raised)
      .text_color(primary ? colors.solid_foreground : colors.foreground).text_size(12.5).font_medium()
      .when(this.renameBusy, el => el.opacity(0.55))
      .when(!this.renameBusy, el => el.cursor_pointer().hover(s => s.opacity(0.88)))
      .on_click(action).child(label);
    const dismiss = () => { if (!this.renameBusy) closeOverlay(target.overlay); };
    return v_flex().id("rename-session").track_focus(this.renameHandle).w_full().min_h(0).px(16).py(14).gap(10)
      .bg(colors.popover).text_color(colors.foreground)
      .on_key_down((event, cx) => {
        if (event.key === "escape") { cx.stop_propagation(); dismiss(); }
      })
      .child(div().text_size(15).font_semibold().child("Rename session"))
      .child(Input.new(this.renameInput).h(36).px(10).rounded(8).border_1()
        .border_color(this.renameError ? colors.blocked : colors.input).bg(colors.background).text_size(13).text_color(colors.foreground))
      .when(Boolean(this.renameError), el => el.child(div().text_size(11.5)
        .text_color(colors.blocked).child(this.renameError)))
      .child(h_flex().w_full().items_center().justify_center().gap(8)
        .child(button("rename-cancel", "Cancel", false, dismiss))
        .child(button("rename-save", this.renameBusy ? "Saving…" : "Save", true, (_event, cx) => this.saveRename(cx))));
  }

  renderPopup(options, colors) {
    const finish = action => {
      closeOverlay(options.overlay);
      action();
    };
    const row = (id, label, graphic, action) => h_flex().id(id).h(32).px(8).gap(8)
      .items_center().rounded(6).cursor_pointer().hover(style => style.bg(colors.hover))
      .on_click(() => finish(action)).child(graphic).child(div().min_w(0).truncate().child(label));
    const actionIcon = name => svg("mods/workspace-chrome/" + name + ".svg").size(14).text_color(colors.muted);
    const menu = v_flex().size_full().p(6).gap(2).bg(colors.popover).text_color(colors.foreground).text_size(12.5);

    if (options.mode === "new") {
      return menu.child(row("new-shell", "Terminal", icon(null), () => run("nexus-tools.shell")))
        .children(this.agents.filter(agent => agent.installed && AGENTS.includes(agent.key))
          .map(agent => row("new-" + agent.key, agent.name, icon(agent), () => splitRight(options, agent.run))));
    }

    if (options.mode === "existing") {
      const owned = new Set(panes().map(pane => pane.terminal));
      const addresses = terminals().filter(terminal => terminal.state === "live" &&
        !owned.has(terminal.address) && !terminal.labels?.["herdr.sidebar-space"] && terminal.address !== options.address &&
        (options.machine ? terminal.address.startsWith(options.machine + "/") : !terminal.address.includes("/")));
      return menu.overflow_y_scrollbar()
        .when(!addresses.length, el => el.child(div().px(8).py(6).text_color(colors.muted).child("No detached sessions on this machine")))
        .children(addresses.map(terminal => row("attach-" + terminal.address,
          terminalTitle(terminal, {}), icon(terminal.program), () => {
            if (!panes().some(pane => pane.pane === options.pane)) return;
            run("pane.focus", { pane: options.pane });
            run("terminal.keep", { terminal: terminal.address, place: "right" });
          })));
    }

    if (options.mode === "workspace") {
      const space = spaces().find(space => space.id === options.space);
      return menu.overflow_y_scrollbar().children((space?.tabs || []).map(tab =>
        row("workspace-" + tab.id, tab.name, actionIcon("terminal"), () => run("tab.select", { id: tab.id }))));
    }

    const supportsRename = canRename(options.program);
    const space = spaces().find(space => space.id === options.space);
    return menu
      .when(supportsRename, el => el.child(row("rename", "Rename…", actionIcon("square-pen"), () => renameSession(options))))
      .child(row("new", "New tab to the right", actionIcon("plus"), () => splitMenu(options)))
      .child(row("attach", "Open existing session to the right", actionIcon("terminal"), () =>
        openOverlay({ mod: "nexus-pane", kind: "popup", width: 345, height: 280,
          props: { ...options, mode: "existing" } })))
      .when((space?.tabs.length || 0) > 1, el => el.child(row("workspace", "Switch workspace tab", actionIcon("terminal"), () =>
        openOverlay({ mod: "nexus-pane", kind: "popup", width: 245, height: 225,
          props: { ...options, mode: "workspace" } }))))
      .child(row("close", "Close tab", actionIcon("x"), () => confirmClose(options)));
  }

  render(cx) {
    const options = props() || {};
    const colors = theme();
    if (options.mode === "rename") return this.renderRename(options, colors);
    if (options.mode) return this.renderPopup(options, colors);
    const pane = panes().find(pane => pane.pane === options.pane);
    const allSpaces = spaces(), activeSpace = allSpaces.find(s => s.active);
    const visible = !!pane && appWindow()?.visible !== false && appWindow()?.active !== false && activeSpace?.tabs.some(t => t.active && t.id === pane.tab);
    if (!pane?.terminal) {
      this.stopUsageWatch();
      this.contextVisible = false;
      this.probeState = null;
      return div();
    }
    const space = allSpaces.find(space => space.tabs.some(tab => tab.id === pane.tab));
    const terminal = displayedTerminal(pane, terminals().filter(terminal => terminal.state === "live"));
    const program = terminal?.program || pane.program;
    const address = terminal?.address || pane.terminal;
    const agent = agents().find(agent => agent.address === address);
    const status = agent?.status ?? terminal?.status ?? (address === pane.terminal ? pane.status : null);
    const key = contextKey(terminal);
    const created = String(terminal?.created_ms);
    const changed = this.shownKey !== key;
    const stopped = ["working", "blocked"].includes(this.shownStatus) && status !== this.shownStatus && status !== "working";
    const agy = program?.key === "antigravity" && !space?.machine;
    const rename = agy && shared("nexus.agy.rename");
    const update = agy && shared("nexus.agy.changed");
    const renamed = rename?.stamp && rename.stamp !== this.renameStamp && rename.address === address && rename.created === created;
    const updated = update?.stamp && update.stamp !== this.titleStamp && update.targets?.[address] === created;
    if (agy) {
      this.renameStamp = rename?.stamp;
      this.titleStamp = update?.stamp;
    }
    if (changed) this.contextUsage = null;
    if (changed || !visible && this.contextVisible) {
      this.probeState = null;
      this.revision++;
    }
    if (visible && !checking() && CONTEXT_AGENTS.includes(program?.key)) {
      if (renamed) {
        this.revision++;
        this.probe(cx, key, "rename", [0, 500, 1000, 2000]);
      } else if (changed && this.shownKey && this.shownAddress === address) {
        // The new session's hook may publish its snapshot just after the Core event.
        this.probe(cx, key, "switch", [0, 500, 1500]);
      } else if (!this.contextVisible || changed || stopped || updated) {
        cx.timer.after(0, next => this.refreshContext(next));
      }
    }
    const resumed = visible && !this.contextVisible;
    this.contextVisible = visible;
    this.shownStatus = status;
    this.shownKey = key;
    this.shownAddress = address;
    if (visible && agy && terminal && !checking()) {
      if (changed || resumed) this.watchUsage(cx, key, address);
    } else {
      this.stopUsageWatch();
    }
    const titleSpace = (agent && allSpaces.find(space => space.id === agent.space)) ?? space;
    const titleTab = titleSpace?.tabs.find(tab => tab.id === (agent?.tab ?? pane.tab));
    const agyTitle = program?.key === "antigravity" && this.contextUsage?.key === key
      ? this.contextUsage.stats?.title : null;
    const name = agent || program?.agent
      ? sessionTitle(agent ?? { address, program, title: terminal?.title ?? pane.title, space_name: titleSpace?.name },
        titleTab, terminal?.cwd ?? pane.cwd, titleSpace?.folder, terminal?.report, agyTitle)
      : terminalTitle(terminal, pane);
    // Some history pickers only update the terminal title. Read after it settles,
    // ignoring title animations during work and titles derived from our own reads.
    if (this.titleRead && (changed || !visible || status === "working" || this.shownName !== name)) {
      this.titleRead.cancel();
      this.titleRead = null;
    }
    if (visible && !agy && !changed && !stopped && this.shownName !== name &&
        CONTEXT_AGENTS.includes(program?.key) && status !== "working" && !checking()) {
      this.titleRead = cx.timer.after(350, next => {
        this.titleRead = null;
        if (this.shownKey === key && this.contextVisible) this.refreshContext(next);
      });
    }
    this.shownName = name;
    const target = {
      pane: pane.pane, address, key, created, original: pane.terminal, name, program: program?.key,
      machine: space?.machine ?? null, space: space?.id,
    };
    const button = (id, graphic, label, click, enabled = true) => div().id(id).size(23).flex_none()
      .flex().items_center().justify_center().rounded(4).text_color(colors.dim).tooltip(label)
      .when(enabled, el => el.cursor_pointer().hover(style => style.bg(colors.hover).text_color(colors.foreground)))
      .when(!enabled, el => el.opacity(0.45))
      .on_mouse_down("left", stop).on_click((_event, cx) => {
        cx.stop_propagation();
        if (enabled) click(cx);
      }).child(graphic);
    const historyCommand = SESSION_HISTORY.get(target.program);
    const canCompact = Boolean(terminal) && AGENTS.includes(target.program);
    const commandState = terminal?.report?.state ?? terminal?.status ?? status;
    const commandEnabled = acceptsAgentCommand(commandState) && !this.pendingCommand;
    const commandLabel = (title, command) => this.pendingCommand === command ? `Submitting ${command}` :
      `${title} (${command})`;
    const menu = (_event, cx) => {
      cx.stop_propagation();
      openOverlay({ mod: "nexus-pane", kind: "popup", width: 282, height: 178,
        props: { ...target, mode: "actions" } });
    };
    return h_flex().id("session-" + pane.pane).size_full().min_w(0).pl(14).pr(9).gap(6)
      .items_center().bg(colors.background).border_b(1).border_color(colors.border).text_size(12)
      .text_color(pane.focused ? colors.foreground : colors.muted)
      .tooltip(target.name)
      .on_mouse_down("left", stop).on_mouse_down("right", menu)
      .on_click(() => run("pane.focus", { pane: target.pane }))
      .child(icon(program))
      .child(div().flex_1().min_w(0).truncate().child(target.name))
      .when(CONTEXT_AGENTS.includes(target.program), el => el.child(this.renderContext(colors, target)))
      .when(canCompact, el => el.child(button("compact-" + pane.pane,
        svg("mods/nexus-pane/list-chevrons-down-up.svg").size(13),
        commandLabel("Compact context", "/compact"), cx => this.sendSessionCommand(target, "/compact", "Compact context", cx), commandEnabled)))
      .when(Boolean(terminal && historyCommand), el => el.child(button("history-" + pane.pane,
        svg("mods/workspace-chrome/clock.svg").size(13),
        commandLabel("Session history", historyCommand), cx => this.sendSessionCommand(target, historyCommand, "Session history", cx), commandEnabled)))
      .when(Boolean(terminal) && canRename(target.program), el => el.child(button("rename-" + pane.pane,
        svg("mods/workspace-chrome/square-pen.svg").size(13), "Rename session", () => renameSession(target))))
      .child(button("close-" + pane.pane, svg("mods/pane/close.svg").size(16), "Close tab", () => confirmClose(target)));
  }
}
