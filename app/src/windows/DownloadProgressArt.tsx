import { useReducedMotion } from "motion/react";
import type { CSSProperties } from "react";
import { ProgressBar } from "../components/Visuals";
import logoLoop from "../design/transfer/fusors-fusion.webp";
import logoStill from "../design/transfer/fusors-fusion-still.webp";
import { t } from "../lib/i18n";
import { type ProgressState } from "../lib/present";
import { useApp } from "../lib/store";
import { TransferSpark } from "./TransferSpark";
import { TransferLightning } from "./TransferLightning";

export function DownloadProgressArt({ fraction, state, stage, speed }: { fraction: number | null; state: ProgressState; stage?: string; speed?: number | null }) {
  const motion = useApp((s) => s.settings?.appearance.motion);
  const reduceMotion = useReducedMotion();
  const style = useApp((s) => s.settings?.appearance.downloadStyle ?? "lightning");
  const showLoop = state === "active" && motion !== "reduced" && !reduceMotion;
  const value = fraction == null ? null : Math.min(1, Math.max(0, fraction));
  const completed = (state === "completed" || (value != null && value >= 1)) && motion !== "reduced" && !reduceMotion;
  const extent = { "--transfer-progress": `${(value ?? 0) * 100}%` } as CSSProperties;

  const lightning = style === "lightning";
  const simple = style === "simple";
  const thunder = !lightning && !simple;

  return (
    <div className="transfer-art" data-pending={value == null && state === "active"}>
      <div className="transfer-art__visual" style={extent} aria-hidden="true">
        {thunder && <TransferSpark live={showLoop} progress={value} speed={speed} completed={completed} />}
        {lightning && (
          <>
            <TransferLightning side="left" live={showLoop} fraction={value} />
            <TransferLightning side="right" live={showLoop} fraction={value} />
          </>
        )}
        <img className="transfer-art__mark" src={showLoop ? logoLoop : logoStill} alt="" draggable={false} />
      </div>
      {stage ? <div className="transfer-art__pct transfer-art__stage" role="status">{stage}</div>
        : <OdometerPct value={value == null ? null : value * 100} />}
      <ProgressBar value={value} state={state} label={t("Progress")} />
    </div>
  );
}

function OdometerPct({ value }: { value: number | null }) {
  const text = value == null ? "—" : `${value.toFixed(1)}%`;
  return (
    <div className="transfer-art__pct tnum" aria-hidden="true">
      {text.split("").map((ch, i) =>
        /\d/.test(ch) ? <OdometerDigit key={i} digit={+ch} /> : <span key={i} className="odo-static">{ch}</span>
      )}
    </div>
  );
}

function OdometerDigit({ digit }: { digit: number }) {
  return (
    <span className="odo-digit">
      <span className="odo-roll" style={{ transform: `translateY(-${digit * 1.15}em)` }}>
        {Array.from({ length: 10 }, (_, d) => (
          <span key={d}>{d}</span>
        ))}
      </span>
    </span>
  );
}