import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SettingsPage } from "./SettingsPage";
import { demoBackend } from "../demoBackend";
import type { UpdateInfo } from "../types";

function updateInfo(overrides: Partial<UpdateInfo> = {}): UpdateInfo {
  return {
    current_version: "0.1.0",
    latest_version: "1.2.0",
    available: true,
    notes: "## 更新内容\n- 新增自动更新",
    published_at: new Date().toISOString(),
    release_url: "https://github.com/olianate/memo/releases/tag/v1.2.0",
    asset_name: "memo-v1.2.0-windows-amd64.msi",
    asset_size: 8_000_000,
    can_install: true,
    checked_at: new Date().toISOString(),
    ...overrides,
  };
}

describe("SettingsPage workbench", () => {
  it("keeps proxy settings inside Notion while disconnected and removes the standalone card", async () => {
    const backend = {
      ...demoBackend,
      settings: async () => ({
        ...(await demoBackend.settings()),
        notion_connected: false,
      }),
    };

    const { container } = render(<SettingsPage backend={backend} onSettingsChanged={() => {}} onError={() => {}} />);

    const notionCard = await screen.findByRole("region", { name: "Notion 归档" });
    const proxyMode = within(notionCard).getByRole("combobox", { name: "代理模式" });
    const saveProxy = within(notionCard).getByRole("button", { name: "保存代理设置" });

    expect(within(notionCard).getByRole("heading", { name: "网络与代理" })).toBeVisible();
    expect(proxyMode).toBeVisible();
    expect(saveProxy).toBeVisible();
    expect(within(notionCard).getByRole("button", { name: "连接 Notion" })).toBeVisible();
    expect(notionCard).toContainElement(proxyMode);
    expect(notionCard).toContainElement(saveProxy);
    expect(screen.queryByRole("heading", { name: "同步代理" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "同步代理" })).not.toBeInTheDocument();
    expect(container.querySelectorAll(".settings-card")).toHaveLength(8);
  });

  it("renders eight anchor groups while keeping every settings card in the DOM", async () => {
    const { container } = render(<SettingsPage backend={demoBackend} onSettingsChanged={() => {}} onError={() => {}} />);

    const navigation = await screen.findByRole("navigation", { name: "设置分组" });
    const links = within(navigation).getAllByRole("link");
    const labels = ["外观", "数据", "保留", "标签", "Notion", "MCP", "日志", "关于"];
    const sectionIDs = [
      "settings-appearance",
      "settings-data",
      "settings-retention",
      "settings-tags",
      "settings-notion",
      "settings-mcp",
      "settings-logs",
      "settings-about",
    ];

    expect(links.map((link) => link.getAttribute("aria-label"))).toEqual(labels);
    expect(links.map((link) => link.getAttribute("href"))).toEqual(sectionIDs.map((id) => `#${id}`));
    for (const id of sectionIDs) {
      expect(document.getElementById(id)).toBeVisible();
    }
    const cards = container.querySelectorAll(".settings-card");
    expect(cards).toHaveLength(8);
    cards.forEach((card) => expect(card).toBeVisible());
  });
});

describe("SettingsPage MCP", () => {
  it("enables the MCP server on the configured port", async () => {
    const setMCP = vi.fn(async () => undefined);
    const backend = {
      ...demoBackend,
      settings: async () => ({ ...(await demoBackend.settings()), onboarded: true }),
      setMCP,
    };

    render(<SettingsPage backend={backend} onSettingsChanged={() => {}} onError={() => {}} />);

    fireEvent.click(await screen.findByRole("switch", { name: "启用 MCP 服务" }));
    await waitFor(() => expect(setMCP).toHaveBeenCalledWith(true, 8765));
  });
});

describe("SettingsPage sync", () => {
  it("keeps one sync switch and resumes a pause when enabled", async () => {
    const setSyncEnabled = vi.fn(async () => undefined);
    const setSyncPaused = vi.fn(async () => undefined);
    const backend = {
      ...demoBackend,
      settings: async () => ({
        ...(await demoBackend.settings()),
        notion_connected: true,
        sync_enabled: false,
        sync_paused: true,
      }),
      setSyncEnabled,
      setSyncPaused,
    };

    render(<SettingsPage backend={backend} onSettingsChanged={() => {}} onError={() => {}} />);

    expect(screen.queryByRole("switch", { name: "暂停同步" })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("switch", { name: "Notion 同步" }));
    await waitFor(() => expect(setSyncEnabled).toHaveBeenCalledWith(true));
    expect(setSyncPaused).toHaveBeenCalledWith(false);
  });

  it("saves a manual proxy address", async () => {
    const setSyncProxy = vi.fn(async () => undefined);
    const backend = {
      ...demoBackend,
      settings: async () => ({ ...(await demoBackend.settings()), onboarded: true }),
      setSyncProxy,
    };

    render(<SettingsPage backend={backend} onSettingsChanged={() => {}} onError={() => {}} />);

    fireEvent.change(await screen.findByRole("combobox", { name: "代理模式" }), { target: { value: "manual" } });
    fireEvent.change(screen.getByRole("textbox", { name: "代理地址" }), {
      target: { value: "socks5://127.0.0.1:1080" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存代理设置" }));

    await waitFor(() => expect(setSyncProxy).toHaveBeenCalledWith("manual", "socks5://127.0.0.1:1080"));
  });
});

describe("SettingsPage logs", () => {
  it("clears local sync and error logs after confirmation", async () => {
    const clearLogs = vi.fn(async () => undefined);
    const errorLog = {
      id: 1,
      at: new Date().toISOString(),
      level: "error",
      event: "ui:test",
      message: "boom",
    };
    const backend = {
      ...demoBackend,
      settings: async () => ({ ...(await demoBackend.settings()), onboarded: true }),
      syncStatus: async () => ({ ...(await demoBackend.syncStatus()), logs: [errorLog] }),
      errorLogs: async () => [errorLog],
      clearLogs,
    };
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);

    render(<SettingsPage backend={backend} onSettingsChanged={() => {}} onError={() => {}} />);

    const button = await screen.findByRole("button", { name: "清空日志" });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    await waitFor(() => expect(clearLogs).toHaveBeenCalledTimes(1));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("清空本地日志"));
    expect(await screen.findByText("日志已清空")).toBeInTheDocument();
    confirm.mockRestore();
  });

  it("shows only the five most recent sync events", async () => {
    const logs = Array.from({ length: 8 }, (_, index) => ({
      id: index + 1,
      at: new Date(Date.now() - index * 1000).toISOString(),
      level: "info",
      event: `event-${index + 1}`,
      message: `message-${index + 1}`,
    }));
    const backend = {
      ...demoBackend,
      settings: async () => ({ ...(await demoBackend.settings()), onboarded: true }),
      syncStatus: async () => ({ ...(await demoBackend.syncStatus()), logs }),
    };

    const { container } = render(<SettingsPage backend={backend} onSettingsChanged={() => {}} onError={() => {}} />);

    await screen.findByText("event-5");
    expect(container.querySelectorAll(".sync-log")).toHaveLength(5);
    expect(screen.queryByText("event-6")).not.toBeInTheDocument();
  });
});

describe("SettingsPage updates", () => {
  it("checks on mount and installs an available update", async () => {
    const checkForUpdates = vi.fn(async () => updateInfo());
    const installUpdate = vi.fn(async () => undefined);
    const backend = {
      ...demoBackend,
      settings: async () => ({ ...(await demoBackend.settings()), onboarded: true }),
      checkForUpdates,
      installUpdate,
    };

    render(<SettingsPage backend={backend} onSettingsChanged={() => {}} onError={() => {}} />);

    expect(await screen.findByRole("heading", { name: "关于", level: 3 })).toBeInTheDocument();
    const install = await screen.findByRole("button", { name: /安装 v1\.2\.0 并重启/ });
    expect(checkForUpdates).toHaveBeenCalledTimes(1);

    fireEvent.click(install);
    await waitFor(() => expect(installUpdate).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/安装程序已启动/)).toBeInTheDocument();
  });

  it("reports when the current version is up to date", async () => {
    const checkForUpdates = vi.fn(async () => updateInfo({ available: false, can_install: false, latest_version: "0.1.0" }));
    const backend = {
      ...demoBackend,
      settings: async () => ({ ...(await demoBackend.settings()), onboarded: true }),
      checkForUpdates,
    };

    render(<SettingsPage backend={backend} onSettingsChanged={() => {}} onError={() => {}} />);

    fireEvent.click(await screen.findByRole("button", { name: /检查更新/ }));
    expect(await screen.findByText("当前已是最新版本。")).toBeInTheDocument();
  });
});
