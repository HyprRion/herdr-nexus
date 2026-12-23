import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export default {
  id: "herdr-context",
  setup(context) {
    const terminal = process.env.HC_TERMINAL_ID;
    if (!/^t[\da-z]+$/i.test(terminal ?? "")) return;
    const store = path.join(os.homedir(), ".config", "herdr-context");
    const output = path.join(store, "opencode-" + terminal + ".json");
    const pending = output + "." + process.pid + ".tmp";
    let previous;
    function publish() {
      try {
        const route = context.ui.router.current();
        let value = null;
        if (route.type === "session") {
          const session = context.data.session.get(route.sessionID);
          const messages = context.data.session.message.list(route.sessionID);
          const boundary = session?.revert?.messageID;
          const index = boundary ? messages.findIndex(message => message.id === boundary) : -1;
          const visible = index < 0 ? messages : messages.slice(0, index);
          const last = visible.findLast(message => message.type === "assistant" && message.tokens?.output > 0);
          if (last) {
            const tokens = last.tokens;
            const used = tokens.input + tokens.output + tokens.reasoning + tokens.cache.read + tokens.cache.write;
            const models = context.data.location.model.list(context.location) ?? [];
            const model = models.find(item => item.providerID === last.model?.providerID && item.id === last.model?.id);
            const total = model?.limit?.context;
            if (Number.isSafeInteger(used) && used >= 0 && Number.isSafeInteger(total) && total > 0) value = { used, total, model: model?.name || last.model?.id };
          }
        }
        const next = JSON.stringify({ pid: process.pid, stats: value });
        if (previous === next) return;
        fs.mkdirSync(store, { recursive: true, mode: 0o700 });
        fs.writeFileSync(pending, next, { mode: 0o600 });
        fs.renameSync(pending, output);
        previous = next;
      } catch {
        try { fs.unlinkSync(pending); } catch {}
      }
    }
    publish();
    const timer = setInterval(publish, 3000);
    timer.unref?.();
    return () => clearInterval(timer);
  },
};
