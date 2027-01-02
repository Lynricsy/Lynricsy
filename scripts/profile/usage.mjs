/**
 * “用量页”版面：概览、代表作卡片、明细三部分，各出宽版与紧凑版。
 *
 * 层级靠底色（图表浅灰底无边框，数字卡只有发丝线）；灰是默认，颜色只给结论。
 */
import { Sheet, f } from "./sheet.mjs";
import { busiestSpan, commitsByLanguage, everyDay, longestStreak, monthTicks, recent, sum, weekly, yearSeries } from "./stats.mjs";
import { strands } from "./strands.mjs";
import { clip, measure, wrap } from "./text.mjs";

const WIDE = { width: 846, gap: 12, pad: 16 };
/** 手机上 README 正文约 310 宽，按 320 排版，字号基本不缩。 */
const COMPACT = { width: 320, gap: 10, pad: 13 };
const RADIUS = 14;

const format = (options) => { const n = new Intl.NumberFormat("zh-CN", options); return (v) => n.format(v); };
const num = format();
const percent = format({ style: "percent" });
const share = format({ style: "percent", maximumFractionDigits: 1 });
const signed = format({ style: "percent", signDisplay: "exceptZero" });
const day = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", timeZone: "UTC" });
const date = (iso) => day.format(new Date(iso));

/** 一组并排的列：给出各列占比，返回 [x, 宽]。 */
function columns(total, gap, ratios) {
  const unit = (total - gap * (ratios.length - 1)) / sum(ratios);
  let x = 0;
  return ratios.map((r) => {
    const column = [x, r * unit];
    x += r * unit + gap;
    return column;
  });
}

/** 灰柱，只有最后一根上色；平方根刻度。 */
function bars(s, values, x, bottom, width, height) {
  const peak = Math.sqrt(Math.max(1, ...values));
  const step = (width + 2) / values.length;
  values.forEach((n, i) => {
    const h = Math.max(2, (Math.sqrt(n) / peak) * height);
    s.rect(x + i * step, bottom - h, step - 2, h, { r: Math.min(2, h / 2), fill: i === values.length - 1 ? "data" : "quiet" });
  });
}

/** 近一年每周提交的小柱图；没有提交的周留一条细底线。 */
function spark(s, data, repo, x, bottom, width, height) {
  const values = weekly(data, repo);
  const peak = Math.sqrt(Math.max(1, ...values));
  const step = width / values.length;
  s.rect(x, bottom - 1, width, 1, { fill: "line" });
  values.forEach((n, i) => {
    if (n) s.rect(x + i * step, bottom - 2.5 - ((height - 2.5) * Math.sqrt(n)) / peak, step * 0.68, 2.5 + ((height - 2.5) * Math.sqrt(n)) / peak, { r: 0.8, fill: "data" });
  });
}

/** 图表底板与标题，返回内容起点。 */
function well(s, x, y, w, h, pad, title, aside) {
  s.rect(x, y, w, h, { r: RADIUS, fill: "well" });
  s.text(x + pad, y + 27, title, { size: 13.5, weight: 500, color: "text" });
  if (aside) s.text(x + w - pad, y + 26.5, aside, { anchor: "end" });
  return y + 44;
}

/** 图下的几句结论，放不下就换行；返回占用的行数。draw 为 false 时只量。 */
function facts(s, x, y, max, items, draw = true) {
  let pen = 0;
  let row = 0;
  for (const item of items) {
    const width = sum(item.map(([text, strong]) => measure(text, { size: 12, weight: strong ? 500 : 400 })));
    if (pen && pen + width > max) {
      pen = 0;
      row++;
    }
    if (draw) s.text(x + pen, y + row * 19, item);
    pen += width + 20;
  }
  return row + 1;
}

const plain = (text) => [text, false];
const strong = (text) => [text, true];

export function overview(data, theme, compact) {
  const { width: W, gap, pad } = compact ? COMPACT : WIDE;
  const s = new Sheet(theme);
  const days = everyDay(data);
  const year = days.slice(-365);
  const total = sum(days.map((d) => d.count));
  let y = 0;

  // 名字与近 12 个月
  const [name, latest] = compact ? [[0, W], [0, W]] : columns(W, gap, [1.35, 1]);
  const barWidth = compact ? 112 : 200;
  s.rect(name[0], y, name[1], 138, { r: RADIUS, fill: "well" });
  s.text(pad + 2, y + 84, data.user.name, { size: compact ? 54 : 64, face: "display", color: "text", max: name[1] - barWidth - pad * 2 - 24 });
  s.text(pad + 2, y + 118, [plain(`${data.years[0].year} 年以来 `), strong(num(total)), plain(" 次贡献")]);
  const months = [...Map.groupBy(year, (d) => d.date.slice(0, 7)).values()].slice(-12).map((list) => sum(list.map((d) => d.count)));
  bars(s, months, name[1] - pad - 2 - barWidth, y + 96, barWidth, 62);
  s.text(name[1] - pad - 2, y + 118, "近 12 个月", { anchor: "end" });
  if (compact) y += 138 + gap;

  // 最近发布
  const [lx, lw] = latest;
  s.rect(lx, y, lw, 138, { r: RADIUS, stroke: "line" });
  s.icon("package", lx + pad, y + 13, 14);
  s.text(lx + pad + 20, y + 24.5, "最近发布");
  data.repos
    .filter((r) => r.latest)
    .sort((a, b) => b.latest.date.localeCompare(a.latest.date))
    .slice(0, 3)
    .forEach((r, i) => {
      const top = y + 38 + i * 30;
      s.text(lx + lw - pad, top + 19.5, date(r.latest.date), { anchor: "end" });
      const right = lx + lw - pad - 66;
      const pill = s.pill(right, top + 5, clip(r.latest.tag, 92, { size: 11.5, weight: 500 }));
      s.name(lx + pad, top + 19.5, r.name, right - pill - 8 - lx - pad, { size: 13, color: "text" });
    });
  y += 138 + gap;

  // 四张数字卡
  const contributions = recent(days.map((d) => d.count));
  const commits = recent(yearSeries(data, (r) => r.days));
  const releases = recent(yearSeries(data, (r) => r.releaseDays.map((d) => [d, 1])));
  const starred = data.repos.filter((r) => r.stars).sort((a, b) => b.stars - a.stars).slice(0, 3);
  const starParts = [...starred.map((r) => r.stars), data.stars - sum(starred.map((r) => r.stars))];
  const change = (v) => v !== null && [strong(signed(v))];
  const perDay = (v) => [plain("每天 "), strong(num(Math.round(v.total / 30))), plain(" 次，活跃 "), strong(String(v.active)), plain(" 天")];
  const figures = [
    { icon: "activity", label: "近 30 天贡献", note: change(contributions.change), value: contributions.total, bars: contributions.bars, foot: perDay(contributions) },
    { icon: "commit", label: "近 30 天提交", note: change(commits.change), value: commits.total, bars: commits.bars, foot: perDay(commits) },
    { icon: "package", label: "近 30 天发布", note: change(releases.change), value: releases.total, bars: releases.bars, foot: [plain("累计 "), strong(num(data.releases)), plain(" 次发布")] },
    { icon: "star", label: "Star", note: starred.length === 3 && [plain("前 3 名占 "), strong(percent(1 - starParts[3] / data.stars))], value: data.stars, parts: starParts, foot: starred[0] && [plain(`${clip(starred[0].name, compact ? 90 : 120, { size: 12 })} `), strong(num(starred[0].stars))] },
  ];
  const perRow = compact ? 2 : 4;
  const inset = compact ? 12 : 15;
  const cells = columns(W, gap, Array(perRow).fill(1));
  figures.forEach((fig, i) => {
    const [x, w] = cells[i % perRow];
    const top = y + Math.floor(i / perRow) * (150 + gap);
    const inner = w - inset * 2;
    s.rect(x, top, w, 150, { r: RADIUS, stroke: "line" });
    s.icon(fig.icon, x + inset, top + 14, 14);
    s.text(x + inset + 19, top + 25.5, fig.label);
    if (fig.note) s.text(x + w - inset, top + 25.5, fig.note, { anchor: "end" });
    s.text(x + inset, top + 59, num(fig.value), { size: 25, weight: 600, color: "text", track: -0.02, max: inner });
    if (fig.bars) bars(s, fig.bars, x + inset, top + 111, inner, 36);
    else split(s, fig.parts, x + inset, top + 103, inner);
    if (fig.foot) s.text(x + inset, top + 133, fig.foot, { max: inner });
  });
  y += (figures.length / perRow) * (150 + gap);

  // 千丝
  const busiest = year.reduce((a, b) => (b.count > a.count ? b : a));
  const notes = [
    [plain("最忙 "), strong(date(busiest.date)), plain(`，${num(busiest.count)} 次贡献`)],
    [plain("365 天里 "), strong(String(year.filter((d) => d.count).length)), plain(" 天有贡献")],
    [plain("最长连续 "), strong(String(longestStreak(year))), plain(" 天")],
  ];
  const plot = compact ? 190 : 270;
  const rows = facts(s, 0, 0, W - pad * 2, notes, false);
  const height = 44 + plot + 34 + 22 + rows * 19;
  const top = well(s, 0, y, W, height, pad, "近一年的提交", compact ? "越宽提交越多" : "一缕是一个仓库，越宽提交越多");
  s.add(`<clipPath id="well"><rect y="${f(y)}" width="${W}" height="${f(height)}" rx="${RADIUS}"/></clipPath><g clip-path="url(#well)"><g transform="translate(0 ${f(top + 4)})">`);
  strands(s, data, { width: W, height: plot, count: compact ? 10 : 18, size: compact ? 11.5 : 13 });
  s.add("</g></g>");
  const weeks = data.dates.length / 7;
  monthTicks(data)
    .filter((_, i) => !compact || i % 2 === 0)
    .forEach(({ week, month }) => {
      const x = (week / (weeks - 1)) * W;
      if (x < W - 30) s.text(x, top + plot + 24, `${month}月`, { size: 11.5 });
    });
  facts(s, pad, top + plot + 34 + 20, W - pad * 2, notes);
  y += height + gap;

  const label = `${data.user.name}：${data.years[0].year} 年以来 ${num(total)} 次贡献，近 30 天 ${num(commits.total)} 次提交、${num(releases.total)} 次发布，共 ${num(data.stars)} 个 star`;
  return { label, svg: s.toString(W, y, label) };
}

/** 份额条：同一色相由深到浅，最后一段是其余。 */
function split(s, parts, x, y, width) {
  const shown = parts.filter((n) => n > 0);
  const total = sum(shown);
  const room = width - 2 * (shown.length - 1);
  let pen = x;
  shown.forEach((n, i) => {
    const w = Math.max(1, (n / total) * room);
    s.rect(pen, y, w, 8, { r: 2, fill: "data", opacity: [1, 0.7, 0.45, 0.25][i] });
    pen += w + 2;
  });
}

/** 一张代表作卡片。两张并排各占一半宽，中缝留在图里；紧凑版只留最要紧的信息。 */
export function card(data, index, theme, compact) {
  const { width: W, gap } = compact ? COMPACT : WIDE;
  const s = new Sheet(theme);
  const { name, summary } = data.featured[index];
  const repo = data.repos.find((r) => r.name === name);
  const w = (W - gap) / 2;
  const x = index % 2 ? gap / 2 : 0;
  const h = compact ? 132 : 136;
  const pad = compact ? 12 : 16;
  const inner = w - pad * 2;
  s.rect(x, 0, w, h, { r: 12, fill: "panel", stroke: "line" });

  const bold = { size: compact ? 13.5 : 15, weight: 600, color: "text" };
  if (compact) {
    s.name(x + pad, 25, name, inner, bold);
    wrap(summary ?? "", inner, 4, { size: 11.5 }).forEach((line, i) => s.text(x + pad, 45 + i * 17, line, { size: 11.5 }));
    const stars = 15 + s.text(x + w - pad, h - 12, num(repo.stars), { size: 11.5, weight: 500, color: "accent", anchor: "end" });
    s.icon("star", x + w - pad - stars, h - 21.5, 11, "accent");
    if (repo.language) {
      s.dot(x + pad + 4, h - 16, repo.color);
      s.name(x + pad + 14, h - 12, repo.language, inner - 14 - stars - 8, { size: 11.5 });
    }
  } else {
    const pill = s.pill(x + w - pad, 16, num(repo.stars), { icon: "star", color: "accent", tint: "accent", opacity: 0.09 });
    s.name(x + pad, 31, name, inner - pill - 10, bold);
    wrap(summary ?? "", inner, 2, { size: 13 }).forEach((line, i) => s.text(x + pad, 58 + i * 20.5, line, { size: 13 }));
    let pen = x + pad;
    if (repo.language) {
      s.dot(pen + 4, h - 23, repo.color);
      pen += 14 + s.text(pen + 14, h - 18.5, repo.language) + 12;
    }
    if (repo.latest) {
      s.icon("tag", pen, h - 29, 12);
      s.name(pen + 16, h - 18.5, repo.latest.tag, x + w - pad - 106 - 14 - pen - 16, {});
    }
    spark(s, data, repo, x + w - pad - 106, h - 16, 106, 14);
  }
  const label = `${name}${summary ? `：${summary}` : ""}（${num(repo.stars)} 个 star）`;
  return { label, svg: s.toString(W / 2, h + gap, label) };
}

export function details(data, theme, compact) {
  const { width: W, gap, pad } = compact ? COMPACT : WIDE;
  const s = new Sheet(theme);
  const active = data.repos.filter((r) => r.commits);
  let y = 0;

  const [left, right] = compact ? [[0, W], [0, W]] : columns(W, gap, [1, 1.9]);
  const langs = commitsByLanguage(data.repos, compact ? 5 : 6);
  const listed = active.slice(0, 9);
  const tall = 44 + 24 + 9 * 28.5 + 12;
  const langHeight = compact ? 44 + 84 + langs.length * 26 + 10 : tall;
  languages(s, langs, left[0], y, left[1], langHeight, pad);
  if (compact) y += langHeight + gap;
  const repoHeight = compact ? 44 + 24 + listed.length * 28.5 + 12 : tall;
  repositories(s, data, listed, active.length, right[0], y, right[1], repoHeight, pad, compact);
  y += repoHeight + gap;

  const [wide, narrow] = compact ? [[0, W], [0, W]] : columns(W, gap, [1.9, 1]);
  const years = data.years.slice(-10);
  const row = compact ? 16 : 20;
  const yearsHeight = Math.max(44 + years.length * row + 32, compact ? 0 : 234);
  history(s, years, wide[0], y, wide[1], yearsHeight, pad, row);
  if (compact) y += yearsHeight + gap;
  const hoursHeight = compact ? 220 : yearsHeight;
  clock(s, data.hours, narrow[0], y, narrow[1], hoursHeight, pad);
  y += hoursHeight;

  s.text(W, y + 24, compact ? `更新于 ${date(data.today)}。小柱图取平方根刻度` : `更新于 ${date(data.today)}。百分比与再之前 30 天相比，小柱图取平方根刻度`, { anchor: "end" });
  const label = `近一年 ${active.length} 个仓库有提交，共 ${data.repos.length} 个公开仓库；提交最多的语言是 ${langs.slice(0, 3).map((l) => l.name).join("、")}`;
  return { label, svg: s.toString(W, y + 32, label) };
}

function languages(s, langs, x, y, w, h, pad) {
  const top = well(s, x, y, w, h, pad, "语言", "按提交");
  const total = sum(langs.map((l) => l.commits));
  const r = 31;
  const around = 2 * Math.PI * r;
  const cx = x + pad + 38;
  const cy = top + 38;
  s.add(`<g transform="rotate(-90 ${f(cx)} ${f(cy)})" fill="none" stroke-width="10"><circle cx="${f(cx)}" cy="${f(cy)}" r="${r}" stroke="${s.color.raise}"/>`);
  let start = 0;
  for (const l of langs) {
    const length = (l.commits / total) * around;
    if (length > 1.5) s.add(`<circle cx="${f(cx)}" cy="${f(cy)}" r="${r}" stroke="${l.color ?? s.color.quiet}" stroke-dasharray="${f(length - 1.2)} ${f(around)}" stroke-dashoffset="${f(-start)}"/>`);
    start += length;
  }
  s.add("</g>");
  s.text(x + pad + 92, top + 36, num(total), { size: 22, weight: 600, color: "text", track: -0.02, max: w - pad * 2 - 92 });
  s.text(x + pad + 92, top + 56, `次提交${langs.length ? `，${langs[0].name} 最多` : ""}`, { max: w - pad * 2 - 92 });
  langs.forEach((l, i) => {
    const base = top + 84 + i * 26 + 17.5;
    s.dot(x + pad + 4, base - 4.5, l.color);
    s.name(x + pad + 16, base, l.name, w - pad * 2 - 130, { size: 13, color: "text" });
    s.text(x + w - pad - 52, base, num(l.commits), { size: 13, color: "text", anchor: "end" });
    s.text(x + w - pad, base, share(l.commits / total), { anchor: "end" });
  });
}

function repositories(s, data, listed, activeCount, x, y, w, h, pad, compact) {
  const top = well(s, x, y, w, h, pad, "仓库", `近一年 ${num(activeCount)} 个有提交，共 ${num(data.repos.length)} 个`);
  const total = sum(data.repos.map((r) => r.commits));
  const edge = x + w - pad;
  const sparkX = x + pad + 136;
  const at = compact ? { commits: edge - 92, share: edge - 46 } : { commits: edge - 110, share: edge - 52 };
  s.text(x + pad, top + 16, "名称");
  if (!compact) s.text(sparkX, top + 16, "每周");
  s.text(at.commits, top + 16, "提交", { anchor: "end" });
  s.text(at.share, top + 16, "占比", { anchor: "end" });
  s.text(edge, top + 16, "Star", { anchor: "end" });
  s.rect(x + pad, top + 24, w - pad * 2, 1, { fill: "line" });
  const room = (compact ? at.commits - 44 : sparkX - 8) - (x + pad + 16);
  listed.forEach((r, i) => {
    const base = top + 25 + i * 28.5 + 18.5;
    s.dot(x + pad + 4, base - 4.5, r.color);
    s.name(x + pad + 16, base, r.name, room, { size: 13, color: "text" });
    if (!compact) spark(s, data, r, sparkX, base + 2.5, 196, 14);
    s.text(at.commits, base, num(r.commits), { size: 13, color: "text", anchor: "end" });
    s.text(at.share, base, share(r.commits / total), { anchor: "end" });
    if (r.stars) s.text(edge, base, num(r.stars), { size: 13, anchor: "end" });
  });
}

/** 一行一年，一格一周：GitHub 自带的日历一次只显示一年，这里把历年放在一起。 */
function history(s, years, x, y, w, h, pad, row) {
  const top = well(s, x, y, w, h, pad, "历年活动");
  const weeks = years.map((v) => Array.from({ length: 53 }, (_, i) => (i * 7 < v.days.length ? sum(v.days.slice(i * 7, i * 7 + 7)) : null)));
  // 有贡献的周按四分位分档，少数极忙的周不会把其余压成一色
  const sorted = weeks.flat().filter(Boolean).sort((a, b) => a - b);
  const level = (n) => (n ? 1 + Math.min(3, Math.floor((sorted.indexOf(n) / sorted.length) * 4)) : 0);
  const look = [{ fill: "raise" }, { fill: "data", opacity: 0.25 }, { fill: "data", opacity: 0.45 }, { fill: "data", opacity: 0.7 }, { fill: "data" }];

  const edge = x + w - pad;
  s.text(edge, y + 26.5, "多", { anchor: "end" });
  look.forEach((style, i) => s.rect(edge - 18 - (5 - i) * 14 + 2, y + 17, 10, 10, { r: 2.5, ...style }));
  s.text(edge - 18 - 70 - 2, y + 26.5, "少", { anchor: "end" });

  const from = x + pad + 36;
  const step = (edge - 48 - from) / 53;
  const gap = row > 16 ? 1.8 : 1;
  years.forEach((v, i) => {
    const line = top + i * row;
    s.text(x + pad, line + row / 2 + 4, String(v.year), { size: 11.5 });
    weeks[i].forEach((n, k) => {
      const style = n === null ? { stroke: "line" } : look[level(n)];
      s.rect(from + k * step, line + 1, step - gap, row - 3, { r: row > 16 ? 2 : 1.2, ...style });
    });
    s.text(edge, line + row / 2 + 4, num(sum(v.days)), { size: 11.5, color: "text", anchor: "end" });
  });
  for (const month of [0, 3, 6, 9]) s.text(from + (month / 12) * 53 * step, top + years.length * row + 15, `${month + 1}月`, { size: 11.5 });
}

/** 24 小时柱图：最忙的一小时用强调色，最忙的连续九小时垫一层底。 */
function clock(s, hours, x, y, w, h, pad) {
  const top = well(s, x, y, w, h, pad, "一天中的时段", "近一年");
  const plot = h - 44 - 60;
  const step = (w - pad * 2) / 24;
  const peak = Math.max(1, ...hours);
  const busiest = hours.indexOf(Math.max(...hours));
  const span = busiestSpan(hours, 9);
  hours.forEach((n, hour) => {
    const left = x + pad + hour * step;
    if ((hour - span.from + 24) % 24 < 9) s.rect(left, top, step, plot, { fill: "data", opacity: 0.1 });
    const height = (n / peak) * plot * 0.94;
    if (n) s.rect(left + step * 0.19, top + plot - height, step * 0.62, height, { r: 2, fill: hour === busiest ? "accent" : "data" });
  });
  for (const hour of [0, 6, 12, 18]) s.text(x + pad + hour * step, top + plot + 18, `${hour}时`, { size: 11.5 });
  facts(s, x + pad, top + plot + 44, w - pad * 2, [
    [plain("最忙 "), strong(`${busiest} 时`)],
    [strong(`${span.from} 时到 ${span.to} 时`), plain(` 占 ${percent(span.share)}`)],
  ]);
}
