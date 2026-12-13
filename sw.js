/* 视觉素材库 · Service Worker
   目标：第二次打开基本不联网；骨架包/图片/详情按需缓存，各自限容量，别把几十 MB 全囤在手机上。 */
const V = "atlas-v10";   // 改任何静态资源都要抬这个号，否则老用户吃旧缓存
const SHELL = `${V}-shell`;
const IMG = `${V}-img`;
const DETAIL = `${V}-detail`;
const PACK = `${V}-pack`;
const REAL = `${V}-real`;   // 原版渲染器的包代码（mixer/packs/*），按需缓存，不预下载

const SHELL_FILES = [
  "./",
  "./index.html",
  "./home.css",
  "./home.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
  "./mixer/tokens.js",
  "./mixer/extract.js",
  "./mixer/render.js",
  "./mixer/runtime.js",
  "./mixer/packview.js",
  "./mixer/index.html",
  "./mixer/app.js",
  "./mixer/mix.css",
  "./mixer/sk/index.js",
  "./styles/styles-list.js",
  "./styles/tags.js"
];

const LIMITS = { [IMG]: 180, [DETAIL]: 240, [PACK]: 12, [REAL]: 12 };

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    // 单个文件失败不能让整个 SW 装不上
    await Promise.all(SHELL_FILES.map((f) => c.add(f).catch(() => {})));
    self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => !k.startsWith(V)).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

async function trim(cacheName) {
  const limit = LIMITS[cacheName];
  if (!limit) return;
  const c = await caches.open(cacheName);
  const keys = await c.keys();
  if (keys.length <= limit) return;
  // 先进的先删（Cache API 的 keys 是按插入顺序返回的）
  for (const req of keys.slice(0, keys.length - limit)) await c.delete(req);
}

async function put(cacheName, req, res) {
  if (!res || res.status !== 200 || res.type === "opaque") return;
  const c = await caches.open(cacheName);
  await c.put(req, res.clone());
  trim(cacheName);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 页面导航：先网后缓存，断网也能开
  if (req.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        put(SHELL, "./index.html", res.clone());
        return res;
      } catch {
        return (await caches.match("./index.html")) || (await caches.match("./")) || Response.error();
      }
    })());
    return;
  }

  let bucket = null;
  if (url.pathname.includes("/styles/assets/")) bucket = IMG;
  else if (url.pathname.includes("/styles/detail/")) bucket = DETAIL;
  else if (url.pathname.includes("/mixer/packs/") && url.pathname.includes("/img/")) bucket = IMG;  // 包自带图（artstyle 27 张）
  else if (url.pathname.includes("/mixer/sk/pack-")) bucket = PACK;
  else if (url.pathname.includes("/mixer/packs/")) bucket = REAL;
  else if (/\.(?:css|js|webmanifest|png|webp|jpg|jpeg|svg|woff2?)$/.test(url.pathname)) bucket = SHELL;

  if (!bucket) return;

  // 图片：缓存优先（换图靠改文件名，这里不做过期）
  if (bucket === IMG) {
    event.respondWith((async () => {
      const hit = await caches.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        put(IMG, req, res.clone());
        return res;
      } catch {
        return Response.error();
      }
    })());
    return;
  }

  // 其它：先给缓存，后台悄悄更新（stale-while-revalidate）
  event.respondWith((async () => {
    const hit = await caches.match(req);
    const net = fetch(req).then((res) => { put(bucket, req, res.clone()); return res; }).catch(() => null);
    if (hit) { net; return hit; }
    const res = await net;
    return res || Response.error();
  })());
});
