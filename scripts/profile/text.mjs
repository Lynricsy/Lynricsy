/**
 * 文字排版：量宽、断行，并把字形转成轮廓。
 *
 * README 里的 SVG 按图片加载，用不了网页字体，访客机器上有什么中文字体也不确定。
 * 直接输出轮廓，所有人看到的字形与宽度都一致。
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import * as fontkit from "fontkit";

const { resolve } = createRequire(import.meta.url);
/** 依次查找，前一个没有的字由后一个补。 */
const FACES = {
  ui: ["@fontsource/geist", "@fontsource/noto-sans-sc"],
  display: ["@fontsource/cactus-classical-serif", "@fontsource/noto-sans-sc"],
};

const families = new Map();
/** 一个字重被拆成许多分片，只在用到时才读对应的那一片。 */
function family(pkg, weight) {
  const key = `${pkg}/${weight}`;
  if (!families.has(key)) {
    const css = resolve(`${pkg}/${weight}.css`);
    const slices = [...readFileSync(css, "utf8").matchAll(/@font-face\s*{[^}]*}/g)].map(([rule], index) => ({
      // 编号只取决于字体本身，每天生成的文件差异才小
      id: `${pkg.split("/")[1][0]}${weight / 100}${index.toString(36)}`,
      file: path.join(path.dirname(css), rule.match(/files\/[^)'"]+\.woff2/)[0]),
      ranges: rule.match(/unicode-range:\s*([^;}]+)/)[1].split(",").map((part) => {
        const [from, to = from] = part.trim().slice(2).split("-").map((h) => parseInt(h, 16));
        return [from, to];
      }),
    }));
    families.set(key, slices);
  }
  return families.get(key);
}

const found = new Map();
function fontFor(char, face, weight) {
  const key = `${face}/${weight}/${char}`;
  if (!found.has(key)) found.set(key, lookup(char.codePointAt(0), face, weight));
  return found.get(key);
}

function lookup(code, face, weight) {
  for (const pkg of FACES[face]) {
    for (const slice of family(pkg, weight)) {
      if (!slice.ranges.some(([from, to]) => code >= from && code <= to)) continue;
      slice.font ??= fontkit.create(readFileSync(slice.file));
      if (slice.font.hasGlyphForCodePoint(code)) return slice;
    }
  }
  return null; // 表情等没有字形的字符直接略过
}

/** 排成一行：返回总宽，以及每段同字体的字形与位置（字体单位）。 */
export function shape(text, { size, weight = 400, face = "ui", track = 0 }) {
  const runs = [];
  for (const char of text) {
    const slice = fontFor(char, face, weight);
    if (!slice) continue;
    if (runs.at(-1)?.slice === slice) runs.at(-1).text += char;
    else runs.push({ slice, text: char });
  }
  let width = 0;
  const shaped = runs.map((run) => {
    const { font, id } = run.slice;
    const scale = size / font.unitsPerEm;
    const { glyphs, positions } = font.layout(run.text, ["tnum"]);
    const x = width;
    let pen = 0;
    const placed = glyphs.map((glyph, i) => {
      const at = pen + positions[i].xOffset;
      pen += positions[i].xAdvance + (track * size) / scale;
      return { id: `${id}_${glyph.id.toString(36)}`, glyph, x: at };
    });
    width += pen * scale;
    return { x, scale, glyphs: placed };
  });
  return { width, runs: shaped };
}

export const measure = (text, style) => shape(text, style).width;

/** 放不下时省略中段，保留能区分彼此的结尾。 */
export function clip(text, max, style) {
  if (measure(text, style) <= max) return text;
  const chars = [...text];
  for (let keep = chars.length - 6; keep > 0; keep--) {
    const short = `${chars.slice(0, keep).join("")}…${chars.slice(-4).join("")}`;
    if (measure(short, style) <= max) return short;
  }
  return `${chars[0]}…`;
}

const CLOSING = /^[，。；：、！？）》」』”’,.;:!?)\]}…]/;

/** 断成不超过 max 宽的行；超出 limit 行时退到最近的标点收尾，没有标点才用省略号。 */
export function wrap(text, max, limit, style) {
  const fits = (s) => measure(s, style) <= max;
  const lines = [];
  let line = "";
  // 西文按词，中日韩按字
  for (const token of text.match(/\s+|[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f“”‘’…]|[^\s\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f“”‘’…]+/g) ?? []) {
    for (const piece of fits(token) ? [token] : token) {
      if (fits(line + piece.trimEnd())) {
        line += piece;
        continue;
      }
      // 行首不放收尾标点：把上一个字一起带下来
      const carry = CLOSING.test(piece) ? [...line.trimEnd()].at(-1) : "";
      lines.push(line.trimEnd().slice(0, carry ? -carry.length : undefined));
      line = (carry + piece).trimStart();
    }
  }
  if (line.trim()) lines.push(line.trimEnd());
  if (lines.length <= limit) return lines;

  const kept = lines.slice(0, limit);
  const whole = kept.join("\n");
  const stop = Math.max(...["，", "。", "；", "、"].map((c) => whole.lastIndexOf(c)));
  if (stop > whole.length * 0.4) return `${whole.slice(0, stop)}。`.split("\n");
  while (!fits(`${kept[limit - 1]}…`)) kept[limit - 1] = [...kept[limit - 1]].slice(0, -1).join("");
  kept[limit - 1] += "…";
  return kept;
}
