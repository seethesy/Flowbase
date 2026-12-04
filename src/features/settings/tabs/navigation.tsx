import { Block, PageGrid } from "../../../app/live-edit/page-grid";
import { NavigationSettings } from "../../../app/navigation-settings";

// Settings › Navigation (FLOW-539): the sidebar's headings and tabs, who sees
// each and their icons. Replaces the editor's Menu panel (FLOW-466).
export function NavigationTab() {
  return <PageGrid pageKey="settings.navigation">
    <Block id="navigation" name="Navigation" h={40}><NavigationSettings /></Block>
  </PageGrid>;
}
