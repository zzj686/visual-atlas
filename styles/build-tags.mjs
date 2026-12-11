/* 视觉语义打标：把 264 条动效 + 504 条风格压成 7 组可筛选的标签
   纯规则、可解释：每条命中哪个关键词都能查；命中不了的留给人工补。
   用法：node styles/build-tags.mjs  → styles/tags.json */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const loadArr = (p) => {
  const s = read(p);
  return JSON.parse(s.slice(s.indexOf("["), s.lastIndexOf("]") + 1));
};

const motions = loadArr("mixer/sk/index.js");
const styles = loadArr("styles/styles-list.js");

const detail = {};
for (const s of styles) {
  const p = path.join(ROOT, "styles", "detail", s.id + ".json");
  if (fs.existsSync(p)) {
    try { detail[s.id] = JSON.parse(fs.readFileSync(p, "utf8")); } catch {}
  }
}

const flat = (o) => {
  if (!o) return "";
  if (typeof o === "string") return o;
  if (Array.isArray(o)) return o.map(flat).join(" ");
  if (typeof o === "object") return Object.values(o).map(flat).join(" ");
  return "";
};

/* ---------- 标签体系 ---------- */
export const FACETS = [
  { key: "shape", label: "形态", multi: true, values: [
    { k: "geom",     label: "几何抽象", re: /\b(geometr|square|circle|triangle|grid|lines?|stripes?|bar|block|polygon|cube|sphere)\b|几何|方块|圆形|网格|线条|条带|柱状|立方/ },
    { k: "organic",  label: "有机曲线", re: /\b(organic|curve|flow|wave|swirl|fluent|liquid|blob|arc)\b|有机|曲线|流动|波浪|旋涡|流体/ },
    { k: "figure",   label: "人像/身体", re: /\b(portrait|face|figure|body|hand|person|human|dancer|model|silhouette of a)\b|人像|面孔|人物|身体|手部|舞者/ },
    { k: "space",    label: "建筑/空间", re: /\b(architect|building|room|interior|tunnel|corridor|street|city|landscape|horizon|perspective|stage)\b|建筑|房间|室内|隧道|走廊|街道|城市|风景|地平线|透视/ },
    { k: "type",     label: "文字排版", re: /\b(typograph|lettering|typeface|font|text|caption|title|word|letter|logotype|number)\b|文字|排印|字体|字幕|标题|字母|数字/ },
    { k: "ui",       label: "界面/图表", re: /\b(ui|interface|dashboard|chart|graph|menu|button|card|panel|app|notification|widget|data)\b|界面|图表|仪表|菜单|按钮|卡片|面板|通知|数据/ },
    { k: "nature",   label: "自然元素", re: /\b(nature|tree|leaf|flower|water|cloud|sky|mountain|sun|fire|smoke|stone|moon|star)\b|自然|树|叶|花|水|云|天空|山|太阳|火|烟|石|月|星/ },
    { k: "surface",  label: "材质表面", re: /\b(texture|material|fabric|wood|concrete|plaster|marble|canvas|leather|rust)\b|质感|材质|表面|布料|木|混凝土|大理石|皮革|锈/ }
  ]},
  { key: "light", label: "光线", multi: true, values: [
    { k: "hard",       label: "硬光/高对比", re: /\b(hard light|high contrast|harsh|direct light|sharp shadow|chiaroscuro|noir)\b|硬光|高对比|强光|硬朗|明暗对比/ },
    { k: "soft",       label: "柔光/漫射", re: /\b(soft light|diffus|gentle light|overcast|ambient|flat light|muted light)\b|柔光|漫射|柔和|阴天|环境光/ },
    { k: "rim",        label: "逆光/轮廓光", re: /\b(backlight|rim light|silhouette|contre|edge light|glow edge)\b|逆光|轮廓光|剪影|边缘光/ },
    { k: "glow",       label: "发光/霓虹", re: /\b(neon|glow|bloom|luminous|fluorescen|emissive|led|laser)\b|霓虹|发光|荧光|光晕|激光/ },
    { k: "shadow",     label: "阴影/低调", re: /\b(shadow|darkness|underexposed|low key|obscur|night|dim)\b|阴影|暗部|低调|夜|昏暗/ },
    { k: "volumetric", label: "体积光/雾", re: /\b(fog|haze|mist|smoke|beam|god ray|volumetric|dust in the air|atmospher)\b|雾|烟|光束|丁达尔|体积光|空气感/ }
  ]},
  { key: "color", label: "色彩", multi: true, values: [
    { k: "vivid",  label: "高饱和",   re: /\b(vivid|saturat|vibrant|neon|bold color|punchy)\b|高饱和|鲜艳|浓烈|撞色/ },
    { k: "muted",  label: "低饱和",   re: /\b(muted|desaturat|pastel|subtle color|low saturation|soft color|morandi)\b|低饱和|莫兰迪|灰调|淡雅/ },
    { k: "mono",   label: "单色/黑白", re: /\b(monochrom|black and white|grayscale|greyscale|sepia|duotone)\b|单色|黑白|灰度|棕褐|双色/ },
    { k: "warm",   label: "暖调",     re: /\b(warm|amber|golden|orange|sepia|reddish|sunset)\b|暖调|暖色|琥珀|金黄|橙|夕阳/ },
    { k: "cool",   label: "冷调",     re: /\b(cool|cold|blue|cyan|teal|steel|icy|moonlight)\b|冷调|冷色|蓝|青|冰/ },
    { k: "faded",  label: "复古褪色", re: /\b(faded|washed|faded print|vintage color|aged|yellowed|discolor)\b|褪色|泛黄|做旧|复古色|年代感/ }
  ]},
  { key: "texture", label: "质感", multi: true, values: [
    { k: "grain",  label: "颗粒/胶片", re: /\b(grain|film|analog|photochemical|35mm|16mm|emulsion|noise)\b|颗粒|胶片|模拟|乳剂|噪点/ },
    { k: "print",  label: "印刷/网点", re: /\b(print|halftone|screen print|risograph|lithograph|engraving|letterpress|ink)\b|印刷|网点|丝网|石版|铜版|油墨/ },
    { k: "glass",  label: "玻璃/折射", re: /\b(glass|refract|prism|lens|caustic|transparen|translucen)\b|玻璃|折射|棱镜|透镜|透明/ },
    { k: "metal",  label: "金属/光泽", re: /\b(metal|chrome|silver|gold|brass|mirror|polished|specular)\b|金属|铬|银|金|黄铜|镜面|高光反射/ },
    { k: "paper",  label: "纸感/手作", re: /\b(paper|handmade|craft|cutout|collage|canvas|cardboard|torn)\b|纸|手作|剪贴|拼贴|卡纸|撕/ },
    { k: "glitch", label: "故障/数字", re: /\b(glitch|datamosh|pixel|bitmap|vhs|scanline|compression|artifact|digital)\b|故障|像素|位图|录像带|扫描线|压缩|数字/ },
    { k: "liquid", label: "液态/流动", re: /\b(liquid|fluid|melt|viscous|paint|ink drop|drip|smear)\b|液态|流体|融化|粘稠|颜料|滴落|涂抹/ }
  ]},
  { key: "motion", label: "运动", multi: true, values: [
    { k: "enter",      label: "入场/出场", re: /\b(pop-?in|fade-?in|slide-?in|appear|enter|reveal|draw-?on|unfold)\b|入场|出现|淡入|滑入|揭示|展开|弹出/ },
    { k: "loop",       label: "循环/持续", re: /\b(loop|idle|pulse|breath|rotate|spin|drift|float|continuous)\b|循环|脉冲|呼吸|旋转|漂移|漂浮|持续/ },
    { k: "transition", label: "转场/切换", re: /\b(transition|morph|wipe|dissolve|flip|shutter|swap|cut to)\b|转场|切换|变形|擦除|溶解|翻页|交换/ },
    { k: "follow",     label: "跟随/追踪", re: /\b(follow|track|drag|cursor|scroll|parallax|attached|trail)\b|跟随|追踪|拖拽|光标|滚动|视差|拖尾/ },
    { k: "warp",       label: "变形/扭曲", re: /\b(warp|distort|bend|twist|squash|stretch|smear|liquify|displace)\b|扭曲|变形|弯折|挤压|拉伸|位移/ },
    { k: "burst",      label: "粒子/爆散", re: /\b(particle|burst|explode|scatter|spark|confetti|shatter|dust)\b|粒子|爆散|飞散|火花|纸屑|碎裂/ },
    { k: "frame",      label: "逐帧/定格", re: /\b(frame by frame|stop motion|cel|sequential|flipbook|flicker|stutter|fps)\b|逐帧|定格|序列|翻页|频闪|卡顿/ }
  ]},
  { key: "era", label: "年代", multi: true, values: [
    { k: "pre1930", label: "1930 前", re: /^(18\d0s|19[0-2]0s)$/ },
    { k: "1930-59", label: "1930–50s", re: /^19[3-5]0s$/ },
    { k: "1960-79", label: "1960–70s", re: /^19[6-7]0s$/ },
    { k: "1980-99", label: "1980–90s", re: /^19[8-9]0s$/ },
    { k: "2000-19", label: "2000–10s", re: /^20[0-1]0s$/ },
    { k: "ai",      label: "当代/AI",  re: /^20[2-9]0s$/ }
  ]},
  { key: "usage", label: "用途", multi: true, values: [
    { k: "title",      label: "标题/字卡", re: /\b(title|headline|caption|card|opening|logo|logotype|kinetic typography|lower third)\b|标题|字卡|开场|标志|动态文字/ },
    { k: "transition", label: "转场块",   re: /\b(transition|wipe|morph|cut|between shots|match cut)\b|转场|切换|镜头之间/ },
    { k: "background", label: "背景/底纹", re: /\b(background|backdrop|texture|pattern|overlay|ambient|wallpaper)\b|背景|底纹|纹理|叠加|环境/ },
    { k: "subject",    label: "主体特写", re: /\b(close-?up|macro shot|product shot|still life|portrait shot|hero shot|extreme close)\b|特写|近景|微距|产品图|静物/ },
    { k: "data",       label: "数据/图表", re: /\b(chart|graph|number|count|statistic|dashboard|kpi|ledger|percent)\b|图表|数据|数字|统计|百分比|计数/ },
    { k: "ui",         label: "界面演示", re: /\b(ui|app|interface|notification|menu|modal|card stack|button|tooltip|drawer)\b|界面|应用|通知|菜单|弹窗|按钮|抽屉/ }
  ]}
];

/* ---------- 文本来源 ---------- */
function blobFor(item, kind) {
  if (kind === "motion") {
    return [item.zh, item.en, item.ask, item.summary, item.catLabel].filter(Boolean).join(" ").toLowerCase();
  }
  const d = detail[item.id] || {};
  return [item.en, item.intro, item.catLabel, item.era, item.decade,
          d.prompt, flat(d.body), flat(d.highlights), d.distinction]
    .filter(Boolean).join(" ").toLowerCase();
}

/* ---------- 打标 ---------- */
const items = {};
const hits = {};
let noHit = 0;

function tag(id, blob, extra = {}) {
  const out = {};
  for (const f of FACETS) {
    const vals = [];
    for (const v of f.values) {
      if (f.key === "era") {
        // 年代：优先用结构化字段，其次才看文本
        if (v.re.test(extra.era || "")) vals.push(v.k);
      } else if (v.re.test(blob)) {
        vals.push(v.k);
      }
    }
    if (vals.length) out[f.key] = vals;
  }
  if (!Object.keys(out).length) noHit++;
  items[id] = out;
  for (const [k, arr] of Object.entries(out)) {
    hits[k] ??= {};
    for (const v of arr) hits[k][v] = (hits[k][v] || 0) + 1;
  }
  return out;
}

for (const m of motions) tag(m.id, blobFor(m, "motion"), { era: "" });

for (const s of styles) {
  let eraStr = "";
  const dec = (s.decade || "").trim();
  if (/^\d{4}s$/.test(dec)) eraStr = dec;
  else if (/^\d{4}s$/.test((s.era || "").trim())) eraStr = s.era.trim();
  else if (s.cat === "machine") eraStr = "2020s";   // 机器成像/算法类按当代处理
  tag(s.id, blobFor(s, "style"), { era: eraStr });
}

/* ---------- 统计 ---------- */
const stats = FACETS.map((f) => ({
  key: f.key,
  label: f.label,
  values: f.values.map((v) => ({ k: v.k, label: v.label, n: (hits[f.key] || {})[v.k] || 0 }))
}));

const out = {
  v: 1,
  built: new Date().toISOString().slice(0, 10),
  facets: stats,
  items
};
fs.writeFileSync(path.join(ROOT, "styles", "tags.json"), JSON.stringify(out));
// file:// 下 fetch 会被 CORS 拦，所以同时给一份可 <script> 直接加载的
fs.writeFileSync(path.join(ROOT, "styles", "tags.js"), "window.ATLAS_TAGS = " + JSON.stringify(out) + ";\n");

console.log("items", Object.keys(items).length, "· 无任何标签", noHit);
for (const f of stats) {
  console.log(`\n[${f.label}]`);
  console.log(f.values.map((v) => `${v.label} ${v.n}`).join(" · "));
}
const avg = Object.values(items).reduce((a, o) => a + Object.values(o).flat().length, 0) / Object.keys(items).length;
console.log("\n平均每条标签数", avg.toFixed(1));
