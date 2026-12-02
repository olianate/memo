import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { StatsPage } from "./StatsPage";
import { demoBackend } from "../demoBackend";
import { dashboard } from "../test/fixtures";
import type { Backend } from "../backend";

function backendWith(data: ReturnType<typeof dashboard>): Backend {
  return { ...demoBackend, dashboard: async () => data };
}

describe("StatsPage", () => {
  it("renders all-time metadata-driven totals and charts", async () => {
    const onTag = vi.fn();
    const spy = vi.fn(async () => dashboard());
    render(
      <StatsPage backend={{ ...demoBackend, dashboard: spy }} onError={() => {}} onTag={onTag} />,
    );
    expect(await screen.findByText("记录统计")).toBeInTheDocument();
    expect(spy).toHaveBeenCalledWith("all");
    expect(screen.getByText("120")).toBeInTheDocument();
    expect(screen.getByText(/全部时间 · 共 3 条/)).toBeInTheDocument();
    expect(screen.getByText("每月记录")).toBeInTheDocument();
    expect(screen.getByLabelText("2026-01-01，0 条笔记")).toBeEnabled();
    expect(screen.getByText("内容构成")).toBeInTheDocument();
    expect(screen.getByText(/共 8 块/)).toBeInTheDocument();
    expect(screen.queryByText("待办完成")).not.toBeInTheDocument();
    expect(screen.queryByText("待办")).not.toBeInTheDocument();
    expect(screen.getByText("词云图")).toBeInTheDocument();
    expect(screen.queryByText("标签 Top")).not.toBeInTheDocument();
    const tag = screen.getByTitle("#工作 · 2 条");
    expect(tag).toBeInTheDocument();
    fireEvent.click(tag);
    expect(onTag).toHaveBeenCalledWith("工作");
    expect(screen.getByText("同步与存储健康")).toBeInTheDocument();
  });

  it("shows a zero state when there are no memos", async () => {
    const empty = dashboard({
      totals: { notes: 0, words: 0, tags: 0, attachments: 0, active_days: 0 },
      top_tags: [],
      daily: [],
      months: [],
    });
    render(<StatsPage backend={backendWith(empty)} onError={() => {}} onTag={() => {}} />);
    expect(await screen.findByText(/还没有记录/)).toBeInTheDocument();
    expect(screen.getByText("还没有可以组成词云图的标签。")).toBeInTheDocument();
  });
});
