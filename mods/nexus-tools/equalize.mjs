// Herdr Nexus distribution (HyprRion): adapted for the Nexus layout. See THIRD-PARTY-NOTICES.md.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

function readLayout(machine) {
  return new Promise((resolve, reject) => {
    const core = spawn("hc", ["connect"], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
    const lines = createInterface({ input: core.stdout });
    const finish = (error, layout) => {
      clearTimeout(timeout);
      lines.close();
      core.stdin.end();
      core.kill();
      if (error) reject(error);
      else resolve(layout);
    };
    const timeout = setTimeout(() => finish(new Error("Herdr Core did not respond.")), 4000);
    core.once("error", finish);
    core.stdin.once("error", finish);
    core.once("exit", () => finish(new Error("Herdr Core closed the layout connection.")));
    lines.on("line", line => {
      try {
        const reply = JSON.parse(line);
        if (reply.id !== 1) return;
        if (!reply.result?.value) throw new Error("Could not read the current tab layout.");
        finish(null, reply.result.value);
      } catch (error) {
        finish(error);
      }
    });
    core.stdin.write(JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "doc.get",
      params: { name: "herdr-app", ...(machine ? { on: machine } : {}) },
    }) + "\n");
  });
}

const [machine, spaceId, tabId] = process.argv.slice(2);
const qualify = id => machine ? machine + "/" + id : id;
const layout = await readLayout(machine);
const tab = layout.spaces?.find(space => qualify(space.id) === spaceId)
  ?.tabs?.find(tab => qualify(tab.id) === tabId);
if (!tab?.root) throw new Error("The current tab is not available yet.");

const paneIds = [];
const changes = [];
function visit(node, visible = true) {
  visible = visible && !node.hidden;
  const children = node.children ?? [];
  if (node.type === "block" && (node.content?.terminal || node.content?.mod)) {
    paneIds.push(qualify(node.id));
  }
  if (visible && node.type === "row") {
    const shown = children.filter(child => !child.hidden);
    if (shown.length > 1) {
      const weight = 1 / shown.length;
      for (const child of shown) {
        if (Math.abs((child.size?.weight ?? -1) - weight) > 0.00001) {
          changes.push({ id: qualify(child.id), weight });
        }
      }
    }
  }
  const visibleStackChild = node.type === "stack"
    ? children.find(child => child.id === node.active && !child.hidden) ?? children.find(child => !child.hidden)
    : null;
  for (const child of children) {
    visit(child, visible && (node.type !== "stack" || child === visibleStackChild));
  }
}
visit(tab.root);
console.log(JSON.stringify({ paneIds, changes }));
