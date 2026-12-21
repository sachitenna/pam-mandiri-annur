// Audit viewport mobile — dijalankan sekali untuk mengumpulkan data uji.
// Menyambung langsung ke Chrome CDP yang sudah dipakai browser tool (tanpa
// membuka browser baru), lalu mengukur overflow & ukuran kontrol sentuh.
import fs from "node:fs";
import path from "node:path";

const OUT = "docs/simulasi/mobile";
const BASE = "http://localhost:3000";
const VIEWPORTS = [
  [320, 640],
  [360, 800],
  [375, 812],
  [390, 844],
  [412, 915],
  [768, 1024],
  [1280, 800],
  [1440, 900],
];
const PAGES = process.argv[2] ? process.argv[2].split(",") : [
  "/dashboard",
  "/pelanggan",
  "/pencatatan-meter",
  "/tagihan",
  "/pembayaran",
  "/pengaduan",
  "/pekerjaan-teknis",
  "/inventaris",
  "/pekerja",
  "/kas",
  "/laporan",
  "/tarif",
  "/audit-log",
  "/notifikasi",
  "/pengaturan",
  "/pengaturan/whatsapp",
  "/whatsapp/riwayat",
];
const SHOTS = (process.argv[3] ?? "/dashboard,/pelanggan,/pencatatan-meter,/tagihan").split(",");

const list = await (await fetch("http://127.0.0.1:18800/json/list")).json();
const page = list.find((t) => t.type === "page" && t.url.startsWith(BASE));
if (!page) throw new Error("tab aplikasi tidak ditemukan");

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => {
  ws.onopen = res;
  ws.onerror = rej;
});
let seq = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { res, rej } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
  }
};
const send = (method, params = {}) =>
  new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function evaluate(expr) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " " + (r.exceptionDetails.exception?.description ?? ""));
  return r.result.value;
}

const AUDIT = `(() => {
  const de = document.documentElement;
  const vw = de.clientWidth;
  const isScroller = (el) => {
    for (let p = el; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (/(auto|scroll)/.test(s.overflowX)) return true;
      if (p.classList && (p.classList.contains('table-cards') || p.classList.contains('scrollbar-none'))) return true;
    }
    return false;
  };
  const overflow = [];
  document.querySelectorAll('main *').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    if (r.right > vw + 1 && !isScroller(el)) {
      overflow.push((el.tagName + ' ' + (typeof el.className === 'string' ? el.className : '')).slice(0, 70) + ' | right=' + Math.round(r.right));
    }
  });
  const small = [];
  document.querySelectorAll('main button, main a, main input, main select, main textarea').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const s = getComputedStyle(el);
    if (s.visibility === 'hidden' || s.display === 'none') return;
    const text = (el.getAttribute('aria-label') || el.textContent || el.tagName).replace(/\\s+/g, ' ').trim().slice(0, 34);
    if (r.width < 40 || r.height < 40) small.push(text + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
  });
  const tables = [...document.querySelectorAll('table')].map((t) => {
    const r = t.getBoundingClientRect();
    const labels = t.querySelectorAll('tbody td[data-label]').length;
    const cells = t.querySelectorAll('tbody td').length;
    return { w: Math.round(r.width), stacked: getComputedStyle(t).display === 'block', labels, cells };
  });
  return JSON.stringify({
    vw,
    sw: de.scrollWidth,
    ch: de.clientHeight,
    overflow: [...new Set(overflow)].slice(0, 6),
    smallCount: small.length,
    small: small.slice(0, 10),
    tables,
    cards: document.querySelectorAll('main .rounded-2xl, main .rounded-xl').length,
  });
})()`;

const results = [];
for (const [w, h] of VIEWPORTS) {
  await send("Emulation.setDeviceMetricsOverride", {
    width: w,
    height: h,
    deviceScaleFactor: 1,
    mobile: w < 768,
  });
  for (const p of PAGES) {
    await send("Page.navigate", { url: BASE + p });
    await sleep(450);
    for (let i = 0; i < 20; i++) {
      const ready = await evaluate("document.readyState === 'complete' && !!document.querySelector('main')");
      if (ready) break;
      await sleep(150);
    }
    await sleep(350);
    const raw = await evaluate(AUDIT);
    const data = JSON.parse(raw);
    const row = { url: p, w, h, ...data };
    results.push(row);
    const flag = data.sw > data.vw + 1 ? "OVERFLOW" : data.smallCount > 0 ? "small" : "ok";
    console.log(`${w}x${h} ${p} -> sw=${data.sw}/${data.vw} small=${data.smallCount} ${flag}`);
    if (SHOTS.includes(p) && (w === 320 || w === 390 || w === 768 || w === 1440)) {
      const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
      const name = path.join(OUT, "after", `${p.replace(/\//g, "_").replace(/^_/, "") || "root"}-${w}.png`);
      fs.mkdirSync(path.dirname(name), { recursive: true });
      fs.writeFileSync(name, Buffer.from(shot.data, "base64"));
    }
  }
}

fs.writeFileSync(path.join(OUT, "hasil-viewport.json"), JSON.stringify(results, null, 2));
const fails = results.filter((r) => r.sw > r.vw + 1);
const smallTotal = results.filter((r) => r.smallCount > 0);
console.log(`\nTOTAL ${results.length} kombinasi; overflow ${fails.length}; ada kontrol kecil ${smallTotal.length}`);
ws.close();
