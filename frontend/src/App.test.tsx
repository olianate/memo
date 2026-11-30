import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import App from "./App";
import { demoBackend } from "./demoBackend";
import { memo } from "./test/fixtures";
import { setEditorBody } from "./test/editor";
import type { Backend } from "./backend";
import type { SyncStatus } from "./types";

describe("App", () => {
  it("reloads the timeline after a save", async () => {
    let rows = [] as ReturnType<typeof memo>[];
    const list = vi.fn(async () => rows);
    const create = vi.fn(async (body: any, tags: any) => {
      const saved = memo({ id: "m-new", day: "2026-11-21", body, tags: tags.map((name: string) => ({ id: name, name, normalized: name, count: 0 })) });
      rows = [saved];
      return saved;
    });
    const backend: Backend = {
      ...demoBackend,
      list,
      create,
      settings: async () => ({ ...(await demoBackend.settings()), onboarded: true }),
    };
    render(<App backend={backend} />);
    await screen.findByText("这里还很安静");
    setEditorBody("新笔记");
    fireEvent.click(screen.getByRole("button", { name: "保存笔记" }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(await screen.findByText("新笔记")).toBeInTheDocument();
    expect(list.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("empties the trash from the trash view", async () => {
    const trashed = await demoBackend.create("trash me", []);
    await demoBackend.remove(trashed.id);
    const emptyTrash = vi.fn(async () => {
      const count = await demoBackend.emptyTrash();
      return count;
    });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<App backend={{ ...demoBackend, emptyTrash }} />);

    fireEvent.click(await screen.findByRole("button", { name: /回收站/ }));
    fireEvent.click(await screen.findByRole("button", { name: "清空回收站" }));
    await waitFor(() => expect(emptyTrash).toHaveBeenCalled());
    expect(await screen.findByText("回收站是空的")).toBeInTheDocument();
    expect(screen.queryByText(/在上面的输入框记下第一个想法/)).not.toBeInTheDocument();
    confirm.mockRestore();
  });

  it("pauses sync from the topbar status button", async () => {
    let paused = false;
    const now = new Date().toISOString();
    const syncStatus = vi.fn(async (): Promise<SyncStatus> => ({
      state: paused ? "paused" : "idle",
      enabled: true,
      paused,
      configured: true,
      active: true,
      pending: 0,
      retrying: 0,
      last_success: now,
      workspace_name: "演示工作区",
      logs: [],
    }));
    const setSyncPaused = vi.fn(async (value: boolean) => {
      paused = value;
    });
    render(
      <App
        backend={{
          ...demoBackend,
          syncStatus,
          setSyncPaused,
        }}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "点击暂停同步" }));
    await waitFor(() => expect(setSyncPaused).toHaveBeenCalledWith(true));
    expect(await screen.findByRole("button", { name: "点击恢复同步" })).toBeInTheDocument();
  });

  it("hides the pending banner while sync is paused", async () => {
    const now = new Date().toISOString();
    render(
      <App
        backend={{
          ...demoBackend,
          syncStatus: async () => ({
            state: "paused",
            enabled: true,
            paused: true,
            configured: true,
            active: true,
            pending: 1,
            retrying: 0,
            last_success: now,
            workspace_name: "演示工作区",
            logs: [],
          }),
        }}
      />,
    );
    await screen.findByRole("button", { name: "点击恢复同步" });
    expect(screen.queryByText(/等待同步/)).not.toBeInTheDocument();
  });

  it("opens a modal editor and protects dirty changes", async () => {
    const existing = memo({ id: "existing", day: "2026-11-21", body: "已有 Memo", tags: [] });
    const backend: Backend = {
      ...demoBackend,
      list: async () => [existing],
      get: async () => existing,
    };
    render(<App backend={backend} />);

    fireEvent.click(await screen.findByText("已有 Memo"));
    const dialog = await screen.findByRole("dialog", { name: "编辑 Memo" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(document.querySelector(".app-background")).toHaveAttribute("inert");
    const editor = within(dialog).getByLabelText("Markdown 正文");
    const view = EditorView.findFromDOM(editor);
    act(() => view?.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: "尚未保存的修改" } }));
    fireEvent.click(within(dialog).getByRole("button", { name: "关闭 Memo 编辑器" }));

    expect(await screen.findByRole("heading", { name: "保存未完成的更改？" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "继续编辑" }));
    expect(within(dialog).getByLabelText("Markdown 正文")).toHaveTextContent("尚未保存的修改");

    fireEvent.click(within(dialog).getByRole("button", { name: "关闭 Memo 编辑器" }));
    fireEvent.click(await screen.findByRole("button", { name: "放弃更改" }));
    expect(await screen.findByRole("heading", { name: "全部 Memo", level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "编辑 Memo" })).not.toBeInTheDocument();
    expect(document.querySelector(".app-background")).not.toHaveAttribute("inert");
  });

  it("opens global search from settings", async () => {
    const found = memo({ id: "found", day: "2026-11-21", body: "设计评审记录", tags: [] });
    const backend: Backend = {
      ...demoBackend,
      list: async () => [],
      search: vi.fn(async () => [{ memo: found, before: "", match: "设计", after: "评审记录" }]),
    };
    render(<App backend={backend} />);

    fireEvent.click(await screen.findByRole("button", { name: "设置" }));
    await screen.findByRole("heading", { name: "设置" });
    fireEvent.change(screen.getByRole("textbox", { name: "搜索笔记" }), { target: { value: "设计" } });

    expect(await screen.findByRole("heading", { name: "搜索 Memo", level: 1 })).toBeInTheDocument();
    await waitFor(() => expect(backend.search).toHaveBeenCalled());
  });

  it("collapses and restores the sidebar", async () => {
    window.localStorage.setItem("memo.sidebar.open", "1");
    render(<App backend={demoBackend} />);

    expect(document.querySelector(".sidebar")).not.toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "收起侧边栏" }));
    expect(document.querySelector(".sidebar")).toBeNull();
    expect(await screen.findByRole("button", { name: "展开侧边栏" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "展开侧边栏" }));
    expect(document.querySelector(".sidebar")).not.toBeNull();
    expect(await screen.findByRole("button", { name: "收起侧边栏" })).toBeInTheDocument();
  });
});
