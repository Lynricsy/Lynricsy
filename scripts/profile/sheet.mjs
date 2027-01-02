/** 一张 SVG：主题色、图形与文字的最小画笔。 */
import { clip, measure, shape } from "./text.mjs";

/** 蓝紫来自头像的头发，画数据；红来自丝带，只标重点。底色透明，直接落在 GitHub 页面上。 */
export const THEMES = {
  light: { text: "#211f2e", muted: "#625f73", line: "#e1e1ea", well: "#f7f7f9", panel: "#fefefe", raise: "#ececf3", quiet: "#d3d4dc", data: "#5b65a3", accent: "#a8243b" },
  dark: { text: "#f0f0f8", muted: "#9a9bb0", line: "#2b2e3b", well: "#161920", panel: "#171922", raise: "#232633", quiet: "#3b3f4d", data: "#a9b2e8", accent: "#ee6f86" },
};

/** Lucide 图标（ISC 许可），24×24 线框。 */
const ICONS = {
  activity: '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>',
  commit: '<circle cx="12" cy="12" r="3"/><path d="M3 12h6M15 12h6"/>',
  package: '<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73zM12 22V12M3.29 7 12 12l8.71-5M7.5 4.27l9 5.15"/>',
  star: '<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.12 2.12 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.12 2.12 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.12 2.12 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.12 2.12 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.12 2.12 0 0 0 1.597-1.16z"/>',
  tag: '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".6"/>',
};

/** 坐标保留一位小数已经够细，能明显减小文件。 */
export const f = (n) => Math.round(n * 10) / 10;

export class Sheet {
  #glyphs = new Map();
  #body = [];

  constructor(theme) {
    this.color = THEMES[theme];
  }

  add(markup) {
    this.#body.push(markup);
  }

  rect(x, y, w, h, { r = 0, fill, stroke, opacity } = {}) {
    // 描边画在内侧，外沿正好落在 w × h
    const inset = stroke ? 0.5 : 0;
    this.add(`<rect x="${f(x + inset)}" y="${f(y + inset)}" width="${f(w - inset * 2)}" height="${f(h - inset * 2)}"${r ? ` rx="${f(Math.max(0, r - inset))}"` : ""} fill="${this.#paint(fill)}"${stroke ? ` stroke="${this.#paint(stroke)}"` : ""}${opacity ? ` opacity="${opacity}"` : ""}/>`);
  }

  dot(x, y, color) {
    this.add(`<circle cx="${f(x)}" cy="${f(y)}" r="4" fill="${color ?? this.color.muted}"/>`);
  }

  icon(name, x, y, size, color = "muted") {
    this.add(`<g transform="translate(${f(x)} ${f(y)}) scale(${size / 24})" fill="none" stroke="${this.#paint(color)}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</g>`);
  }

  /**
   * 在基线 y 处写一行，返回宽度。value 是字符串，或 [文字, 是否加重] 的数组。
   * max 之内放不下时整行等比缩小；要省略的名字请先用 clip。
   */
  text(x, y, value, { size = 12, weight = 400, color = "muted", anchor = "start", face, track, max = Infinity, halo } = {}) {
    const spans = (typeof value === "string" ? [[value, false]] : value).map(([text, strong]) => ({
      text, style: { size, weight: strong ? 500 : weight, face, track }, fill: this.#paint(strong ? "text" : color),
    }));
    const natural = spans.reduce((w, s) => w + measure(s.text, s.style), 0);
    const ratio = Math.min(1, max / natural);
    const width = natural * ratio;
    let pen = x - { start: 0, middle: width / 2, end: width }[anchor];
    for (const { text, style, fill } of spans) {
      const line = shape(text, { ...style, size: size * ratio });
      for (const run of line.runs) {
        const uses = run.glyphs
          .filter(({ id, glyph }) => this.#define(id, glyph))
          .map(({ id, x }) => [id, Math.round(x)])
          .map(([id, at]) => `<use href="#${id}"${at ? ` x="${at}"` : ""}/>`)
          .join("");
        if (!uses) continue;
        const scale = Number(run.scale.toPrecision(4));
        const open = `<g transform="translate(${f(pen + run.x)} ${f(y)}) scale(${scale} ${-scale})"`;
        if (halo) this.add(`${open} fill="none" stroke="${this.#paint(halo)}" stroke-width="${Math.round(4 / scale)}" stroke-linejoin="round">${uses}</g>`);
        this.add(`${open} fill="${fill}">${uses}</g>`);
      }
      pen += line.width;
    }
    return width;
  }

  /** 仓库名、版本号这类名字：放不下时省略中段。 */
  name(x, y, value, max, options) {
    return this.text(x, y, clip(value, max, { size: 12, ...options }), options);
  }

  /** 右缘在 right 的标签，返回它的宽度。 */
  pill(right, y, value, { icon, color = "muted", tint = "raise", opacity } = {}) {
    const style = { size: 11.5, weight: 500, color };
    const lead = icon ? 15 : 0;
    const width = measure(value, style) + lead + 12;
    this.rect(right - width, y, width, 20, { r: 6, fill: tint, opacity });
    if (icon) this.icon(icon, right - width + 6, y + 4.5, 11, color);
    this.text(right - width + 6 + lead, y + 14.1, value, style);
    return width;
  }

  toString(width, height, label) {
    const defs = [...this.#glyphs].filter(([, d]) => d).map(([id, d]) => `<path id="${id}" d="${d}"/>`).join("");
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${f(width)}" height="${f(height)}" viewBox="0 0 ${f(width)} ${f(height)}" role="img"><title>${escape(label)}</title><defs>${defs}</defs>${this.#body.join("")}</svg>\n`;
  }

  #paint(name = "none") {
    return this.color[name] ?? name;
  }

  /** 每个字形只存一份，文中引用；返回它有没有轮廓（空格没有）。 */
  #define(id, glyph) {
    if (!this.#glyphs.has(id)) this.#glyphs.set(id, glyph.path.toSVG());
    return this.#glyphs.get(id) !== "";
  }
}

export const escape = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
