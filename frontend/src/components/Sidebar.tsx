import type { Tag, ViewId } from "../types";
import {
  ArchiveIcon,
  FileIcon,
  FilterIcon,
  LockIcon,
  PaperclipIcon,
  PlusIcon,
  SettingsIcon,
  StatsIcon,
  TagIcon,
  TrashIcon,
} from "./Icons";

const primaryNavigation = [
  { view: "all", label: "全部 Memo", icon: FileIcon },
  { view: "local", label: "仅本地", icon: LockIcon },
  { view: "synced", label: "已归档", icon: ArchiveIcon },
  { view: "attachments", label: "含附件", icon: PaperclipIcon },
  { view: "untagged", label: "无标签", icon: FilterIcon },
] as const;

const utilityNavigation = [
  { view: "stats", label: "统计", icon: StatsIcon },
  { view: "trash", label: "回收站", icon: TrashIcon },
  { view: "settings", label: "设置", icon: SettingsIcon },
] as const;

export function Sidebar({
  activeView,
  activeTag,
  tags,
  counts,
  onNew,
  onView,
  onTag,
}: {
  activeView: ViewId;
  activeTag: string;
  tags: Tag[];
  counts: { notes: number };
  onNew: () => void;
  onView: (view: ViewId) => void;
  onTag: (tag: string) => void;
}) {
  const visibleTags = tags.slice(0, 5);
  const tagActive = activeView === "tag" && Boolean(activeTag);

  return (
    <aside className="sidebar" id="app-sidebar" aria-label="memo 导航">
      <div className="wb-sidebar-brand">
        <button type="button" className="wb-brand" onClick={() => onView("all")} aria-label="memo 全部笔记">
          <span className="wb-brand-mark" aria-hidden="true">m</span>
          <span className="wb-brand-name">memo</span>
        </button>
      </div>

      <button type="button" className="wb-new" onClick={onNew} aria-label="新建记录">
        <PlusIcon size={18} />
        <span>新建 Memo</span>
      </button>

      <nav className="wb-sidebar-section wb-primary-nav" aria-label="Memo 筛选">
        <div className="wb-nav-label">记录</div>
        {primaryNavigation.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.view && !tagActive;
          return (
            <button
              type="button"
              className={`wb-nav-item${active ? " is-active" : ""}`}
              key={item.view}
              onClick={() => onView(item.view)}
              aria-current={active ? "page" : undefined}
            >
              <Icon size={18} />
              <span>{item.label}</span>
              {item.view === "all" && <em>{counts.notes}</em>}
            </button>
          );
        })}
      </nav>

      <nav className="wb-sidebar-section wb-tag-nav" aria-label="常用标签">
        <div className="wb-nav-label">常用标签</div>
        {visibleTags.map((tag) => {
          const active = tagActive && activeTag === tag.name;
          return (
            <button
              type="button"
              className={`wb-nav-item wb-tag-item${active ? " is-active" : ""}`}
              key={tag.id}
              onClick={() => onTag(tag.name)}
              aria-label={`筛选标签 ${tag.name}`}
              aria-current={active ? "page" : undefined}
            >
              <TagIcon size={16} />
              <span>{tag.name}</span>
              <em>{tag.count}</em>
            </button>
          );
        })}
        {visibleTags.length === 0 && <p className="wb-nav-empty">标签会出现在这里</p>}
      </nav>

      <nav className="wb-sidebar-section wb-utility-nav" aria-label="工作台工具">
        {utilityNavigation.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.view;
          return (
            <button
              type="button"
              className={`wb-nav-item${active ? " is-active" : ""}`}
              key={item.view}
              onClick={() => onView(item.view)}
              aria-current={active ? "page" : undefined}
            >
              <Icon size={18} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </aside>
  );
}
