import assert from "node:assert/strict";

const A = process.env.DD_ADMIN || "http://127.0.0.1:19121";
const M = process.env.DD_MEMBER || "http://127.0.0.1:19122";
const D = process.env.DD_DUNG || "http://127.0.0.1:19123";
const F = process.env.DD_FALLBACK || A;
const MOCK = process.env.DD_MOCK || "http://127.0.0.1:19125";
const SING = "Singular Vaults & Options Trading Development";
let passed = 0, failed = 0;
async function call(base, method, path, body, headers = {}) {
  const r = await fetch(base + path, { method, redirect: "manual", headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data, text };
}
async function test(name, fn) {
  try { await fn(); passed++; console.log("PASS " + name); }
  catch (e) { failed++; console.error("FAIL " + name + ": " + (e.stack || e)); }
}
async function expect(base, method, path, body, status = 200) {
  const r = await call(base, method, path, body);
  assert.equal(r.status, status, method + " " + path + " => " + r.status + " " + r.text.slice(0, 800));
  return r.data;
}
async function boot(base, path = "/") {
  const r = await call(base, "GET", path);
  assert.equal(r.status, 200, path + " " + r.text.slice(0, 300));
  const m = r.text.match(/window\.__BOOT__ = (\{.*?\});<\/script>/s);
  assert(m, "missing boot");
  return JSON.parse(m[1]);
}
const story = (title = "Story kiểm thử") => ({ title, as_role: "người dùng", want: "xem dữ liệu", benefit: "theo dõi công việc", priority: "high", acceptance: [{ text: "Hiển thị đúng dữ liệu", done: false }] });
async function createDesign(base, project, extra = {}) {
  return (await expect(base, "POST", "/api/designs", { title: "Design kiểm thử", project, author: base === M ? "member@holatech.tech" : "Phạm Văn Khánh", ...extra }, 201)).id;
}
async function submit(base, id, project) {
  const g = await expect(base, "GET", "/api/designs/" + id);
  const c = g.draft || g.latest?.content || g.empty;
  c.title = g.design.title; c.project = project; c.author = g.design.author;
  c.s1.problem = "Vấn đề kiểm thử";
  c.s1.acceptance = [{ text: "Tiêu chí", done: false }];
  c.s2[0].impact = "Ảnh hưởng";
  c.s3.steps = ["Bước 1"];
  c.s4.na = true; c.s4.naReason = "Không áp dụng";
  c.s5na = true; c.s5naReason = "Không áp dụng";
  return expect(base, "POST", "/api/designs/" + id + "/submit", { content: c });
}
async function notes() {
  await new Promise(r => setTimeout(r, 250));
  return (await (await fetch(process.env.DD_NOTIFICATIONS || "http://127.0.0.1:19126")).json());
}
async function larkPaths(since) {
  return (await notes()).slice(since).filter(n => n.data.msg_type === "interactive").map(n => n.path);
}

let pid, sid, did, ssid, sdid;
const secret = MOCK + "/project-secret-token";

await test("danh sách dự án và boot data lấy từ D1", async () => {
  const a = await expect(A, "GET", "/api/projects");
  assert(a.projects.length >= 23);
  assert.equal(a.projects[0].name, "Ahad mobile");
  assert(a.projects.some(p => p.name === "Sample Project 2"));
  assert(a.projects.every(p => p.group_id === null));
  const b = await boot(A);
  assert.deepEqual(b.projects, a.projects.map(p => p.name));
  const legacy = await expect(A, "GET", "/api/designs/legacyjuuse");
  assert.equal(legacy.design.project, "Juuse");
});

await test("Dung chỉ thấy Singular", async () => {
  const d = await expect(D, "GET", "/api/projects");
  assert.deepEqual(d.projects.map(p => p.id), ["singular"]);
  const b = await boot(D, "/");
  assert.deepEqual(b.projects, [SING]);
  await expect(D, "GET", "/api/projects/juuse", undefined, 403);
  await expect(D, "GET", "/projects/juuse", undefined, 403);
  await expect(D, "GET", "/projects/new", undefined, 403);
  await expect(D, "POST", "/api/projects", { name: "Không được tạo" }, 403);
  await expect(D, "PATCH", "/api/projects/singular", { description: "x" }, 403);
  await expect(D, "POST", "/api/projects/singular/archive", {}, 403);
});

await test("thành viên tạo dự án cùng story ban đầu", async () => {
  const r = await expect(M, "POST", "/api/projects", {
    name: "Dự án API test", description: "Mô tả", owner: "member@holatech.tech",
    default_reviewer: "member@holatech.tech", jira_url: "https://jr.hola.tech/browse/TEST",
    goals: "Mục tiêu", scope_in: "Trong", scope_out: "Ngoài", lark_webhook_url: secret,
    stories: [story("Story ban đầu")],
  }, 201);
  pid = r.project.id;
  assert.equal(r.project.has_lark_webhook, true);
  assert(!JSON.stringify(r).includes("project-secret-token"));
  const d = await expect(A, "GET", "/api/projects/" + pid);
  assert.equal(d.stories.length, 1);
  sid = d.stories[0].id;
  await expect(M, "POST", "/api/projects", { name: "dự án api test" }, 409);
  await expect(M, "POST", "/api/projects", { name: "" }, 400);
  await expect(M, "POST", "/api/projects", { name: "Webhook sai", lark_webhook_url: "https://example.com/hook" }, 400);
  await expect(M, "POST", "/api/projects", { name: "Reviewer sai", default_reviewer: "dungnv" }, 400);
  await expect(M, "POST", "/api/projects", { name: "Story sai", stories: [{ title: "" }] }, 422);
});

await test("webhook chỉ ghi, giữ nguyên khi bỏ trống", async () => {
  await expect(M, "PATCH", "/api/projects/" + pid, { description: "Đã sửa", lark_webhook_url: "" });
  for (const p of ["/api/projects", "/api/projects/" + pid, "/projects/" + pid, "/", "/designs"]) {
    const r = await call(A, "GET", p);
    assert.equal(r.status, 200);
    assert(!r.text.includes("project-secret-token"), p);
  }
  const d = await expect(A, "GET", "/api/projects/" + pid);
  assert.equal(d.project.has_lark_webhook, true);
  assert.equal(d.project.description, "Đã sửa");
});

await test("tạo design từ story, điền người duyệt và liên kết hai chiều", async () => {
  did = await createDesign(M, "Dự án API test", { story_ids: [sid] });
  const g = await expect(M, "GET", "/api/designs/" + did);
  assert.equal(g.design.reviewer, "member@holatech.tech");
  assert(g.draft.s1.problem.includes("xem dữ liệu"));
  const links = await expect(M, "GET", "/api/designs/" + did + "/stories");
  assert.deepEqual(links.linked.map(s => s.id), [sid]);
  const s = await expect(M, "GET", "/api/stories/" + sid);
  assert.deepEqual(s.story.design_ids, [did]);
  await expect(M, "PUT", "/api/stories/" + sid + "/designs", { design_ids: ["legacysingular"] }, 400);
  await expect(M, "PUT", "/api/designs/legacyjuuse/stories", { story_ids: [sid] }, 400);
  const c = g.draft; c.project = "Juuse";
  await expect(M, "PUT", "/api/designs/" + did + "/draft", { content: c }, 409);
});

await test("quyền duyệt, sửa và xoá user story", async () => {
  await expect(M, "POST", "/api/stories/" + sid + "/transition", { status: "approved" }, 403);
  await expect(M, "POST", "/api/stories/" + sid + "/transition", { status: "review" });
  await expect(D, "GET", "/api/stories/" + sid, undefined, 403);
  await expect(D, "POST", "/api/stories/" + sid + "/transition", { status: "approved" }, 403);
  await expect(A, "POST", "/api/stories/" + sid + "/transition", { status: "approved" });
  await expect(M, "PATCH", "/api/stories/" + sid, { title: "Sửa trái phép" }, 403);
  await expect(M, "DELETE", "/api/stories/" + sid, undefined, 403);
  await expect(A, "PATCH", "/api/stories/" + sid, { title: "Đã mở lại" });
  const s = await expect(A, "GET", "/api/stories/" + sid);
  assert.equal(s.story.status, "draft");
  await expect(A, "PATCH", "/api/stories/" + sid, { title: "Xung đột", revision: 1 }, 409);
});

await test("Dung duyệt và nhận xét story Singular", async () => {
  const r = await expect(M, "POST", "/api/projects/singular/stories", story("Story Singular"), 201);
  ssid = r.story.id;
  await expect(D, "POST", "/api/projects/singular/stories", story(), 403);
  await expect(D, "PATCH", "/api/stories/" + ssid, { title: "x" }, 403);
  await expect(M, "POST", "/api/stories/" + ssid + "/transition", { status: "review" });
  await expect(D, "POST", "/api/stories/" + ssid + "/transition", { status: "draft", comment: "" }, 400);
  await expect(D, "POST", "/api/stories/" + ssid + "/transition", { status: "draft", comment: "Cần bổ sung" });
  await expect(M, "POST", "/api/stories/" + ssid + "/transition", { status: "review" });
  await expect(D, "POST", "/api/stories/" + ssid + "/transition", { status: "approved" });
  await expect(D, "POST", "/api/stories/" + ssid + "/comments", { body: "Đồng ý" }, 201);
  const s = await expect(D, "GET", "/api/stories/" + ssid);
  assert.equal(s.story.status, "approved");
  assert.equal(s.comments.length, 2);
  await expect(D, "DELETE", "/api/stories/" + ssid, undefined, 403);
  await expect(D, "GET", "/api/designs/" + did + "/stories", undefined, 403);
});

await test("nhập nhiều story: lưu tất cả hoặc không lưu dòng nào", async () => {
  const before = (await expect(M, "GET", "/api/projects/" + pid + "/stories")).stories.length;
  const bad = await expect(M, "POST", "/api/projects/" + pid + "/import", { stories: [story("Hợp lệ"), { title: "" }] }, 422);
  assert.equal(bad.errors[0].row, 2);
  assert.equal((await expect(M, "GET", "/api/projects/" + pid + "/stories")).stories.length, before);
  const rows = Array.from({ length: 120 }, (_, i) => story("Nhập " + (i + 1)));
  const r = await expect(M, "POST", "/api/projects/" + pid + "/import", { stories: rows }, 201);
  assert.equal(r.count, 120);
  assert(r.stories.every(s => s.status === "draft"));
  assert.equal(new Set(r.stories.map(s => s.number)).size, 120);
  await expect(D, "POST", "/api/projects/" + pid + "/import", { stories: [story()] }, 403);
  await expect(D, "POST", "/api/projects/singular/import", { stories: [story()] }, 403);
});

await test("thao tác hàng loạt và xoá story", async () => {
  const list = (await expect(M, "GET", "/api/projects/" + pid + "/stories")).stories.filter(s => s.title.startsWith("Nhập "));
  const ids = list.slice(0, 3).map(s => s.id);
  const url = "/api/projects/" + pid + "/stories";
  await expect(M, "PATCH", url, { action: "priority", ids, priority: "low" });
  await expect(M, "PATCH", url, { action: "link", ids, design_ids: [did] });
  await expect(M, "PATCH", url, { action: "status", ids, status: "review" });
  await expect(M, "PATCH", url, { action: "status", ids, status: "approved" }, 403);
  await expect(A, "PATCH", url, { action: "status", ids, status: "approved" });
  await expect(M, "PATCH", url, { action: "delete", ids }, 403);
  await expect(A, "PATCH", url, { action: "delete", ids: list.map(s => s.id) });
  assert.equal((await expect(A, "GET", "/api/projects/" + pid + "/stories")).stories.length, 1);
});

await test("hồi quy design: lưu, gửi, nhận xét, đổi người duyệt, duyệt, export", async () => {
  let since = (await notes()).length;
  await submit(M, did, "Dự án API test");
  assert.deepEqual(await larkPaths(since), ["/project-secret-token"]);
  const cm = await expect(M, "POST", "/api/designs/" + did + "/comments", { body: "Nhận xét kiểm thử" }, 201);
  assert(cm.comments.some(c => c.body === "Nhận xét kiểm thử"));
  await expect(M, "PATCH", "/api/designs/" + did + "/reviewer", { reviewer: "Phạm Văn Khánh" });
  await expect(A, "PATCH", "/api/designs/" + did + "/reviewer", { reviewer: "dungnv" }, 400);
  await expect(M, "POST", "/api/designs/" + did + "/review", { decision: "approve" }, 403);
  await expect(A, "POST", "/api/designs/" + did + "/review", { decision: "approve", comment: "OK" });
  const g = await expect(A, "GET", "/api/designs/" + did);
  assert.equal(g.design.status, "approved");
  const md = await call(A, "GET", "/api/designs/" + did + "/export.md");
  assert.equal(md.status, 200);
  assert(md.text.includes("User story liên kết"));
  const cid = cm.comments.find(c => c.body === "Nhận xét kiểm thử").id;
  await expect(M, "DELETE", "/api/designs/" + did + "/comments/" + cid);
  await expect(M, "DELETE", "/api/designs/" + did, undefined, 403);
});

await test("định tuyến Lark mặc định, Singular và fallback", async () => {
  let since = (await notes()).length;
  const j = await createDesign(A, "Juuse");
  await submit(A, j, "Juuse");
  assert.deepEqual(await larkPaths(since), ["/default"]);

  since = (await notes()).length;
  sdid = await createDesign(A, SING, { story_ids: [ssid] });
  await submit(A, sdid, SING);
  assert.deepEqual(await larkPaths(since), ["/singular"]);
  since = (await notes()).length;
  await expect(D, "POST", "/api/designs/" + sdid + "/review", { decision: "approve" });
  assert.deepEqual(await larkPaths(since), ["/singular"]);
  await expect(D, "POST", "/api/designs/" + j + "/review", { decision: "approve" }, 403);

  since = (await notes()).length;
  const f = await createDesign(A, SING);
  await submit(F, f, SING);
  assert.deepEqual(await larkPaths(since), ["/default"]);

  await expect(M, "PATCH", "/api/projects/" + pid, { clear_lark_webhook: true });
  const p = await expect(A, "GET", "/api/projects/" + pid);
  assert.equal(p.project.has_lark_webhook, false);
});

await test("đổi tên dự án giữ liên kết và quyền của Dung", async () => {
  await expect(M, "PATCH", "/api/projects/" + pid, { name: "Dự án API đã đổi tên" });
  const g = await expect(A, "GET", "/api/designs/" + did);
  assert.equal(g.design.project, "Dự án API đã đổi tên");
  assert.equal(g.latest.content.project, "Dự án API đã đổi tên");
  const old = { ...g.latest.content, project: "Dự án API test" };
  await expect(A, "PUT", "/api/designs/" + did + "/draft", { content: old });
  assert.equal((await expect(A, "GET", "/api/designs/" + did)).design.project, "Dự án API đã đổi tên");

  await expect(M, "PATCH", "/api/projects/singular", { name: "Singular đổi tên" });
  try {
    const d = await expect(D, "GET", "/api/designs");
    assert(d.designs.length > 0 && d.designs.every(x => x.project === "Singular đổi tên"));
    await expect(D, "GET", "/api/designs/" + sdid);
    await expect(D, "GET", "/api/designs/" + did, undefined, 403);
    const b = await boot(D, "/d/" + sdid + "/review");
    assert.equal(b.user.canApprove, true);
  } finally {
    await expect(M, "PATCH", "/api/projects/singular", { name: SING });
  }
});

await test("lưu trữ và khôi phục dự án", async () => {
  await expect(M, "POST", "/api/projects/" + pid + "/archive", {});
  assert.equal((await expect(A, "GET", "/api/projects/" + pid)).project.archived, true);
  await expect(M, "POST", "/api/projects/" + pid + "/stories", story(), 409);
  await expect(M, "POST", "/api/designs", { title: "x", project: "Dự án API đã đổi tên", author: "member@holatech.tech" }, 409);
  await expect(M, "PATCH", "/api/projects/" + pid, { description: "x" }, 409);
  await expect(M, "POST", "/api/projects/" + pid + "/restore", {});
  assert.equal((await expect(A, "GET", "/api/projects/" + pid)).project.archived, false);
});

await test("xoá design gỡ liên kết; chặn yêu cầu khác nguồn", async () => {
  await expect(A, "DELETE", "/api/designs/" + did);
  const s = await expect(A, "GET", "/api/stories/" + sid);
  assert.deepEqual(s.story.design_ids, []);
  const r = await call(M, "POST", "/api/projects", { name: "Khác nguồn" }, { origin: "https://example.com" });
  assert.equal(r.status, 403);
});

console.log("API: " + passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
