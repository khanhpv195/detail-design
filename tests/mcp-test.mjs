// Kiểm thử token API cá nhân, MCP (/mcp) và REST (/api/v1). Chạy qua tests/projects-local.mjs.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes } from "node:crypto";

const A = process.env.DD_ADMIN, M = process.env.DD_MEMBER, D = process.env.DD_DUNG;
const notes = async () => (await fetch(process.env.DD_NOTIFICATIONS)).json();
let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log("PASS mcp: " + name); }

async function web(base, method, path, body, status) {
  const r = await fetch(base + path, { method, headers: body !== undefined ? { "content-type": "application/json" } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let data = null; try { data = JSON.parse(text); } catch { data = text; }
  if (status !== undefined) assert.equal(r.status, status, method + " " + path + " -> " + r.status + " " + text.slice(0, 300));
  return { status: r.status, data, headers: r.headers };
}
function findDb(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) { const found = findDb(f); if (found) return found; }
    else if (e.name.endsWith(".sqlite")) {
      const c = new DatabaseSync(f);
      const ok = c.prepare("SELECT name FROM sqlite_master WHERE name='api_tokens'").get();
      c.close();
      if (ok) return f;
    }
  }
}
function localDb(sql, ...args) {
  const c = new DatabaseSync(findDb(path.join(process.env.DD_TEST_TMP, "state")));
  try {
    c.exec("PRAGMA busy_timeout=5000");
    if (sql.startsWith("SELECT")) return c.prepare(sql).all(...args).map(r => ({ ...r }));
    c.prepare(sql).run(...args);
    return [];
  } finally { c.close(); }
}
const tokenRows = () => localDb("SELECT id, user_email, name, revoked_at FROM api_tokens ORDER BY id");

async function createToken(base, name) {
  // Only the admin can manage tokens on the web. Seed other users' tokens locally
  // to keep checking that MCP/REST still apply the token owner's permissions.
  if (base !== A) {
    const token = "dd_" + randomBytes(32).toString("base64url");
    const id = randomBytes(6).toString("hex");
    const email = base === M ? "member@holatech.tech" : base === D ? "dungnv@hola.tech" : null;
    assert.ok(email);
    localDb("INSERT INTO api_tokens (id, user_email, name, token_hash, prefix, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      id, email, name, createHash("sha256").update(token).digest("hex"), token.slice(0, 9), new Date().toISOString());
    return { token, info: { id, name } };
  }
  const r = await web(base, "POST", "/api/tokens", { name }, 201);
  assert.match(r.data.token, /^dd_[A-Za-z0-9_-]{43}$/);
  return r.data;
}
async function rest(token, method, path, body) {
  const headers = {};
  if (token) headers.authorization = "Bearer " + token;
  if (body !== undefined) headers["content-type"] = "application/json";
  const r = await fetch(A + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let data = null; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data, headers: r.headers };
}
let rpcId = 0;
async function rpc(token, method, params, extraHeaders = {}) {
  const headers = { "content-type": "application/json", accept: "application/json, text/event-stream", ...extraHeaders };
  if (token) headers.authorization = "Bearer " + token;
  const r = await fetch(A + "/mcp", { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }) });
  const text = await r.text();
  let data = null; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data };
}
async function tool(token, name, args = {}) {
  const r = await rpc(token, "tools/call", { name, arguments: args });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(r.data.result, JSON.stringify(r.data));
  return { isError: !!r.data.result.isError, data: r.data.result.structuredContent, text: r.data.result.content[0].text };
}
async function okTool(token, name, args) { const r = await tool(token, name, args); assert.equal(r.isError, false, name + ": " + r.text); return r.data; }

const fullContent = (project, title) => ({
  title, project, jira: "", author: "", reviewer: "",
  s1: { problem: "Vấn đề thử nghiệm MCP", notDoing: "", acceptance: [{ text: "Đọc được qua MCP", done: false }] },
  s2: [{ part: "BE", impact: "Thêm API", note: "" }],
  s3: { steps: ["Bước 1"], rules: "", edges: [], diagram: "" },
  s4: { na: true, naReason: "Không đổi DB", tables: [] },
  s5: [{ text: "Test", done: false }], s5na: false, s5naReason: "",
  s6: [],
});

const tokens = {};
await test("tạo token trên web: hiện một lần, danh sách chỉ có prefix, chỉ chủ token thấy", async () => {
  const page = await fetch(A + "/tokens");
  assert.equal(page.status, 200);
  assert.match(await page.text(), /data-page="tokens"/);
  tokens.admin = await createToken(A, "Claude admin");
  tokens.member = await createToken(M, "Claude member");
  tokens.dung = await createToken(D, "Claude dung");
  const list = (await web(A, "GET", "/api/tokens", undefined, 200)).data.tokens;
  assert.equal(list.length, 1);
  assert.equal(list[0].prefix, tokens.admin.token.slice(0, 9));
  assert.ok(!JSON.stringify(list).includes(tokens.admin.token));
  assert.equal(list[0].name, "Claude admin");
  const mlist = await web(M, "GET", "/api/tokens", undefined, 403);
  assert.equal(mlist.data.tokens, undefined);
  // Không thu hồi được token của người khác
  await web(M, "DELETE", "/api/tokens/" + tokens.admin.info.id, undefined, 403);
  // Chặn yêu cầu khác nguồn
  const x = await fetch(A + "/api/tokens", { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example" }, body: "{}" });
  assert.equal(x.status, 403);
});

await test("không có token / token sai / token đã thu hồi: 401 trên /mcp và /api/v1", async () => {
  for (const path of ["/mcp", "/api/v1/projects"]) {
    const method = path === "/mcp" ? "POST" : "GET";
    const r1 = await rest(null, method, path, path === "/mcp" ? { jsonrpc: "2.0", id: 1, method: "ping" } : undefined);
    assert.equal(r1.status, 401, path);
    assert.match(r1.headers.get("www-authenticate") || "", /Bearer/);
    assert.equal((await rest("dd_" + "x".repeat(43), method, path, path === "/mcp" ? {} : undefined)).status, 401);
    assert.equal((await rest("not-a-token", method, path)).status, 401);
  }
  // Cookie/phiên web (LOCAL_DEV_EMAIL) không thay được token
  assert.equal((await fetch(A + "/api/v1/projects")).status, 401);
  const tmp = await createToken(A, "revoke me");
  assert.equal((await rest(tmp.token, "GET", "/api/v1/projects")).status, 200);
  await web(A, "DELETE", "/api/tokens/" + tmp.info.id, undefined, 200);
  const memberTemp = await createToken(M, "revoke member locally");
  assert.equal((await rest(memberTemp.token, "GET", "/api/v1/projects")).status, 200);
  localDb("UPDATE api_tokens SET revoked_at = ? WHERE id = ?", new Date().toISOString(), memberTemp.info.id);
  assert.equal((await rest(memberTemp.token, "GET", "/api/v1/projects")).status, 401);
  assert.equal((await rest(tmp.token, "GET", "/api/v1/projects")).status, 401);
  assert.equal((await rpc(tmp.token, "tools/list")).status, 401);
  // Token không mở được các trang/API web khác khi không có Access (đường dẫn khác vẫn theo Access)
  const other = await fetch(A + "/api/projects", { headers: { authorization: "Bearer " + tokens.admin.token } });
  assert.equal(other.status, 200); // local dev: vẫn là LOCAL_DEV_EMAIL, token không đổi danh tính
});

await test("MCP initialize, notifications/initialized, ping, tools/list", async () => {
  const init = await rpc(tokens.admin.token, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  assert.equal(init.status, 200);
  assert.equal(init.data.jsonrpc, "2.0");
  assert.equal(init.data.result.protocolVersion, "2025-06-18");
  assert.ok(init.data.result.capabilities.tools);
  assert.equal(init.data.result.serverInfo.name, "detail-design");
  const old = await rpc(tokens.admin.token, "initialize", { protocolVersion: "1999-01-01" });
  assert.equal(old.data.result.protocolVersion, "2025-06-18");
  const n = await fetch(A + "/mcp", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + tokens.admin.token }, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) });
  assert.equal(n.status, 202);
  assert.deepEqual((await rpc(tokens.admin.token, "ping")).data.result, {});
  const list = (await rpc(tokens.admin.token, "tools/list")).data.result.tools;
  assert.deepEqual(list.map(t => t.name).slice(0, 10), ["list_projects", "list_designs", "get_design", "list_comments", "add_comment", "list_stories", "get_story", "list_documents", "get_document", "submit_design"]);
  for (const t of list) { assert.equal(t.inputSchema.type, "object"); assert.ok(t.description.length > 20); }
  assert.ok(!list.some(t => /token/.test(t.name)), "token management stays web-only");
  const unknown = await rpc(tokens.admin.token, "tools/call", { name: "approve_design", arguments: {} });
  assert.equal(unknown.data.error.code, -32602);
  assert.equal((await rpc(tokens.admin.token, "resources/list")).data.error.code, -32601);
  const bad = await fetch(A + "/mcp", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + tokens.admin.token }, body: "{not json" });
  assert.equal(bad.status, 400);
  assert.equal((await fetch(A + "/mcp", { headers: { authorization: "Bearer " + tokens.admin.token } })).status, 405);
  assert.equal((await rest(tokens.admin.token, "GET", "/mcp/")).status, 401);
});

let projects, juuse, singular, designId;
await test("list_projects và phạm vi dự án của Dung", async () => {
  projects = (await okTool(tokens.admin.token, "list_projects")).projects;
  assert.ok(projects.length >= 2);
  juuse = projects.find(p => p.id === "juuse");
  singular = projects.find(p => p.id === "singular");
  assert.ok(juuse && singular);
  assert.ok(!projects.some(p => "lark_webhook_masked" in p));
  const dp = (await okTool(tokens.dung.token, "list_projects")).projects;
  assert.deepEqual(dp.map(p => p.id), ["singular"]);
  const r = await rest(tokens.member.token, "GET", "/api/v1/projects");
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.projects.map(p => p.id).sort(), projects.map(p => p.id).sort());
  assert.deepEqual((await rest(tokens.admin.token, "GET", "/api/v1/me")).data, { email: "khanhpv@holatech.tech", name: "Phạm Văn Khánh" });
});

await test("submit_design tạo design mới: cùng kiểm tra và thông báo như web", async () => {
  const before = (await notes()).length;
  const bad = await tool(tokens.member.token, "submit_design", { project: "juuse", title: "Thiếu nội dung", content: { title: "Thiếu nội dung", project: juuse.name } });
  assert.equal(bad.isError, true);
  assert.equal(bad.data.status, 422);
  assert.ok(Array.isArray(bad.data.errors) && bad.data.errors.length);
  assert.ok(bad.data.design_id);
  const noProject = await tool(tokens.member.token, "submit_design", { content: fullContent("", "x") });
  assert.equal(noProject.data.status, 400);
  const dung = await tool(tokens.dung.token, "submit_design", { project: "singular", content: fullContent(singular.name, "Dung tạo") });
  assert.equal(dung.isError, true);
  assert.equal(dung.data.status, 403);

  const r = await okTool(tokens.member.token, "submit_design", { project: "juuse", content: fullContent(juuse.name, "MCP submit test"), note: "qua MCP" });
  designId = r.design_id;
  assert.equal(r.created, true);
  assert.equal(r.version, 1);
  assert.equal(r.status, "review");
  assert.equal(r.event, "submitted");
  await new Promise(res => setTimeout(res, 800));
  const sent = (await notes()).slice(before);
  assert.ok(sent.some(n => n.path === "/review" && n.data.id === designId && n.data.event === "submitted"), "review webhook: " + JSON.stringify(sent));
  assert.ok(sent.some(n => n.data && JSON.stringify(n.data).includes("MCP submit test") && n.path !== "/review"), "Lark: " + JSON.stringify(sent));
  const d = (await web(A, "GET", "/api/designs/" + designId, undefined, 200)).data;
  assert.equal(d.design.status, "review");
  assert.equal(d.design.author, "member@holatech.tech");
  // Đang chờ review: gửi lại bị 409 như web
  const again = await tool(tokens.member.token, "submit_design", { design_id: designId });
  assert.equal(again.data.status, 409, JSON.stringify(again.data));
});

await test("list_designs lọc theo dự án, trạng thái, từ khoá và phân trang", async () => {
  const all = await okTool(tokens.admin.token, "list_designs", { project: juuse.name, status: "review", query: "MCP submit" });
  assert.ok(all.designs.some(d => d.id === designId));
  assert.equal(all.page, 1);
  const byId = await okTool(tokens.admin.token, "list_designs", { project: "juuse", page_size: 1 });
  assert.equal(byId.designs.length, 1);
  assert.equal(byId.page_size, 1);
  const none = await okTool(tokens.admin.token, "list_designs", { query: "khong-co-design-nao-ten-nay" });
  assert.equal(none.total, 0);
  const badStatus = await tool(tokens.admin.token, "list_designs", { status: "weird" });
  assert.equal(badStatus.data.status, 400);
  const dungList = await okTool(tokens.dung.token, "list_designs", {});
  assert.ok(!dungList.designs.some(d => d.id === designId));
  const dungJuuse = await tool(tokens.dung.token, "list_designs", { project: "juuse" });
  assert.equal(dungJuuse.data.status, 403);
  const r = await rest(tokens.admin.token, "GET", "/api/v1/designs?project=juuse&status=review&query=MCP%20submit");
  assert.equal(r.status, 200);
  assert.ok(r.data.designs.some(d => d.id === designId));
});

await test("add_comment ghi đúng tên chủ token; list_comments và get_design trả comment", async () => {
  const a = await okTool(tokens.admin.token, "add_comment", { design_id: designId, body: "Nhận xét từ admin qua MCP", section: "s2" });
  assert.equal(a.comment.author, "Phạm Văn Khánh");
  assert.equal(a.comment.section, "s2");
  const m = await rest(tokens.member.token, "POST", "/api/v1/designs/" + designId + "/comments", { body: "Nhận xét từ member qua REST", anchor: "s3" });
  assert.equal(m.status, 201);
  assert.equal(m.data.comment.author, "member@holatech.tech");
  assert.equal(m.data.comment.section, "s3");
  const empty = await tool(tokens.member.token, "add_comment", { design_id: designId, body: "   " });
  assert.equal(empty.data.status, 400);
  const reply = await tool(tokens.member.token, "add_comment", { design_id: designId, body: "trả lời", reply_to: a.comment.id });
  assert.equal(reply.data.status, 400);
  const badSection = await tool(tokens.member.token, "add_comment", { design_id: designId, body: "x", section: "s9" });
  assert.equal(badSection.data.status, 400);
  const dung = await tool(tokens.dung.token, "add_comment", { design_id: designId, body: "Dung ngoài Singular" });
  assert.equal(dung.data.status, 403);

  const lc = await okTool(tokens.member.token, "list_comments", { design_id: designId });
  assert.deepEqual(lc.comments.map(c => c.author), ["Phạm Văn Khánh", "member@holatech.tech"]);
  const web = (await (await fetch(A + "/api/designs/" + designId)).json()).comments;
  assert.deepEqual(web.map(c => [c.id, c.author, c.body]), lc.comments.map(c => [c.id, c.author, c.body]));

  const g = await okTool(tokens.admin.token, "get_design", { design_id: designId });
  assert.equal(g.design.id, designId);
  assert.equal(g.shown_version, 1);
  assert.match(g.markdown, /^# Detail Design: MCP submit test/);
  assert.match(g.markdown, /Vấn đề thử nghiệm MCP/);
  assert.equal(g.content.title, "MCP submit test");
  assert.equal(g.versions.length, 1);
  assert.ok(Array.isArray(g.linked_stories));
  assert.equal(g.comments.length, 2);
  const v1 = await okTool(tokens.admin.token, "get_design", { design_id: designId, version: 1 });
  assert.equal(v1.shown_version, 1);
  const missing = await tool(tokens.admin.token, "get_design", { design_id: "khongtontai" });
  assert.equal(missing.data.status, 404);
  const dungGet = await tool(tokens.dung.token, "get_design", { design_id: designId });
  assert.equal(dungGet.data.status, 403);
  const rg = await rest(tokens.admin.token, "GET", "/api/v1/designs/" + designId);
  assert.equal(rg.status, 200);
  assert.equal(rg.data.comments.length, 2);
  assert.equal((await rest(tokens.admin.token, "GET", "/api/v1/designs/" + designId + "/comments")).data.comments.length, 2);
});

await test("submit_design phiên bản mới sau khi bị yêu cầu sửa (qua web)", async () => {
  await web(A, "POST", "/api/designs/" + designId + "/review", { decision: "request_changes", comment: "Sửa giúp" }, 200);
  const r = await rest(tokens.member.token, "POST", "/api/v1/designs/" + designId + "/submit", { content: fullContent(juuse.name, "MCP submit test v2"), note: "sửa theo nhận xét" });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.created, false);
  assert.equal(r.data.version, 2);
  assert.equal(r.data.event, "resubmitted");
  const g = await okTool(tokens.admin.token, "get_design", { design_id: designId });
  assert.equal(g.shown_version, 2);
  assert.equal(g.versions.length, 2);
  assert.ok(g.comments.some(c => c.kind === "request_changes"));
  const old = await okTool(tokens.admin.token, "get_design", { design_id: designId, version: 1 });
  assert.match(old.markdown, /MCP submit test/);
});

await test("stories và documents qua MCP/REST", async () => {
  const st = (await web(M, "POST", "/api/projects/juuse/stories", { title: "Story MCP", as_role: "dev", want: "đọc story", benefit: "nhanh hơn" }, 201)).data;
  const sid = st.ids ? st.ids[0] : (st.story ? st.story.id : st.id);
  assert.ok(sid, JSON.stringify(st));
  const ls = await okTool(tokens.member.token, "list_stories", { project: "juuse" });
  assert.ok(ls.stories.some(s => s.id === sid && s.title === "Story MCP"));
  const gs = await okTool(tokens.member.token, "get_story", { story_id: sid });
  assert.equal(gs.story.id, sid);
  assert.ok(Array.isArray(gs.comments));
  assert.equal((await rest(tokens.member.token, "GET", "/api/v1/stories/" + sid)).data.story.id, sid);
  assert.equal((await rest(tokens.member.token, "GET", "/api/v1/projects/juuse/stories")).status, 200);
  const dungStory = await tool(tokens.dung.token, "list_stories", { project: "juuse" });
  assert.equal(dungStory.data.status, 403);
  const dungGet = await tool(tokens.dung.token, "get_story", { story_id: sid });
  assert.equal(dungGet.data.status, 403);

  const doc = (await web(M, "POST", "/api/projects/juuse/documents", { title: "PRD MCP", kind: "prd", version_label: "v1", body_md: "# PRD MCP\n\nNội dung tài liệu." }, 201)).data;
  const docId = doc.document ? doc.document.id : doc.id;
  assert.ok(docId, JSON.stringify(doc));
  const ld = await okTool(tokens.admin.token, "list_documents", { project: "juuse" });
  assert.ok(ld.documents.some(d => d.id === docId));
  const gd = await okTool(tokens.admin.token, "get_document", { project: "juuse", document: docId });
  assert.match(gd.markdown, /Nội dung tài liệu/);
  const bySlug = await rest(tokens.admin.token, "GET", "/api/v1/projects/juuse/documents/" + encodeURIComponent(gd.document.slug));
  assert.equal(bySlug.status, 200);
  assert.equal((await rest(tokens.admin.token, "GET", "/api/v1/projects/juuse/documents")).status, 200);
  const dungDoc = await tool(tokens.dung.token, "get_document", { project: "juuse", document: docId });
  assert.equal(dungDoc.data.status, 403);
  const noDoc = await tool(tokens.admin.token, "get_document", { project: "juuse", document: "khong-co" });
  assert.equal(noDoc.data.status, 404);
});

await test("REST đường dẫn cũ không có approve/xoá (dùng /api/v1/tools); endpoint lạ 404", async () => {
  assert.equal((await rest(tokens.admin.token, "POST", "/api/v1/designs/" + designId + "/review", { decision: "approve" })).status, 404);
  assert.equal((await rest(tokens.admin.token, "DELETE", "/api/v1/designs/" + designId)).status, 404);
  assert.equal((await rest(tokens.admin.token, "GET", "/api/v1/khong-co")).status, 404);
  const idx = await rest(tokens.admin.token, "GET", "/api/v1");
  assert.equal(idx.status, 200);
  assert.equal(idx.data.api, "v1");
});

await test("Token API chỉ dành cho admin: người khác không thấy link, trang và API trả 403", async () => {
  for (const base of [M, D]) {
    for (const url of ["/", "/designs", "/khong-ton-tai"]) {
      const body = await (await fetch(base + url)).text();
      assert.ok(body.includes('class="topbar'), base + " " + url);
      assert.ok(!body.includes('href="/tokens"'), base + " " + url);
    }
    for (const method of ["GET", "POST"]) {
      const r = await fetch(base + "/tokens", { method });
      assert.equal(r.status, 403, base + " " + method + " /tokens");
      assert.ok(!(await r.text()).includes('id="tokens-app"'));
    }
    const own = base === M ? tokens.member : tokens.dung;
    const before = tokenRows();
    await web(base, "GET", "/api/tokens", undefined, 403);
    await web(base, "POST", "/api/tokens", { name: "Không được tạo" }, 403);
    await web(base, "DELETE", "/api/tokens/" + tokens.admin.info.id, undefined, 403);
    await web(base, "DELETE", "/api/tokens/" + own.info.id, undefined, 403);
    await web(base, "DELETE", "/api/tokens", undefined, 403);
    assert.deepEqual(tokenRows(), before);
  }
  for (const url of ["/", "/designs"]) {
    const body = await (await fetch(A + url)).text();
    assert.ok(body.includes('href="/tokens"'), url);
  }
  const adminPage = await fetch(A + "/tokens");
  assert.equal(adminPage.status, 200);
  assert.ok((await adminPage.text()).includes('id="tokens-app"'));
  const made = await createToken(A, "admin still works");
  const listed = (await web(A, "GET", "/api/tokens", undefined, 200)).data.tokens;
  assert.ok(listed.some(x => x.id === made.info.id && !x.revoked_at));
  assert.equal((await rest(made.token, "GET", "/api/v1/me")).status, 200);
  await web(A, "DELETE", "/api/tokens/" + made.info.id, undefined, 200);
  assert.equal((await rest(made.token, "GET", "/api/v1/me")).status, 401);
});

console.log("ALL MCP TESTS PASSED: " + passed);
