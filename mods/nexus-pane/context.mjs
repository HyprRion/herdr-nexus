// Herdr Nexus distribution (HyprRion): adapted for the Nexus layout. See THIRD-PARTY-NOTICES.md.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const home = os.homedir();
const store = path.join(home, ".config", "herdr-context");
const claudeHome = process.env.CLAUDE_CONFIG_DIR || path.join(home, ".claude");
const sessionIdPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const readJson = file => JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
const isCount = n => Number.isSafeInteger(n) && n >= 0;

function claudeStatusLine() {
  if (!process.env.HC_TERMINAL_ID) return;
  const data = readJson(0);
  const id = data.session_id;
  const window = data.context_window;
  if (!sessionIdPattern.test(id ?? "") || !isCount(window?.context_window_size) || !window.context_window_size) return;
  const usage = window.current_usage;
  const fields = [usage?.input_tokens, usage?.cache_creation_input_tokens, usage?.cache_read_input_tokens];
  const used = isCount(fields[0]) && fields.slice(1).every(n => n == null || isCount(n)) &&
    (window.used_percentage != null || fields.some(n => n > 0)) ? fields.reduce((sum, n) => sum + (n ?? 0), 0) : null;
  const stats = { used, total: window.context_window_size, model: data.model?.display_name || data.model?.id };
  fs.mkdirSync(store, { recursive: true, mode: 0o700 });
  const output = path.join(store, `${id}.json`);
  const json = JSON.stringify(stats);
  try { if (fs.readFileSync(output, "utf8") === json) return; } catch {}
  const pending = path.join(store, `${id}.${process.pid}.tmp`);
  fs.writeFileSync(pending, json, { mode: 0o600 });
  try { fs.renameSync(pending, output); } finally { if (fs.existsSync(pending)) fs.unlinkSync(pending); }
}

function claudeContext(pid) {
  if (!/^\d+$/.test(pid ?? "")) return null;
  const session = readJson(path.join(claudeHome, "sessions", `${pid}.json`));
  if (!sessionIdPattern.test(session.sessionId ?? "")) return null;
  return readJson(path.join(store, `${session.sessionId}.json`));
}

function recordCodexTranscript() {
  if (!process.env.HC_TERMINAL_ID) return;
  const data = readJson(0);
  const id = data.session_id;
  const file = data.transcript_path;
  if (!sessionIdPattern.test(id ?? "") || typeof file !== "string" ||
      !path.isAbsolute(file) || !file.toLowerCase().endsWith(".jsonl")) return;
  fs.mkdirSync(store, { recursive: true, mode: 0o700 });
  const target = path.join(store, `codex-${id.toLowerCase()}.json`);
  const json = JSON.stringify({ file });
  try { if (fs.readFileSync(target, "utf8") === json) return; } catch {}
  const pending = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(pending, json, { mode: 0o600, flag: "wx" });
  try { fs.renameSync(pending, target); } finally { if (fs.existsSync(pending)) fs.unlinkSync(pending); }
}

function sameCodexSession(file, id) {
  if (typeof file !== "string" || !path.isAbsolute(file) || !file.toLowerCase().endsWith(".jsonl")) return false;
  let fd;
  try {
    if (!fs.statSync(file).isFile()) return false;
    fd = fs.openSync(file, "r");
    const head = Buffer.alloc(128 * 1024);
    const bytes = fs.readSync(fd, head, 0, head.length, 0);
    const first = JSON.parse(head.subarray(0, bytes).toString("utf8").split("\n", 1)[0]);
    return first.type === "session_meta" && first.payload?.id?.toLowerCase() === id;
  } catch { return false; }
  finally { if (fd != null) fs.closeSync(fd); }
}

function findCodexTranscript(id, cache) {
  function matches(file) {
    if (file && file === cache?.filename) {
      try {
        const stat = fs.statSync(file);
        if (stat.isFile() && stat.ino === cache.ino && stat.dev === cache.dev &&
            stat.birthtimeMs === cache.birthtimeMs && stat.size >= cache.size &&
            (stat.size > cache.size || stat.mtimeMs === cache.mtimeMs)) return true;
      } catch { /* Try the normal lookup. */ }
    }
    return sameCodexSession(file, id);
  }
  try {
    const { file } = readJson(path.join(store, `codex-${id}.json`));
    if (matches(file)) return file;
  } catch { /* The hook may not have run for this session yet. */ }

  if (matches(cache?.filename)) return cache.filename;
  const codexHome = process.env.CODEX_HOME || path.join(home, ".codex");
  for (const directory of ["sessions", "archived_sessions"]) {
    const root = path.join(codexHome, directory);
    try {
      for (const entry of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith(`-${id}.jsonl`)) continue;
        const file = path.join(entry.parentPath ?? entry.path, entry.name);
        if (matches(file)) return file;
      }
    } catch { /* This Codex installation may not have created the directory. */ }
  }
  return null;
}

function codexContext(id) {
  if (!sessionIdPattern.test(id ?? "")) return null;
  const cacheFile = path.join(store, 'usage-v1-' + id.toLowerCase() + '.json');
  let cache;
  try { cache = readJson(cacheFile); } catch { /* First read. */ }
  const filename = findCodexTranscript(id.toLowerCase(), cache);
  if (!filename) return null;
  const file = fs.openSync(filename, "r");
  try {
    const stat = fs.fstatSync(file);
    const { size, mtimeMs, birthtimeMs, ino, dev } = stat;
    const sameFile = cache?.filename === filename && cache.ino === ino && cache.dev === dev && cache.birthtimeMs === birthtimeMs;
    if (sameFile && cache.size === size && cache.mtimeMs === mtimeMs) return cache.stats;
    const limit = 4 * 1024 * 1024;
    const tail = Math.max(0, size - limit);
    const incremental = sameFile && cache.size < size && Number.isSafeInteger(cache.offset) &&
      cache.offset >= tail && cache.offset <= cache.size && cache.stats?.model && cache.stats?.total;
    const start = incremental ? cache.offset : tail;
    const buffer = Buffer.alloc(size - start);
    const count = fs.readSync(file, buffer, 0, buffer.length, start);
    const lastNewline = buffer.lastIndexOf(10, count - 1);
    const offset = lastNewline >= 0 ? start + lastNewline + 1 : start;
    const lines = buffer.subarray(0, count).toString("utf8").split("\n");
    let waitingForUsage = false;
    let stats = null;
    let model = null;
    for (let index = lines.length - 1; index >= (!incremental && start > 0 ? 1 : 0); index--) {
      const line = lines[index];
      if (!line.includes('"token_count"') && !line.includes('"compacted"') && !line.includes('"turn_context"')) continue;
      let event;
      try { event = JSON.parse(line); } catch { continue; }
      if (event.type === "turn_context" && !model && typeof event.payload?.model === "string") {
        model = event.payload.model;
      } else if (!stats && event.type === "compacted") {
        waitingForUsage = true;
      } else if (!stats && event.type === "event_msg" && event.payload?.type === "token_count") {
        const info = event.payload.info;
        const total = info?.model_context_window;
        const used = info?.last_token_usage?.total_tokens;
        if (isCount(total) && total && isCount(used)) stats = { used: waitingForUsage ? null : used, total };
      }
      if (stats && model) break;
    }
    if (incremental) {
      model ??= cache.stats.model;
      if (!stats) stats = { total: cache.stats.total, used: waitingForUsage ? null : cache.stats.used };
    }
    const result = stats || model ? { used: null, total: null, ...stats, model } : null;
    const tmp = cacheFile + '.' + process.pid + '.tmp';
    try {
      fs.mkdirSync(store, { recursive: true, mode: 0o700 });
      fs.writeFileSync(tmp, JSON.stringify({ filename, ino, dev, size, mtimeMs, birthtimeMs, offset, stats: result }), { mode: 0o600, flag: 'wx' });
      fs.renameSync(tmp, cacheFile);
    } catch { /* Metadata cache is optional. */ }
    finally { try { fs.unlinkSync(tmp); } catch {} }
    return result;
  } finally { fs.closeSync(file); }
}

function terminalStatsFile(program, terminal) {
  if (!/^t[\da-z]+$/i.test(terminal ?? "")) return null;
  return path.join(store, `${program}-${terminal}.json`);
}

async function agyTitles(targets) {
  const sessions = new Map();
  for (const [terminal, created] of targets) {
    try {
      const snapshot = readTerminalSnapshot("antigravity", terminal, created);
      if (sessionIdPattern.test(snapshot?.sessionId ?? "")) sessions.set(terminal, snapshot.sessionId);
    } catch { /* The status line may not have run for this session yet. */ }
  }
  if (!sessions.size) return {};
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(path.join(home, ".gemini", "antigravity-cli", "conversation_summaries.db"), { readOnly: true });
  try {
    const lookup = db.prepare("SELECT title FROM conversation_summaries WHERE conversation_id = ?");
    return Object.fromEntries([...sessions].map(([terminal, session]) => [terminal,
      lookup.get(session)?.title?.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").trim() || null]));
  } finally { db.close(); }
}

function agyStatusLine() {
  const target = terminalStatsFile("antigravity", process.env.HC_TERMINAL_ID);
  if (!target) return;
  const data = readJson(0);
  const window = data.context_window;
  const usage = window?.current_usage;
  const input = usage?.input_tokens;
  const extras = [usage?.cache_creation_input_tokens, usage?.cache_read_input_tokens, usage?.output_tokens];
  const used = isCount(input) && extras.every(n => n == null || isCount(n))
    ? extras.reduce((sum, n) => sum + (n ?? 0), input)
    : null; // No token counts yet. A rounded 0% alone is not a measured zero.
  fs.mkdirSync(store, { recursive: true, mode: 0o700 });
  const sessionId = sessionIdPattern.test(data.session_id ?? "") ? data.session_id : undefined;
  const total = window?.context_window_size;
  const model = data.model?.display_name || data.model?.id || (typeof data.model === "string" ? data.model : undefined);
  const stats = isCount(total) && total ? { used, total, model } : null;
  const content = JSON.stringify({ sessionId, stats });
  const pending = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(pending, content, { mode: 0o600, flag: "wx" });
  try { fs.renameSync(pending, target); } finally { if (fs.existsSync(pending)) fs.unlinkSync(pending); }
}

function readTerminalSnapshot(program, terminal, created) {
  const file = terminalStatsFile(program, terminal);
  if (!file || !/^\d+$/.test(created ?? "") || fs.statSync(file).mtimeMs + 1000 < Number(created)) return null;
  return readJson(file);
}

async function terminalContext(program, terminal, pid, created) {
  const value = readTerminalSnapshot(program, terminal, created);
  if (!value || (program === "opencode" && value.pid !== Number(pid))) return null;
  if (program !== "antigravity") return value.stats ?? null;
  let title;
  try { title = (await agyTitles([[terminal, created]]))[terminal]; } catch {}
  return title ? { ...value.stats, title } : value.stats ?? null;
}

function installClaude() {
  const file = path.join(claudeHome, "settings.json");
  const existing = fs.existsSync(file);
  const settings = existing ? readJson(file) : {};
  const command = `'${process.execPath.replaceAll("\\", "/")}' '${fileURLToPath(import.meta.url).replaceAll("\\", "/")}' claude-statusline`;
  const launched = process.platform === "win32" ? `node "${fileURLToPath(import.meta.url).replaceAll("\\", "/")}" claude-statusline` : command;
  if (settings.statusLine?.command === launched) return console.log("Claude status line already configured");
  if (settings.statusLine != null) throw new Error("An existing Claude status line needs to be preserved.");
  fs.mkdirSync(claudeHome, { recursive: true });
  const backup = path.join(store, `claude-settings-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  fs.mkdirSync(store, { recursive: true, mode: 0o700 });
  if (existing) fs.copyFileSync(file, backup, fs.constants.COPYFILE_EXCL);
  settings.statusLine = { type: "command", command: launched };
  const staging = `${file}.herdr-context-${process.pid}.tmp`;
  fs.writeFileSync(staging, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600, flag: "wx" });
  try { fs.renameSync(staging, file); } finally { if (fs.existsSync(staging)) fs.unlinkSync(staging); }
  console.log(JSON.stringify({ installed: file, backup: existing ? backup : null }));
}

const [mode, program, identity, pid, created] = process.argv.slice(2);
if (mode === "install-claude") {
  try { installClaude(); } catch (error) { console.error(error.message); process.exitCode = 1; }
} else if (mode === "claude-statusline") {
  try { claudeStatusLine(); } catch { /* A status line may run before usage is available. */ }
} else if (mode === "agy-statusline") {
  try { agyStatusLine(); } catch { /* Leave the terminal usable when there is no readout. */ }
} else if (mode === "codex-transcript-hook") {
  try { recordCodexTranscript(); } catch { /* Leave Codex interactive if writing metadata fails. */ }
} else if (mode === "agy-titles") {
  let titles = {};
  try { titles = await agyTitles(JSON.parse(program)); } catch {}
  console.log(JSON.stringify(titles));
} else if (mode === "read") {
  let stats = null;
  try { stats = program === "claude" ? claudeContext(identity) : program === "codex" ? codexContext(identity) :
    ["opencode", "antigravity"].includes(program) ? await terminalContext(program, identity, pid, created) : null; } catch {}
  console.log(JSON.stringify(stats));
}
