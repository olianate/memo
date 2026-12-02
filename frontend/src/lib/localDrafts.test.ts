import { beforeEach, describe, expect, it } from "vitest";
import {
  clearMemoDraft,
  clearStickyDraft,
  loadMemoDraft,
  loadStickyDraft,
  localDraftTtlMs,
  sameTags,
  saveMemoDraft,
  saveStickyDraft,
} from "./localDrafts";

const memoKey = "memo.editor.draft.v1.m1";

describe("local drafts", () => {
  beforeEach(() => window.localStorage.clear());

  it("round-trips a memo draft", () => {
    expect(saveMemoDraft("m1", { body: "未保存的正文", tags: [" 工作 ", "工作", "生活"], baseRevision: 3 })).toBe(true);

    const draft = loadMemoDraft("m1");
    expect(draft).toMatchObject({
      body: "未保存的正文",
      tags: ["工作", "生活"],
      baseRevision: 3,
    });
    expect(draft?.savedAt).toBeTypeOf("number");
  });

  it("clears a memo draft", () => {
    saveMemoDraft("m1", { body: "草稿", tags: [], baseRevision: 1 });
    clearMemoDraft("m1");
    expect(loadMemoDraft("m1")).toBeNull();
    expect(window.localStorage.getItem(memoKey)).toBeNull();
  });

  it("drops an expired memo draft", () => {
    saveMemoDraft("m1", {
      body: "旧草稿",
      tags: [],
      baseRevision: 1,
      savedAt: Date.now() - localDraftTtlMs - 1,
    });
    expect(loadMemoDraft("m1")).toBeNull();
    expect(window.localStorage.getItem(memoKey)).toBeNull();
  });

  it("drops malformed storage instead of failing the editor", () => {
    window.localStorage.setItem(memoKey, "{not json");
    expect(loadMemoDraft("m1")).toBeNull();
    expect(window.localStorage.getItem(memoKey)).toBeNull();
  });

  it("round-trips and clears a sticky draft", () => {
    expect(
      saveStickyDraft({
        body: "快速记录",
        tags: ["灵感"],
        draftId: "memo-9",
        removedAttachmentIds: ["att-1", "att-1", ""],
      }),
    ).toBe(true);
    expect(loadStickyDraft()).toMatchObject({
      body: "快速记录",
      tags: ["灵感"],
      draftId: "memo-9",
      removedAttachmentIds: ["att-1"],
    });

    clearStickyDraft();
    expect(loadStickyDraft()).toBeNull();
  });

  it("compares tags as an unordered set", () => {
    expect(sameTags(["工作", "生活"], ["生活", "工作"])).toBe(true);
    expect(sameTags(["工作"], ["工作", "生活"])).toBe(false);
    expect(sameTags(["工作"], ["生活"])).toBe(false);
  });
});
