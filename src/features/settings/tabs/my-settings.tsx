import { useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { Block, PageGrid } from "../../../app/live-edit/page-grid";
import { Button, ErrorText, Section } from "../../../components/shared";
import { T } from "../../../app/copy";
import { usePermissions } from "../../../app/permissions";
import { useResource } from "../../../app/useResource";
import { LayoutRow } from "../../../app/live-edit/layout-row";
import { googleCalendarApi } from "../../../services/google-calendar";
import type { GoogleConnectResult } from "../../../../shared/google-calendar";
import { EmailSettings } from "../../home/notifications";
import { dateTimeLabel } from "../../inventory/inventory-labels";

// Settings › My settings: each person's own settings, the Admin's included.
// Its page layout is the former "My notifications" page's (settings.notifications),
// so a layout saved there still applies.
export function MySettingsPage() {
  const google = useGoogleCalendarStatus();
  return <PageGrid pageKey="settings.notifications">
    <Block id="email-settings" name="My notifications" h={14}>
      <EmailSettings guard collapsible title={<T id="settings.settings-page.email-settings">My notifications</T>} />
    </Block>
    {google.data?.configured && <Block id="google-calendar" name="Google Calendar" h={6}><GoogleCalendarCard /></Block>}
  </PageGrid>;
}

// Only people who see the calendar may connect Google Calendar.
function useGoogleCalendarStatus() {
  const { can } = usePermissions();
  return useResource(["google-calendar"], googleCalendarApi.status, { enabled: can("events.read") });
}

// What Google's OAuth callback reports when it sends the browser back here.
const connectResults: Record<GoogleConnectResult, ReactNode> = {
  connected: <T id="settings.google-calendar.result-connected">Google Calendar connected. Your Flowbase events are being copied to the "Flowbase events" calendar in Google.</T>,
  cancelled: <T id="settings.google-calendar.result-cancelled">Google Calendar wasn't connected.</T>,
  failed: <T id="settings.google-calendar.result-failed">Google Calendar couldn't be connected. Try again.</T>,
};

// Connect, reconnect and disconnect the person's own Google Calendar. Hidden
// (with its block) until Google sign-in is set up for Flowbase. Showing or
// hiding the "My Google Calendar" layer stays on the calendar.
function GoogleCalendarCard() {
  const status = useGoogleCalendarStatus();
  const [params] = useSearchParams();
  const result = params.get("google") as GoogleConnectResult | null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const data = status.data;
  if (!data?.configured) return null;
  const connect = async () => {
    setBusy(true);
    setError("");
    try {
      window.location.assign((await googleCalendarApi.connect()).url);
    } catch (cause) {
      setError((cause as Error).message);
      setBusy(false);
    }
  };
  const disconnect = async () => {
    setBusy(true);
    setError("");
    try {
      status.replace(await googleCalendarApi.disconnect());
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title={<T id="settings.google-calendar.title">Google Calendar</T>} collapsible>
      {result && connectResults[result] && <p role={result === "connected" ? "status" : "alert"} className={result === "connected" ? "settings-hint" : "error-message"}>{connectResults[result]}</p>}
      <p className="settings-hint" data-google-calendar-state={!data.connected ? "not-connected" : data.needsReconnect ? "needs-reconnect" : "connected"}>
        {!data.connected && <T id="settings.google-calendar.not-connected">Not connected. Connect to see your own Google events on the Flowbase calendar and copy your Flowbase events to Google.</T>}
        {data.connected && data.needsReconnect && <T id="settings.google-calendar.needs-reconnect">Google stopped accepting Flowbase's access. Reconnect to keep your calendars in step.</T>}
        {data.connected && !data.needsReconnect && <T id="settings.google-calendar.connected">Connected. Your Flowbase events are copied to the "Flowbase events" calendar in Google.</T>}
        {data.connected && data.lastSyncedAt && <> <T id="settings.google-calendar.last-synced">Last copied</T> {dateTimeLabel(data.lastSyncedAt)}.</>}
      </p>
      <ErrorText message={error} />
      <div className="form-actions">
        <LayoutRow rowKey="my-settings.google-calendar.actions">
          {!data.connected && <Button variant="outline" disabled={busy} onClick={() => void connect()}>
            <T id="settings.google-calendar.connect">Connect Google Calendar</T>
          </Button>}
          {data.connected && data.needsReconnect && <Button variant="outline" disabled={busy} onClick={() => void connect()}>
            <T id="settings.google-calendar.reconnect">Reconnect Google Calendar</T>
          </Button>}
          {data.connected && <Button variant="ghost" disabled={busy} onClick={() => void disconnect()}>
            <T id="settings.google-calendar.disconnect">Disconnect</T>
          </Button>}
        </LayoutRow>
      </div>
    </Section>
  );
}
