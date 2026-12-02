import { beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import StickyApp from "./sticky";
import { demoBackend } from "./demoBackend";
import { setEditorBody } from "./test/editor";

describe("sticky crash drafts", () => {
  beforeEach(() => window.localStorage.clear());

  it("restores unsaved quick capture text after the window remounts", () => {
    const first = render(<StickyApp backend={demoBackend} />);
    setEditorBody("崩溃前没来得及保存的快速记录");
    first.unmount();

    render(<StickyApp backend={demoBackend} />);
    expect(screen.getByLabelText("Markdown 正文")).toHaveTextContent("崩溃前没来得及保存的快速记录");
    expect(screen.getByText(/已恢复上次草稿/)).toBeInTheDocument();
  });
});
