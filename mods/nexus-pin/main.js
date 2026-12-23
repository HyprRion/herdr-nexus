// Herdr Nexus distribution (HyprRion): adapted for the Nexus layout. See THIRD-PARTY-NOTICES.md.
import { View, div } from "gpui-kit";
import { theme } from "herdr";

// This tab keeps the space in Core's layout without an attached terminal.
export default class WorkspacePin extends View {
  render() {
    return div().size_full().flex().items_center().justify_center()
      .text_color(theme().dim).text_size(12).child("Pinned space");
  }
}