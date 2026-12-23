// Herdr Nexus distribution (HyprRion): adapted for the Nexus layout. See THIRD-PARTY-NOTICES.md.
import { appHome, checking, exec, focused, nextCommand, notify, run, terminals, window as appWindow } from "herdr";

// Use the actual displayed terminal, including a detached session shown in a pane.
function target() {
  const f = focused();
  const address = f?.shown || f?.terminal;
  if (!address || address.includes("/")) return null;
  const t = terminals().find(t => t.address === address && t.state === "live");
  if (t?.program?.key !== "claude" && t?.report?.app !== "claude-code") return null;
  return JSON.stringify([address, f.space, f.tab, f.pane, t.created_ms, t.foreground?.pid]);
}

async function paste(cx) {
  const original = target();
  if (appWindow()?.platform !== "windows" || !original) {
    run("terminal.paste_image");
    return;
  }
  if (cx.read_from_clipboard() != null) { run("terminal.paste"); return; }
  const result = await exec(appHome() + "/mods/nexus-status/ClipboardPng.exe", [], { timeout: 5000 });
  if (!appWindow()?.active || target() !== original) return;
  if (result.code !== 0) throw Error(result.code === 2 ? "Clipboard changed. Paste again." : "Cannot read the image. Try Alt+V.");
  const path = result.stdout.trim().replace(/\\/g, "/");
  if (path === "files") { run("terminal.paste"); return; }
  if (path === "text" || path === "none") { run("terminal.paste_image"); return; }
  if (!/^[A-Za-z]:\/[^\x00-\x1f\x7f'\"]+\/Herdr-Claude-Paste\/paste-[a-f0-9]{32}\.png$/.test(path))
    throw Error("Unexpected image path. Try Alt+V.");
  // Same bracketed paste as Herdr's file drop. No Enter or clipboard mutation.
  const text = /\s/.test(path) ? '"' + path + '"' : path;
  globalThis.window.dispatch_action("send:\x1b[200~" + text + "\x1b[201~");
}

export function startPaste(cx) {
  // At initial load the first frame may not have published the window yet.
  cx.bind_keys([{ keystroke: "ctrl-v", action: "nexus-status.paste", context: "layout == herdr-nexus > Terminal" }]);
  if (checking()) return;
  let busy = false;
  cx.spawn(async task => {
    for (;;) {
      const command = await nextCommand();
      if (command !== "paste" || busy) continue;
      busy = true;
      task.spawn(async current => {
        try { await paste(current); }
        catch (error) { notify({ title: "Paste image", body: error.message || "Try Alt+V.", level: "warning" }); }
        finally { busy = false; }
      });
    }
  });
}
