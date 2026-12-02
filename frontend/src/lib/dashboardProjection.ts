import type { Dashboard, Memo, Tag } from "../types";
import { analyzeBody } from "./bodyProjection";

const dayKey = (d: Date) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};

const tagFor = (name: string, count: number): Tag => ({
  id: `tag-${name}`,
  name,
  normalized: name.toLowerCase(),
  count,
});

/** Project dashboard aggregates from the memo facts the demo adapter owns. */
export function buildDashboard(memos: Memo[], month: string, pending: number): Dashboard {
  const active = memos.filter((m) => !m.deleted);
  const allTime = month === "all";
  let inScope = active;
  let daily: Dashboard["daily"] = [];
  if (!allTime) {
    const [year, mon] = month.split("-").map(Number);
    const start = new Date(year, mon - 1, 1);
    const end = new Date(year, mon, 1);
    inScope = active.filter((m) => {
      const created = new Date(m.created_at);
      return created >= start && created < end;
    });
    const daysInMonth = new Date(year, mon, 0).getDate();
    daily = Array.from({ length: daysInMonth }, (_, i) => {
      const date = `${month}-${String(i + 1).padStart(2, "0")}`;
      return { date, count: inScope.filter((m) => m.day === date).length };
    });
  }
  const months: Dashboard["months"] = [];
  if (allTime && active.length > 0) {
    const stamps = active
      .map((m) => new Date(m.created_at).getTime())
      .filter((stamp) => Number.isFinite(stamp));
    if (stamps.length > 0) {
      const earliest = new Date(Math.min(...stamps));
      const latest = new Date(Math.max(...stamps, Date.now()));
      const cursor = new Date(earliest.getFullYear(), earliest.getMonth(), 1);
      const limit = new Date(latest.getFullYear(), latest.getMonth() + 1, 1);
      while (cursor < limit) {
        const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}`;
        months.push({ date: key, count: active.filter((m) => m.day.startsWith(key)).length });
        cursor.setMonth(cursor.getMonth() + 1);
      }
    }
  }
  const yearMap = new Map<string, number>();
  const yearStart = new Date();
  yearStart.setDate(yearStart.getDate() - 364);
  yearStart.setHours(0, 0, 0, 0);
  for (const m of active) {
    const d = new Date(m.created_at);
    if (d >= yearStart) yearMap.set(m.day, (yearMap.get(m.day) ?? 0) + 1);
  }
  const yearDays: Dashboard["year"] = [];
  for (let i = 0; i < 365; i++) {
    const d = new Date(yearStart);
    d.setDate(d.getDate() + i);
    const key = dayKey(d);
    yearDays.push({ date: key, count: yearMap.get(key) ?? 0 });
  }
  const compositionMap: Record<string, number> = {};
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
  let words = 0;
  for (const m of inScope) {
    const stats = analyzeBody(m.body);
    words += stats.words;
    hours[new Date(m.created_at).getHours()].count += 1;
    for (const [key, count] of Object.entries(stats.composition)) {
      compositionMap[key] = (compositionMap[key] ?? 0) + count;
    }
  }
  const tagCounts = new Map<string, number>();
  for (const m of inScope) for (const t of m.tags ?? []) tagCounts.set(t.name, (tagCounts.get(t.name) ?? 0) + 1);
  const topTags = [...tagCounts.entries()]
    .map(([name, count]) => tagFor(name, count))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const attachments = inScope.flatMap((m) => m.attachments ?? []);
  const activeDays = new Set(inScope.map((m) => m.day)).size;
  const wordsBuckets = [0, 0, 0, 0, 0, 0];
  for (const m of inScope) {
    const w = analyzeBody(m.body).words;
    if (w <= 50) wordsBuckets[0]++;
    else if (w <= 100) wordsBuckets[1]++;
    else if (w <= 200) wordsBuckets[2]++;
    else if (w <= 400) wordsBuckets[3]++;
    else if (w <= 800) wordsBuckets[4]++;
    else wordsBuckets[5]++;
  }
  return {
    month: allTime ? "all" : month,
    totals: {
      notes: inScope.length,
      words,
      tags: topTags.length,
      attachments: attachments.length,
      active_days: activeDays,
    },
    daily,
    months,
    year: yearDays,
    composition: ["paragraph", "heading", "list", "quote", "code", "attachment"].map((type) => ({
      type,
      count: compositionMap[type] ?? 0,
    })),
    word_buckets: ["0–50", "51–100", "101–200", "201–400", "401–800", "800+"].map((label, i) => ({
      label,
      count: wordsBuckets[i],
    })),
    top_tags: topTags,
    hours,
    attachments: {
      images: attachments.filter((a) => a.kind === "image").length,
      files: attachments.filter((a) => a.kind === "file").length,
      bytes: attachments.reduce((n, a) => n + a.bytes, 0),
    },
    health: {
      local_only: active.filter((m) => !m.notion_page_id).length,
      synced: active.filter((m) => Boolean(m.notion_page_id)).length,
      evicted: active.filter((m) => m.local_state === "evicted").length,
      pending,
    },
  };
}
