/* 把 styles/detail/*.json 打成一个可 <script> 加载的包
   为什么要它：file:// 下 fetch 会被 CORS 拦，点开详情就只剩简介。
   http(s) 下仍然走单条 fetch，只有 fetch 失败才回落到这个包。 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const DIR = path.join(ROOT, "styles", "detail");

const out = {};
let n = 0;
for (const f of fs.readdirSync(DIR)) {
  if (!f.endsWith(".json")) continue;
  try {
    out[f.replace(/\.json$/, "")] = JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8"));
    n++;
  } catch (e) {
    console.warn("跳过", f, e.message);
  }
}

const js = "window.ATLAS_DETAILS = " + JSON.stringify(out) + ";\n";
fs.writeFileSync(path.join(ROOT, "styles", "details.js"), js);
console.log(`details.js  ${n} 条  ${(js.length / 1024 / 1024).toFixed(2)} MB`);
