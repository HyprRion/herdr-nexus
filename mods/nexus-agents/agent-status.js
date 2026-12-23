// Herdr Nexus distribution (HyprRion): adapted for the Nexus layout. See THIRD-PARTY-NOTICES.md.
// Keep this helper identical in nexus-agents and nexus-pane. Mod imports are scoped to their own folders.
import { div } from "gpui-kit";

const LABELS = { idle: "Idle", working: "Working", blocked: "Needs input", error: "Error", done: "Finished" };
const COLORS = { working: "#47b574", blocked: "#d9a82e", error: "#eb625f", done: "#6097f5" };

// Herdr's Agent list can group an error under blocked. The terminal report preserves its original state.
export function displayStatus(status, terminal) {
  return status === "blocked" && (terminal?.report?.state === "error" || terminal?.status === "error") ? "error" : status;
}

export function statusIndicator(theme, status, id) {
  const slot = div().id(id).size(14).flex_none().flex().items_center().justify_center();
  if (!Object.prototype.hasOwnProperty.call(LABELS, status)) return slot;
  const dot = div().size(7).rounded_full().flex_none()
    .when(status === "idle", el => el.border(1.5).border_color(theme.idle ?? theme.dim))
    .when(status !== "idle", el => el.bg(COLORS[status]))
    .when(status === "working", el => el.loop("opacity", { from: 0.35, to: 1, period: 1200 }));
  return slot.tooltip(LABELS[status]).child(dot);
}