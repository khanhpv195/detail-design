import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync, sign } from "node:crypto";
import { fileURLToPath } from "node:url";

const A = process.env.DD_ADMIN || "http://127.0.0.1:19121";
const M = process.env.DD_MEMBER || "http://127.0.0.1:19122";
const D = process.env.DD_DUNG || "http://127.0.0.1:19123";
const tmp = process.env.DD_TEST_TMP;
if (!tmp) throw new Error("Chạy qua node tests/projects-local.mjs");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SING = "Singular Vaults & Options Trading Development";
let passed = 0;

function findDb(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { const f = findDb(p); if (f) return f; }
    else if (e.name.endsWith(".sqlite")) {
      const c = new DatabaseSync(p);
      const ok = c.prepare("SELECT name FROM sqlite_master WHERE name='projects'").get();
      c.close();
      if (ok) return p;
    }
  }
}
const dbFile = findDb(path.join(tmp, "state"));
function db(fn) {
  const c = new DatabaseSync(dbFile);
  try { c.exec("PRAGMA busy_timeout=5000"); return fn(c); } finally { c.close(); }
}
const all = (sql, ...args) => db(c => c.prepare(sql).all(...args).map(r => ({ ...r })));
const exec = sql => db(c => c.exec(sql));
async function req(base, method, url, body, headers = {}) {
  const r = await fetch(base + url, { method, redirect: "manual", headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, location: r.headers.get("location"), text, data };
}
async function ok(base, method, url, body, status = 200) {
  const r = await req(base, method, url, body);
  assert.equal(r.status, status, method + " " + url + " => " + r.status + " " + r.text.slice(0, 1000));
  return r;
}
async function test(name, fn) { await fn(); passed++; console.log("PASS root-delete: " + name); }
const q = s => "'" + String(s).replace(/'/g, "''") + "'";

function seed(pid, name) {
  const t = "2026-01-01T00:00:00.000Z";
  const d1 = pid + "-d1", d2 = pid + "-d2", s1 = pid + "-s1";
  exec([
    "INSERT INTO projects(id,name,lark_webhook_url,created_at,updated_at) VALUES (" + [pid, name, "https://open.larksuite.com/open-apis/bot/v2/hook/local-only", t, t].map(q).join(",") + ");",
    "INSERT INTO project_aliases(name,project_id) VALUES (" + q(name + " cũ") + "," + q(pid) + ");",
    ...[d1, d2].map(d => "INSERT INTO designs(id,title,project,author,status,created_at,updated_at) VALUES (" + [d, "Design " + d, name, "Phạm Văn Khánh", "draft", t, t].map(q).join(",") + ");"),
    "INSERT INTO versions(design_id,version,content_json,created_at) VALUES (" + q(d1) + ",1," + q(JSON.stringify({ title: "Nội dung 'có' dấu" })) + "," + q(t) + ");",
    "INSERT INTO comments(design_id,section,body,role,created_at) VALUES (" + q(d1) + ",'general','Nhận xét','author'," + q(t) + ");",
    "INSERT INTO events(design_id,type,detail,created_at) VALUES (" + q(d2) + ",'created',NULL," + q(t) + ");",
    "INSERT INTO user_stories(id,project_id,number,title,created_at,updated_at) VALUES (" + [s1, pid].map(q).join(",") + ",1,'Story'," + q(t) + "," + q(t) + ");",
    "INSERT INTO story_comments(story_id,body,created_at) VALUES (" + [s1, "Nhận xét story", t].map(q).join(",") + ");",
    "INSERT INTO story_design_links(story_id,design_id,created_at) VALUES (" + [s1, d1, t].map(q).join(",") + ");",
    "INSERT INTO test_design_extra(design_id,value) VALUES (" + q(d1) + ",'extra');",
  ].join("\n"));
}
function capture(pid) {
  const ds = "SELECT id FROM designs WHERE project_id=" + q(pid);
  const ss = "SELECT id FROM user_stories WHERE project_id=" + q(pid);
  const w = {
    projects: "id=" + q(pid),
    project_aliases: "project_id=" + q(pid),
    project_documents: "project_id=" + q(pid),
    document_versions: "document_id IN (SELECT id FROM project_documents WHERE project_id=" + q(pid) + ")",
    user_stories: "project_id=" + q(pid),
    designs: "project_id=" + q(pid),
    versions: "design_id IN (" + ds + ")",
    comments: "design_id IN (" + ds + ")",
    events: "design_id IN (" + ds + ")",
    story_comments: "story_id IN (" + ss + ")",
    story_design_links: "story_id IN (" + ss + ") OR design_id IN (" + ds + ")",
    test_design_extra: "design_id IN (" + ds + ")",
  };
  return Object.fromEntries(Object.entries(w).map(([t, c]) => [t, all("SELECT * FROM " + t + " WHERE " + c)]));
}
const sorted = rows => rows.map(r => JSON.stringify(Object.keys(r).sort().map(k => [k, r[k]]))).sort();
function dump() {
  const tables = all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%' AND name <> 'users' ORDER BY name");
  return Object.fromEntries(tables.map(({ name }) => [name, sorted(all('SELECT * FROM "' + name + '"'))]));
}

exec("CREATE TABLE test_design_extra (id INTEGER PRIMARY KEY, design_id TEXT REFERENCES designs(id), value TEXT);");
const name = "Dự án cần xoá 'A'";
seed("deltest", name);
seed("keeptest", "Dự án giữ lại");

await test("trang gốc, danh sách design và chuyển hướng", async () => {
  const home = await ok(A, "GET", "/");
  assert(home.text.includes('data-page="projects"'));
  const nav = [...home.text.matchAll(/<a class="topnav" href="([^"]+)">([^<]+)<\/a>/g)].map(m => [m[1], m[2]]);
  assert.deepEqual(nav, [["/", "Dự án"], ["/designs", "Danh sách design"], ["/tokens", "Token API"]]);
  const list = await ok(A, "GET", "/designs?status=draft");
  assert(list.text.includes('data-page="list"'));
  for (const base of [A, M, D]) {
    const r = await ok(base, "GET", "/projects", undefined, 302);
    assert.equal(r.location, "/");
    for (const query of ["?status=approved", "?project=Juuse&author=abc&page=2", "?q=a%20b&page_size=20"]) {
      const old = await ok(base, "GET", "/" + query, undefined, 302);
      assert.equal(old.location, "/designs" + query);
    }
  }
  assert.equal(new URL((await ok(A, "GET", "/login", undefined, 302)).location, A).pathname, "/");
  const missing = await ok(A, "GET", "/d/khongtontai", undefined, 404);
  assert(missing.text.includes('href="/designs"'));
  await ok(A, "GET", "/d/keeptest-d1");
  await ok(A, "GET", "/d/keeptest-d1/review");
  await ok(A, "GET", "/projects/keeptest");
  await ok(D, "GET", "/designs");
  await ok(D, "GET", "/projects/keeptest", undefined, 403);
});

await test("liên kết thông báo Lark và review bot vẫn hợp lệ", async () => {
  const notes = await (await fetch(process.env.DD_NOTIFICATIONS)).json();
  const urls = [];
  const walk = v => {
    if (typeof v === "string") { if (/^http:\/\/127\.0\.0\.1:\d+\/d\//.test(v)) urls.push(v); }
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(notes);
  assert(notes.some(n => n.data.msg_type === "interactive"), "không có thông báo Lark");
  assert(notes.some(n => n.path === "/review"), "không có thông báo review bot");
  assert(urls.length >= 2);
  for (const u of new Set(urls)) {
    const url = new URL(u);
    assert.match(url.pathname, /^\/d\/[^/]+\/review$/);
    const id = url.pathname.split("/")[2];
    const exists = all("SELECT id FROM designs WHERE id=?", id).length;
    const r = await req(A, "GET", url.pathname);
    assert.equal(r.status, exists ? 200 : 404, u);
  }
});

await test("chỉ khanhpv được xoá dự án", async () => {
  const before = dump();
  for (const base of [M, D]) {
    for (const pid of ["deltest", "singular", "khongtontai"]) {
      await ok(base, "DELETE", "/api/projects/" + pid, { confirm_name: pid === "singular" ? SING : name }, 403);
      await ok(base, "GET", "/api/projects/" + pid + "/deletion", undefined, 403);
    }
  }
  assert.deepEqual(dump(), before);
  const cross = await req(A, "DELETE", "/api/projects/deltest", { confirm_name: name }, { origin: "https://example.com" });
  assert.equal(cross.status, 403);
  for (const confirm_name of [undefined, "", name.toLowerCase(), name + " "]) {
    await ok(A, "DELETE", "/api/projects/deltest", { confirm_name }, 400);
  }
  await ok(A, "DELETE", "/api/projects/deltest", { confirm_name: name, counts: { designs: 0, stories: 1, links: 1 } }, 409);
  await ok(A, "DELETE", "/api/projects/khongtontai", { confirm_name: "x" }, 404);
  assert.deepEqual(dump(), before);
});

await test("bot bị từ chối xoá dự án", async () => {
  const worker = (await import(new URL("../src/worker.js", import.meta.url))).default;
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "test-key", alg: "RS256", use: "sig" };
  const original = globalThis.fetch;
  globalThis.fetch = async url => {
    if (String(url).endsWith("/cdn-cgi/access/certs")) return Response.json({ keys: [jwk] });
    throw new Error("Unexpected fetch " + url);
  };
  try {
    const enc = o => Buffer.from(JSON.stringify(o)).toString("base64url");
    const h = enc({ alg: "RS256", kid: "test-key" });
    const p = enc({ common_name: "test-bot", aud: ["f43c271d464b90498a46c4de24e8a6926e70399b2d84358dcab7a76db4bacdfb"], iss: "https://twilight-flower-7784.cloudflareaccess.com", exp: Math.floor(Date.now() / 1000) + 300 });
    const sig = sign("RSA-SHA256", Buffer.from(h + "." + p), privateKey).toString("base64url");
    const token = h + "." + p + "." + sig;
    const env = { REVIEW_BOT_CLIENT_ID: "test-bot", DB: { prepare() { throw new Error("Bot không được truy cập DB để xoá"); } } };
    for (const [method, url] of [["DELETE", "/api/projects/deltest"], ["DELETE", "/api/projects/singular"], ["GET", "/api/projects/deltest/deletion"]]) {
      const r = await worker.fetch(new Request("https://detail-design.example" + url, {
        method, headers: { "cf-access-jwt-assertion": token, "content-type": "application/json" },
        body: method === "DELETE" ? JSON.stringify({ confirm_name: name }) : undefined,
      }), env, { waitUntil() {} });
      assert.equal(r.status, 403);
      assert((await r.text()).includes("Design Review (bot)"));
    }
  } finally { globalThis.fetch = original; }
});

await test("lỗi giữa chừng huỷ toàn bộ thao tác xoá", async () => {
  const before = dump();
  exec("CREATE TRIGGER test_fail_delete BEFORE DELETE ON projects WHEN OLD.id='deltest' BEGIN SELECT RAISE(ABORT,'test failure'); END;");
  try {
    await ok(A, "DELETE", "/api/projects/deltest", { confirm_name: name }, 500);
    assert.deepEqual(dump(), before);
  } finally { exec("DROP TRIGGER test_fail_delete;"); }
});

await test("xoá dây chuyền, lưu bản sao và khôi phục", async () => {
  const target = capture("deltest"), keep = capture("keeptest");
  const preview = (await ok(A, "GET", "/api/projects/deltest/deletion")).data;
  assert.equal(preview.counts.designs, 2);
  assert.equal(preview.counts.stories, 1);
  assert.equal(preview.counts.links, 1);
  assert(!JSON.stringify(preview).includes("local-only"));

  const r = (await ok(A, "DELETE", "/api/projects/deltest", { confirm_name: name, counts: { designs: 2, stories: 1, links: 1 } })).data;
  for (const [t, rows] of Object.entries(capture("deltest"))) assert.deepEqual(rows, [], t);
  assert.deepEqual(capture("keeptest"), keep);
  assert.equal(all("SELECT * FROM test_design_extra WHERE design_id='deltest-d1'").length, 0);
  assert.equal(all("SELECT * FROM versions WHERE design_id LIKE 'deltest-%'").length, 0);
  assert.equal(all("SELECT * FROM comments WHERE design_id LIKE 'deltest-%'").length, 0);
  assert.equal(all("SELECT * FROM events WHERE design_id LIKE 'deltest-%'").length, 0);
  assert.equal(all("SELECT * FROM story_comments WHERE story_id='deltest-s1'").length, 0);

  const saved = all("SELECT * FROM deleted_projects WHERE id=?", r.deleted_project_id)[0];
  assert(saved);
  assert.equal(saved.project_id, "deltest");
  assert.equal(saved.name, name);
  assert.equal(saved.deleted_by, "khanhpv@holatech.tech");
  assert(saved.deleted_at);
  const snap = JSON.parse(saved.snapshot_json);
  assert.deepEqual(Object.keys(snap.tables).sort(), Object.keys(target).sort());
  for (const t of Object.keys(target)) assert.deepEqual(sorted(snap.tables[t]), sorted(target[t]), t);
  const ev = all("SELECT * FROM events WHERE type='project_deleted'").map(e => ({ ...e, detail: JSON.parse(e.detail) })).find(e => e.detail.deleted_project_id === saved.id);
  assert(ev);
  assert.equal(ev.design_id, null);
  assert.equal(ev.detail.by, "khanhpv@holatech.tech");
  await ok(A, "GET", "/api/projects/deltest", undefined, 404);
  await ok(A, "GET", "/d/deltest-d1", undefined, 404);

  const input = path.join(tmp, "deleted.json"), output = path.join(tmp, "restore.sql");
  fs.writeFileSync(input, JSON.stringify(saved));
  execFileSync("python3", [path.join(root, "tools/restore-deleted-project.py"), input, "--id", saved.id, "-o", output]);
  exec(fs.readFileSync(output, "utf8"));
  const restored = capture("deltest");
  for (const t of Object.keys(target)) assert.deepEqual(sorted(restored[t]), sorted(target[t]), "restore " + t);
  assert.deepEqual(all("PRAGMA foreign_key_check"), []);
  await ok(A, "GET", "/api/projects/deltest");
});

await test("xoá Singular chỉ dành cho khanhpv và không mở rộng quyền của Dung", async () => {
  await ok(D, "DELETE", "/api/projects/singular", { confirm_name: SING }, 403);
  await ok(A, "POST", "/api/projects/singular/archive", {});
  const p = (await ok(A, "GET", "/api/projects/singular")).data.project;
  const r = (await ok(A, "DELETE", "/api/projects/singular", { confirm_name: p.name })).data;
  assert(r.ok);
  assert.deepEqual((await ok(D, "GET", "/api/projects")).data.projects, []);
  await ok(D, "GET", "/");
  await ok(D, "GET", "/projects/singular", undefined, 404);
  const replacement = (await ok(M, "POST", "/api/projects", { name: p.name }, 201)).data.project;
  const d = (await ok(M, "POST", "/api/designs", { title: "Không cho Dung xem", project_id: replacement.id, author: "member@holatech.tech" }, 201)).data;
  await ok(D, "GET", "/api/designs/" + d.id, undefined, 403);
  await ok(D, "GET", "/d/" + d.id + "/review", undefined, 403);
  assert.deepEqual((await ok(D, "GET", "/api/designs")).data.designs, []);
  await ok(D, "POST", "/api/designs/" + d.id + "/review", { decision: "approve" }, 403);
  assert.deepEqual(all("PRAGMA foreign_key_check"), []);
});

console.log("Root/delete: " + passed + " passed");
