/** 从原始事实推出版面上的每个数字，全部是纯函数。 */

const DAY = 864e5;

export const sum = (list) => list.reduce((a, b) => a + b, 0);

/** 从第一年 1 月 1 日到今天，每天一项。 */
export function everyDay(data) {
  const values = data.years.flatMap((y) => y.days);
  const end = Date.parse(data.today);
  return values.map((count, i) => ({ date: new Date(end - (values.length - 1 - i) * DAY).toISOString().slice(0, 10), count }));
}

/** 近一年每天的合计；pick 从仓库取出 [第几天, 数量]。 */
export function yearSeries(data, pick) {
  const out = Array(data.dates.length).fill(0);
  for (const repo of data.repos) for (const [day, n] of pick(repo)) out[day] += n;
  return out;
}

/** 最近 size 天，以及与再之前同样天数相比的变化；之前为零时没有可比值。 */
export function recent(series, size = 30) {
  const bars = series.slice(-size);
  const total = sum(bars);
  const before = sum(series.slice(-2 * size, -size));
  return { bars, total, active: bars.filter(Boolean).length, change: before ? total / before - 1 : null };
}

export function longestStreak(days) {
  let best = 0;
  let run = 0;
  for (const d of days) best = Math.max(best, (run = d.count ? run + 1 : 0));
  return best;
}

/** 一天里提交最多的连续 span 个小时，可以跨过零点。 */
export function busiestSpan(hours, span) {
  const totals = hours.map((_, from) => sum(Array.from({ length: span }, (_, i) => hours[(from + i) % 24])));
  const from = totals.indexOf(Math.max(...totals));
  return { from, to: (from + span) % 24, share: totals[from] / Math.max(1, sum(hours)) };
}

/** 按主语言汇总近一年的提交，前 keep 名之外并入“其他”。 */
export function commitsByLanguage(repos, keep) {
  const groups = [...Map.groupBy(repos.filter((r) => r.language), (r) => r.language)]
    .map(([name, list]) => ({ name, color: list[0].color, commits: sum(list.map((r) => r.commits)) }))
    .sort((a, b) => b.commits - a.commits);
  const top = groups.slice(0, keep);
  const rest = sum(repos.map((r) => r.commits)) - sum(top.map((g) => g.commits));
  return rest ? [...top, { name: "其他", color: null, commits: rest }] : top;
}

export const weekCount = (data) => Math.ceil(data.dates.length / 7);

export function weekly(data, repo) {
  const out = Array(weekCount(data)).fill(0);
  for (const [day, n] of repo.days) out[Math.floor(day / 7)] += n;
  return out;
}

/** 每月第一周的列号与月份，用作时间轴刻度。 */
export function monthTicks(data) {
  const starts = data.dates.filter((_, i) => i % 7 === 0);
  return starts.flatMap((date, week) =>
    week && starts[week - 1].slice(0, 7) !== date.slice(0, 7) ? [{ week, month: Number(date.slice(5, 7)) }] : []);
}
