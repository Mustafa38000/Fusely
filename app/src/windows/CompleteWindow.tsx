import { IconButton } from "../components/IconButton";
import { openMenuAt } from "../components/MenuHost";
import { WindowFrame } from "../components/WindowFrame";
import { Icon } from "../design/icons";
import { patchSettings } from "../lib/actions";
import { api } from "../lib/api";
import { fileExtension, formatBytes, formatDuration, formatSpeed } from "../lib/format";
import { t } from "../lib/i18n";
import { fullPath } from "../lib/paths";
import { IS_MAC, IS_WINDOWS } from "../lib/platform";
import { useApp } from "../lib/store";
import { mediaPath } from "../lib/tools";
import { attempt, toast, type MenuEntry } from "../lib/ui";
import { copyText, win } from "../lib/win";
import "../styles/completion.css";

export default function CompleteWindow({ id }: { id: string }) {
  const item = useApp((s) => s.items[id]);
  const title = t("Download Complete");
  if (!item) {
    return (
      <WindowFrame kind="complete" title={title} minimizable className="complete">
        <div className="wempty">{t("This download no longer exists.")}</div>
      </WindowFrame>
    );
  }

  const took = item.finishedAt != null && item.lastTryAt != null
    ? (item.finishedAt - item.lastTryAt) / 1000
    : 0;
  const duration = took > 0 ? formatDuration(took) : null;
  const size = item.size ?? item.downloaded;
  const path = fullPath(item.saveDir, item.fileName);
  const extensionLength = fileExtension(item.fileName).length;
  const extension = extensionLength ? item.fileName.slice(-extensionLength - 1) : "";
  const stem = item.fileName.slice(0, item.fileName.length - extension.length);
  const complete = item.status === "completed";
  const canDrag = complete && !/Linux/i.test(navigator.userAgent);
  const dragProps = canDrag ? {
    draggable: true,
    onDragStart: (event: React.DragEvent) => {
      event.preventDefault();
      void attempt(api.startFileDrag(id), t("Could not drag the file"));
    },
    "data-tip": t("Drag to move the file"),
  } : {};

  const runAndClose = async (action: Promise<void>, failure: string) => {
    if (await attempt(action.then(() => true), failure)) await win.close();
  };
  const copyFile = () => void attempt(api.copyItemFile(id).then(() => {
    toast(t("File copied"), { kind: "success", ms: 1500 });
  }), t("Could not copy the file"));
  const cutFile = () => void attempt(api.copyItemFile(id, true).then(() => {
    toast(t("File cut"), { kind: "success", ms: 1500 });
  }), t("Could not cut the file"));

  const openOptions = (target: HTMLElement | { x: number; y: number }) => {
    const options: MenuEntry[] = [{
      label: t("Copy path"),
      icon: "copy",
      onSelect: async () => {
        if (await copyText(path)) toast(t("Path copied"), { kind: "success", ms: 1500 });
      },
    }];
    if (complete && extension.toLowerCase() === ".zip") {
      options.push({
        label: t("Extract here"),
        icon: "file-archive",
        onSelect: () => void runAndClose(api.extractItem(id), t("Could not extract the ZIP")),
      });
    }
    const media = mediaPath(item);
    if (media) {
      options.push(
        { label: t("Convert"), icon: "convert", onSelect: () => void runAndClose(api.openTools({ tab: "convert", paths: [media] }), t("Could not open Tools")) },
        { label: t("Make smaller"), icon: "shrink", onSelect: () => void runAndClose(api.openTools({ tab: "shrink", paths: [media] }), t("Could not open Tools")) },
      );
    }
    options.push({ separator: true }, {
      label: t("Don’t show again"),
      onSelect: async () => {
        if (await patchSettings({ general: { showCompletionDialog: false } })) await win.close();
      },
    });
    openMenuAt(target, options);
  };

  return (
    <WindowFrame
      kind="complete"
      title={
        <>
          <span className="complete__title ellipsis" data-tauri-drag-region>{title}</span>
          {duration && (
            <span
              className="complete__time tnum"
              title={t("finished in {duration} · average {speed}", { duration, speed: formatSpeed(size / took) })}
              data-tauri-drag-region
            >
              {t("finished in {duration}", { duration })}
            </span>
          )}
        </>
      }
      minimizable
      className="complete"
    >
      <div className="complete__body">
        <div className="complete__stamp">
          <div className={canDrag ? "complete__mark is-draggable" : "complete__mark"} aria-hidden="true" {...dragProps}>
            <Icon name="check" size={49} strokeWidth={4.5} />
          </div>
          <span className="complete__size tnum">{formatBytes(size)}</span>
        </div>
        <h2 className="complete__filename" title={item.fileName} dir="ltr">
          <span className="ellipsis" dir="auto">{stem}</span>
          {extension && <span className="complete__extension ellipsis">{extension}</span>}
        </h2>
        <div
          className={canDrag ? "complete__path is-draggable" : "complete__path"}
          {...dragProps}
          onContextMenu={(event) => {
            event.preventDefault();
            openOptions({ x: event.clientX, y: event.clientY });
          }}
        >
          <span className="complete__pin" aria-hidden="true" />
          <span className="complete__path-text ellipsis" title={path} dir="ltr">{path}</span>
          <IconButton
            className="complete__grip"
            icon="drag-handle"
            label={t("More actions")}
            size={25}
            aria-haspopup="menu"
            onClick={(event) => openOptions(event.currentTarget)}
          />
        </div>
        <footer className="complete__footer">
          <button className="btn" type="button" onClick={() => void runAndClose(api.revealItem(id), t("Could not open the folder"))}>
            <Icon name="folder-open" size={15} /> {IS_MAC ? t("Show in Finder") : t("Open folder")}
          </button>
          <button className="btn btn--primary" type="button" autoFocus onClick={() => void runAndClose(api.openItem(id), t("Could not open the file"))}>
            <Icon name="open-file" size={15} /> {t("Open")}
          </button>
          <button className="btn" type="button" disabled={!complete} onClick={copyFile}>{t("Copy file")}</button>
          {IS_WINDOWS && <button className="btn" type="button" disabled={!complete} onClick={cutFile}>{t("Cut file")}</button>}
        </footer>
      </div>
    </WindowFrame>
  );
}
