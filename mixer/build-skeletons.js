/* 阶段 1 · 把 skeletons.json + catalog.json 合成前端可直接加载的 skeletons.js
   产出：window.ATLAS_SKELETONS = { list: [ ...264 条 ], byId: {...}, meta: { sum } }
   每条 = { id, pack, cell, no, zh, en, cat, catLabel, ask, summary, W, H, cycle, tracks, colorRole, colors, stats, confidence }
   运行：node build-skeletons.js */
const fs = require("fs");
const path = require("path");

const here = __dirname;
const root = path.resolve(here, "..");

const sk = JSON.parse(fs.readFileSync(path.join(here, "skeletons.json"), "utf8"));
const cat = JSON.parse(fs.readFileSync(path.join(root, "catalog.json"), "utf8"));

const byPack = new Map();
for (const e of cat.elements) {
  if (!byPack.has(e.pack)) byPack.set(e.pack, []);
  byPack.get(e.pack).push(e);
}
for (const [k, arr] of byPack) arr.sort((a, b) => Number(a.no) - Number(b.no));

const packTitle = new Map(cat.packs.map(p => [p.pack, p.title]));

const list = [];
for (const r of sk.rows) {
  const arr = byPack.get(r.pack) || [];
  const el = arr[Number(r.cell)] || null;
  const zh = el && el.name ? (el.name["zh-Hans"] || el.name.en || "") : "";
  const en = el && el.name ? (el.name.en || "") : "";
  list.push({
    id: `${r.pack}#${r.cell}`,
    pack: r.pack,
    cell: r.cell,
    no: el ? el.no : "",
    zh: zh || `${r.pack} ${r.cell}`,
    en,
    cat: r.pack,
    catLabel: packTitle.get(r.pack) ? (packTitle.get(r.pack)["zh-Hans"] || packTitle.get(r.pack).en) : r.pack,
    ask: el && el.ask ? (el.ask["zh-Hans"] || el.ask.en || "") : "",
    summary: el && el.summary ? (el.summary["zh-Hans"] || el.summary.en || "") : "",
    W: r.W, H: r.H, cycle: r.cycle,
    tracks: r.tracks,
    masks: r.masks || [],
    colorRole: r.colorRole,
    colors: r.colors,
    stats: r.stats,
    confidence: r.report ? r.report.confidence : "",
    lost: r.report ? r.report.lost : []
  });
}

const payload = { meta: sk.sum, list };

/* 单文件版（给脚本/离线分析用） */
const js = "window.ATLAS_SKELETONS=" + JSON.stringify(payload) + ";\n";
const out = path.join(here, "skeletons.js");
fs.writeFileSync(out, js, "utf8");

/* 拆分版：索引（轻）+ 每个包一份轨道（按需 <script> 注入）
   264 条全塞一个 12.6MB 文件会让侧栏预览首屏很重，拆开后首屏只有几十 KB。 */
const idxDir = path.join(here, "sk");
if (!fs.existsSync(idxDir)) fs.mkdirSync(idxDir);

const packsInUse = [...new Set(list.map(m => m.pack))];
const indexList = list.map(m => ({
  id: m.id, pack: m.pack, cell: m.cell, no: m.no, zh: m.zh, en: m.en,
  cat: m.cat, catLabel: m.catLabel, ask: m.ask, summary: m.summary,
  W: m.W, H: m.H, cycle: m.cycle, confidence: m.confidence,
  nTracks: m.tracks.length, colors: m.colors, lost: m.lost
}));
fs.writeFileSync(path.join(idxDir, "index.js"),
  "window.ATLAS_SKELETONS_INDEX=" + JSON.stringify({ meta: sk.sum, list: indexList }) + ";\n", "utf8");

let packFiles = [];
for (const p of packsInUse) {
  const rows = list.filter(m => m.pack === p);
  const body = {};
  rows.forEach(m => { body[m.id] = { W: m.W, H: m.H, cycle: m.cycle, tracks: m.tracks, masks: m.masks, colorRole: m.colorRole, colors: m.colors }; });
  const f = path.join(idxDir, "pack-" + p + ".js");
  fs.writeFileSync(f, "window.ATLAS_SK_PACKS=window.ATLAS_SK_PACKS||{};window.ATLAS_SK_PACKS[" +
    JSON.stringify(p) + "]=" + JSON.stringify(body) + ";\n", "utf8");
  packFiles.push({ p, mb: +(fs.statSync(f).size / 1048576).toFixed(2), n: rows.length });
}

const byConf = {};
const byPackN = {};
let tracks = 0;
for (const m of list) {
  byConf[m.confidence] = (byConf[m.confidence] || 0) + 1;
  byPackN[m.pack] = (byPackN[m.pack] || 0) + 1;
  tracks += m.tracks.length;
}
console.log(JSON.stringify({
  out,
  mb: +(fs.statSync(out).size / 1048576).toFixed(2),
  indexKB: +(fs.statSync(path.join(idxDir, "index.js")).size / 1024).toFixed(1),
  packFiles,
  n: list.length,
  tracks,
  byConf,
  packs: Object.keys(byPackN).length,
  missingName: list.filter(m => !m.en).length,
  sample: list.slice(0, 3).map(m => ({ id: m.id, zh: m.zh, en: m.en, tracks: m.tracks.length, conf: m.confidence }))
}, null, 1));
