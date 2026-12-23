// Herdr Nexus distribution (HyprRion): adapted for the Nexus layout. See THIRD-PARTY-NOTICES.md.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { props, spaces, panes, terminals, focused, layout, run, hc, shared, setShared, theme, notify, checking, openOverlay, closeOverlay } from "herdr";

const SHELL_SPACE = "herdr.sidebar-space";
const PICK = "nexus.shell-pick";
const FOCUS = "nexus.shell-focus";

export function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const match = find(child, id);
    if (match) return match;
  }
  return null;
}

function inSpace(space) {
  const tabIds = new Set(space.tabs.map(tab => tab.id));
  const ownPanes = panes().filter(pane => tabIds.has(pane.tab));
  const shellPanes = new Set(ownPanes.filter(pane => pane.terminal && !pane.program?.agent && !pane.status).map(pane => pane.terminal));
  return terminals().filter(term => term.state === "live" &&
    (term.labels?.[SHELL_SPACE] === space.id || shellPanes.has(term.address)));
}

function showPanel() {
  run("layout.select", { stack: "panel-body", child: "shells" });
  run("layout.show", { id: "panel" });
}

function shellBlock(id, role, extra = {}, size) {
  return {
    id, type: "block",
    ...(size ? { size: { px: size } } : {}),
    content: { mod: "nexus-tools", props: { shellSidebar: true, role, ...extra } },
  };
}

function updateShellCards(root, space, preferred, centerChild) {
  const panel = find(root, "shells");
  if (!panel) return false;
  const choices = inSpace(space);
  const selected = choices.find(term => term.address === preferred) ?? choices[0];
  const children = [shellBlock("shell-toolbar", "toolbar", {}, 36)];

  for (const term of choices) {
    const address = term.address;
    const id = "shell-card-" + encodeURIComponent(address);
    const expanded = address === selected?.address;
    children.push(shellBlock(id + "-heading", "card", { address, expanded }, 36));
    if (expanded) {
      children.push({
        id: "shell-screen", type: "block", background: "background",
        border: { width: 1, color: "border" },
        content: { terminal: address },
      });
    }
  }
  if (!selected) children.push(shellBlock("shell-empty", "empty"));

  const current = find(panel, "shell-screen")?.content?.terminal;
  const order = panel.children ?? [];
  if (current === selected?.address && order?.length === children.length &&
      order.every((node, index) => node.id === children[index].id && node.size?.px === children[index].size?.px)) return false;

  panel.children = children;
  panel.gap = 6;
  panel.padding = 6;
  const center = find(root, "agent-body");
  if (center && centerChild) center.active = centerChild;
  return true;
}

export function syncShellLayout(space) {
  if (!space || checking()) return;
  const root = layout();
  const center = find(root, "agent-body");
  if (!find(root, "shells") || !center) return;

  const activeTab = space.tabs.find(tab => tab.active);
  const hasAgent = panes().some(p => p.tab === activeTab?.id && p.terminal && (p.program?.agent || p.status));
  const centerChild = hasAgent ? "main" : "agent-empty";
  const panel = find(root, "panel");
  const shown = !panel?.hidden && find(root, "panel-body")?.active === "shells";
  if (shown && updateShellCards(root, space, shared(PICK)?.[space.id], centerChild)) {
    run("layout.set", { layout: root });
  } else if (center.active !== centerChild) {
    run("layout.select", { stack: "agent-body", child: centerChild });
  }
}


export function focusPendingShell() {
  const pending = shared(FOCUS);
  if (!pending) return;
  if (Date.now() > pending.expires) {
    setShared(FOCUS, null);
    return;
  }
  const current = spaces().find(space => space.active);
  const tree = layout();
  if (current?.id !== pending.space || find(tree, "panel")?.hidden ||
      find(tree, "panel-body")?.active !== "shells" ||
      find(tree, "shell-screen")?.content?.terminal !== pending.address ||
      !terminals().some(term => term.address === pending.address && term.state === "live")) return;
  setShared(FOCUS, null);
  if (focused()?.terminal !== pending.address || focused()?.pane) {
    run("pane.focus", { terminal: pending.address });
  }
}

function rememberShell(space, address) {
  const selections = shared(PICK) ?? {};
  if (selections[space.id] !== address) setShared(PICK, { ...selections, [space.id]: address });
}

function requestShellFocus(space, address) {
  setShared(FOCUS, { address, space: space.id, expires: Date.now() + 5000 });
}

function selectShell(space, address) {
  const root = layout();
  const panel = find(root, "panel");
  const body = find(root, "panel-body");
  if (!panel || !body) return;
  rememberShell(space, address);
  if (updateShellCards(root, space, address)) {
    panel.hidden = false;
    body.active = "shells";
    run("layout.set", { layout: root });
  } else if (panel.hidden || body.active !== "shells") {
    showPanel();
  }
  requestShellFocus(space, address);
}


export function pinnedStartFolder(space) {
  if (!space) return null;
  const tabs = new Set(space.tabs.map(t => t.id));
  if (!panes().some(p => tabs.has(p.tab) && p.mod === "nexus-pin")) return null;
  return shared("nexus.pin-folders")?.[space.id] || space.folder || null;
}

export function startFolder(space) {
  if (!space) return null;
  const tab = space.tabs.find(t => t.active);
  const f = focused();
  const live = (f?.space === space.id && f.cwd) || panes().find(p => p.tab === tab?.id && p.terminal)?.cwd;
  const pin = pinnedStartFolder(space);
  if (!pin) return live || space.folder;
  const norm = path => (space.machine ? path : path.replace(/\\/g, "/").toLowerCase()).replace(/\/+$/, "");
  return live && (norm(live) === norm(pin) || norm(live).startsWith(norm(pin) + "/")) ? live : pin;
}

export async function newShell(space = spaces().find(s => s.active)) {
  if (!space) return;
  showPanel();
  const cwd = startFolder(space);
  const args = ["run", "--json", "--bg", "--keep", "--no-parent", "--no-notify", "--label", SHELL_SPACE + "=" + space.id];
  if (space.machine) args.push("--on", space.machine);
  if (cwd) args.push("--cwd", cwd);
  try {
    const result = await hc(args);
    if (result.code !== 0) throw new Error(result.stderr || result.stdout || "Core did not start the shell.");
    const record = JSON.parse(result.stdout);
    let address = record.address || record.terminal || record.id;
    if (typeof address !== "string") throw new Error("Core did not return a terminal address.");
    if (space.machine && !address.includes("/")) address = space.machine + "/" + address;
    if (spaces().some(s => s.active && s.id === space.id)) selectShell(space, address);
    else setShared(PICK, { ...(shared(PICK) ?? {}), [space.id]: address });
  } catch (err) {
    notify({ title: "Could not open shell", body: String(err), level: "error" });
  }
}

function terminalTitle(term, address) {
  const title = term?.title?.split(/[\\/]/).pop();
  return term?.name || title || term?.program?.name || address;
}

function shellButton(t, id, icon, label, onClick) {
  return div().id(id).size(24).flex_none().flex().items_center().justify_center()
    .rounded(4).text_color(t.muted).cursor_pointer().tooltip(label)
    .hover(s => s.bg(t.hover).text_color(t.foreground))
    .on_click((event, cx) => { cx.stop_propagation(); onClick(event, cx); })
    .child(svg(icon).size(15).relative().top(1));
}

function fullscreenShell(space, address) {
  rememberShell(space, address);
  openOverlay({
    kind: "dialog", width: 1, height: 1, frame: "none",
    layout: {
      type: "column", background: "background",
      children: [
        shellBlock("shell-fullscreen-heading", "fullscreen", { address, space: space.id }, 36),
        { id: "shell-fullscreen-screen", type: "block", content: { terminal: address } },
      ],
    },
  });
}

function confirmCloseShell(name, address) {
  openOverlay({
    mod: "confirm", kind: "dialog", width: 390, height: 155,
    props: {
      title: "Close " + name + "?",
      detail: "This ends the terminal and any processes attached to it.",
      command: { name: "terminal.kill", args: { terminal: address } },
    },
  });
}

function activeSshShell() {
  const space = spaces().find(s => s.active);
  if (!space?.machine) return null;
  const tree = layout();
  const panel = find(tree, "panel");
  const body = find(panel, "panel-body");
  if (!panel || panel.hidden || body?.active !== "shells" || !body.children?.some(node => node.id === "files")) return null;
  const address = find(body, "shell-screen")?.content?.terminal;
  if (!address?.startsWith(space.machine + "/")) return null;
  const terminal = terminals().find(term => term.address === address && term.state === "live");
  return terminal ? { space, terminal, address } : null;
}

function sidebarWidthChanged(resize, width, cx) {
  // Ignore the first layout and widths reported when the sidebar is hidden.
  if (checking() || width <= 0) return;
  const current = activeSshShell();
  const previous = resize.sample;
  if (current?.address === previous?.address && current?.space.id === previous?.space && width === previous?.width) return;
  resize.timer?.cancel();
  resize.sample = current && { address: current.address, space: current.space.id, width };
  const sample = resize.sample;
  if (!sample || sample.address !== previous?.address || sample.space !== previous.space) return;

  resize.timer = cx.timer.after(500, async () => {
    resize.timer = null;
    const stillShown = () => {
      if (resize.sample !== sample) return null;
      const current = activeSshShell();
      return current?.address === sample.address && current.space.id === sample.space && !current.terminal.selection
        ? current : null;
    };
    if (!stillShown()) return;
    try {
      const response = await hc(["get", sample.address, "--json"]);
      if (response.code !== 0) return;
      const detail = JSON.parse(response.stdout);
      const process = detail.foreground;
      if (detail.state !== "live" || !process?.pid || process.pid !== detail.pid || !/(?:^|\/)bash$/.test(process.name ?? "")) return;
      const current = stillShown();
      if (!current) return;
      if (focused()?.terminal === sample.address) requestShellFocus(current.space, sample.address);
      // Switching the view away and back replays history in the new width.
      run("layout.select", { stack: "panel-body", child: "files" });
      run("layout.select", { stack: "panel-body", child: "shells" });
    } catch {
      // A disconnected Core can wait for the next resize.
    }
  });
}

export function renderShellSidebar(resize) {
  const t = theme();
  const p = props() ?? {};
  const space = spaces().find(s => s.active);
  if (p.empty || p.role === "empty") {
    const pinned = p.empty === "Agent" && space?.tabs.some(tab => tab.active &&
      panes().some(pane => pane.tab === tab.id && pane.mod === "nexus-pin"));
    return div().size_full().flex().items_center().justify_center()
      .text_size(12).text_color(t.dim)
      .child(pinned ? space.name : p.empty === "Agent" ? "No Agent session" : "No terminal open");
  }
  const row = h_flex().size_full().px(7).gap(5).items_center().text_size(12);
  if (p.role === "card" || p.role === "fullscreen") {
    const address = p.address;
    const term = terminals().find(term => term.address === address);
    const name = terminalTitle(term, address);
    const fullscreen = p.role === "fullscreen";
    const heading = h_flex().id("shell-title-" + address).h_full().flex_1().min_w(0).gap(6).items_center()
      .text_color(p.expanded || fullscreen ? t.foreground : t.muted)
      .child(svg("icons/shell.svg").size(13).flex_none())
      .child(div().relative().top(-1).min_w(0).truncate().child(name));
    if (fullscreen) return row.bg(t.chrome).border_b(1).border_color(t.border)
      .child(heading)
      .child(shellButton(t, "shell-restore", "mods/pane/unzoom.svg", "Return to sidebar", () => {
        closeOverlay(p.overlay);
        if (space?.id === p.space && space) requestShellFocus(space, address);
      }));
    if (!space || !term) return row.child(heading);

    return row.rounded(p.expanded ? 4 : 6).bg(p.expanded ? t.selected : t.surface)
      .child(heading.cursor_pointer().hover(s => s.text_color(t.foreground)).tooltip(term.cwd || name)
        .on_click(() => selectShell(space, address)))
      .child(shellButton(t, "shell-fullscreen-" + address, "mods/pane/zoom.svg", "Full screen", () => fullscreenShell(space, address)))
      .child(shellButton(t, "shell-close-" + address, "mods/pane/close.svg", "Close terminal", () => confirmCloseShell(name, address)));
  }

  return row.id("shell-toolbar-width").bg(t.chrome)
    .on_size_change((size, cx) => sidebarWidthChanged(resize, size.width, cx))
    .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(space?.machine ? "Terminal · " + space.machine : "Terminal"))
    .child(shellButton(t, "shell-new", "mods/workspace-chrome/plus.svg", "New terminal", (_e, cx) => {
      cx.spawn(async () => newShell(space));
    }))
    .child(shellButton(t, "shell-hide", "mods/pane/close.svg", "Hide sidebar", () => run("layout.hide", { id: "panel" })));
}
