import { useCallback, useEffect, useRef, useState } from "react";
import type { Attachment, SyncStatus } from "./types";
import type { Backend, StickyBackend } from "./backend";
import { isWailsRuntime, onAppEvent } from "./backend";
import { wailsBackend } from "./wailsBackend";
import { demoBackend } from "./demoBackend";
import { MarkdownEditor } from "./components/MarkdownEditor";
import { fileToBase64 } from "./lib/files";
import { appendAttachment, attachmentLine, removeAttachmentLine } from "./lib/bodyProjection";
import { installGlobalErrorHandlers, reportError, setErrorSink } from "./lib/errorLog";
import { clearStickyDraft, loadStickyDraft, saveStickyDraft } from "./lib/localDrafts";
import { ArchiveIcon, CloseIcon, PaperclipIcon, SendIcon } from "./components/Icons";
import "./styles/91-sticky-workbench.css";

type StickyAppBackend = StickyBackend & Pick<Backend, "showMain">;
type SyncTone = "local" | "online" | "pending" | "error";

function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad|iPod/i.test(`${navigator.platform} ${navigator.userAgent}`);
}

function shortcutModifierLabel(token: string, mac: boolean): string {
  switch (token.toLowerCase()) {
    case "cmdorctrl":
    case "commandorcontrol":
    case "cmd":
    case "command":
      return mac ? "⌘" : "Ctrl";
    case "ctrl":
    case "control":
      return mac ? "⌃" : "Ctrl";
    case "optionoralt":
    case "alt":
    case "option":
      return mac ? "⌥" : "Alt";
    case "shift":
      return mac ? "⇧" : "Shift";
    case "super":
    case "meta":
    case "win":
      return mac ? "⌘" : "Win";
    default:
      return token;
  }
}

function formatGlobalShortcut(accelerator: string): string {
  const parts = accelerator.trim().split("+").filter(Boolean);
  if (!parts.length) return "";
  const mac = isMacPlatform();
  const modifiers = parts.slice(0, -1).map((part) => shortcutModifierLabel(part, mac));
  if (mac) {
    const order: Record<string, number> = { "⌃": 0, "⌥": 1, "⇧": 2, "⌘": 3 };
    modifiers.sort((a, b) => (order[a] ?? 99) - (order[b] ?? 99));
  }
  const rawKey = parts[parts.length - 1];
  const keyLabels: Record<string, string> = {
    space: "Space",
    return: mac ? "↩" : "Enter",
    enter: mac ? "↩" : "Enter",
    escape: "Esc",
    plus: "+",
    "forward delete": "Delete",
    "page up": "Page Up",
    "page down": "Page Down",
  };
  const key = keyLabels[rawKey.toLowerCase()] ?? (rawKey.length === 1 ? rawKey.toUpperCase() : rawKey);
  return [...modifiers, key].join(mac ? "" : " + ");
}

function describeSync(status: SyncStatus): { label: string; tone: SyncTone } {
  if (!status.enabled) return { label: "同步未开启", tone: "local" };
  if (!status.configured) return { label: "同步未配置", tone: "local" };
  if (status.paused || status.state === "paused") return { label: "同步已暂停", tone: "local" };
  if (status.state === "offline") return { label: "离线 · 本地可用", tone: "pending" };
  if (status.state === "error") return { label: "同步需处理", tone: "error" };
  if (status.state === "syncing") return { label: "同步中…", tone: "pending" };
  if (!status.active) return { label: "同步未激活", tone: "local" };
  if (status.pending > 0) return { label: `${status.pending} 条待同步`, tone: "pending" };
  if (status.retrying > 0) return { label: `${status.retrying} 条重试中`, tone: "pending" };
  if (!status.last_success) return { label: "尚未同步", tone: "local" };
  return { label: "已同步", tone: "online" };
}

function bodyForSave(body: string, attachments: Attachment[], removedIds: Set<string>): string {
  let next = body;
  for (const id of removedIds) next = removeAttachmentLine(next, id);
  const referenced = new Set(Array.from(next.matchAll(/attachment:\/\/([^\s)]+)/g), (match) => match[1]));
  for (const attachment of attachments) {
    if (referenced.has(attachment.id)) continue;
    next = appendAttachment(next, attachmentLine(attachment.kind, attachment.id, attachment.name));
  }
  return next;
}

export default function StickyApp({ backend }: { backend?: StickyAppBackend }) {
  const b = backend ?? (isWailsRuntime() ? wailsBackend : demoBackend);
  const rootRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadInFlight = useRef(false);
  const [initialDraft] = useState(loadStickyDraft);
  const [body, setBody] = useState(initialDraft?.body ?? "");
  const [removedAttachmentIds, setRemovedAttachmentIds] = useState<string[]>(
    initialDraft?.removedAttachmentIds ?? [],
  );
  const [tags, setTags] = useState<string[]>(initialDraft?.tags ?? []);
  const [knownTags, setKnownTags] = useState<{ id: string; name: string; count: number }[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [draftId, setDraftId] = useState<string | null>(initialDraft?.draftId ?? null);
  const [restoredDraft, setRestoredDraft] = useState(
    Boolean(initialDraft && (initialDraft.body.trim() || initialDraft.tags.length > 0 || initialDraft.draftId)),
  );
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [globalShortcut, setGlobalShortcut] = useState("");
  const [syncLabel, setSyncLabel] = useState("本地优先");
  const [syncTone, setSyncTone] = useState<SyncTone>("local");
  const [submitOnEnter, setSubmitOnEnter] = useState(true);
  const saveKey = submitOnEnter ? "Enter" : "Shift+Enter";
  const newlineKey = submitOnEnter ? "Shift+Enter" : "Enter";
  const saveDisabled = saving || uploading;

  useEffect(() => {
    setErrorSink((report) => b.reportError(report));
    const removeHandlers = installGlobalErrorHandlers();
    return () => {
      removeHandlers();
      setErrorSink(null);
    };
  }, [b]);

  useEffect(() => {
    void b.tags().then((rows) => setKnownTags(rows.map((t) => ({ id: t.id, name: t.name, count: t.count })))).catch(() => {});
  }, [b]);

  // Keep quick capture recoverable even if the app exits before it is saved.
  useEffect(() => {
    if (!body.trim() && tags.length === 0 && !draftId) {
      clearStickyDraft();
      if (restoredDraft) setRestoredDraft(false);
      return;
    }
    saveStickyDraft({
      body,
      tags,
      draftId,
      removedAttachmentIds,
    });
  }, [body, draftId, removedAttachmentIds, restoredDraft, tags]);

  // A restored attachment draft already exists in the database; reload its
  // attachments instead of trusting a stale list in localStorage.
  useEffect(() => {
    if (!draftId) return;
    let alive = true;
    void b
      .get(draftId)
      .then((memo) => {
        if (alive) setAttachments(memo.attachments ?? []);
      })
      .catch(() => {
        if (!alive) return;
        // The draft memo was purged; keep the recovered text and let the next
        // save create a fresh memo.
        setDraftId(null);
        setAttachments([]);
      });
    return () => {
      alive = false;
    };
  }, [b, draftId]);

  useEffect(() => {
    let alive = true;
    let removeThemeListener: (() => void) | undefined;
    const loadSettings = () => {
      void b
        .settings()
        .then((settings) => {
          if (!alive) return;
          setSubmitOnEnter(settings.submit_on_enter);
          setGlobalShortcut(formatGlobalShortcut(settings.hotkey));
          removeThemeListener?.();
          removeThemeListener = undefined;
          if (typeof document === "undefined") return;
          const media =
            typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)") : null;
          const applyTheme = () => {
            const resolved = settings.theme === "system" ? (media?.matches ? "dark" : "light") : settings.theme;
            document.documentElement.dataset.theme = resolved;
          };
          applyTheme();
          if (settings.theme === "system" && media) {
            media.addEventListener("change", applyTheme);
            removeThemeListener = () => media.removeEventListener("change", applyTheme);
          }
        })
        .catch(() => {});
    };
    loadSettings();
    window.addEventListener("focus", loadSettings);
    return () => {
      alive = false;
      removeThemeListener?.();
      window.removeEventListener("focus", loadSettings);
    };
  }, [b]);

  useEffect(() => {
    const apply = (status: SyncStatus) => {
      const next = describeSync(status);
      setSyncLabel(next.label);
      setSyncTone(next.tone);
    };
    void b.syncStatus().then(apply).catch(() => {
      setSyncLabel("本地优先");
      setSyncTone("local");
    });
    return onAppEvent("sync:status", (data) => apply(data as SyncStatus));
  }, [b]);

  const reset = () => {
    setBody("");
    setTags([]);
    setAttachments([]);
    setDraftId(null);
    setRemovedAttachmentIds([]);
    setRestoredDraft(false);
    clearStickyDraft();
  };

  const save = async () => {
    if (saving || uploadInFlight.current) return;
    if (!body.trim() && attachments.length === 0 && !draftId) return;
    setSaving(true);
    setError("");
    try {
      const persistedBody = bodyForSave(body, attachments, new Set(removedAttachmentIds));
      if (draftId) await b.update(draftId, persistedBody, tags, false);
      else await b.create(persistedBody, tags);
      reset();
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2000);
    } catch (e) {
      reportError(e, { action: "save", draft_id: draftId }, "sticky");
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const hide = useCallback(() => {
    void b.hideSticky().catch(() => {});
  }, [b]);

  const openMain = async () => {
    try {
      await b.showMain();
    } catch (e) {
      reportError(e, { action: "show_main" }, "sticky");
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const lightbox = rootRef.current?.querySelector<HTMLElement>(".lightbox");
      if (lightbox) {
        event.preventDefault();
        event.stopPropagation();
        lightbox.click();
        return;
      }
      event.preventDefault();
      hide();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [hide]);

  const addFiles = async (files: File[]) => {
    if (!files.length || uploadInFlight.current) return;
    uploadInFlight.current = true;
    setUploading(true);
    setError("");
    let id = draftId;
    try {
      const payloads = await Promise.all(files.map(fileToBase64));
      if (!id) {
        const memo = await b.createWithAttachments(body, tags, payloads);
        id = memo.id;
        setDraftId(id);
        setAttachments(memo.attachments ?? []);
      } else {
        const added = await b.addAttachments(id, payloads);
        setAttachments((current) => [...current, ...added]);
      }
    } catch (e) {
      reportError(e, { action: "add_attachment", draft_id: id }, "sticky");
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      uploadInFlight.current = false;
      setUploading(false);
    }
  };

  const removeAttachment = async (attachmentId: string) => {
    if (!draftId) return;
    try {
      await b.removeAttachment(attachmentId);
      setRemovedAttachmentIds((current) =>
        current.includes(attachmentId) ? current : [...current, attachmentId],
      );
      setAttachments((current) => current.filter((attachment) => attachment.id !== attachmentId));
    } catch (e) {
      reportError(e, { action: "remove_attachment", draft_id: draftId, attachment_id: attachmentId }, "sticky");
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const draftHint = draftId
    ? `草稿已存在本地，继续输入后 ${saveKey} 更新`
    : restoredDraft
      ? `已恢复上次草稿，${saveKey} 保存`
      : `${saveKey} 保存 · ${newlineKey} 换行 · Esc 隐藏`;

  return (
    <div ref={rootRef} className="sticky-root" role="region" aria-label="快速记录窗口" aria-busy={uploading}>
      <header className="sticky-header sticky-drag">
        <div className="sticky-title">
          <span className="sticky-dot" aria-hidden="true" />
          <strong>快速记录</strong>
          {globalShortcut && <kbd title={`全局快捷键：${globalShortcut}`}>{globalShortcut}</kbd>}
        </div>
        <div className="sticky-actions">
          {saved && <span className="saved-pill" role="status">已保存</span>}
          <button
            type="button"
            className="icon-button"
            aria-label="添加附件"
            title={uploading ? "附件上传中…" : "添加附件"}
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            <PaperclipIcon size={16} />
          </button>
          <button type="button" className="icon-button" aria-label="关闭快速记录" title="Esc 隐藏" onClick={hide}>
            <CloseIcon size={16} />
          </button>
        </div>
      </header>

      <div className="sticky-editor">
        <MarkdownEditor
          backend={b}
          body={body}
          tags={tags}
          attachments={attachments}
          onBodyChange={setBody}
          onTagsChange={setTags}
          onSubmit={() => void save()}
          onEscape={hide}
          submitOnEnter={submitOnEnter}
          autoFocus
          compact
          placeholder="记下此刻的想法…"
          onAddAttachment={(files) => void addFiles(files)}
          onRemoveAttachment={(id) => void removeAttachment(id)}
        />
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="file-input sticky-file-input"
          disabled={uploading}
          onChange={(e) => {
            void addFiles(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
      </div>

      <footer className="sticky-footer">
        <div className="sticky-footer-status">
          {error ? (
            <span className="inline-error sticky-error" role="alert" title={error}>
              {error}
            </span>
          ) : uploading ? (
            <span className="sticky-uploading" role="status" aria-live="polite">
              <span className="spinner" aria-hidden="true" />附件上传中…
            </span>
          ) : (
            <span className={`sticky-sync is-${syncTone}`} role="status" title={syncLabel}>
              <span className="sticky-sync-dot" aria-hidden="true" />{syncLabel}
            </span>
          )}
        </div>
        <button
          type="button"
          className="send-button small sticky-save"
          onClick={() => void save()}
          disabled={saveDisabled}
          aria-label={saving ? "正在保存" : uploading ? "附件上传中，暂不能保存" : "保存"}
        >
          {saving ? (
            <span className="spinner" aria-hidden="true" />
          ) : (
            <>
              <SendIcon size={14} />
              <span>保存</span>
            </>
          )}
        </button>
      </footer>

      <div className="sticky-statusbar">
        <span className="sticky-draft-hint" title={draftHint}>
          {draftId ? (
            `本地草稿 · ${saveKey} 更新`
          ) : restoredDraft ? (
            `已恢复上次草稿 · ${saveKey} 保存`
          ) : (
            <>
              <span>{saveKey} 保存</span>
              <span className="sticky-hint-extra"> · {newlineKey} 换行 · Esc 隐藏</span>
            </>
          )}
        </span>
        <button type="button" className="sticky-main-link" onClick={() => void openMain()}>
          <ArchiveIcon size={12} />打开主窗口
        </button>
      </div>

      <span className="sr-only">{knownTags.length} 个已有标签</span>
    </div>
  );
}
