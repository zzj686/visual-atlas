import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const RAW = path.join(ROOT, "raw");
const DEST = path.join(ROOT, "assets", "fx");
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) atlas-local-mirror/1.0";

const missing = [];
for (const f of fs.readdirSync(RAW)) {
  const j = JSON.parse(fs.readFileSync(path.join(RAW, f), "utf8"));
  const img = j.effect && j.effect.image;
  if (!img || !/^https?:/i.test(img)) continue;
  const name = decodeURIComponent(String(img).split("?")[0].split("/").pop());
  if (!fs.existsSync(path.join(DEST, name))) missing.push({ slug: j.requestedSlug || f, url: img, name });
}

console.log("missing:", missing.length);
for (const m of missing) {
  try {
    const res = await fetch(m.url, { headers: { "User-Agent": UA, Referer: "https://atlas.letz.ai/" } });
    if (!res.ok) { console.log("  ✗", m.slug, res.status); continue; }
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(path.join(DEST, m.name), buf);
    console.log("  ✓", m.slug, m.name, (buf.length / 1024).toFixed(0) + "KB");
  } catch (e) {
    console.log("  ✗", m.slug, e.message);
  }
}
