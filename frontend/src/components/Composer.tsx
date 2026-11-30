import { useEffect, useRef, useState } from "react";
import type { Attachment } from "../types";
import type { MemoDraftBackend } from "../backend";
import { MarkdownEditor } from "./MarkdownEditor";
import { fileToBase64 } from "../lib/files";
import { countWords } from "../lib/format";
import { blockText, blocksFromMarkdown } from "../lib/markdown";

const draftStorageKey = "memo.composer.draft.v1";

interface StoredComposerDraft {
  body: string;
  tags: string[];
  attachments: Attachment[];
  draftId: string | null;
}

function loadComposerDraft(): StoredComposerDraft {
  try {
    const value = window.localStorage.getItem(draftStorageKey);
    if (!value) return { body: "", tags: [], attachments: [], draftId: null };
    const parsed = JSON.parse(value) as Partial<StoredComposerDraft>;
    return {
      body: typeof parsed.body === "string" ? parsed.body : "",
      tags: Array.isArray(parsed.tags) ? parsed.tags.filter((tag): tag is string => typeof tag === "string") : [],
      attachments: Array.isArray(parsed.attachments) ? parsed.attachments : [],
      draftId: typeof parsed.draftId === "string" ? parsed.draftId : null,
    };
  } catch {
    return { body: "", tags: [], attachments: [], draftId: null };
  }
}

export function Composer({
  backend,
  onSaved,
  onError,
  submitOnEnter = true,
}: {
  backend: MemoDraftBackend;
  onSaved: () => void;
  onError: (message: string) => void;
  submitOnEnter?: boolean;
}) {
  const [initialDraft] = useState(loadComposerDraft);
  const [body, setBody] = useState(initialDraft.body);
  const [tags, setTags] = useState<string[]>(initialDraft.tags);
  const [attachments, setAttachments] = useState<Attachment[]>(initialDraft.attachments);
  const [draftId, setDraftId] = useState<string | null>(initialDraft.draftId);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const savingRef = useRef(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(draftStorageKey, JSON.stringify({ body, tags, attachments, draftId }));
    } catch {
      // A local draft is a convenience; the editor remains usable without storage.
    }
  }, [attachments, body, draftId, tags]);

  const reset = () => {
    setBody("");
    setTags([]);
    setAttachments([]);
    setDraftId(null);
    setError("");
  };

  const hasContent = () => body.trim().length > 0 || tags.length > 0 || attachments.length > 0;
  const saveKey = submitOnEnter ? "Enter" : "Shift+Enter";
  const newlineKey = submitOnEnter ? "Shift+Enter" : "Enter";
  const now = new Date();
  const nowTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const todayLabel = `${now.getMonth() + 1}月${now.getDate()}日 · ${nowTime}`;
  const wordCount = countWords(blocksFromMarkdown(body).map(blockText).join(" "));

  const save = async () => {
    if (savingRef.current || uploading) return;
    if (!hasContent() && !draftId) return;
    savingRef.current = true;
    setSaving(true);
    setError("");
    try {
      if (draftId) await backend.update(draftId, body, tags, false);
      else await backend.create(body, tags);
      reset();
      onSaved();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(message);
      onError(message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const addFiles = async (files: File[]) => {
    if (files.length === 0 || uploading) return;
    setUploading(true);
    setError("");
    try {
      const payloads = await Promise.all(files.map(fileToBase64));
      let id = draftId;
      if (!id) {
        const memo = await backend.createWithAttachments(body, tags, payloads);
        id = memo.id;
        setDraftId(id);
        setAttachments(memo.attachments ?? []);
      } else {
        await backend.addAttachments(id, payloads);
        const memo = await backend.get(id);
        setAttachments(memo.attachments ?? []);
      }
      onSaved();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(message);
      onError(message);
    } finally {
      setUploading(false);
    }
  };

  const removeAttachment = async (attachmentId: string) => {
    if (!draftId || uploading) return;
    setUploading(true);
    setError("");
    try {
      await backend.removeAttachment(attachmentId);
      const memo = await backend.get(draftId);
      setAttachments(memo.attachments ?? []);
      onSaved();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(message);
      onError(message);
    } finally {
      setUploading(false);
    }
  };

  const draftHint = draftId
    ? `附件草稿已保存，按 ${saveKey} 更新`
    : hasContent()
      ? "草稿已保留在本机"
      : `${saveKey} 保存 · ${newlineKey} 换行`;

  return (
    <div className="composer">
      <div className="composer-head">
        <span className="composer-eyebrow"><i className="ink-dot" aria-hidden="true" />现在</span>
        <span className="composer-date">{todayLabel}</span>
      </div>
      <MarkdownEditor
        backend={backend}
        body={body}
        tags={tags}
        attachments={attachments}
        onBodyChange={setBody}
        onTagsChange={setTags}
        onSubmit={() => void save()}
        submitOnEnter={submitOnEnter}
        placeholder="写点什么，不必想好标题…"
        toolsInFooter
        disabled={uploading}
        footerHint={draftHint}
        onAddAttachment={(files) => void addFiles(files)}
        onRemoveAttachment={(id) => void removeAttachment(id)}
      />
      {uploading && <div className="upload-status" role="status"><span className="spinner" />正在上传附件…</div>}
      <div className="composer-footer">
        {error && <span className="inline-error">{error}</span>}
        <span className="composer-word-count" aria-label={`字数 ${wordCount}`}>字数 {wordCount}</span>
        <button type="button" className="send-button" onClick={() => void save()} disabled={saving || uploading} aria-label="保存笔记">
          {saving ? <span className="spinner" /> : <><span>保存</span><span className="send-arrow" aria-hidden="true">↑</span></>}
        </button>
      </div>
    </div>
  );
}
