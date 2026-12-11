/* 把 504 条风格卡的「图片主色 + 原文关键词」折算成混搭台能用的 token。
   输入：styles/palette.json（Pillow 抽的色板）、styles/raw/*.json（原文）、styles/styles-full.js（成品卡）
   输出：styles/tokens-full.js → window.ATLAS_TOKENS_FULL

   规则不是随便拍脑袋，三条来源：
   1. 颜色全部来自原图（bg / surface / ink / line / accent），所以 token 一上骨架就是这张图的调子；
   2. 材质（颗粒、扫描线、网点、网格）从原文正文里找关键词；
   3. 字体与节奏从年代 + 正文推：越早越"重衬线 / 慢"，越晚越"无衬线 / 快"。 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const P = JSON.parse(fs.readFileSync(path.join(ROOT, "palette.json"), "utf8"));

// styles-list.js 里是 window.ATLAS_STYLES = [...]; 详情（提示词/正文）在 detail/<id>.json
const listSrc = fs.readFileSync(path.join(ROOT, "styles-list.js"), "utf8");
const LIST = JSON.parse(listSrc.slice(listSrc.indexOf("["), listSrc.lastIndexOf("]") + 1));
const FULL = LIST.map((it) => {
  const p = path.join(ROOT, "detail", it.id + ".json");
  if (!fs.existsSync(p)) return it;
  try { return { ...it, ...JSON.parse(fs.readFileSync(p, "utf8")) }; } catch { return it; }
});

const has = (txt, ...words) => words.some(w => txt.includes(w));

function pickTexture(txt, pal) {
  const t = { grain: 0.06, grid: 0, scanline: 0 };
  if (has(txt, "grain", "grainy", "noise", "speckle", "dust", "film")) t.grain = 0.18;
  if (has(txt, "halftone", "dot pattern", "dots", "stipple", "ben-day", "screen")) t.grain = Math.max(t.grain, 0.1);
  if (has(txt, "scanline", "crt", "television", "video", "raster", "monitor")) t.scanline = 0.3;
  if (has(txt, "grid", "graph paper", "ruled", "wireframe", "mesh")) t.grid = 26;
  if (has(txt, "haze", "hazy", "soft focus", "mist", "fog", "gauze", "diffusion")) t.grain = Math.max(t.grain, 0.12);
  // 极亮的老照片（蛋白印相那种）加一点点颗粒，别让大面积留白太干净
  if (pal.luma > 0.72) t.grain = Math.max(t.grain, 0.1);
  return t;
}

function pickType(txt, era, pal) {
  const y = parseInt(era, 10) || 1950;
  let family = "ui-sans-serif", weight = 600, tracking = 0;
  if (has(txt, "serif", "roman", "didone", "engraving", "letterpress", "book", "title card", "caption", "typographic")) {
    family = "Georgia, 'Times New Roman', serif"; weight = 600;
  }
  if (has(txt, "monospace", "monospaced", "typewriter", "teletype", "terminal", "punch card", "linotype", "barcode")) {
    family = "ui-monospace, SFMono-Regular, monospace"; weight = 600; tracking = 0.02;
  }
  if (has(txt, "handwritten", "hand-lettered", "script lettering", "brush lettering",
             "calligraphy", "chalk lettering", "sign painting")) {
    family = "'Segoe Script', 'Brush Script MT', cursive"; weight = 500;
  }
  if (has(txt, "display", "poster", "headline", "bold", "sans")) weight = 700;
  // 1900 年前的片子，标题字默认按衬线/字模走，比无衬线更像那个年代
  if (y < 1900 && family === "ui-sans-serif") {
    family = "Georgia, 'Times New Roman', serif"; weight = 600; tracking = 0.03;
  }
  if (y < 1900) { weight = Math.max(600, weight - 0); tracking = 0.03; }
  if (y > 1960 && family === "ui-sans-serif") { weight = 700; tracking = -0.01; }
  if (pal.luma < 0.3) weight = Math.min(800, weight + 100);   // 深底上细字会糊
  return { family, weight, tracking };
}

function pickTempo(era, txt) {
  const y = parseInt(era, 10) || 1950;
  if (has(txt, "strobe", "flicker", "rapid", "fast", "motion", "speed", "cut")) return "fast";
  if (has(txt, "dissolve", "slow", "long exposure", "time-lapse", "exposure")) return "slow";
  if (y < 1890) return "slow";
  if (y > 1960) return "fast";
  return "medium";
}

const PREF = ["stagger", "splitflap", "halftone", "typewriter"];

function uniqAccents(list) {
  const out = [];
  for (const c of list) if (!out.includes(c)) out.push(c);
  const seeds = ["#7C8EA6", "#C4B3A4", "#8FA396"];
  let i = 0;
  while (out.length < 4) out.push(seeds[i++ % seeds.length]);
  return out.slice(0, 4);
}

const tokens = [];
for (const it of FULL) {
  const key = (it.image || "").split("/").pop().replace(/\.\w+$/, "");
  const pal = P[key];
  if (!pal) continue;
  const txt = [
    it.prompt, it.caption, it.credit, it.en, it.slug,
    ...(it.body || []).map(b => b.text),
    ...(it.highlights || []),
    it.distinction, it.aftermath
  ].filter(Boolean).join(" ").toLowerCase();

  const luma = pal.luma;
  const lz = luma < 0.28 ? "L4" : luma < 0.44 ? "L3" : luma < 0.6 ? "L2" : "L1";
  const texture = pickTexture(txt, pal);
  const type = pickType(txt, it.era, pal);
  const tempo = pickTempo(it.era, txt);

  // 发光：深底 + 高彩度才给光，浅底老照片一律 0，否则整张糊掉
  const glow = luma < 0.34 ? Math.round(8 + pal.sat * 26) : Math.round(Math.max(0, pal.sat * 10 - 2));
  const vignette = Math.round((0.16 + (1 - luma) * 0.42) * 100) / 100;
  const keyLight = Math.round((0.35 + pal.sat * 0.7) * 100) / 100;

  const seed = [...it.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0;
  const prefers = [PREF[seed % 4], PREF[(seed >> 3) % 4]].filter((v, i, a) => a.indexOf(v) === i);

  tokens.push({
    id: it.id,
    zh: "",
    en: it.en,
    family: "style",
    src: "atlas",
    cat: it.cat,
    catLabel: it.catLabel + (it.era ? " · " + it.era : ""),
    lz,
    prompt: it.prompt || "",
    palette: {
      bg: pal.bg, surface: pal.surface, ink: pal.ink, line: pal.line,
      accent: uniqAccents(pal.accent)
    },
    light: { glow, vignette, key: keyLight },
    texture,
    type,
    affinity: { tempo, prefers },
    intro: (it.caption || (it.body && it.body[0] && it.body[0].text) || it.en || "").slice(0, 80),
    image: it.image || ""
  });
}

const out = "window.ATLAS_TOKENS_FULL = " + JSON.stringify(tokens) + ";\n";
fs.writeFileSync(path.join(ROOT, "tokens-full.js"), out, "utf8");

const kb = (Buffer.byteLength(out) / 1024).toFixed(0);
const byTempo = tokens.reduce((m, t) => (m[t.affinity.tempo] = (m[t.affinity.tempo] || 0) + 1, m), {});
console.log(`tokens-full: ${tokens.length} 条  ${kb} KB`);
console.log("tempo:", JSON.stringify(byTempo));
console.log("sample:", JSON.stringify({ ...tokens[0], intro: tokens[0].intro.slice(0, 40) }));
