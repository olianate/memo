import { useEffect, useState } from "react";
import type { Dashboard } from "../types";
import type { StatsBackend } from "../backend";
import { formatMonth, humanBytes } from "../lib/format";
import { Heatmap } from "./common";
import { RefreshIcon } from "./Icons";
import { TagCloud } from "./TagCloud";

const compositionLabels: Record<string, string> = {
  paragraph: "段落",
  heading: "标题",
  list: "列表",
  quote: "引用",
  code: "代码",
  attachment: "附件",
};

const compositionColors: Record<string, string> = {
  paragraph: "#8a3a2e",
  heading: "#3d6650",
  list: "#8c6420",
  quote: "#6f6655",
  code: "#948b7b",
  attachment: "#9c352b",
};

export function StatsPage({
  backend,
  onError,
  onTag,
}: {
  backend: StatsBackend;
  onError: (message: string) => void;
  onTag: (name: string) => void;
}) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      setData(await backend.dashboard("all"));
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setError(message);
      onError(message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading && !data) {
    return (
      <div className="timeline-loading">
        <span className="spinner" /> 正在统计…
      </div>
    );
  }
  if (!data) {
    return <div className="inline-error">{error || "统计暂时不可用"}</div>;
  }

  const compositionCount = data.composition.reduce((n, c) => n + c.count, 0);
  const totalComposition = Math.max(1, compositionCount);
  let angle = 0;
  const donut = data.composition
    .filter((c) => c.count > 0)
    .map((c) => {
      const start = angle;
      angle += (c.count / totalComposition) * 360;
      return `${compositionColors[c.type] ?? "#9a9080"} ${start}deg ${angle}deg`;
    })
    .join(", ");
  const maxDaily = Math.max(1, ...data.months.map((d) => d.count));
  const maxHour = Math.max(1, ...data.hours.map((h) => h.count));
  const maxTag = Math.max(1, ...data.top_tags.map((t) => t.count));
  const maxBucket = Math.max(1, ...data.word_buckets.map((b) => b.count));
  const empty = data.totals.notes === 0;

  return (
    <div className="stats-page">
      <div className="stats-head">
        <div className="review-lead">
          <div className="review-kicker">
            <span>记录统计</span> · 全部时间
          </div>
          <h2 className="review-title">
            到目前为止，你写下了 <em>{data.totals.notes}</em> 条，分布在 <em>{data.totals.active_days}</em> 天里。
          </h2>
          <p>统计来自本地 SQLite，不上传。即使正文被清理，元数据仍然计入。</p>
        </div>
        <div className="stats-controls">
          <button type="button" className="icon-button" onClick={() => void load()} aria-label="刷新统计">
            <RefreshIcon size={16} />
          </button>
        </div>
      </div>

      {empty && <div className="stats-empty">还没有记录，写下第一条后这里会显示统计。</div>}

      <div className="stat-totals">
        {[
          ["笔记", data.totals.notes],
          ["字数", data.totals.words],
          ["标签", data.totals.tags],
          ["附件", data.totals.attachments],
          ["活跃天数", data.totals.active_days],
        ].map(([label, value]) => (
          <div className="stat-total" key={String(label)}>
            <strong>{value}</strong>
            <span>{label}</span>
          </div>
        ))}
      </div>

      <section className="stat-card">
        <div className="stat-card-head">
          <h3>每月记录</h3>
          <span>全部时间 · 共 {data.totals.notes} 条</span>
        </div>
        <div className="bar-chart daily-chart">
          {data.months.map((item) => (
            <div className="bar-column" key={item.date} title={`${formatMonth(item.date)} · ${item.count} 条`}>
              <span className="bar" style={{ height: `${(item.count / maxDaily) * 100}%` }} data-empty={item.count === 0} />
            </div>
          ))}
        </div>
        <div className="bar-axis" aria-hidden="true">
          {data.months.map((item, index) => {
            const firstOfYear = item.date.endsWith("-01");
            return index === 0 || firstOfYear || index === data.months.length - 1 ? (
              <span key={item.date}>{item.date}</span>
            ) : null;
          })}
        </div>
      </section>

      <section className="stat-card">
        <div className="stat-card-head">
          <h3>最近一年</h3>
          <span className="heat-legend">
            少
            <i className="level-0" />
            <i className="level-1" />
            <i className="level-2" />
            <i className="level-3" />
            <i className="level-4" />
            多
          </span>
        </div>
        <Heatmap days={data.year} weeks={53} />
      </section>

      <div className="stat-grid">
        <section className="stat-card">
          <div className="stat-card-head">
            <h3>内容构成</h3>
            <span>按块类型 · 共 {compositionCount} 块</span>
          </div>
          <div className="donut-wrap">
            <div className="donut" style={{ background: donut ? `conic-gradient(${donut})` : undefined }}>
              <div className="donut-hole">
                <strong>{compositionCount}</strong>
                <span>块</span>
              </div>
            </div>
            <ul className="legend">
              {data.composition.map((c) => (
                <li key={c.type}>
                  <i style={{ background: compositionColors[c.type] }} />
                  <span>{compositionLabels[c.type] ?? c.type}</span>
                  <em>{Math.round((c.count / totalComposition) * 100)}%</em>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="stat-card">
          <div className="stat-card-head">
            <h3>字数分布</h3>
            <span>每条笔记</span>
          </div>
          <div className="bucket-list">
            {data.word_buckets.map((bucket) => (
              <div className="bucket-row" key={bucket.label}>
                <span>{bucket.label}</span>
                <div className="bucket-track">
                  <i style={{ width: `${(bucket.count / maxBucket) * 100}%` }} />
                </div>
                <em>{bucket.count}</em>
              </div>
            ))}
          </div>
        </section>

        <section className="stat-card tag-cloud-card">
          <div className="stat-card-head">
            <h3>词云图</h3>
            <span>字号随使用频率变化</span>
          </div>
          {data.top_tags.length > 0 ? (
            <TagCloud tags={data.top_tags} maxTag={maxTag} onTag={onTag} />
          ) : (
            <div className="muted">还没有可以组成词云图的标签。</div>
          )}
        </section>

        <section className="stat-card">
          <div className="stat-card-head">
            <h3>记录时段</h3>
            <span>按本地小时</span>
          </div>
          <div className="hour-chart">
            {data.hours.map((hour) => (
              <div key={hour.hour} title={`${hour.hour}:00 · ${hour.count} 条`}>
                <i style={{ height: `${(hour.count / maxHour) * 100}%` }} />
              </div>
            ))}
          </div>
          <div className="hour-axis">
            <span>0</span>
            <span>6</span>
            <span>12</span>
            <span>18</span>
            <span>23</span>
          </div>
        </section>

        <section className="stat-card">
          <div className="stat-card-head">
            <h3>附件</h3>
            <span>{humanBytes(data.attachments.bytes)}</span>
          </div>
          <div className="mini-stats">
            <div><strong>{data.attachments.images}</strong><span>图片</span></div>
            <div><strong>{data.attachments.files}</strong><span>文件</span></div>
          </div>
        </section>
      </div>

      <section className="stat-card">
        <div className="stat-card-head">
          <h3>同步与存储健康</h3>
          <span>全部本地笔记</span>
        </div>
        <div className="health-grid">
          <div><strong>{data.health.local_only}</strong><span>仅本地</span></div>
          <div><strong>{data.health.synced}</strong><span>已同步</span></div>
          <div><strong>{data.health.evicted}</strong><span>已清理正文</span></div>
          <div><strong>{data.health.pending}</strong><span>待同步</span></div>
        </div>
      </section>
    </div>
  );
}
