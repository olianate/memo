import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { SettingsPageBackend } from "../backend";
import type { Settings } from "../types";
import { SettingsController } from "../lib/settings";
import { humanBytes, relativeTime } from "../lib/format";
import { Onboarding } from "./Onboarding";
import { CheckIcon, DownloadIcon, RefreshIcon } from "./Icons";
import "../styles/92-settings-workbench.css";

const settingsSections = [
  { id: "settings-appearance", label: "外观" },
  { id: "settings-data", label: "数据" },
  { id: "settings-retention", label: "保留" },
  { id: "settings-tags", label: "标签" },
  { id: "settings-notion", label: "Notion" },
  { id: "settings-mcp", label: "MCP" },
  { id: "settings-logs", label: "日志" },
  { id: "settings-about", label: "关于" },
] as const;

type SettingsSectionId = (typeof settingsSections)[number]["id"];

function Card({
  id,
  title,
  hint,
  children,
  className,
}: {
  id: SettingsSectionId;
  title: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={`settings-card${className ? ` ${className}` : ""}`}
    >
      <div className="settings-card-head">
        <h3 id={`${id}-title`}>{title}</h3>
        {hint && <p>{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <label className={`toggle-row ${disabled ? "is-disabled" : ""}`}>
      <span>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className={`switch ${checked ? "is-on" : ""}`}
        disabled={disabled}
        onClick={() => onChange(!checked)}
      >
        <i />
      </button>
    </label>
  );
}

export function SettingsPage({
  backend,
  controller: sharedController,
  onSettingsChanged,
  onError,
}: {
  backend: SettingsPageBackend;
  /** The shell's instance. Omit to let the page own its lifecycle. */
  controller?: SettingsController;
  onSettingsChanged: () => void;
  onError: (message: string) => void;
}) {
  const [connecting, setConnecting] = useState(false);
  const [activeSection, setActiveSection] = useState<SettingsSectionId>("settings-appearance");
  const ownedController = useMemo(
    () => (sharedController ? null : new SettingsController(backend)),
    [backend, sharedController],
  );
  const controller = sharedController ?? ownedController!;
  const ownsController = !sharedController;
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot);

  useEffect(() => {
    if (!ownsController) return;
    controller.onChanged = onSettingsChanged;
    controller.onError = onError;
  }, [controller, onError, onSettingsChanged, ownsController]);

  useEffect(() => {
    if (!ownsController) return;
    void controller.load();
    void controller.checkUpdates(true);
    return controller.attachEvents();
  }, [controller, ownsController]);

  const {
    settings,
    sync,
    tags,
    errors,
    hotkey,
    mcpPort,
    proxyMode,
    proxyUrl,
    backup,
    restore,
    logsPath,
    update,
    updateProgress,
    updateBusy,
    updateError,
    message,
    error,
    busy,
  } = state;
  const settingsReady = settings !== null;

  useEffect(() => {
    if (!settingsReady) return;
    const page = document.getElementById("settings-page");
    const sections = settingsSections.flatMap((section) => {
      const element = document.getElementById(section.id);
      return element ? [{ id: section.id, element }] : [];
    });
    if (sections.length === 0) return;
    const scrollRoot = page?.closest<HTMLElement>(".content");

    const updateActiveSection = () => {
      const marker = (scrollRoot?.getBoundingClientRect().top ?? 0) + (window.innerWidth <= 720 ? 160 : 96);
      let current: SettingsSectionId = sections[0].id;
      for (const section of sections) {
        if (section.element.getBoundingClientRect().top > marker) break;
        current = section.id;
      }
      const hasScrollableHeight = scrollRoot
        ? scrollRoot.scrollHeight > scrollRoot.clientHeight
        : document.documentElement.scrollHeight > window.innerHeight;
      const remaining = scrollRoot
        ? scrollRoot.scrollHeight - scrollRoot.scrollTop - scrollRoot.clientHeight
        : window.scrollY + window.innerHeight - document.documentElement.scrollHeight;
      if (hasScrollableHeight && remaining <= 4) {
        current = sections[sections.length - 1].id;
      }
      setActiveSection(current);
    };

    scrollRoot?.addEventListener("scroll", updateActiveSection, { passive: true });
    window.addEventListener("scroll", updateActiveSection, { passive: true });
    window.addEventListener("resize", updateActiveSection);
    updateActiveSection();
    return () => {
      scrollRoot?.removeEventListener("scroll", updateActiveSection);
      window.removeEventListener("scroll", updateActiveSection);
      window.removeEventListener("resize", updateActiveSection);
    };
  }, [settingsReady]);

  if (!settings) {
    return (
      <div className="timeline-loading">
        <span className="spinner" /> 正在加载设置…
      </div>
    );
  }

  return (
    <div id="settings-page" className="settings-page">
      <div className="settings-head">
        <div>
          <h2>设置</h2>
          <p>本地优先。Notion 只是可选的归档与同步通道。</p>
        </div>
        {message && <span className="save-note"><CheckIcon size={14} /> {message}</span>}
      </div>
      {error && <div className="inline-error">{error}</div>}

      <div className="settings-layout">
        <nav className="settings-section-nav" aria-label="设置分组">
          <span className="settings-nav-label">设置分组</span>
          <div className="settings-section-nav-list">
            {settingsSections.map((section, index) => (
              <a
                key={section.id}
                href={`#${section.id}`}
                aria-label={section.label}
                aria-current={activeSection === section.id ? "location" : undefined}
                className={activeSection === section.id ? "is-active" : ""}
                onClick={() => setActiveSection(section.id)}
              >
                <span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                <span>{section.label}</span>
              </a>
            ))}
          </div>
        </nav>

        <div className="settings-grid">
        <Card id="settings-appearance" title="外观与启动" hint="主题会立即应用；快捷键注册失败时会显示提示。">
          <div className="settings-row">
            <span>主题</span>
            <div className="segmented">
              {(["light", "dark", "system"] as const).map((theme) => (
                <button
                  key={theme}
                  type="button"
                  className={settings.theme === theme ? "is-active" : ""}
                  onClick={() => void controller.perform(() => backend.setTheme(theme), "主题已更新")}
                >
                  {theme === "light" ? "浅色" : theme === "dark" ? "深色" : "跟随系统"}
                </button>
              ))}
            </div>
          </div>
          <div className="settings-row">
            <span>呼出快捷键</span>
            <div className="inline-form">
              <input value={hotkey} onChange={(e) => controller.setHotkey(e.target.value)} spellCheck={false} aria-label="呼出快捷键" />
              <button type="button" className="secondary-button" disabled={busy} onClick={() => void controller.perform(() => backend.setHotkey(hotkey), "快捷键已保存")}>
                保存
              </button>
            </div>
          </div>
          {settings.hotkey_error && <div className="inline-error">{settings.hotkey_error}</div>}
          <div className="settings-row">
            <span>编辑保存键</span>
            <div className="segmented">
              <button
                type="button"
                className={settings.submit_on_enter ? "is-active" : ""}
                onClick={() => void controller.perform(() => backend.setSubmitOnEnter(true), "编辑快捷键已更新")}
              >
                Enter 保存
              </button>
              <button
                type="button"
                className={!settings.submit_on_enter ? "is-active" : ""}
                onClick={() => void controller.perform(() => backend.setSubmitOnEnter(false), "编辑快捷键已更新")}
              >
                Shift+Enter 保存
              </button>
            </div>
          </div>
          <p className="fine-print">
            {settings.submit_on_enter
              ? "Enter 保存，Shift+Enter 换行；快速记录和编辑面板遵循同一设置。"
              : "Enter 换行，Shift+Enter 保存；快速记录和编辑面板遵循同一设置。"}
          </p>
          <Toggle
            label="开机时启动 memo"
            checked={settings.start_at_login}
            onChange={(value) => void controller.perform(() => backend.setStartAtLogin(value), "启动设置已更新")}
          />
        </Card>

        <Card id="settings-data" title="本地数据" hint="SQLite 与附件都在这个目录。备份会复制一份数据库和附件。">
          <div className="settings-row">
            <span>数据目录</span>
            <code className="path">{settings.data_dir}</code>
          </div>
          <div className="button-row">
            <button type="button" className="secondary-button" onClick={() => void backend.openDataDir().catch((e) => onError(String(e)))}>
              打开目录
            </button>
            <button
              type="button"
              className="secondary-button"
              disabled={busy}
              onClick={() => void controller.exportBackup()}
            >
              <DownloadIcon size={15} /> 导出备份
            </button>
            <button
              type="button"
              className="secondary-button"
              disabled={busy}
              onClick={() => void controller.perform(() => backend.rebuildIndex(), "搜索索引已重建")}
            >
              <RefreshIcon size={15} /> 重建搜索索引
            </button>
            <button
              type="button"
              className="secondary-button danger"
              disabled={busy}
              onClick={() => {
                const confirmed = window.confirm(
                  "这会删除本机全部笔记、标签与附件，并断开 Notion、清除系统钥匙串中的令牌。Notion 归档本身不会被删除。确定继续？",
                );
                if (!confirmed) return;
                void controller.perform(() => backend.deleteLocalData(), "本地数据已删除，Notion 已断开");
              }}
            >
              删除全部本地数据
            </button>
          </div>
          {backup && (
            <div className="result-line">
              备份：<code>{backup.path}</code>
            </div>
          )}
          <p className="fine-print">本地 SQLite 不加密。需要静态加密时请使用操作系统全盘加密；搜索索引包含分词后的正文。</p>
        </Card>

        <Card id="settings-retention" title="保留策略" hint="只在同步已确认、且没有待推送改动时清理正文与附件。">
          <div className="settings-row">
            <span>保留期限</span>
            <select
              value={settings.retention_days}
              onChange={(e) => void controller.perform(() => backend.setRetention(Number(e.target.value), settings.immediate_eviction), "保留策略已更新")}
            >
              <option value={7}>7 天</option>
              <option value={30}>30 天</option>
              <option value={90}>90 天</option>
              <option value={-1}>永不清理</option>
            </select>
          </div>
          <Toggle
            label="同步完成后立即清理"
            checked={settings.immediate_eviction}
            onChange={(value) => void controller.perform(() => backend.setRetention(settings.retention_days, value), "保留策略已更新")}
          />
          <p className="fine-print">清理后正文和附件不再占本地磁盘，但 body_text、标签和搜索索引保留；打开时会从 Notion 恢复。置顶「保留本地」的笔记永远不清理。</p>
        </Card>

        <Card id="settings-tags" title="标签" hint="v1 标签是扁平的。重命名或合并只改元数据，不改写正文，也不增加版本号。">
          {tags.length === 0 && <div className="muted">还没有标签。在正文里输入 #标签 即可创建。</div>}
          <div className="tag-manage-list">
            {tags.map((tag) => (
              <div className="tag-manage-row" key={tag.id}>
                <span className="tag-manage-name">#{tag.name}</span>
                <em>{tag.count}</em>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    const name = window.prompt(`重命名 #${tag.name}`, tag.name);
                    if (!name || name.trim() === tag.name) return;
                    void controller.perform(() => backend.renameTag(tag.id, name).then(() => undefined), "标签已重命名");
                  }}
                >
                  重命名
                </button>
                <select
                  value=""
                  aria-label={`把 #${tag.name} 合并到`}
                  onChange={(e) => {
                    const target = e.target.value;
                    if (!target) return;
                    void controller.perform(() => backend.mergeTags(tag.id, target), "标签已合并");
                  }}
                >
                  <option value="">合并到…</option>
                  {tags
                    .filter((other) => other.id !== tag.id)
                    .map((other) => (
                      <option value={other.id} key={other.id}>
                        #{other.name}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  className="icon-button danger"
                  aria-label={`删除标签 ${tag.name}`}
                  onClick={() => {
                    if (!window.confirm(`从所有笔记中移除 #${tag.name}？`)) return;
                    void controller.perform(() => backend.deleteTag(tag.id), "标签已删除");
                  }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        </Card>

        <Card id="settings-notion" title="Notion 归档" hint="可选。断开连接不会删除本地笔记。">
          {settings.notion_connected ? (
            <>
              <div className="connection-line">
                <span className="connection-dot" />
                <div>
                  <strong>{settings.workspace_name}</strong>
                  <em>{sync?.last_success ? `最近成功 ${relativeTime(sync.last_success)}` : "尚未完成首次同步"}</em>
                </div>
                <span className="mini-badge">已连接</span>
              </div>
              <Toggle
                label="Notion 同步"
                checked={settings.sync_enabled}
                onChange={(value) =>
                  void controller.perform(async () => {
                    await backend.setSyncEnabled(value);
                    // Enabling is a fresh start; a pause left over from the
                    // topbar must not keep the switch on but idle.
                    if (value) await backend.setSyncPaused(false);
                  }, value ? "同步已开启" : "同步已关闭")
                }
              />
              {settings.sync_paused && <p className="muted">同步已暂停，可在顶部同步状态处恢复。</p>}
              <div className="button-row">
                <button type="button" className="secondary-button" disabled={busy} onClick={() => void controller.perform(() => backend.syncNow(), "同步完成")}>
                  立即同步
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  disabled={busy}
                  onClick={() => void controller.restoreAll()}
                >
                  {busy ? "恢复中…" : "从 Notion 恢复全部"}
                </button>
                <button
                  type="button"
                  className="secondary-button danger"
                  disabled={busy}
                  onClick={() => void controller.perform(() => backend.disconnect(), "已断开 Notion")}
                >
                  断开连接
                </button>
              </div>
              <p className="muted">恢复全部会完整扫描归档，导入本地缺失的笔记，并恢复已清理的正文和附件。</p>
              {restore && (
                <div className="result-line">
                  恢复：{restore.completed} / {restore.total} 成功{restore.failed > 0 ? `，${restore.failed} 失败` : ""}
                </div>
              )}
              {sync && sync.pending > 0 && (
                <div className="result-line">{sync.pending} 条等待同步{sync.retrying > 0 ? `，${sync.retrying} 条正在重试` : ""}</div>
              )}
              {sync?.last_error && <div className="inline-error">{sync.last_error}</div>}
              <div className="sync-logs">
                <h4>最近同步事件</h4>
                {(sync?.logs ?? []).slice(0, 5).map((log) => (
                  <div className={`sync-log is-${log.level}`} key={log.id}>
                    <span>{relativeTime(log.at)}</span>
                    <em>{log.event}</em>
                    <p>{log.message}</p>
                  </div>
                ))}
                {(sync?.logs ?? []).length === 0 && <div className="muted">还没有同步记录。</div>}
              </div>
            </>
          ) : (
            <>
              <p className="lead-small">连接后，应用会在你选择的页面下创建自己的数据库。旧正文按保留策略清理，搜索仍留在本地。</p>
              <button type="button" className="primary-button" onClick={() => setConnecting(true)}>
                连接 Notion
              </button>
            </>
          )}

          <div className="settings-subsection settings-network">
            <div className="settings-subsection-head">
              <h4>网络与代理</h4>
              <p>仅影响 Notion 同步、归档连接与附件下载。</p>
            </div>
            <div className="settings-row">
              <span>代理模式</span>
              <select
                aria-label="代理模式"
                value={proxyMode}
                onChange={(e) => controller.setProxyMode(e.target.value as Settings["sync_proxy_mode"])}
              >
                <option value="none">不使用代理</option>
                <option value="system">使用系统代理</option>
                <option value="manual">手动配置</option>
              </select>
            </div>
            {proxyMode === "manual" && (
              <div className="settings-row">
                <span>代理地址</span>
                <div className="inline-form">
                  <input
                    value={proxyUrl}
                    onChange={(e) => controller.setProxyUrl(e.target.value)}
                    placeholder="http://127.0.0.1:7890"
                    aria-label="代理地址"
                    spellCheck={false}
                  />
                </div>
              </div>
            )}
            <div className="button-row">
              <button
                type="button"
                className="secondary-button"
                disabled={busy}
                onClick={() => void controller.saveSyncProxy()}
              >
                保存代理设置
              </button>
            </div>
            <p className="fine-print">
              {proxyMode === "none"
                ? "所有 Notion 请求直连，忽略系统代理与环境变量。"
                : proxyMode === "system"
                  ? "读取 Windows Internet 设置里的静态代理（不支持 PAC 脚本）；没有静态代理时回退到 HTTP_PROXY / HTTPS_PROXY 环境变量。"
                  : "支持 http://、https://、socks5://；需要认证时可写成 http://用户名:密码@主机:端口。"}
              保存后下一轮同步生效。
            </p>
          </div>
        </Card>

        <Card id="settings-mcp" title="MCP 服务" hint="让本地 AI 客户端通过 Model Context Protocol 搜索、创建、修改和删除记录。">
          <Toggle
            label="启用 MCP 服务"
            checked={settings.mcp_enabled}
            onChange={(value) => void controller.perform(() => backend.setMCP(value, Number(mcpPort) || settings.mcp_port), value ? "MCP 服务已启用" : "MCP 服务已关闭")}
          />
          <div className="settings-row">
            <span>监听端口</span>
            <div className="inline-form">
              <input
                type="number"
                min={1024}
                max={65535}
                value={mcpPort}
                onChange={(e) => controller.setMcpPort(e.target.value)}
                aria-label="MCP 端口"
              />
              <button
                type="button"
                className="secondary-button"
                disabled={busy}
                onClick={() => void controller.perform(() => backend.setMCP(settings.mcp_enabled, Number(mcpPort)), "MCP 端口已保存")}
              >
                保存
              </button>
            </div>
          </div>
          {settings.mcp_running ? (
            <div className="result-line">
              MCP 端点：<code>{settings.mcp_endpoint}</code>
            </div>
          ) : (
            <div className="muted">服务未运行。启用后客户端使用 Streamable HTTP 连接。</div>
          )}
          {settings.mcp_error && <div className="inline-error">{settings.mcp_error}</div>}
          <p className="fine-print">仅监听 127.0.0.1，不对局域网开放；没有额外鉴权，本机进程均可访问。端点路径为 /mcp，提供 search_memos、create_memo、update_memo、delete_memo 工具。</p>
        </Card>

        <Card id="settings-logs" title="错误日志" hint="同步事件与界面错误共用本地日志；导出时会自动隐藏令牌。">
          <div className="button-row">
            <button type="button" className="secondary-button" disabled={busy} onClick={() => void controller.load().catch((e) => onError(e instanceof Error ? e.message : String(e)))}>
              <RefreshIcon size={15} /> 刷新日志
            </button>
            <button
              type="button"
              className="secondary-button danger"
              disabled={busy || (errors.length === 0 && (sync?.logs ?? []).length === 0)}
              onClick={() => {
                if (!window.confirm("清空本地日志？同步事件和错误记录都会被删除，此操作不可撤销。")) return;
                void controller.perform(() => backend.clearLogs(), "日志已清空");
              }}
            >
              清空日志
            </button>
            <button
              type="button"
              className="secondary-button"
              disabled={busy}
              onClick={() => void controller.exportLogs()}
            >
              <DownloadIcon size={15} /> 导出错误日志
            </button>
            <button
              type="button"
              className="secondary-button"
              disabled={errors.length === 0}
              onClick={() => void controller.copyErrors()}
            >
              复制日志
            </button>
          </div>
          {errors.length === 0 ? (
            <div className="muted">还没有错误记录。</div>
          ) : (
            <div className="error-log-list">
              {errors.map((log) => (
                <details className="error-log-row" key={log.id}>
                  <summary>
                    <span>{relativeTime(log.at)}</span>
                    <em>{log.event}</em>
                    <p>{log.message.split("\n")[0]}</p>
                  </summary>
                  <pre>{log.message}</pre>
                </details>
              ))}
            </div>
          )}
          {logsPath && (
            <div className="result-line">
              日志：<code>{logsPath}</code>
            </div>
          )}
        </Card>

        <Card id="settings-about" className="settings-card-wide" title="关于" hint="memo v1 · personal desktop app">
          <div className="update-summary">
            <div className="update-version">
              <span>当前版本</span>
              <strong>v{settings.version}</strong>
              <em>
                {update
                  ? `上次检查：${relativeTime(update.checked_at)}`
                  : updateBusy
                    ? "正在检查更新…"
                    : "尚未检查"}
              </em>
            </div>
            <button
              type="button"
              className="secondary-button"
              disabled={updateBusy}
              onClick={() => void controller.checkUpdates()}
            >
              <RefreshIcon size={15} /> {updateBusy && !updateProgress ? "检查中…" : "检查更新"}
            </button>
          </div>

          {updateError && <div className="inline-error">{updateError}</div>}

          {update?.available ? (
            <div className="update-available">
              <div className="result-line">
                发现新版本 <strong>v{update.latest_version}</strong>
                {update.published_at ? ` · ${relativeTime(update.published_at)}发布` : ""}
                {update.asset_size > 0 ? ` · ${humanBytes(update.asset_size)}` : ""}
              </div>
              {update.notes && <pre className="update-notes">{update.notes}</pre>}
              <div className="button-row">
                {update.can_install ? (
                  <button type="button" className="primary-button" disabled={updateBusy} onClick={() => void controller.installUpdate()}>
                    <DownloadIcon size={15} /> {updateBusy ? "正在更新…" : `安装 v${update.latest_version} 并重启`}
                  </button>
                ) : (
                  <span className="fine-print">当前平台暂不支持自动安装，请从发布页手动下载。</span>
                )}
                <button type="button" className="secondary-button" disabled={updateBusy} onClick={() => void controller.openReleasePage()}>
                  打开发布页
                </button>
              </div>
            </div>
          ) : update ? (
            <div className="result-line">当前已是最新版本。</div>
          ) : (
            <div className="muted">检查是否有新版本可用。</div>
          )}

          {updateProgress && (
            <div className="update-progress">
              <div className="progress">
                <i style={{ width: `${Math.max(0, Math.min(100, updateProgress.percent))}%` }} />
              </div>
              <div className="update-progress-line">
                <span>{updateProgress.message}</span>
                <em>{Math.round(updateProgress.percent)}%</em>
              </div>
            </div>
          )}

          <div className="about-grid">
            <div><span>存储</span><strong>SQLite (modernc)</strong></div>
            <div><span>搜索</span><strong>FTS5 trigram + LIKE</strong></div>
            <div><span>文件上限</span><strong>{settings.workspace_file_limit ? `${Math.round(settings.workspace_file_limit / 1024 / 1024)} MB` : "未连接"}</strong></div>
          </div>
          <p className="fine-print">Notion 无法通过 API 永久删除或撤销已上传的文件；需要真正删除时请使用本地-only 模式并在本地删除。</p>
        </Card>
        </div>
      </div>

      {connecting && (
        <Onboarding
          backend={backend}
          connectOnly
          onDone={() => {
            setConnecting(false);
            void controller.perform(async () => undefined, "Notion 已连接");
          }}
          onSkip={() => setConnecting(false)}
        />
      )}
    </div>
  );
}
