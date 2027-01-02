/** 主图“千丝”：一缕是一个仓库，越宽那周提交越多；大缕是头发的蓝紫，小缕是丝带的红。 */
import { f } from "./sheet.mjs";
import { sum, weekCount, weekly } from "./stats.mjs";
import { measure } from "./text.mjs";

export function strands(sheet, data, { width, height, count, size }) {
  const gap = 3.3; // 相邻发丝的间距
  const n = weekCount(data);
  const shown = data.repos.filter((r) => r.commits).slice(0, count);
  const layers = shown.map((r, i) => ({
    name: r.name,
    width: smooth(weekly(data, r)).map(Math.sqrt),
    tint: i / Math.max(1, shown.length - 1),
  }));
  const totals = Array.from({ length: n }, (_, w) => sum(layers.map((l) => l.width[w])));
  const unit = height / Math.max(1, ...totals);
  // 最忙的在中间，向两侧排开
  const ordered = layers.reduce((list, l, i) => (i % 2 ? [l, ...list] : [...list, l]), []);
  const x = (w) => (w / (n - 1)) * width;
  const offset = totals.map((v) => height / 2 - (v * unit) / 2);

  const bands = ordered.map((l) => {
    const upper = [...offset];
    const thick = l.width.map((v) => v * unit);
    thick.forEach((v, w) => (offset[w] += v));
    const color = mix(sheet.color.data, sheet.color.accent, l.tint);
    const edge = `M${flow(upper.map((v, w) => [x(w), v]))}L${flow(upper.map((v, w) => [x(w), v + thick[w]]).reverse())}Z`;
    // 发丝按二分次序加入：这一缕变窄时，多出来的发丝自然收尾，不会挤成一团
    const hairs = Array.from({ length: Math.max(1, Math.floor(Math.max(...thick) / gap)) }, (_, k) => {
      const at = bisect(k + 1);
      const runs = [[]];
      thick.forEach((v, w) => {
        if (k === 0 || v >= (k + 1) * gap) runs.at(-1).push([x(w), upper[w] + v * at]);
        else if (runs.at(-1).length) runs.push([]);
      });
      return runs.filter((r) => r.length > 1).map((r) => `M${flow(r)}`).join("");
    }).join("");
    sheet.add(`<path d="${edge}" fill="${color}" opacity=".13"/><path d="${hairs}" fill="none" stroke="${color}" stroke-width=".7" stroke-linecap="round"/>`);
    return { name: l.name, upper, thick, widest: Math.max(...thick) };
  });

  // 标签只放在装得下、又不压到别的标签的位置，从最宽的一缕开始
  const placed = [];
  for (const b of bands.sort((p, q) => q.widest - p.widest)) {
    const half = measure(b.name, { size }) / 2 + 9;
    const spot = b.thick
      .map((v, w) => ({ v, x: Math.min(width - half, Math.max(half, x(w))), y: b.upper[w] + v / 2, half }))
      .filter((s) => s.v > size + 1)
      .sort((p, q) => q.v - p.v)
      .find((s) => placed.every((o) => Math.abs(o.x - s.x) > o.half + half || Math.abs(o.y - s.y) > size + 3));
    if (!spot) continue;
    placed.push(spot);
    sheet.text(spot.x, spot.y + size * 0.35, b.name, { size, color: "text", anchor: "middle", halo: "well" });
  }
}

/** 九周高斯平滑，让发丝连贯。 */
function smooth(values) {
  const reach = 4;
  return values.map((_, i) => {
    let total = 0;
    let weight = 0;
    for (let j = Math.max(0, i - reach); j <= Math.min(values.length - 1, i + reach); j++) {
      const g = Math.exp(-((j - i) ** 2) / 4.5);
      total += values[j] * g;
      weight += g;
    }
    return total / weight;
  });
}

/** 1/2、1/4、3/4、1/8……，前 k 个始终大致均匀。 */
function bisect(k) {
  let value = 0;
  for (let step = 0.5; k; k >>= 1, step /= 2) if (k & 1) value += step;
  return value;
}

/** 过各点的平滑曲线（Catmull-Rom），省略开头的 M / L。 */
function flow(points) {
  let d = points[0].map(f).join();
  for (let i = 0; i < points.length - 1; i++) {
    const b = points[i];
    const c = points[i + 1];
    const a = points[i - 1] ?? b;
    const e = points[i + 2] ?? c;
    d += `C${[b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6, ...c].map(f).join()}`;
  }
  return d;
}

/** 在 OKLab 里混色，中间色不发灰；t 为 0 时是 from。 */
function mix(from, to, t) {
  const a = toLab(from);
  const b = toLab(to);
  return toHex(a.map((v, i) => v + (b[i] - v) * t));
}

function toLab(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

function toHex([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return `#${rgb
    .map((c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055))
    .map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, "0"))
    .join("")}`;
}
