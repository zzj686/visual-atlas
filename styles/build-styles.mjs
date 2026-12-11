// 把 styles/raw/*.json + catalog.json 拆成两部分：
//   styles/styles-list.js      —— 列表用（卡面/搜索/筛选），首屏就加载
//   styles/detail/<ID>.json    —— 详情用（提示词、四段原文、版权…），点开某条才拉
// 用法：node build-styles.mjs [--full]   （--full 额外产出旧的 styles-full.js，一般不用）
import fs from "node:fs";
import path from "node:path";

const ROOT = "G:\\ai视觉参考库\\visual-atlas-sample\\styles";
const RAW = path.join(ROOT, "raw");
const DETAIL = path.join(ROOT, "detail");
const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, "catalog.json"), "utf8"));
const list = [];
const full = [];

fs.mkdirSync(DETAIL, { recursive: true });

for (const e of catalog.effects) {
  const p = path.join(RAW, e.slug + ".json");
  if (!fs.existsSync(p)) continue;
  let j;
  try { j = JSON.parse(fs.readFileSync(p, "utf8")); } catch { continue; }
  const fx = j.effect || {};
  const slide = fx.slide;
  // 原站的 slide 有 20 处重号（两条不同工艺撞到同一个编号），所以 id 用 slug 保证唯一，
  // H 开头的编号降级成给人看的 label
  const id = e.slug;
  const label = "H" + String(slide).padStart(3, "0");
  const body = (fx.body || []).map((b) => ({ label: b.label, text: b.text }));
  const gallery = (j.gallery || []).slice(0, 6).map((g) => ({
    title: g.title, artist: g.artist, license: g.license, page: g.page, note: g.note
  }));
  const localImg = (() => {
    if (!fx.image) return "";
    const name = decodeURIComponent(String(fx.image).split("?")[0].split("/").pop());
    // 原站有 3 条指向 wikimedia 的绝对地址，本地补齐时统一存成同名文件；
    // 动图（.gif）为了体积只留了首帧 png，这里按 stem 回退找一次
    const cands = [name, name.replace(/\.[^.]+$/, ".png"), name.replace(/\.[^.]+$/, ".webp")];
    for (const c of cands) {
      const fp = path.join(ROOT, "assets", "fx", c);
      if (fs.existsSync(fp)) return "styles/assets/fx/" + c;
    }
    return "";
  })();

  // 列表：只留卡面/搜索/筛选用得上的字段
  list.push({
    id,
    label,
    slug: e.slug,
    en: fx.title || e.title,
    kind: "style",
    src: "atlas",
    slide,
    era: e.era || fx.decade || "",
    decade: fx.decade || e.decade || "",
    cat: e.kind === "digital" ? "machine" : "historical",
    catLabel: e.kind === "digital" ? "机器成像" : "历史工艺",
    image: localImg,
    // 搜索结果要能搜到内容，放一小段摘要就够，全文走详情
    intro: (fx.caption || "").slice(0, 160)
  });

  const detail = {
    id,
    caption: fx.caption || "",
    credit: fx.credit || "",
    prompt: j.prompt || "",
    body,
    highlights: fx.highlights || [],
    font: fx.font || "",
    sourceUrl: fx.sourceUrl || "",
    distinction: fx.distinction || "",
    aftermath: fx.aftermath || "",
    gallery
  };
  fs.writeFileSync(path.join(DETAIL, id + ".json"), JSON.stringify(detail), "utf8");

  full.push({ ...list[list.length - 1], ...detail });
}

list.sort((a, b) => a.slide - b.slide);
full.sort((a, b) => a.slide - b.slide);

const head = "/* 自动生成，别手改（node build-styles.mjs）\n" +
  "   数据来源 atlas.letz.ai；图片在 styles/assets/fx/，版权归原收藏机构/片方 */\n";

fs.writeFileSync(path.join(ROOT, "styles-list.js"),
  head + "window.ATLAS_STYLES = " + JSON.stringify(list) + ";\n", "utf8");

if (process.argv.includes("--full")) {
  fs.writeFileSync(path.join(ROOT, "styles-full.js"),
    head + "window.ATLAS_STYLES_FULL = " + JSON.stringify(full) + ";\n", "utf8");
}

const kb = (p) => (fs.statSync(p).size / 1024).toFixed(0);
const detailBytes = fs.readdirSync(DETAIL).reduce((s, f) => s + fs.statSync(path.join(DETAIL, f)).size, 0);
console.log(`styles: ${list.length}`);
console.log(`styles-list.js  ${kb(path.join(ROOT, "styles-list.js"))} KB`);
console.log(`detail/*.json   ${fs.readdirSync(DETAIL).length} 个，合计 ${(detailBytes / 1024 / 1024).toFixed(2)} MB，单条均值 ${(detailBytes / list.length / 1024).toFixed(1)} KB`);
console.log(`with image ${list.filter((x) => x.image).length}`);
