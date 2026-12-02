/**
 * Crash-recovery drafts kept in localStorage. Writes are synchronous so the
 * latest keystrokes survive a process exit; a draft is removed as soon as the
 * content is saved or explicitly discarded.
 */

const memoDraftPrefix = "memo.editor.draft.v1.";
const stickyDraftKey = "memo.sticky.draft.v1";
export const localDraftTtlMs = 30 * 24 * 60 * 60 * 1000;

export interface MemoDraft {
  body: string;
  tags: string[];
  baseRevision: number;
  savedAt: number;
}

export interface StickyDraft {
  body: string;
  tags: string[];
  draftId: string | null;
  removedAttachmentIds: string[];
  savedAt: number;
}

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function read(key: string): unknown {
  try {
    const raw = storage()?.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function remove(key: string) {
  try {
    storage()?.removeItem(key);
  } catch {
    // A draft is a convenience; the editor remains usable without storage.
  }
}

function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const tags = value
    .filter((tag): tag is string => typeof tag === "string" && tag.trim().length > 0)
    .map((tag) => tag.trim());
  return Array.from(new Set(tags));
}

function isFresh(savedAt: unknown): savedAt is number {
  return typeof savedAt === "number" && Number.isFinite(savedAt) && Date.now() - savedAt <= localDraftTtlMs;
}

function memoDraftKey(memoId: string): string {
  return `${memoDraftPrefix}${memoId}`;
}

export function loadMemoDraft(memoId: string): MemoDraft | null {
  if (!memoId) return null;
  const key = memoDraftKey(memoId);
  const parsed = read(key);
  if (!parsed || typeof parsed !== "object") {
    remove(key);
    return null;
  }
  const draft = parsed as Partial<MemoDraft>;
  if (typeof draft.body !== "string" || !isFresh(draft.savedAt)) {
    remove(key);
    return null;
  }
  return {
    body: draft.body,
    tags: normalizeTags(draft.tags),
    baseRevision: typeof draft.baseRevision === "number" ? draft.baseRevision : 0,
    savedAt: draft.savedAt,
  };
}

export function saveMemoDraft(
  memoId: string,
  draft: { body: string; tags: string[]; baseRevision: number; savedAt?: number },
): boolean {
  if (!memoId) return false;
  const store = storage();
  if (!store) return false;
  try {
    store.setItem(
      memoDraftKey(memoId),
      JSON.stringify({
        body: draft.body,
        tags: draft.tags,
        baseRevision: draft.baseRevision,
        savedAt: draft.savedAt ?? Date.now(),
      } satisfies MemoDraft),
    );
    return true;
  } catch {
    return false;
  }
}

export function clearMemoDraft(memoId: string): void {
  if (memoId) remove(memoDraftKey(memoId));
}

export function loadStickyDraft(): StickyDraft | null {
  const parsed = read(stickyDraftKey);
  if (!parsed || typeof parsed !== "object") {
    remove(stickyDraftKey);
    return null;
  }
  const draft = parsed as Partial<StickyDraft>;
  if (typeof draft.body !== "string" || !isFresh(draft.savedAt)) {
    remove(stickyDraftKey);
    return null;
  }
  return {
    body: draft.body,
    tags: normalizeTags(draft.tags),
    draftId: typeof draft.draftId === "string" && draft.draftId ? draft.draftId : null,
    removedAttachmentIds: normalizeTags(draft.removedAttachmentIds),
    savedAt: draft.savedAt,
  };
}

export function saveStickyDraft(draft: {
  body: string;
  tags: string[];
  draftId: string | null;
  removedAttachmentIds?: string[];
  savedAt?: number;
}): boolean {
  const store = storage();
  if (!store) return false;
  try {
    store.setItem(
      stickyDraftKey,
      JSON.stringify({
        body: draft.body,
        tags: draft.tags,
        draftId: draft.draftId,
        removedAttachmentIds: normalizeTags(draft.removedAttachmentIds),
        savedAt: draft.savedAt ?? Date.now(),
      } satisfies StickyDraft),
    );
    return true;
  } catch {
    return false;
  }
}

export function clearStickyDraft(): void {
  remove(stickyDraftKey);
}

/** Tags are a set: their order does not make a draft different. */
export function sameTags(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const left = a.slice().sort();
  const right = b.slice().sort();
  return left.every((tag, index) => tag === right[index]);
}
