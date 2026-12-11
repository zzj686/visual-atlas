// 抓 Atlas of Visual Effects 全量 504 条（元数据 + 幻灯片图），全部落到本地
// 用法：node crawl.mjs
import fs from "node:fs";
import path from "node:path";

const BASE = "https://atlas.letz.ai";
const ROOT = "G:\\ai视觉参考库\\visual-atlas-sample\\styles";
const RAW = path.join(ROOT, "raw");
const FX = path.join(ROOT, "assets", "fx");
for (const d of [ROOT, RAW, FX]) fs.mkdirSync(d, { recursive: true });

const log = (...a) => console.log(...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 local-archive" } });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r;
    } catch (e) {
      if (i === tries - 1) throw e;
      await sleep(400 * (i + 1));
    }
  }
}

async function pool(items, n, fn) {
  let i = 0, done = 0;
  const workers = Array.from({ length: n }, async () => {
    while (i < items.length) {
      const idx = i++;
      try { await fn(items[idx], idx); } catch (e) { log("  ! " + items[idx] + " : " + e.message); }
      if (++done % 50 === 0) log(`  ${done}/${items.length}`);
    }
  });
  await Promise.all(workers);
}

/* ---------- 1. catalog ---------- */
log("== 1/3 catalog ==");
const effects = [];
let total = 0;
for (let off = 0; off < 1200; off += 100) {
  const r = await get(`${BASE}/api/public/atlas/catalog?limit=100&offset=${off}`);
  const j = await r.json();
  total = j.total || 0;
  if (!j.effects || !j.effects.length) break;
  effects.push(...j.effects);
  log(`  offset ${off} -> +${j.effects.length} (${effects.length}/${total})`);
  if (effects.length >= total) break;
}
fs.writeFileSync(path.join(ROOT, "catalog.json"), JSON.stringify({ total, effects }, null, 1), "utf8");
log(`  catalog entries: ${effects.length}`);

/* ---------- 2. resources ---------- */
log("== 2/3 effect resources ==");
const slugs = effects.map((e) => e.slug);
await pool(slugs, 8, async (slug) => {
  const dest = path.join(RAW, slug + ".json");
  if (fs.existsSync(dest) && fs.statSync(dest).size > 200) return;
  const r = await get(`${BASE}/api/public/atlas/effects/${slug}`);
  const txt = await r.text();
  fs.writeFileSync(dest, txt, "utf8");
});
const resCount = fs.readdirSync(RAW).filter((f) => f.endsWith(".json")).length;
log(`  resources on disk: ${resCount}`);

/* ---------- 3. slide images ---------- */
log("== 3/3 slide images ==");
const imgs = [];
for (const e of effects) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(RAW, e.slug + ".json"), "utf8"));
    const im = j.effect && j.effect.image;
    if (im) imgs.push({ slug: e.slug, image: im });
  } catch {}
}
log(`  images to fetch: ${imgs.length}`);
await pool(imgs, 8, async ({ image }) => {
  const clean = image.split("?")[0];
  const name = decodeURIComponent(clean.split("/").pop());
  const dest = path.join(FX, name);
  if (fs.existsSync(dest) && fs.statSync(dest).size > 1000) return;
  const url = /^https?:/i.test(image) ? clean : BASE + clean;
  const r = await get(url);
  const buf = Buffer.from(await r.arrayBuffer());
  fs.writeFileSync(dest, buf);
});
const files = fs.readdirSync(FX).filter((f) => f.endsWith(".webp"));
const mb = (files.reduce((s, f) => s + fs.statSync(path.join(FX, f)).size, 0) / 1048576).toFixed(1);
log(`  images on disk: ${files.length} (${mb} MB)`);
log("DONE");
