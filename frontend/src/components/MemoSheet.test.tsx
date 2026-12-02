import { createRef, type Ref } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { MemoSheetBackend } from "../backend";
import { MemoSheet, type MemoSheetHandle } from "./MemoSheet";
import { demoBackend } from "../demoBackend";
import { memo } from "../test/fixtures";
import { setEditorBody } from "../test/editor";

const original = memo({ id: "m1", day: "2026-11-21" });

function backendWithUpdate() {
  const update = vi.fn(async (_id: string, body: string, tags: string[], keepLocal: boolean) => ({
    ...original,
    body,
    tags: tags.map((name) => ({ id: `tag-${name}`, name, normalized: name.toLowerCase(), count: 0 })),
    keep_local: keepLocal,
    revision: original.revision + 1,
  }));
  return {
    backend: { ...demoBackend, update } as MemoSheetBackend,
    update,
  };
}

function sheet(backend: MemoSheetBackend, ref?: Ref<MemoSheetHandle>) {
  return render(
    <MemoSheet
      ref={ref}
      inline
      memo={original}
      backend={backend}
      onClose={() => {}}
      onChanged={() => {}}
      onError={() => {}}
    />,
  );
}

describe("MemoSheet crash drafts", () => {
  beforeEach(() => window.localStorage.clear());

  it("restores an unsaved draft after the editor remounts", () => {
    const { backend } = backendWithUpdate();
    const first = sheet(backend);
    setEditorBody("程序退出前正在编辑的正文");
    expect(window.localStorage.getItem("memo.editor.draft.v1.m1")).not.toBeNull();
    first.unmount();

    sheet(backend);
    expect(screen.getByLabelText("Markdown 正文")).toHaveTextContent("程序退出前正在编辑的正文");
    expect(screen.getByText(/已恢复上次未保存的草稿/)).toBeInTheDocument();
  });

  it("does not restore a draft after the memo is saved", async () => {
    const { backend, update } = backendWithUpdate();
    const first = sheet(backend);
    setEditorBody("保存后就该忘记的草稿");
    fireEvent.click(screen.getByRole("button", { name: "保存笔记" }));
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(window.localStorage.getItem("memo.editor.draft.v1.m1")).toBeNull();
    first.unmount();

    sheet(backend);
    expect(screen.getByLabelText("Markdown 正文")).toHaveTextContent("示例正文");
    expect(screen.queryByText(/已恢复上次未保存的草稿/)).not.toBeInTheDocument();
  });

  it("discards a restored draft from the notice", () => {
    const { backend } = backendWithUpdate();
    const first = sheet(backend);
    setEditorBody("不想要的草稿");
    first.unmount();

    sheet(backend);
    fireEvent.click(screen.getByRole("button", { name: "放弃草稿" }));
    expect(screen.getByLabelText("Markdown 正文")).toHaveTextContent("示例正文");
    expect(screen.queryByText(/已恢复上次未保存的草稿/)).not.toBeInTheDocument();
    expect(window.localStorage.getItem("memo.editor.draft.v1.m1")).toBeNull();
  });

  it("exposes discardDraft for the unsaved-changes dialog", () => {
    const { backend } = backendWithUpdate();
    const ref = createRef<MemoSheetHandle>();
    sheet(backend, ref);
    setEditorBody("待丢弃的草稿");

    act(() => ref.current?.discardDraft());

    expect(screen.getByLabelText("Markdown 正文")).toHaveTextContent("示例正文");
    expect(window.localStorage.getItem("memo.editor.draft.v1.m1")).toBeNull();
  });
});
