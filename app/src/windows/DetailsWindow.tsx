import { useEffect, useRef, useState } from "react";
import { Switch } from "../components/Controls";
import { IconButton } from "../components/IconButton";

import { FileTile } from "../components/Visuals";
import { WindowFrame } from "../components/WindowFrame";
import { Icon } from "../design/icons";
import { actions } from "../lib/actions";
import { api } from "../lib/api";
import { formatBytes, formatDuration, formatSpeed, parseRate } from "../lib/format";
import { t, tr } from "../lib/i18n";
import { canPause, progressOf, statusView } from "../lib/present";
import { useApp } from "../lib/store";
import { attempt, toast } from "../lib/ui";
import { formatRange, ltr } from "../lib/videoPart";
import { copyText, win } from "../lib/win";
import { DownloadProgressArt } from "./DownloadProgressArt";
import "../styles/transfer.css";

export default function DetailsWindow({ id, kind, preview = false }: { id: string; kind: "details" | "progress"; preview?: boolean }) {
  const item = useApp((s) => s.items[id]);
  const progress = useApp((s) => s.progress[id]);
  const settings = useApp((s) => s.settings);
  const [previewFraction, setPreviewFraction] = useState(0.32);
  useEffect(() => {
    if (!preview) return;
    const timer = setInterval(() => {
      setPreviewFraction((prev) => (prev >= 0.97 ? 0.05 : prev + 0.008));
    }, 100);
    return () => clearInterval(timer);
  }, [preview]);
  const [pinned, setPinned] = useState(false);
  const [limitDraft, setLimitDraft] = useState<number | null>(null);
  const [lastLimit, setLastLimit] = useState(2 * 1024 * 1024);
  const pendingLimit = useRef(false);
  // The last percentage seen, kept for a moment: some reports arrive without a size yet, and the
  // window then showed the status word instead of the percentage it had just shown.
  const lastPct = useRef<{ pct: number; at: number } | null>(null);

  if (!item)
    return (
      <WindowFrame kind={kind} title={t("Download details")}>
        <div className="wempty">
          <Icon name="info" size={22} />
          <p>{t("This download no longer exists.")}</p>
        </div>
      </WindowFrame>
    );

  const sv = statusView(item, progress);
  const p = progressOf(item, progress);
  const status = progress?.status ?? item.status;
  const limit = limitDraft ?? item.speedLimit;
  const speed = progress?.speed ?? 0;

  const setLimit = async (bps: number) => {
    if (pendingLimit.current || bps === limit) return;
    pendingLimit.current = true;
    if (bps > 0 || limit > 0) setLastLimit(bps || limit);
    setLimitDraft(bps);
    const saved = await attempt(api.updateItem(id, { speedLimit: bps }), t("Could not set the limit"));
    if (saved) {
      useApp.setState((state) => state.items[id]
        ? { items: { ...state.items, [id]: { ...state.items[id], speedLimit: saved.speedLimit } } }
        : state);
    }
    pendingLimit.current = false;
    setLimitDraft(null);
  };

  const video = item.kind === "video" || item.kind === "hls" || item.kind === "dash" || !!item.media;
  const finalizing = status === "processing";
  const now = Date.now();
  if (p.pct != null) lastPct.current = { pct: p.pct, at: now };
  const held = status === "downloading" && lastPct.current && now - lastPct.current.at < 3000 ? lastPct.current.pct : null;
  const pct = p.pct ?? held;
  const fraction = p.fraction ?? (held != null ? held / 100 : null);
  // A resumed video starts as "connecting" while it checks its saved streams and formats. It
  // keeps its percentage: only a download without any saved bytes is still fetching.
  const fetching = (status === "connecting" && fraction == null) || (status === "downloading" && p.done === 0 && fraction == null);
  const stage = finalizing ? (video ? t("Finalizing video…") : t("Finalizing file…"))
    : fetching ? (video ? t("Fetching video…") : t("Connecting…"))
    : fraction == null ? sv.label : undefined;
  const displayFraction = preview ? previewFraction : (finalizing || fetching ? null : fraction);
  const displayState = preview ? "active" : sv.bar;
  const displaySpeed = preview ? 1.4 * 1024 * 1024 : speed;
  const bytes = finalizing ? (p.total ? formatBytes(p.total) : p.done ? formatBytes(p.done) : t("Processing")) : p.total == null ? formatBytes(p.done) : tr("{done} of {total}", { done: <b>{formatBytes(p.done)}</b>, total: formatBytes(p.total) });
  const title = `${sv.label}${!stage && pct != null && status !== "completed" ? ` · ${Math.floor(pct)}%` : ""} · ${item.fileName}`;
  const pin = (
    <IconButton
      icon="pin"
      size={15}
      label={pinned ? t("Unpin from top") : t("Keep on top")}
      pressed={pinned}
      onClick={() => {
        setPinned(!pinned);
        void win.setAlwaysOnTop(!pinned);
      }}
    />
  );
  const file = (
    <div className="grow">
      <div className="hero__name ellipsis" title={item.fileName}>{item.fileName}</div>
      <div className="hero__url">
        <Icon name="link" size={13} />
        <span className="ellipsis selectable" title={item.finalUrl || item.url}>{item.finalUrl || item.url}</span>
        <button type="button" className="kv__copy" aria-label={t("Copy address")} data-tip={t("Copy address")} onClick={() => void copyText(item.url)}>
          <Icon name="copy" size={13} />
        </button>
      </div>
    </div>
  );
  const statusBadge = (
    <span className={`badge badge--${sv.tone === "neutral" ? "" : sv.tone}`} data-tip={sv.detail}>
      {status === "downloading" ? <span className="status-dot status-dot--live" /> : <Icon name={sv.icon} size={12} strokeWidth={2} />}
      {sv.label}
    </span>
  );
  const partBadge = item.media?.section && <span className="badge">{t("Part {range}", { range: ltr(formatRange(item.media.section)) })}</span>;
  const resumableBadge = item.resumable !== false && (
    <span className="badge badge--success"><Icon name="shield" size={12} strokeWidth={2} /> {t("Resumable")}</span>
  );
  const kpis = (
    <div className="kpis">
      <div>
        <div className="kpi__k">{t("Speed")}</div>
        <div className="kpi__v tnum">{formatSpeed(speed)}</div>
      </div>
      <div>
        <div className="kpi__k">{t("Time left")}</div>
        <div className="kpi__v tnum">{status === "downloading" ? formatDuration(progress?.etaSecs) : "—"}</div>
      </div>
    </div>
  );
  const failure = status === "failed" && item.error && (
    <div className="banner banner--danger" role="alert">
      <Icon name="status-error" size={16} />
      <span title={item.error}>{item.error}</span>
    </div>
  );
  const limitControls = (
    <>
      <label className="opt" data-tip={limit === 0 && settings?.downloads.speedLimiterEnabled ? t("Also shares the global {speed} limit (Settings → Speed & queues)", { speed: formatSpeed(settings.downloads.speedLimit) }) : undefined}>
        <Switch checked={limit > 0} label={t("Limit speed")} onChange={(on) => void setLimit(on ? lastLimit : 0)} />
        {t("Limit")}
        {limit === 0 && settings?.downloads.speedLimiterEnabled && <span className="text-tertiary global-limit-note"> {t("(global {speed} applies)", { speed: formatSpeed(settings.downloads.speedLimit) })}</span>}
      </label>
      {limit > 0 && <TransferRateField value={limit} onCommit={(bps) => void setLimit(bps)} />}
    </>
  );
  const folder = (
    <button type="button" className="btn" onClick={() => void attempt(api.revealItem(id), t("Could not open the folder"))}>
      <Icon name="folder-open" size={15} /> {t("Folder")}
    </button>
  );
  const transferAction = status === "completed" ? (
    <button type="button" className="btn btn--primary" onClick={() => void attempt(api.openItem(id), t("Could not open the file"))}>
      <Icon name="open-file" size={15} /> {t("Open")}
    </button>
  ) : canPause(status) ? (
    <button type="button" className="btn btn--primary" onClick={() => actions.pause([id])}>
      <Icon name="pause" size={15} /> {t("Pause")}
    </button>
  ) : (
    <button type="button" className="btn btn--primary" onClick={() => void attempt(api.startItems([id]), t("Could not resume"))}>
      <Icon name="resume" size={15} /> {t("Resume")}
    </button>
  );
  // Cancel stops the transfer and keeps its entry available to resume later.
  const cancel = status !== "completed" && (
    <button
      type="button"
      className="btn"
      data-tip={t("Stops the download and closes this window. It stays in the list, to resume or delete it there.")}
      onClick={() => {
        if (kind !== "progress" && canPause(status)) actions.pause([id]);
        void win.close();
      }}
    >
      {t("Cancel")}
    </button>
  );

  return (
    <WindowFrame
      kind={kind}
      minimizable={!preview}
      maximizable={false}
      className="transfer-window"
      title={title}
      onClose={preview ? () => {} : undefined}
      actions={preview ? null : <>{pin}</>}
    >
      <div className="transfer-header">
        <div className="transfer-limit">{limitControls}</div>
        <div className="transfer-file">
          <FileTile item={item} size={24} thumbWidth={40} />
          {file}
        </div>
        <div className="transfer-status">{resumableBadge}{statusBadge}{partBadge}</div>
      </div>

      <div className="transfer-body" data-failed={!!failure}>
        <DownloadProgressArt fraction={displayFraction} state={displayState} stage={preview ? undefined : stage} speed={displaySpeed} />
        {failure}
      </div>

      <footer className="transfer-footer">
        <div className="transfer-amount tnum">
          <span className="of">{bytes}</span>
        </div>
        <div className="transfer-controls">{folder}{transferAction}{cancel}</div>
        {kpis}
      </footer>
    </WindowFrame>
  );
}

function TransferRateField({ value, onCommit }: { value: number; onCommit: (bps: number) => void }) {
  const [amount, unit] = formatBytes(value, 2).split(" ");
  const [draft, setDraft] = useState(amount);
  useEffect(() => setDraft(amount), [amount]);

  const commit = () => {
    const text = draft.trim().replace(",", ".").replace(/^\./, "0.");
    if (text === amount) return;
    const bps = parseRate(/^\d+(?:\.\d+)?$/.test(text) ? text + unit : text);
    if (!Number.isSafeInteger(bps) || bps <= 0) {
      setDraft(amount);
      toast(t("Could not set the limit"), { kind: "error" });
      return;
    }
    onCommit(bps);
  };

  return (
    <label className="input transfer-rate" dir="ltr">
      <input
        aria-label={t("Speed limit")}
        aria-describedby="transfer-rate-unit"
        inputMode="decimal"
        value={draft}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
      <span id="transfer-rate-unit" className="input__suffix">{unit}/s</span>
    </label>
  );
}
