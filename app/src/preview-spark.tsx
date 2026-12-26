import { createRoot } from "react-dom/client";
import { DownloadProgressArt } from "./windows/DownloadProgressArt";
import "./styles/transfer.css";

const fractions = [0, 0.01, 0.03, 0.1, 0.5, 1];

createRoot(document.getElementById("root")!).render(
  <div>
    {fractions.map((f) => (
      <div className="row" key={f}>
        <div style={{ fontSize: 11, opacity: 0.6 }}>{Math.round(f * 100)}%</div>
        <div className="box">
          <DownloadProgressArt fraction={f} state={f >= 1 ? "completed" : "active"} speed={1200000} />
        </div>
      </div>
    ))}
  </div>,
);
