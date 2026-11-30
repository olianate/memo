import { useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Counts, DayCount, SyncStatus, Tag, ViewId } from "../types";
import { relativeTime } from "../lib/format";
import {
  CloudIcon,
  CloseIcon,
  MoonIcon,
  PanelLeftIcon,
  RefreshIcon,
  SearchIcon,
  SunIcon,
} from "./Icons";

export function Topbar({
  query,
  onQuery,
  sync,
  title,
  subtitle,
  sidebarOpen,
  theme,
  onToggleSidebar,
  onToggleSync,
  onToggleTheme,
  right,
}: {
  query: string;
  onQuery: (value: string) => void;
  sync: SyncStatus | null;
  title: string;
  subtitle?: string;
  sidebarOpen: boolean;
  theme: "light" | "dark" | "system";
  onToggleSidebar: () => void;
  onToggleSync: () => void;
  onToggleTheme: () => void;
  right?: ReactNode;
}) {
  const state = sync?.state ?? "idle";
  const label = !sync
    ? "同步未就绪"
    : !sync.configured
      ? "未连接 Notion"
      : !sync.enabled
        ? "同步已关闭"
        : state === "offline"
          ? "离线"
          : state === "syncing"
            ? "同步中…"
            : state === "paused"
              ? "同步已暂停"
              : state === "error"
                ? "同步错误"
                : sync.last_success
                  ? `已同步 · ${relativeTime(sync.last_success)}`
                  : "已同步";
  const action = !sync
    ? "同步未就绪"
    : !sync.configured
      ? "点击前往设置连接 Notion"
      : !sync.enabled
        ? "点击开启同步"
        : sync.paused || state === "paused"
          ? "点击恢复同步"
          : "点击暂停同步";
  const searchRef = useRef<HTMLInputElement>(null);
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

  return (
    <header className="topbar">
      <div className="topbar-brand">
        <button
          type="button"
          className="icon-button sidebar-toggle"
          onClick={onToggleSidebar}
          aria-label={sidebarOpen ? "收起侧边栏" : "展开侧边栏"}
          title={sidebarOpen ? "收起侧边栏" : "展开侧边栏"}
          aria-expanded={sidebarOpen}
          aria-controls="app-sidebar"
        >
          <PanelLeftIcon size={18} />
        </button>
        {!sidebarOpen && <span className="topbar-brand-mark" aria-hidden="true">m</span>}
        <span className="topbar-title">
          {title}
          {subtitle && <span>{subtitle}</span>}
        </span>
      </div>

      <div className="topbar-tools">
        <div className="search-box" onClick={() => searchRef.current?.focus()}>
          <SearchIcon size={17} />
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && query) onQuery("");
            }}
            placeholder="搜索 Memo、标签或内容"
            aria-label="搜索笔记"
            spellCheck={false}
          />
          {query ? (
            <button
              type="button"
              className="search-clear"
              aria-label="清空搜索"
              title="清空搜索"
              onClick={(event) => {
                event.stopPropagation();
                onQuery("");
                searchRef.current?.focus();
              }}
            >
              <CloseIcon size={14} />
            </button>
          ) : (
            <kbd>{isMac ? "⌘ K" : "Ctrl K"}</kbd>
          )}
        </div>
      </div>

      <div className="topbar-actions">
        {right}
        <button
          type="button"
          className="wb-theme-toggle"
          onClick={onToggleTheme}
          aria-label="切换主题"
          title="切换主题"
        >
          {theme === "dark" ? <SunIcon size={17} /> : <MoonIcon size={17} />}
          <span>{theme === "dark" ? "浅色" : "深色"}</span>
        </button>
        <button
          type="button"
          className={`sync-chip is-${state}`}
          onClick={onToggleSync}
          title={sync?.last_error || action}
          aria-label={action}
        >
          {state === "syncing" ? <RefreshIcon size={15} /> : <CloudIcon size={15} />}
          <span>{label}</span>
          {sync && sync.enabled && sync.pending > 0 && <em>{sync.pending} 待同步</em>}
        </button>
      </div>
    </header>
  );
}

export function ViewHeader({
  title,
  subtitle,
  onRefresh,
  right,
}: {
  title: string;
  subtitle?: string;
  onRefresh?: () => void;
  right?: ReactNode;
}) {
  return (
    <div className="view-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      <div className="view-actions">
        {onRefresh && (
          <button type="button" className="icon-button" onClick={onRefresh} aria-label="刷新" title="刷新">
            <RefreshIcon size={16} />
          </button>
        )}
        {right}
      </div>
    </div>
  );
}

const weekdayCn = ["日", "一", "二", "三", "四", "五", "六"];
const filters: { id: ViewId; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "local", label: "仅本地" },
  { id: "synced", label: "已归档" },
  { id: "attachments", label: "含附件" },
  { id: "untagged", label: "无标签" },
];

function localIso(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function dayCounts(heatmap: DayCount[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const day of heatmap) counts.set(day.date, (counts.get(day.date) ?? 0) + day.count);
  return counts;
}

export function JournalMasthead({
  title,
  subtitle,
  heatmap,
}: {
  view: ViewId;
  title: string;
  subtitle?: string;
  heatmap: DayCount[];
}) {
  const now = new Date();
  const countsByDay = dayCounts(heatmap);
  const today = localIso(now);
  const todayCount = countsByDay.get(today) ?? 0;
  let weekCount = 0;
  for (let index = 0; index < 7; index += 1) {
    const cursor = new Date(now);
    cursor.setDate(cursor.getDate() - index);
    weekCount += countsByDay.get(localIso(cursor)) ?? 0;
  }
  let streak = 0;
  const cursor = new Date(now);
  if (!(countsByDay.get(localIso(cursor)) ?? 0)) cursor.setDate(cursor.getDate() - 1);
  while (streak < 400 && (countsByDay.get(localIso(cursor)) ?? 0) > 0) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  return (
    <div className="masthead">
      <div className="mast-top">
        <div className="mast-lead">
          <div className="mast-dow">{now.getFullYear()}年{now.getMonth() + 1}月{now.getDate()}日 · 星期{weekdayCn[now.getDay()]}</div>
          <h1>{title}</h1>
          {subtitle && <p className="mast-subtitle">{subtitle}</p>}
          <div className="mast-stats">
            <span>今天 <b>{todayCount}</b> 条</span>
            <span className="sep" aria-hidden="true">/</span>
            <span>本周 <b>{weekCount}</b> 条</span>
            <span className="sep" aria-hidden="true">/</span>
            <span>连续记录 <b>{streak}</b> 天</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function JournalFilters({
  tags,
  counts,
  activeTag,
  activeView,
  onView,
  onTag,
}: {
  tags: Tag[];
  counts: Counts;
  activeTag: string;
  activeView: ViewId;
  onView: (view: ViewId) => void;
  onTag: (tag: string) => void;
}) {
  const [allTags, setAllTags] = useState(false);
  const tagLimit = 6;
  const baseTags = allTags ? tags : tags.slice(0, tagLimit);
  const active = tags.find((tag) => tag.name === activeTag);
  const visibleTags = active && !baseTags.some((tag) => tag.id === active.id) ? [...baseTags, active] : baseTags;
  const hiddenTags = tags.length - visibleTags.length;

  return (
    <div className="journal-filters">
      <div className="filters-row" aria-label="筛选">
        {filters.map((filter) => {
          const isActive = activeView === filter.id && !activeTag;
          return (
            <button
              type="button"
              key={filter.id}
              className={`filter-text ${isActive ? "is-active" : ""}`}
              onClick={() => onView(filter.id)}
              aria-current={isActive ? "page" : undefined}
            >
              {filter.label}
              {filter.id === "all" && <em>{counts.notes}</em>}
            </button>
          );
        })}
      </div>

      <div className="tagline" aria-label="标签">
        {visibleTags.map((tag) => (
          <button
            type="button"
            key={tag.id}
            className={activeTag === tag.name ? "is-active" : ""}
            onClick={() => onTag(tag.name)}
            aria-current={activeTag === tag.name ? "page" : undefined}
          >
            <span className="hash" aria-hidden="true">#</span>
            {tag.name}
          </button>
        ))}
        {hiddenTags > 0 && (
          <button type="button" className="tag-more" onClick={() => setAllTags(true)} aria-expanded={allTags}>
            更多 {hiddenTags}
          </button>
        )}
        {allTags && tags.length > tagLimit && (
          <button type="button" className="tag-more" onClick={() => setAllTags(false)} aria-expanded>
            收起
          </button>
        )}
        {tags.length === 0 && <span>还没有标签</span>}
      </div>
    </div>
  );
}
