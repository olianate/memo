import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Attachment, Memo } from "../types";
import type { MemoSheetBackend } from "../backend";
import { MarkdownEditor } from "./MarkdownEditor";
import { formatDate, formatTime } from "../lib/format";
import { fileToBase64 } from "../lib/files";
import { CloseIcon, LockIcon, PinIcon, TrashIcon } from "./Icons";
import { StatusBadge } from "./common";

export interface MemoSheetHandle {
  save: () => Promise<boolean>;
}

export const MemoSheet = forwardRef<MemoSheetHandle, {
  memo: Memo;
  backend: MemoSheetBackend;
  onClose: (options?: { saved?: boolean }) => void;
  onChanged: (memo: Memo | null) => void;
  onError: (message: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
  submitOnEnter?: boolean;
  inline?: boolean;
}>(function MemoSheet({
  memo,
  backend,
  onClose,
  onChanged,
  onError,
  onDirtyChange,
  submitOnEnter = true,
  inline = false,
}, ref) {
  const [body, setBody] = useState(memo.body ?? "");
  const [tags, setTags] = useState<string[]>((memo.tags ?? []).map((tag) => tag.name));
  const [attachments, setAttachments] = useState<Attachment[]>(memo.attachments ?? []);
  const [keepLocal, setKeepLocal] = useState(memo.keep_local);
  const [pinned, setPinned] = useState(memo.pinned);
  const [deleted, setDeleted] = useState(memo.deleted);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [purging, setPurging] = useState(false);
  const [error, setError] = useState("");
  const [evicted, setEvicted] = useState(memo.local_state === "evicted");
  const [hydrating, setHydrating] = useState(false);
  const savingRef = useRef(false);

  const originalBody = memo.body ?? "";
  const originalTags = (memo.tags ?? []).map((tag) => tag.name);
  const dirty = body !== originalBody || tags.slice().sort().join("\u0000") !== originalTags.slice().sort().join("\u0000");

  useEffect(() => {
    setBody(memo.body ?? "");
    setTags((memo.tags ?? []).map((tag) => tag.name));
    setAttachments(memo.attachments ?? []);
    setKeepLocal(memo.keep_local);
    setPinned(memo.pinned);
    setDeleted(memo.deleted);
    setEvicted(memo.local_state === "evicted");
    setError("");
    onDirtyChange?.(false);
    // A different Memo is a new editing session. Revision updates must not
    // overwrite unsaved body or tags.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memo.id]);

  useEffect(() => {
    if (dirty || memo.local_state === "evicted") return;
    setBody(memo.body ?? "");
    setTags((memo.tags ?? []).map((tag) => tag.name));
    setAttachments(memo.attachments ?? []);
    setKeepLocal(memo.keep_local);
    setPinned(memo.pinned);
    setDeleted(memo.deleted);
    setEvicted(false);
  }, [dirty, memo.attachments, memo.body, memo.deleted, memo.keep_local, memo.local_state, memo.pinned, memo.revision, memo.tags]);

  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);

  const requestClose = useCallback(() => onClose(), [onClose]);

  const refreshAttachmentState = async () => {
    const fresh = await backend.get(memo.id);
    setAttachments(fresh.attachments ?? []);
    setKeepLocal(fresh.keep_local);
    setPinned(fresh.pinned);
    setDeleted(fresh.deleted);
    setEvicted(fresh.local_state === "evicted");
    onChanged(fresh);
  };

  const hydrate = async () => {
    setHydrating(true);
    setError("");
    try {
      await backend.hydrate(memo.id);
      const fresh = await backend.get(memo.id);
      setBody(fresh.body ?? "");
      setTags((fresh.tags ?? []).map((tag) => tag.name));
      setAttachments(fresh.attachments ?? []);
      setEvicted(false);
      onChanged(fresh);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setHydrating(false);
    }
  };

  const persist = async (): Promise<boolean> => {
    if (savingRef.current || deleted || uploading) return false;
    savingRef.current = true;
    setSaving(true);
    setError("");
    try {
      const updated = await backend.update(memo.id, body, tags, keepLocal);
      onChanged(updated);
      return true;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(message);
      onError(message);
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  useImperativeHandle(ref, () => ({ save: persist }), [persist]);

  const save = async () => {
    if (await persist()) onClose({ saved: true });
  };

  const remove = async () => {
    try {
      await backend.remove(memo.id);
      onChanged(null);
      onClose({ saved: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const purge = async () => {
    if (!window.confirm("永久删除这条笔记？本地内容和附件会被删除，此操作不可撤销。")) return;
    setPurging(true);
    setError("");
    try {
      await backend.purgeMemo(memo.id);
      onChanged(null);
      onClose({ saved: true });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(message);
      onError(message);
    } finally {
      setPurging(false);
    }
  };

  const restore = async () => {
    try {
      const restored = await backend.restore(memo.id);
      setDeleted(false);
      onChanged(restored);
      onClose({ saved: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const toggleKeepLocal = async () => {
    const next = !keepLocal;
    setKeepLocal(next);
    try {
      await backend.setKeepLocal(memo.id, next);
      await refreshAttachmentState();
    } catch (cause) {
      setKeepLocal(!next);
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const togglePinned = async () => {
    const next = !pinned;
    setPinned(next);
    try {
      await backend.setPinned(memo.id, next);
      await refreshAttachmentState();
    } catch (cause) {
      setPinned(!next);
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const addFiles = async (files: File[]) => {
    if (!files.length || uploading) return;
    setUploading(true);
    setError("");
    try {
      const payloads = await Promise.all(files.map(fileToBase64));
      await backend.addAttachments(memo.id, payloads);
      await refreshAttachmentState();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setUploading(false);
    }
  };

  const removeAttachment = async (id: string) => {
    setUploading(true);
    try {
      await backend.removeAttachment(id);
      await refreshAttachmentState();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setUploading(false);
    }
  };

  const created = new Date(memo.created_at);
  const weekday = ["日", "一", "二", "三", "四", "五", "六"][created.getDay()];
  const readerTitle = `${created.getMonth() + 1}月${created.getDate()}日 星期${weekday}`;
  const readerState = deleted
    ? "回收站"
    : evicted
      ? "正文已清理"
      : memo.sync_error
        ? "同步失败"
        : memo.notion_page_id || memo.notion_synced_at
          ? "已同步"
          : "仅本地";

  const editor = (
    <MarkdownEditor
      backend={backend}
      body={body}
      tags={tags}
      attachments={attachments}
      onBodyChange={setBody}
      onTagsChange={setTags}
      onSubmit={() => void save()}
      onEscape={requestClose}
      submitOnEnter={submitOnEnter}
      autoFocus
      disabled={uploading}
      toolsInFooter={inline}
      onAddAttachment={(files) => void addFiles(files)}
      onRemoveAttachment={(id) => void removeAttachment(id)}
    />
  );

  if (inline) {
    return (
      <div className="reader-page" aria-label="编辑 Memo">
        <div className="reader-top">
          <button type="button" className="reader-back" onClick={requestClose} aria-label="关闭 Memo 编辑器">
            <CloseIcon size={17} /> <span>关闭 Memo</span>
          </button>
          <div className="reader-actions">
            <button
              type="button"
              className={`icon-button ${pinned ? "is-on" : ""}`}
              onClick={() => void togglePinned()}
              title={pinned ? "取消置顶" : "置顶"}
              aria-label={pinned ? "取消置顶" : "置顶"}
            >
              <PinIcon size={16} />
            </button>
            <button
              type="button"
              className={`icon-button ${keepLocal ? "is-on" : ""}`}
              onClick={() => void toggleKeepLocal()}
              title={keepLocal ? "取消保留本地" : "保留本地"}
              aria-label={keepLocal ? "取消保留本地" : "保留本地"}
            >
              <LockIcon size={16} />
            </button>
            <button
              type="button"
              className="icon-button danger"
              onClick={() => void (deleted ? purge() : remove())}
              title={deleted ? "永久删除" : "删除"}
              aria-label={deleted ? "永久删除" : "删除"}
              disabled={purging}
            >
              <TrashIcon size={16} />
            </button>
          </div>
        </div>
        <div className="reader-meta">
          <span>{readerTitle} · {formatTime(memo.created_at)}</span>
          <span className="dot" aria-hidden="true" />
          <span>{readerState}</span>
        </div>

        {evicted ? (
          <div className="hydrate-panel">
            <h2>正文已从本地清理</h2>
            <p>元数据、标签和搜索索引仍然在。可以从 Notion 重新取回正文与附件。</p>
            <button type="button" className="primary-button" onClick={() => void hydrate()} disabled={hydrating}>
              {hydrating ? "正在恢复…" : "从 Notion 恢复"}
            </button>
            {error && <div className="inline-error">{error}</div>}
          </div>
        ) : (
          <>
            <div className="reader-body">{editor}</div>
            {uploading && <div className="upload-status" role="status"><span className="spinner" />正在上传附件…</div>}
            {error && <div className="inline-error sheet-error">{error}</div>}
            <div className="reader-foot">
              <span className={dirty ? "is-dirty" : ""}>
                {deleted
                  ? `删除于 ${formatDate(memo.deleted_at ?? memo.updated_at)}`
                  : dirty
                    ? "有未保存的更改"
                    : `最后编辑 ${formatTime(memo.updated_at)} · 已保存到本地`}
              </span>
              <div className="reader-foot-actions">
                {deleted ? (
                  <>
                    <button type="button" className="secondary-button small" onClick={() => void restore()}>恢复</button>
                    <button type="button" className="secondary-button small danger" onClick={() => void purge()} disabled={purging}>
                      {purging ? "删除中…" : "永久删除"}
                    </button>
                  </>
                ) : (
                  <button type="button" className="reader-save" onClick={() => void save()} disabled={saving || uploading} aria-label="保存笔记">
                    {saving ? "保存中…" : "保存 Memo"}
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="sheet-backdrop" onClick={requestClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="编辑 Memo" onClick={(event) => event.stopPropagation()}>
        <header className="sheet-header">
          <div>
            <h2>{deleted ? "回收站中的 Memo" : "编辑 Memo"}</h2>
            <p>{formatDate(memo.created_at)}{memo.updated_at !== memo.created_at && ` · 编辑于 ${formatDate(memo.updated_at)}`}{` · 版本 ${memo.revision}`}</p>
          </div>
          <div className="sheet-actions">
            <StatusBadge memo={{ ...memo, deleted }} />
            <button type="button" className={`icon-button ${pinned ? "is-on" : ""}`} onClick={() => void togglePinned()} aria-label={pinned ? "取消置顶" : "置顶"}><PinIcon size={17} /></button>
            <button type="button" className={`icon-button ${keepLocal ? "is-on" : ""}`} onClick={() => void toggleKeepLocal()} aria-label={keepLocal ? "取消保留本地" : "保留本地"}><LockIcon size={17} /></button>
            <button type="button" className="icon-button danger" onClick={() => void (deleted ? purge() : remove())} aria-label={deleted ? "永久删除" : "删除"} disabled={purging}><TrashIcon size={17} /></button>
            <button type="button" className="icon-button" onClick={requestClose} aria-label="关闭 Memo 编辑器"><CloseIcon size={18} /></button>
          </div>
        </header>
        {evicted ? (
          <div className="hydrate-panel">
            <h3>正文已从本地清理</h3>
            <p>元数据、标签和搜索索引仍然在。打开这条笔记会从 Notion 重新取回正文与附件。</p>
            <button type="button" className="primary-button" onClick={() => void hydrate()} disabled={hydrating}>{hydrating ? "正在恢复…" : "从 Notion 恢复"}</button>
            {error && <div className="inline-error">{error}</div>}
          </div>
        ) : (
          <>
            <div className="sheet-editor">{editor}</div>
            {uploading && <div className="upload-status" role="status"><span className="spinner" />正在上传附件…</div>}
            {error && <div className="inline-error sheet-error">{error}</div>}
            <footer className="sheet-footer">
              <div className="sheet-toggles">
                <label className="checkbox-row"><input type="checkbox" checked={pinned} onChange={() => void togglePinned()} /><span>置顶（显示在最前）</span></label>
                <label className="checkbox-row"><input type="checkbox" checked={keepLocal} onChange={() => void toggleKeepLocal()} /><span>保留本地（不参与清理）</span></label>
              </div>
              <div className="sheet-footer-actions">
                {!deleted && <button type="button" className="secondary-button" onClick={requestClose}>取消</button>}
                {deleted && <button type="button" className="secondary-button" onClick={() => void restore()}>恢复</button>}
                <button type="button" className="primary-button" onClick={() => void save()} disabled={saving || uploading || deleted}>{saving ? "保存中…" : "保存"}</button>
              </div>
            </footer>
          </>
        )}
      </div>
    </div>
  );
});
