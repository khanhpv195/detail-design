// Gộp worker + static assets thành 1 module để deploy qua Cloudflare API (wrangler trên box chưa đăng nhập)
import fs from "node:fs";
const root = new URL("..", import.meta.url).pathname;
let src = fs.readFileSync(root + "src/worker.js", "utf8");
const types = { css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8" };
const assets = {};
for (const f of fs.readdirSync(root + "public/static")) {
  assets["/static/" + f] = { body: fs.readFileSync(root + "public/static/" + f, "utf8"), type: types[f.split(".").pop()] };
}
const needle = "const res = await env.ASSETS.fetch(req);";
if (!src.includes(needle)) throw new Error("needle missing");
src = src.replace(needle, "const a = STATIC_ASSETS[path]; const res = a ? new Response(a.body, { headers: { 'content-type': a.type } }) : new Response('Not found', { status: 404 });");
src = "const STATIC_ASSETS = " + JSON.stringify(assets) + ";\n" + src;
fs.mkdirSync(root + "bundle", { recursive: true });
fs.writeFileSync(root + "bundle/worker.js", src);
console.log("bundled", src.length);
