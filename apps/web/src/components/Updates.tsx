import { Download, RefreshCw, X } from "lucide-react";
import { useEffect } from "react";
import { useStore } from "../store";
import { useUpdates } from "../updates";
import { ActionButton } from "./ui";

/** Under the top bar, when Kodo found a newer Kodo. */
export function UpdateNotice() {
  const { notice, info, dismiss } = useUpdates();
  const { go, announce } = useStore();
  const version = notice ? info?.version : undefined;
  useEffect(() => {
    if (version) announce(`Kodo ${version} is available. See Settings.`);
  }, [version, announce]);
  if (!version) return null;
  return (
    <div className="update-notice">
      <span>Kodo {version} is available.</span>
      <button
        type="button"
        onClick={() => {
          dismiss();
          go("settings");
        }}
      >
        See the update
      </button>
      <button type="button" className="icon ghost" aria-label="Dismiss the update notice" onClick={dismiss}>
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Settings → Updates. Shows nothing in a browser, where there is no app to update. */
export function Updates() {
  const { current, atLaunch, info, busy, message, check, install, setAtLaunch } = useUpdates();
  const announce = useStore((s) => s.announce);
  useEffect(() => {
    if (message) announce(message);
  }, [message, announce]);
  if (!current) return null;
  return (
    <>
      <h3 className="label">Updates</h3>
      <p className="dim">This is Kodo {current}. Updates come from Kodo's releases on GitHub, and the app installs one only if it carries Kodo's signature.</p>
      <div className="row wrap">
        <ActionButton icon={RefreshCw} busy={busy === "checking"} busyText="Checking…" disabled={busy === "installing"} onClick={() => void check()}>
          Check for updates
        </ActionButton>
        {info && (
          <ActionButton className="primary" icon={Download} busy={busy === "installing"} busyText="Installing…" disabled={busy === "checking"} onClick={() => void install()}>
            Install and restart
          </ActionButton>
        )}
      </div>
      {message && <p>{message}</p>}
      {info?.notes && <pre className="code-block">{info.notes}</pre>}
      <label className="row" style={{ marginBottom: 12 }}>
        <input type="checkbox" checked={atLaunch} onChange={(e) => void setAtLaunch(e.target.checked)} /> Check when Kodo opens, and every 4 hours
      </label>
    </>
  );
}
