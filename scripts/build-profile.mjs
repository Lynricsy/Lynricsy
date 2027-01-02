#!/usr/bin/env node
/**
 * 个人主页生成器：抓取事实 → 画“用量页” → 更新 README。
 *
 * 设计取舍：
 *   - README 只引用本仓库自产的图，不依赖任何第三方卡片服务，杜绝破图。
 *   - 不写死任何仓库：手写的项目清单会腐烂，换方向时没人回来改。
 *   - GitHub 把 SVG 当图片显示，图里的链接点不了；代表作因此各自成图，外面包链接。
 *   - 全部画完才动磁盘，任何一步失败都非零退出：宁可保留上一次的成品，也不提交残缺的。
 *
 * 用法：GITHUB_TOKEN=... npm run build
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fetchProfile } from "./profile/github.mjs";
import { escape } from "./profile/sheet.mjs";
import { card, details, overview } from "./profile/usage.mjs";

const LOGIN = process.env.PROFILE_LOGIN ?? "Lynricsy";
const TOKEN = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
const ASSETS = "assets";
const ROOT = new URL("../", import.meta.url);

if (!TOKEN) {
  console.error("缺少 GITHUB_TOKEN（本地可用：GITHUB_TOKEN=$(gh auth token) npm run build）");
  process.exit(1);
}

const data = await fetchProfile(LOGIN, TOKEN);
const files = new Map();

/** 画出一块的四个版本，返回引用它们的 <picture>。 */
function picture(name, width, draw) {
  const file = (theme, compact) => {
    const path = `${ASSETS}/${name}${compact ? "-compact" : ""}-${theme}.svg`;
    const { svg, label } = draw(theme, compact);
    files.set(path, svg);
    return { path, label };
  };
  const narrow = "(max-width: 1099px)";
  const light = file("light", false);
  // 顺序不能换：用户在 GitHub 里固定深色主题时，它会让第一个深色源无条件生效，
  // 宽版排在前面，电脑上才不会显示成紧凑版
  return [
    "<picture",
    `><source media="(min-width: 1100px) and (prefers-color-scheme: dark)" srcset="${file("dark", false).path}"`,
    `><source media="${narrow} and (prefers-color-scheme: dark)" srcset="${file("dark", true).path}"`,
    `><source media="${narrow}" srcset="${file("light", true).path}"`,
    `><img src="${light.path}" width="${width}" align="top" alt="${escape(light.label)}"`,
    "></picture>",
  ].join("\n");
}

// 两张半宽的图要并排，标签之间不能有空白，所以换行都放在标签内部
const blocks = [
  picture("overview", "100%", (theme, compact) => overview(data, theme, compact)),
  ...data.featured.map(({ name }, i) => {
    const { url } = data.repos.find((r) => r.name === name);
    return `<a href="${url}"\n>${picture(`featured-${i + 1}`, "50%", (theme, compact) => card(data, i, theme, compact))}</a>`;
  }),
  picture("details", "100%", (theme, compact) => details(data, theme, compact)),
];

const readme = await readFile(new URL("README.md", ROOT), "utf8");
const block = /(<!--START:profile-->\n)[\s\S]*(\n<!--END:profile-->)/;
if (!block.test(readme)) throw new Error("README 缺少 profile 标记");
const updated = readme.replace(block, (_, start, end) => `${start}<p>${blocks.join("")}</p>${end}`);

// 整个目录都是产物：先清空，代表作变少时不留旧图
await rm(new URL(`${ASSETS}/`, ROOT), { recursive: true, force: true });
await mkdir(new URL(`${ASSETS}/`, ROOT));
await Promise.all([...files].map(([path, svg]) => writeFile(new URL(path, ROOT), svg)));
await writeFile(new URL("README.md", ROOT), updated);

const size = [...files.values()].reduce((n, svg) => n + Buffer.byteLength(svg), 0);
console.log(`已生成 ${files.size} 张图（${Math.round(size / 1024)} KB）| 仓库 ${data.repos.length} | star ${data.stars} | 发布 ${data.releases} | 代表作 ${data.featured.map((r) => r.name).join("、")}`);
