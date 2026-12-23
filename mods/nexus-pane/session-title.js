// Herdr Nexus distribution (HyprRion): adapted for the Nexus layout. See THIRD-PARTY-NOTICES.md.
// Keep this in sync with nexus-agents/main.js; mods load their own local modules.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

function withoutTitleDecoration(title, agent, cwd, spaceFolder) {
  const kind = (agent.program?.key ?? agent.app ?? "").toLowerCase();
  if (kind === "opencode") return title.replace(/^OC\s*\|\s*/i, "").trim();
  if (kind !== "codex") return title;

  const suffix = /\s+\|\s+([^|]+)$/.exec(title);
  if (!suffix) return title;
  const folderName = folder => folder?.split(/[\\/]/).filter(Boolean).at(-1);
  const context = [folderName(cwd), folderName(spaceFolder), agent.space_name];
  return context.some(name => name === suffix[1].trim()) ? title.slice(0, suffix.index).trim() : title;
}

export function sessionTitle(agent, tab, cwd, spaceFolder, report, agyTitle) {
  const program = agent.program;
  const kind = (program?.key ?? agent.app ?? "").toLowerCase();
  if (kind === "antigravity") {
    const reported = report?.title?.trim();
    if (agyTitle || reported) return agyTitle || reported;
  }
  const raw = agent.title ?? "";
  const live = withoutTitleDecoration(clean(raw), agent, cwd, spaceFolder);
  const path = /^[~/]|^[A-Za-z]:[\\/]/.test(raw.replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const shellTitle = /^[^\s@]+@[^\s:]+(?::.*)?$/.test(live);
  const generic = [agent.address, agent.address.split("/").at(-1), agent.app, program?.name, program?.key]
    .some(value => value && value.toLowerCase() === live.toLowerCase());
  if (live && !path && !shellTitle && !generic) return live;

  if (kind === "antigravity") return program?.name || "Antigravity";

  // Unnamed tabs carry their position instead of a name.
  const tabName = withoutTitleDecoration((tab?.name ?? agent.tab_name ?? "").trim(), agent, cwd, spaceFolder);
  return (tabName && (tab ? tab.named : !/^\d+$/.test(tabName)) ? tabName : null)
    || program?.name || agent.address;
}
