// Kiểm thử các tool MCP/REST bổ sung để ngang quyền với web. Chạy qua tests/projects-local.mjs.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes } from "node:crypto";

const A = process.env.DD_ADMIN, M = process.env.DD_MEMBER, D = process.env.DD_DUNG;
let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log("PASS mcp-full: " + name); }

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
function seedToken(email) {
  const token = "dd_" + randomBytes(32).toString("base64url");
  localDb("INSERT INTO api_tokens (id, user_email, name, token_hash, prefix, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    randomBytes(6).toString("hex"), email, "mcp-full test", createHash("sha256").update(token).digest("hex"), token.slice(0, 9), new Date().toISOString());
  return token;
}
async function web(base, method, p, body, status) {
  const r = await fetch(base + p, { method, headers: body !== undefined ? { "content-type": "application/json" } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => null);
  if (status !== undefined) assert.equal(r.status, status, method + " " + p + " -> " + r.status + " " + JSON.stringify(d));
  else assert.ok(r.ok, method + " " + p + " -> " + r.status + " " + JSON.stringify(d));
  return d;
}
let rpcId = 0;
async function tool(token, name, args = {}) {
  const r = await fetch(A + "/mcp", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + token }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name, arguments: args } }) });
  const j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  assert.ok(j.result, JSON.stringify(j));
  return { isError: !!j.result.isError, data: j.result.structuredContent, text: j.result.content[0].text };
}
async function ok(token, name, args) { const r = await tool(token, name, args); assert.equal(r.isError, false, name + ": " + r.text); return r.data; }
async function denied(token, name, args, status) {
  const r = await tool(token, name, args);
  assert.equal(r.isError, true, name + " should fail: " + r.text);
  if (status !== undefined) assert.equal(r.data.status, status, name + ": " + r.text);
  return r.data;
}
async function restTool(token, name, args = {}) {
  const r = await fetch(A + "/api/v1/tools/" + name, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + token }, body: JSON.stringify(args) });
  return { status: r.status, data: await r.json().catch(() => null) };
}
const noSecrets = (v) => assert.ok(!JSON.stringify(v).includes("larksuite.com/open-apis") && !JSON.stringify(v).includes('"lark_webhook_url"'), "webhook leaked: " + JSON.stringify(v).slice(0, 300));

const admin = seedToken("khanhpv@holatech.tech");
const member = seedToken("member@holatech.tech");
const dung = seedToken("dungnv@hola.tech");
const NEW_TOOLS = ["get_project", "list_users", "lookup_jira", "get_design_version", "list_design_events", "get_design_stories",
  "create_project", "update_project", "archive_project", "restore_project", "get_project_deletion", "delete_project",
  "create_design", "save_design_draft", "save_design_version", "review_design", "set_design_reviewer", "delete_design", "delete_comment", "link_design_stories",
  "create_story", "import_stories", "update_story", "transition_story", "delete_story", "add_story_comment", "link_story_designs", "bulk_update_stories",
  "create_document", "update_document", "add_document_version", "delete_document"];

let proj, story1, story2, design, juuseDesign;

await test("tools/list có đủ tool mới, schema hợp lệ; REST liệt kê tool", async () => {
  const r = await fetch(A + "/mcp", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + admin }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
  const tools = (await r.json()).result.tools;
  const names = tools.map(t => t.name);
  assert.equal(new Set(names).size, names.length, "duplicate tool names");
  for (const n of ["list_projects", "list_designs", "get_design", "list_comments", "add_comment", "list_stories", "get_story", "list_documents", "get_document", "submit_design", ...NEW_TOOLS]) assert.ok(names.includes(n), "missing " + n);
  assert.equal(names.length, 42);
  for (const t of tools) { assert.equal(t.inputSchema.type, "object"); assert.ok(t.description.length > 20, t.name); }
  for (const n of ["archive_project", "delete_project", "delete_design", "delete_comment", "delete_story", "delete_document"]) {
    assert.ok(tools.find(t => t.name === n).inputSchema.properties.confirm, n + " confirm");
  }
  assert.ok(!names.some(n => /token/.test(n)), "token management must stay web-only");
  const idx = await fetch(A + "/api/v1/tools", { headers: { authorization: "Bearer " + member } });
  assert.equal(idx.status, 200);
  assert.equal((await idx.json()).tools.length, 42);
  assert.equal((await restTool(admin, "khong_co")).status, 404);
});

await test("dự án: tạo, đọc, sửa, webhook chỉ ghi và luôn bị che; Dung bị giới hạn", async () => {
  const c = await ok(member, "create_project", { name: "MCP Full Project", goals: "Mục tiêu", lark_webhook_url: "https://open.larksuite.com/open-apis/bot/v2/hook/local-only-mcpfull" });
  proj = c.project;
  assert.equal(proj.name, "MCP Full Project");
  noSecrets(c);
  const g = await ok(member, "get_project", { project: proj.id });
  assert.equal(g.project.id, proj.id);
  assert.equal(g.project.has_lark_webhook, true);
  noSecrets(g);
  const u = await ok(member, "update_project", { project: "MCP Full Project", description: "Mô tả mới", scope_in: "Trong phạm vi" });
  assert.equal(u.project.description, "Mô tả mới");
  noSecrets(u);
  const stored = localDb("SELECT lark_webhook_url FROM projects WHERE id = ?", proj.id)[0];
  assert.equal(stored.lark_webhook_url, "https://open.larksuite.com/open-apis/bot/v2/hook/local-only-mcpfull");
  const users = await ok(member, "list_users");
  assert.ok(users.users.some(x => x.email === "khanhpv@holatech.tech"));
  const jira = await ok(member, "lookup_jira", { key: "JUUS-1" });
  assert.equal(typeof jira.ok, "boolean");
  await denied(dung, "create_project", { name: "Dung tạo" }, 403);
  await denied(dung, "get_project", { project: proj.id }, 403);
  await denied(dung, "update_project", { project: proj.id, description: "x" }, 403);
  const dg = await ok(dung, "get_project", { project: "singular" });
  assert.equal(dg.project.id, "singular");
});

await test("user story: tạo, nhập, sửa, chuyển trạng thái, nhận xét, liên kết design", async () => {
  const s1 = await ok(member, "create_story", { project: proj.id, title: "Story full 1", as_role: "dev", want: "làm A", benefit: "được B", acceptance: ["Tiêu chí 1"] });
  story1 = s1.story.id;
  const imp = await ok(member, "import_stories", { project: proj.id, stories: [{ title: "Story full 2" }, { title: "Story full 3" }] });
  assert.equal(imp.count, 2);
  story2 = imp.stories[0].id;
  const bad = await denied(member, "import_stories", { project: proj.id, stories: [{ title: "" }] }, 422);
  assert.ok(bad);
  const up = await ok(member, "update_story", { story_id: story1, priority: "high", want: "làm A tốt hơn" });
  assert.equal(up.story.priority, "high");
  const t1 = await ok(member, "transition_story", { story_id: story1, status: "review" });
  assert.equal(t1.status, "review");
  await denied(member, "transition_story", { story_id: story1, status: "approved" }, 403);
  const t2 = await ok(admin, "transition_story", { story_id: story1, status: "approved" });
  assert.equal(t2.status, "approved");
  await ok(member, "add_story_comment", { story_id: story1, body: "Nhận xét story qua MCP" });
  const gs = await ok(member, "get_story", { story_id: story1 });
  assert.ok(gs.comments.some(c => c.body === "Nhận xét story qua MCP" && c.author === "member@holatech.tech"));
  await denied(dung, "create_story", { project: proj.id, title: "Dung" }, 403);
  await denied(dung, "update_story", { story_id: story1, title: "Dung" }, 403);
});

await test("design: tạo nháp, lưu nháp, lưu phiên bản, liên kết story, đổi người duyệt", async () => {
  const c = await ok(member, "create_design", { project: proj.id, title: "Design full", story_ids: [story1] });
  design = c.id;
  assert.ok(design);
  let g = await ok(member, "get_design", { design_id: design });
  assert.equal(g.design.status, "draft");
  assert.deepEqual(g.linked_stories.map(s => s.id), [story1]);
  const content = {
    title: "Design full", project: proj.name, jira: "", author: "member@holatech.tech", reviewer: "",
    s1: { problem: "Vấn đề full", notDoing: "", acceptance: [{ text: "OK", done: false }] },
    s2: [{ part: "BE", impact: "Thêm API", note: "" }],
    s3: { steps: ["Bước 1"], rules: "", edges: [], diagram: "" },
    s4: { na: true, naReason: "Không đổi DB", tables: [] },
    s5: [{ text: "Test", done: false }], s5na: false, s5naReason: "", s6: [],
  };
  await ok(member, "save_design_draft", { design_id: design, content });
  g = await ok(member, "get_design", { design_id: design });
  assert.equal(g.design.has_draft, true);
  const v = await ok(member, "save_design_version", { design_id: design, content, note: "phiên bản 1" });
  assert.equal(v.version, 1);
  const gv = await ok(member, "get_design_version", { design_id: design, version: 1 });
  assert.equal(gv.content.s1.problem, "Vấn đề full");
  const link = await ok(member, "link_design_stories", { design_id: design, story_ids: [story1, story2] });
  assert.equal(link.ok, true);
  const ds = await ok(member, "get_design_stories", { design_id: design });
  assert.deepEqual(ds.linked.map(s => s.id).sort(), [story1, story2].sort());
  const webView = await web(M, "GET", "/api/designs/" + design + "/stories");
  assert.deepEqual(webView.linked.map(s => s.id).sort(), [story1, story2].sort());
  await ok(member, "link_story_designs", { story_id: story2, design_ids: [design] });
  await denied(member, "link_design_stories", { design_id: design, story_ids: ["khong-co"] }, 400);
  const rv = await ok(member, "set_design_reviewer", { design_id: design, reviewer: "Phạm Văn Khánh" });
  assert.equal(rv.reviewer, "Phạm Văn Khánh");
  await denied(dung, "create_design", { project: proj.id, title: "Dung" }, 403);
  await denied(dung, "link_design_stories", { design_id: design, story_ids: [] }, 403);
  await denied(dung, "save_design_draft", { design_id: design, content }, 403);
  const ev = await ok(member, "list_design_events", { design_id: design });
  assert.ok(Array.isArray(ev.events));
});

await test("review design: member không duyệt được, admin duyệt; yêu cầu sửa", async () => {
  const sub = await ok(member, "submit_design", { design_id: design });
  assert.equal(sub.status, "review");
  await denied(member, "review_design", { design_id: design, decision: "approve" }, 403);
  await denied(member, "review_design", { design_id: design, decision: "request_changes", comment: "" }, 400);
  const rc = await ok(admin, "review_design", { design_id: design, decision: "request_changes", comment: "Sửa giúp" });
  assert.equal(rc.status, "changes");
  await ok(member, "submit_design", { design_id: design });
  const ap = await restTool(admin, "review_design", { design_id: design, decision: "approve", comment: "OK" });
  assert.equal(ap.status, 200, JSON.stringify(ap.data));
  assert.equal(ap.data.status, "approved");
  const g = await ok(admin, "get_design", { design_id: design });
  assert.equal(g.design.status, "approved");
  assert.ok(g.comments.some(c => c.kind === "approve" && c.author === "Phạm Văn Khánh"));
  await denied(admin, "review_design", { design_id: design, decision: "maybe" }, 400);
  // Dung chỉ duyệt trong Singular
  await denied(dung, "review_design", { design_id: design, decision: "approve" }, 403);
});

await test("comment: xoá cần confirm; chỉ xoá comment của mình trừ admin", async () => {
  const a = await ok(member, "add_comment", { design_id: design, body: "Comment của member" });
  const b = await ok(admin, "add_comment", { design_id: design, body: "Comment của admin" });
  const noConfirm = await denied(member, "delete_comment", { design_id: design, comment_id: a.comment.id }, 400);
  assert.match(noConfirm.error, /confirm/);
  await denied(member, "delete_comment", { design_id: design, comment_id: b.comment.id, confirm: true }, 403);
  const del = await ok(member, "delete_comment", { design_id: design, comment_id: a.comment.id, confirm: true });
  assert.ok(!del.comments.some(c => c.id === a.comment.id));
  await ok(admin, "delete_comment", { design_id: design, comment_id: b.comment.id, confirm: true });
  const lc = await ok(admin, "list_comments", { design_id: design });
  assert.ok(!lc.comments.some(c => c.id === a.comment.id || c.id === b.comment.id));
});

await test("tài liệu: tạo, sửa, thêm phiên bản, xoá chỉ admin và cần confirm", async () => {
  const c = await ok(member, "create_document", { project: proj.id, title: "PRD full", kind: "prd", body_md: "# PRD\n\nBản 1" });
  const docId = c.document.id;
  const u = await ok(member, "update_document", { project: proj.id, document: docId, title: "PRD full v2" });
  assert.equal(u.document.title, "PRD full v2");
  const v = await ok(member, "add_document_version", { project: proj.id, document: docId, version_label: "v2", body_md: "# PRD\n\nBản 2" });
  assert.equal(v.version.version_label, "v2");
  const g = await ok(member, "get_document", { project: proj.id, document: docId });
  assert.match(g.markdown, /Bản 2/);
  await denied(member, "create_document", { project: proj.id, title: "", body_md: "x" }, 400);
  await denied(dung, "create_document", { project: proj.id, title: "Dung", body_md: "x" }, 403);
  await denied(member, "delete_document", { project: proj.id, document: docId }, 400);
  await denied(member, "delete_document", { project: proj.id, document: docId, confirm: true }, 403);
  await ok(admin, "delete_document", { project: proj.id, document: docId, confirm: true });
  const ld = await ok(member, "list_documents", { project: proj.id });
  assert.ok(!ld.documents.some(d => d.id === docId));
});

await test("thao tác hàng loạt story, lưu trữ/khôi phục dự án cần confirm", async () => {
  const pr = await ok(member, "bulk_update_stories", { project: proj.id, ids: [story2], action: "priority", priority: "low" });
  assert.equal(pr.count, 1);
  await denied(member, "bulk_update_stories", { project: proj.id, ids: [story2], action: "delete" }, 400);
  await denied(member, "bulk_update_stories", { project: proj.id, ids: [story2], action: "delete", confirm: true }, 403);
  await denied(member, "archive_project", { project: proj.id }, 400);
  const ar = await ok(member, "archive_project", { project: proj.id, confirm: true });
  assert.equal(ar.project.archived, true);
  await denied(dung, "archive_project", { project: proj.id, confirm: true }, 403);
  const rs = await ok(member, "restore_project", { project: proj.id });
  assert.equal(rs.project.archived, false);
});

await test("xoá: design, story, dự án chỉ admin và cần confirm", async () => {
  const tmpDesign = (await ok(member, "create_design", { project: proj.id, title: "Design sẽ xoá" })).id;
  await denied(admin, "delete_design", { design_id: tmpDesign }, 400);
  await denied(member, "delete_design", { design_id: tmpDesign, confirm: true }, 403);
  await ok(admin, "delete_design", { design_id: tmpDesign, confirm: true });
  await denied(admin, "get_design", { design_id: tmpDesign }, 404);

  const tmpStory = (await ok(member, "create_story", { project: proj.id, title: "Story sẽ xoá" })).story.id;
  await denied(admin, "delete_story", { story_id: tmpStory }, 400);
  await denied(member, "delete_story", { story_id: tmpStory, confirm: true }, 403);
  await ok(admin, "delete_story", { story_id: tmpStory, confirm: true });
  await denied(admin, "get_story", { story_id: tmpStory }, 404);
  const bulkStory = (await ok(member, "create_story", { project: proj.id, title: "Story xoá hàng loạt" })).story.id;
  await ok(admin, "bulk_update_stories", { project: proj.id, ids: [bulkStory], action: "delete", confirm: true });

  const prev = await ok(admin, "get_project_deletion", { project: proj.id });
  assert.equal(prev.project.id, proj.id);
  await denied(member, "get_project_deletion", { project: proj.id }, 403);
  await denied(admin, "delete_project", { project: proj.id, confirm_name: proj.name }, 400);
  await denied(member, "delete_project", { project: proj.id, confirm: true, confirm_name: proj.name }, 403);
  await denied(admin, "delete_project", { project: proj.id, confirm: true, confirm_name: "sai tên" }, 400);
  const del = await restTool(admin, "delete_project", { project: proj.id, confirm: true, confirm_name: proj.name });
  assert.equal(del.status, 200, JSON.stringify(del.data));
  assert.equal(del.data.ok, true);
  await denied(admin, "get_project", { project: proj.id }, 404);
});

console.log("ALL MCP FULL TESTS PASSED: " + passed);
