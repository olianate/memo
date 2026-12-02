import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Backend } from "./backend";
import { isWailsRuntime } from "./backend";
import { wailsBackend } from "./wailsBackend";
import { demoBackend } from "./demoBackend";
import type { ViewId } from "./types";
import { relativeTime } from "./lib/format";
import { SettingsController } from "./lib/settings";
import { WorkspaceController, useWorkspace } from "./lib/workspace";
import { Sidebar } from "./components/Sidebar";
import { JournalFilters, JournalMasthead, Topbar, ViewHeader } from "./components/Header";
import { Composer } from "./components/Composer";
import { Timeline } from "./components/Timeline";
import { MemoSheet } from "./components/MemoSheet";
import type { MemoSheetHandle } from "./components/MemoSheet";
import { EditorDialog, UnsavedChangesDialog } from "./components/EditorDialogs";
import { SearchPanel } from "./components/SearchPanel";
import { StatsPage } from "./components/StatsPage";
import { SettingsPage } from "./components/SettingsPage";
import { Onboarding } from "./components/Onboarding";
import { FilterIcon } from "./components/Icons";

const viewTitles: Record<ViewId, string> = {
  all: "全部 Memo",
  local: "仅本地 Memo",
  synced: "已归档",
  attachments: "含附件",
  untagged: "无标签",
  stats: "记录统计",
  settings: "设置",
  trash: "回收站",
  tag: "标签",
};

const monthNames = ["一月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "十一月", "十二月"];

const viewSubtitles: Record<Exclude<ViewId, "stats" | "settings" | "trash" | "tag">, string> = {
  all: "先写下来，再慢慢整理。",
  local: "只留在本机、还没有归档的 Memo。",
  synced: "已经进入 Notion 的 Memo。",
  attachments: "带着图片与文件的 Memo。",
  untagged: "还没有归类的想法。",
};

type PendingEditorAction =
  | { kind: "view"; view: ViewId }
  | { kind: "tag"; tag: string }
  | { kind: "new" }
  | { kind: "close" }
  | { kind: "query"; query: string }
  | null;

export default function App({ backend }: { backend?: Backend }) {
  const b = backend ?? (isWailsRuntime() ? wailsBackend : demoBackend);
  const settingsController = useMemo(() => new SettingsController(b), [b]);
  const controller = useMemo(
    () => new WorkspaceController({ backend: b, settings: settingsController }),
    [b, settingsController],
  );
  const state = useWorkspace(controller);
  const settingsState = useSyncExternalStore(settingsController.subscribe, settingsController.getSnapshot);
  const [pendingEditorAction, setPendingEditorAction] = useState<PendingEditorAction>(null);
  const editorDirtyRef = useRef(false);
  const memoSheetRef = useRef<MemoSheetHandle>(null);
  const appBackgroundRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    controller.start();
    return () => controller.dispose();
  }, [controller]);

  const {
    view,
    activeTag,
    from,
    to,
    memos,
    counts,
    dashboard,
    loading,
    selected,
    query,
    searching,
    results,
    error,
    toast,
    showFilters,
    emptyingTrash,
    online,
    sidebarOpen,
  } = state;

  useEffect(() => {
    const background = appBackgroundRef.current;
    if (!background) return;
    if (selected) background.setAttribute("inert", "");
    else background.removeAttribute("inert");
  }, [selected]);

  const { settings, sync, tags } = settingsState;
  const queryText = query.trim();
  const dateLabel = from || to ? `${from || "…"} → ${to || "…"}` : "";
  const onboarding = Boolean(settings && !settings.onboarded);

  useEffect(() => {
    if (window.matchMedia("(max-width: 720px)").matches && sidebarOpen) controller.setSidebarOpen(false);
    // 只在首次挂载时处理移动端的默认抽屉状态。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const now = new Date();
  const topbarTitle = selected
    ? "编辑 Memo"
    : queryText
      ? "搜索 Memo"
      : view === "tag"
        ? `#${activeTag}`
        : viewTitles[view];
  const topbarSubtitle = view === "all" && !selected && !queryText ? `${now.getFullYear()} · ${monthNames[now.getMonth()]}` : "";

  const closeEditor = useCallback((options?: boolean | { saved?: boolean }) => {
    const saved = typeof options === "object" ? options.saved === true : options === true;
    if (!saved && editorDirtyRef.current) {
      setPendingEditorAction({ kind: "close" });
      return;
    }
    controller.closeMemo();
  }, [controller]);

  const requestQuery = useCallback((nextQuery: string) => {
    if (selected && editorDirtyRef.current && nextQuery.trim()) {
      setPendingEditorAction({ kind: "query", query: nextQuery });
      return;
    }
    controller.setQuery(nextQuery);
  }, [controller, selected]);

  const requestView = useCallback((nextView: ViewId) => {
    if (selected && editorDirtyRef.current) {
      setPendingEditorAction({ kind: "view", view: nextView });
      return;
    }
    controller.setView(nextView);
  }, [controller, selected]);

  const openTag = useCallback((name: string) => {
    if (selected && editorDirtyRef.current) {
      setPendingEditorAction({ kind: "tag", tag: name });
      return;
    }
    if (activeTag === name && view === "tag") controller.setView("all");
    else controller.setTag(name);
  }, [activeTag, controller, selected, view]);

  const beginNew = useCallback(() => {
    controller.startNew();
    window.setTimeout(() => {
      const composer = document.querySelector<HTMLElement>(".composer");
      composer?.scrollIntoView({ block: "center", behavior: "smooth" });
      composer?.querySelector<HTMLElement>(".cm-content")?.focus();
    }, 80);
  }, [controller]);

  const requestNew = useCallback(() => {
    if (selected && editorDirtyRef.current) setPendingEditorAction({ kind: "new" });
    else beginNew();
  }, [beginNew, selected]);

  const completePendingEditorAction = useCallback((saved: boolean) => {
    const action = pendingEditorAction;
    setPendingEditorAction(null);
    if (saved) controller.closeMemo();
    if (!action) return;
    if (action.kind === "close") controller.closeMemo();
    else if (action.kind === "new") beginNew();
    else if (action.kind === "view") controller.setView(action.view);
    else if (action.kind === "tag") {
      if (activeTag === action.tag && view === "tag") controller.setView("all");
      else controller.setTag(action.tag);
    } else if (action.kind === "query") controller.setQuery(action.query);
  }, [activeTag, beginNew, controller, pendingEditorAction, view]);

  const savePendingEditorAction = async () => {
    const saved = await memoSheetRef.current?.save();
    if (saved) completePendingEditorAction(true);
  };

  const discardPendingEditorAction = useCallback(() => {
    memoSheetRef.current?.discardDraft();
    completePendingEditorAction(false);
  }, [completePendingEditorAction]);

  const handleEditorDirtyChange = useCallback((dirty: boolean) => {
    editorDirtyRef.current = dirty;
  }, []);

  const emptyTrash = async () => {
    if (!window.confirm("永久删除回收站中的全部笔记？本地内容和附件会被删除，此操作不可撤销。")) return;
    await controller.emptyTrash();
  };

  const subtitle = queryText
    ? `关键词「${queryText}」`
    : view === "trash"
      ? "删除的 Memo 会保留 30 天，到期后自动永久删除；期间可以恢复。"
      : view === "tag"
        ? "按标签回看这一组想法。"
        : view in viewSubtitles
          ? viewSubtitles[view as keyof typeof viewSubtitles]
          : "先写下来，再慢慢整理。";

  const headerActions = (
    <>
      {view === "trash" && (
        <button type="button" className="secondary-button small danger" onClick={() => void emptyTrash()} disabled={emptyingTrash || memos.length === 0}>
          {emptyingTrash ? "清空中…" : "清空回收站"}
        </button>
      )}
      <div className="filter-anchor">
        <button
          type="button"
          className={`text-button ${showFilters ? "is-active" : ""}`}
          onClick={controller.toggleFilters}
          aria-label="选择日期"
          aria-expanded={showFilters}
        >
          <FilterIcon size={14} /> <span>{dateLabel || "日期"}</span>
        </button>
        {showFilters && (
          <div className="filter-popover" role="dialog" aria-label="日期范围">
            <label><span>开始日期</span><input type="date" value={from} onChange={(event) => controller.setFrom(event.target.value)} /></label>
            <label><span>结束日期</span><input type="date" value={to} onChange={(event) => controller.setTo(event.target.value)} /></label>
            <div className="filter-actions">
              <button type="button" className="link-btn" onClick={controller.clearDates}>清除</button>
              <button type="button" className="secondary-button small" onClick={controller.toggleFilters}>完成</button>
            </div>
          </div>
        )}
      </div>
    </>
  );

  return (
    <div className={`app-shell ${sidebarOpen ? "has-sidebar" : "is-sidebar-closed"}`}>
      <div ref={appBackgroundRef} className="app-background">
      {sidebarOpen && (
        <>
          <div className="sidebar-scrim" aria-hidden="true" onClick={controller.toggleSidebar} />
          <Sidebar
            activeView={view}
            activeTag={activeTag}
            tags={tags}
            counts={counts}
            onNew={requestNew}
            onView={requestView}
            onTag={openTag}
          />
        </>
      )}
      <div className="main-area">
        <Topbar
          query={query}
          onQuery={requestQuery}
          sync={sync && !online ? { ...sync, state: "offline" as const } : sync}
          title={topbarTitle}
          subtitle={topbarSubtitle}
          sidebarOpen={sidebarOpen}
          theme={settings?.theme ?? "light"}
          onToggleSidebar={controller.toggleSidebar}
          onToggleSync={() => void controller.toggleSync()}
          onToggleTheme={() => void controller.toggleTheme()}
          right={!selected && view !== "stats" && view !== "settings" ? headerActions : undefined}
        />

        {!online && <div className="offline-banner">当前离线。Memo 仍可本地记录与编辑，改动会在恢复连接后同步。</div>}
        {sync?.enabled && !sync.paused && sync.state !== "paused" && (sync.state === "syncing" || sync.pending > 0) && (
          <div className="sync-progress">
            <span className="spinner" />
            <span>{sync.state === "syncing" ? "正在同步" : "等待同步"} · {sync.pending} 条待推送{sync.last_success ? ` · 最近成功 ${relativeTime(sync.last_success)}` : " · 首次同步中"}</span>
          </div>
        )}
        {sync?.state === "error" && sync.last_error && (
          <div className="error-banner" role="alert">同步错误：{sync.last_error}<button type="button" className="link-btn" onClick={() => void controller.syncNow()}>重试</button></div>
        )}
        {error && (
          <div className="error-banner" role="alert">{error}<button type="button" className="link-btn" onClick={controller.clearError}>关闭</button></div>
        )}

        <main className={`content ${view === "stats" || view === "settings" ? "is-wide" : ""}`}>
          {view === "stats" ? (
            <StatsPage backend={b} onError={controller.fail} onTag={openTag} />
          ) : view === "settings" ? (
            <SettingsPage backend={b} controller={settingsController} onSettingsChanged={controller.refresh} onError={controller.fail} />
          ) : (
            <div className={`stream-wrap ${queryText ? "is-search" : ""}`}>
              {queryText ? (
                <ViewHeader title="搜索 Memo" subtitle={subtitle} onRefresh={controller.refresh} />
              ) : (
                <JournalMasthead view={view} title={view === "tag" ? `#${activeTag}` : viewTitles[view]} subtitle={subtitle} heatmap={dashboard?.year ?? []} />
              )}

              {queryText ? (
                <SearchPanel results={results} query={queryText} loading={searching} onOpen={(result) => void controller.openMemo(result.memo)} />
              ) : (
                <>
                  {view !== "trash" && (
                    <Composer backend={b} onSaved={controller.refresh} onError={controller.fail} submitOnEnter={settings?.submit_on_enter ?? true} />
                  )}
                  <JournalFilters
                    tags={tags}
                    counts={counts}
                    activeTag={activeTag}
                    activeView={view}
                    onView={requestView}
                    onTag={openTag}
                  />
                  <Timeline
                    memos={memos}
                    backend={b}
                    loading={loading}
                    onOpen={(memo) => void controller.openMemo(memo)}
                    onChanged={controller.refresh}
                    onTag={openTag}
                    onError={controller.fail}
                    emptyTitle={view === "trash" ? "回收站是空的" : undefined}
                    emptyHint={view === "trash" ? "删除的 Memo 会在这里保留 30 天，可以恢复；到期后自动永久删除。" : undefined}
                  />
                </>
              )}
            </div>
          )}
        </main>
      </div>
      </div>

      {selected && (
        <EditorDialog onClose={() => closeEditor()}>
          <MemoSheet
            key={selected.id}
            ref={memoSheetRef}
            inline
            memo={selected}
            backend={b}
            submitOnEnter={settings?.submit_on_enter ?? true}
            onClose={closeEditor}
            onChanged={controller.memoChanged}
            onDirtyChange={handleEditorDirtyChange}
            onError={controller.fail}
          />
        </EditorDialog>
      )}

      {pendingEditorAction && (
        <UnsavedChangesDialog
          onContinue={() => setPendingEditorAction(null)}
          onDiscard={discardPendingEditorAction}
          onSaveAndClose={savePendingEditorAction}
        />
      )}

      {onboarding && settings && <Onboarding backend={b} onDone={controller.refresh} onSkip={controller.refresh} />}

      {toast && <div className="toast" role="status" aria-live="polite">{toast}</div>}
    </div>
  );
}
