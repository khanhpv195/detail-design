// Detail Design app — Cloudflare Worker + D1
// Public, no login. Routes: pages (/, /d/:id, /d/:id/review, /d/:id/print) + JSON API under /api/*

const STATUS_LABEL = { draft: "Nháp", review: "Chờ review", changes: "Cần sửa", approved: "Đã duyệt" };
// Danh sách dự án lưu trong D1 (migration 0005).
// Danh sách người viết / người duyệt cho ô chọn (giữ đúng thứ tự; client nhận qua window.__BOOT__.authors)
const DEFAULT_REVIEWER = "Phạm Văn Khánh";
const AUTHORS = [
  "Vũ Anh Quân",
  "Thành Vinh",
  "Hùng Hoàng",
  "Phạm Văn Khánh",
  "Hiển",
  "Đoàn Ngọc Long",
];
const PAGE_SIZE = 20;

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
}
function html(body, status = 200) {
  return new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "same-origin" } });
}
function nowIso() { return new Date().toISOString(); }
async function readJson(req) {
  try { return await req.json(); } catch { return null; }
}
function str(v, max = 20000) { return typeof v === "string" ? v.slice(0, max) : ""; }

// ---------------- Content helpers ----------------
function emptyContent() {
  return {
    title: "", project: "", jira: "", author: "", reviewer: "",
    s1: { problem: "", notDoing: "", acceptance: [{ text: "", done: false }] },
    s2: [
      { part: "BE (module / API)", impact: "", note: "" },
      { part: "FE / Admin (màn hình)", impact: "", note: "" },
      { part: "DB", impact: "", note: "" },
      { part: "Job / webhook / đối tác", impact: "", note: "" },
      { part: "Tính năng khác bị liên đới", impact: "", note: "" },
    ],
    s3: {
      steps: ["", "", ""], rules: "",
      edges: [
        { situation: "Dữ liệu thiếu / sai", handling: "", message: "" },
        { situation: "Gọi lặp / chạy đồng thời", handling: "", message: "" },
        { situation: "Đối tác lỗi / timeout", handling: "", message: "" },
      ],
      diagram: "sequenceDiagram\n  actor U as User\n  participant FE\n  participant BE\n  participant DB\n  U->>FE: thao tác\n  FE->>BE: request\n  BE->>DB: ghi / đọc\n  BE-->>FE: kết quả",
    },
    s4: { na: false, naReason: "", tables: [{ name: "", kind: "mới", columns: [
      { col: "id", meaning: "ID", type: "uuid", nullable: "✗", def: "auto", note: "PK" },
      { col: "status", meaning: "Trạng thái", type: "varchar(20)", nullable: "✗", def: "'PENDING'", note: "" },
      { col: "created_at", meaning: "Ngày tạo", type: "timestamptz", nullable: "✗", def: "now()", note: "" },
    ], index: "", fk: "", migration: "" }] },
    s5na: false, s5naReason: "",
    s5: [
      { text: "Luồng chính", done: false },
      { text: "Từng dòng ở bảng trường hợp biên", done: false },
      { text: "\u0060tsc\u0060, lint pass; test phụ thuộc thời gian dùng fake timers", done: false },
    ],
    s6: [{ q: "", who: "", answer: "" }],
  };
}
const arr = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
function normalize(c) {
  c = obj(c);
  const s1 = obj(c.s1), s3 = obj(c.s3), s4 = obj(c.s4);
  return {
    title: str(c.title, 300).trim(), project: str(c.project, 120).trim(), jira: str(c.jira, 60).trim().toUpperCase(), author: str(c.author, 120).trim(), reviewer: str(c.reviewer, 120).trim(),
    s1: { problem: str(s1.problem), notDoing: str(s1.notDoing), acceptance: arr(s1.acceptance).slice(0, 100).map((a) => ({ text: str(obj(a).text, 2000), done: !!obj(a).done })) },
    s2: arr(c.s2).slice(0, 100).map((r) => ({ part: str(obj(r).part, 500), impact: str(obj(r).impact, 5000), note: str(obj(r).note, 5000) })),
    s3: {
      steps: arr(s3.steps).slice(0, 100).map((s) => str(s, 5000)), rules: str(s3.rules),
      edges: arr(s3.edges).slice(0, 100).map((r) => ({ situation: str(obj(r).situation, 2000), handling: str(obj(r).handling, 5000), message: str(obj(r).message, 2000) })),
      diagram: str(s3.diagram, 20000),
    },
    s4: {
      na: !!s4.na, naReason: str(s4.naReason, 2000),
      tables: arr(s4.tables).slice(0, 30).map((t) => ({
        name: str(obj(t).name, 200), kind: str(obj(t).kind, 50),
        columns: arr(obj(t).columns).slice(0, 200).map((k) => ({ col: str(obj(k).col, 200), meaning: str(obj(k).meaning, 2000), type: str(obj(k).type, 200), nullable: str(obj(k).nullable, 20), def: str(obj(k).def, 500), note: str(obj(k).note, 2000) })),
        index: str(obj(t).index, 5000), fk: str(obj(t).fk, 5000), migration: str(obj(t).migration, 5000),
      })),
    },
    s5: arr(c.s5).slice(0, 100).map((t) => ({ text: str(obj(t).text, 2000), done: !!obj(t).done })),
    s5na: !!c.s5na, s5naReason: str(c.s5naReason, 2000),
    s6: arr(c.s6).slice(0, 100).map((r) => ({ q: str(obj(r).q, 5000), who: str(obj(r).who, 500), answer: str(obj(r).answer, 5000) })),
  };
}
const filled = (s) => typeof s === "string" && s.trim() !== "" && s.trim() !== "...";
const JIRA_FORM_RE = /^[A-Z][A-Z0-9]+-\d+$/;
const DEFAULT_DIAGRAM = emptyContent().s3.diagram.trim();
// Tiến độ từng mục: "na" | "filled" | "empty" (client dùng cùng quy tắc)
function sectionStates(c) {
  const st = {};
  st.s1 = filled(c.s1.problem) || filled(c.s1.notDoing) || c.s1.acceptance.some((a) => filled(a.text)) ? "filled" : "empty";
  st.s2 = c.s2.some((r) => filled(r.impact) || filled(r.note)) ? "filled" : "empty";
  st.s3 = c.s3.steps.some(filled) || filled(c.s3.rules) || c.s3.edges.some((r) => filled(r.handling) || filled(r.message)) || (filled(c.s3.diagram) && c.s3.diagram.trim() !== DEFAULT_DIAGRAM) ? "filled" : "empty";
  st.s4 = c.s4.na ? "na" : c.s4.tables.some((t) => filled(t.name) && t.columns.some((k) => filled(k.col))) ? "filled" : "empty";
  st.s5 = c.s5na ? "na" : c.s5.some((t) => filled(t.text)) ? "filled" : "empty";
  st.s6 = c.s6.some((r) => filled(r.q) || filled(r.who) || filled(r.answer)) ? "filled" : "empty";
  return st;
}
function validateForSubmit(c, projects) {
  const errs = [];
  if (!filled(c.title)) errs.push("Thiếu tên tính năng");
  if (!filled(c.project) || !projects.includes(c.project)) errs.push("Chưa chọn Dự án");
  if (filled(c.jira) && !JIRA_FORM_RE.test(c.jira.trim().toUpperCase())) errs.push("Mã Jira không đúng dạng (VD: JUUS-123)");
  if (!filled(c.author)) errs.push("Thiếu Người viết");
  const st = sectionStates(c);
  if (!filled(c.s1.problem)) errs.push("Mục 1: chưa ghi vấn đề cần giải quyết");
  if (!c.s1.acceptance.some((a) => filled(a.text))) errs.push("Mục 1: cần ít nhất một tiêu chí nghiệm thu");
  if (st.s2 !== "filled") errs.push("Mục 2: Phạm vi ảnh hưởng chưa điền");
  if (!c.s3.steps.some(filled)) errs.push("Mục 3: cần ít nhất một bước trong luồng chính");
  if (c.s4.na) {
    if (!filled(c.s4.naReason)) errs.push("Mục 4: đánh dấu N/A nhưng chưa ghi lý do");
  } else if (st.s4 !== "filled") errs.push("Mục 4: cần ít nhất một bảng DB (có tên bảng và cột), hoặc đánh dấu N/A kèm lý do");
  if (c.s5na) {
    if (!filled(c.s5naReason)) errs.push("Mục 5: đánh dấu N/A nhưng chưa ghi lý do");
  } else if (st.s5 !== "filled") errs.push("Mục 5: cần ít nhất một mục kiểm thử, hoặc đánh dấu N/A kèm lý do");
  return errs;
}

// ---------------- Markdown export (bố cục giống template) ----------------
const BT = "\u0060";
function mdCell(s) { return String(s ?? "").replace(/\r?\n/g, "<br>").replace(/\|/g, "\\|").trim(); }
function mdTable(headers, rows) {
  const out = ["| " + headers.join(" | ") + " |", "|" + headers.map(() => "---").join("|") + "|"];
  for (const r of rows) out.push("| " + r.map(mdCell).join(" | ") + " |");
  return out.join("\n");
}
function fmtDate(iso) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Saigon", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));
}
function codeWrap(s) { s = String(s ?? "").trim(); if (!s) return ""; return s.startsWith(BT) && s.endsWith(BT) ? s : BT + s.replace(/\u0060/g, "'") + BT; }
function statusMd(st) { return ({ draft: "Draft", review: "Reviewing", changes: "Cần sửa", approved: "Approved" })[st] || st; }
function toMarkdown(design, versions, ver) {
  const c = ver.content;
  const L = [];
  L.push("# Detail Design: " + (c.title || "<Tên tính năng>"), "");
  L.push("> Điền trước khi code, review xong mới mở MR. Mục nào không áp dụng ghi " + BT + "N/A" + BT + " kèm lý do.", "");
  L.push(mdTable(["Trường", "Giá trị"], [
    ["Dự án", c.project || ""],
    ["Mã Jira", codeWrap(c.jira) || "—"],
    ["Người viết", (c.author || "@") + " / Người duyệt: " + ((c.reviewer || "").trim() || DEFAULT_REVIEWER)],
    ["Trạng thái", statusMd(design.status)],
  ]), "");
  const vs = versions.filter((v) => v.version <= ver.version);
  L.push(mdTable(["Phiên bản", "Ngày", "Người sửa", "Thay đổi", "Lý do"],
    vs.length ? vs.map((v) => [String(v.version) + ".0", fmtDate(v.created_at), v.author, v.version === 1 ? "Tạo mới" : "Cập nhật", v.note]) : [["1.0", "", "", "Tạo mới", ""]]), "");
  L.push("---", "");
  L.push("## 1. Mục đích");
  L.push("- Giải quyết vấn đề gì (1–3 câu): " + (c.s1.problem || "").replace(/\n/g, " "));
  L.push("- Không làm: " + (c.s1.notDoing || "").replace(/\n/g, " "));
  L.push("- Tiêu chí nghiệm thu:");
  const acc = c.s1.acceptance.filter((a) => filled(a.text));
  if (!acc.length) L.push("  - [ ] ...");
  for (const a of acc) L.push("  - [" + (a.done ? "x" : " ") + "] " + a.text.replace(/\n/g, " "));
  L.push("");
  L.push("## 2. Phạm vi ảnh hưởng", "");
  L.push(mdTable(["Phần", "Ảnh hưởng", "Ghi chú"], c.s2.map((r) => [r.part, r.impact, r.note])), "");
  L.push("## 3. Logic tổng quan", "");
  L.push("**Luồng chính**");
  const steps = c.s3.steps.filter(filled);
  if (!steps.length) L.push("1. ...");
  steps.forEach((s, i) => L.push((i + 1) + ". " + s.replace(/\n/g, " ")));
  L.push("");
  L.push("**Quy tắc nghiệp vụ:** " + (c.s3.rules || "hạn mức, phí, trạng thái (" + BT + "PENDING → DONE / FAILED" + BT + ")..."), "");
  L.push("**Trường hợp biên và lỗi**", "");
  L.push(mdTable(["Tình huống", "Xử lý", "Thông báo / mã lỗi"], c.s3.edges.map((r) => [r.situation, r.handling, r.message])), "");
  if (filled(c.s3.diagram)) {
    L.push("**Sơ đồ (tuỳ chọn)**", "", BT + BT + BT + "mermaid", c.s3.diagram.replace(/\s+$/, ""), BT + BT + BT, "");
  }
  L.push("## 4. Thiết kế bảng DB", "");
  if (c.s4.na) {
    L.push(BT + "N/A" + BT + " — " + (c.s4.naReason || ""), "");
  } else {
    for (const t of c.s4.tables) {
      L.push("### Bảng " + BT + (t.name || "<table>") + BT + " (" + (t.kind || "mới / sửa") + ")", "");
      L.push(mdTable(["Cột", "Ý nghĩa", "Kiểu", "Null", "Mặc định", "Ghi chú"], t.columns.map((k) => [codeWrap(k.col), k.meaning, k.type, k.nullable, codeWrap(k.def), k.note])), "");
      L.push("- Index / unique: " + (t.index || ""));
      L.push("- Quan hệ (FK): " + (t.fk || ""));
      L.push("- Migration: tương thích ngược? cần backfill? cách rollback? " + (t.migration || ""), "");
    }
  }
  L.push("## 5. Kiểm thử");
  if (c.s5na) L.push(BT + "N/A" + BT + " — " + (c.s5naReason || ""));
  else for (const t of c.s5) L.push("- [" + (t.done ? "x" : " ") + "] " + t.text.replace(/\n/g, " "));
  L.push("");
  L.push("## 6. Câu hỏi mở", "");
  L.push(mdTable(["Câu hỏi", "Người trả lời", "Trả lời"], c.s6.length ? c.s6.map((r) => [r.q, r.who, r.answer]) : [["", "", ""]]), "");
  return L.join("\n");
}

// ---------------- Jira ----------------
// Bật khi có đủ secret JIRA_BASE_URL + JIRA_TOKEN. JIRA_AUTH_MODE: "bearer" (PAT, mặc định) hoặc "basic" (email:token, cần JIRA_EMAIL).
// JIRA_COMMENTS_ENABLED = "false" để tắt riêng việc đăng comment (tra cứu vẫn chạy).
function jiraEnabled(env) { return !!(env.JIRA_BASE_URL && env.JIRA_TOKEN); }
function jiraCommentsEnabled(env) { return jiraEnabled(env) && String(env.JIRA_COMMENTS_ENABLED ?? "true").toLowerCase() !== "false"; }
function jiraBase(env) { return String(env.JIRA_BASE_URL || "").replace(/\/+$/, ""); }
function jiraAuthHeader(env) {
  if ((env.JIRA_AUTH_MODE || "bearer").toLowerCase() === "basic") return "Basic " + btoa(unescape(encodeURIComponent((env.JIRA_EMAIL || "") + ":" + env.JIRA_TOKEN)));
  return "Bearer " + env.JIRA_TOKEN;
}
const JIRA_KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/;
async function jiraFetch(env, path, init = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  try {
    return await fetch(jiraBase(env) + path, { ...init, signal: ctl.signal, headers: { authorization: jiraAuthHeader(env), accept: "application/json", ...(init.headers || {}) } });
  } finally { clearTimeout(timer); }
}
async function postJiraComment(env, designId, key, text) {
  key = String(key || "").trim().toUpperCase();
  let status = 0, err = null;
  try {
    if (!JIRA_KEY_RE.test(key)) throw new Error("Mã Jira không hợp lệ: " + (key || "(trống)"));
    const res = await jiraFetch(env, "/rest/api/2/issue/" + encodeURIComponent(key) + "/comment", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ body: text }) });
    status = res.status;
    if (!res.ok) { err = "HTTP " + res.status; console.error("jira comment failed", { designId, key, status }); }
  } catch (e) {
    err = String(e && e.message || e);
    console.error("jira comment error", { designId, key, err });
  }
  try { await logEvent(env, designId, "jira_comment", { key, status, ok: status >= 200 && status < 300, error: err, text }); } catch (e) { console.error("log jira event failed", String(e)); }
}

// ---------------- DB helpers ----------------
// Người duyệt hiện tại: designs.reviewer (đặt qua PATCH /reviewer) nếu có, nếu không thì reviewer trong nội dung như trước.
function withProject(x, d) {
  if (!x) return x;
  const rv = String(d.reviewer || "").trim();
  if (x.content) { if (!x.content.project) x.content.project = d.project || ""; if (rv) x.content.reviewer = rv; return x; }
  if (rv) x.reviewer = rv;
  if (!x.project) x.project = d.project || "";
  return x;
}
async function getDesign(env, id) { return env.DB.prepare("SELECT * FROM designs WHERE id = ?").bind(id).first(); }
async function getVersions(env, id) {
  const r = await env.DB.prepare("SELECT version, author, note, created_by_role, created_at FROM versions WHERE design_id = ? ORDER BY version").bind(id).all();
  return r.results;
}
async function getVersion(env, id, v) {
  const row = v ? await env.DB.prepare("SELECT * FROM versions WHERE design_id = ? AND version = ?").bind(id, v).first()
    : await env.DB.prepare("SELECT * FROM versions WHERE design_id = ? ORDER BY version DESC LIMIT 1").bind(id).first();
  if (!row) return null;
  return { version: row.version, author: row.author, note: row.note, created_at: row.created_at, content: JSON.parse(row.content_json) };
}
// Quyền xoá comment: bot không được; khanhpv@holatech.tech xoá được mọi comment;
// người dùng đã đăng nhập chỉ xoá được comment của chính mình (comments.author = tên hiển thị lúc gửi, hoặc email).
function canDeleteComment(user, cm) {
  if (!user || user.bot || !user.email) return false;
  if (user.email === APPROVER_EMAIL) return true;
  const a = String(cm.author || "");
  return a !== "" && (a === user.name || a.toLowerCase() === user.email);
}
async function getComments(env, id, user = null) {
  const r = await env.DB.prepare("SELECT id, version, section, body, author, role, kind, created_at FROM comments WHERE design_id = ? ORDER BY id").bind(id).all();
  return r.results.map((cm) => ({ ...cm, can_delete: canDeleteComment(user, cm) }));
}
async function logEvent(env, designId, type, detail) {
  await env.DB.prepare("INSERT INTO events (design_id, type, detail, created_at) VALUES (?, ?, ?, ?)").bind(designId, type, detail ? JSON.stringify(detail) : null, nowIso()).run();
}
function designSummary(d) {
  return { id: d.id, title: d.title, project: d.project || "", jira: d.jira, author: d.author, reviewer: d.reviewer || "", status: d.status, status_label: STATUS_LABEL[d.status] || d.status,
    latest_version: d.latest_version, submitted_count: d.submitted_count, has_draft: !!d.draft_json, draft_updated_at: d.draft_updated_at,
    created_at: d.created_at, updated_at: d.updated_at };
}
async function insertVersion(env, design, content, author, note, role) {
  const v = design.latest_version + 1;
  const t = nowIso();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO versions (design_id, version, content_json, author, note, created_by_role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(design.id, v, JSON.stringify(content), author, note, role, t),
    env.DB.prepare("UPDATE designs SET latest_version = ?, title = ?, project = ?, jira = ?, author = ?, reviewer = ?, draft_json = NULL, draft_updated_at = NULL, updated_at = ? WHERE id = ?")
      .bind(v, content.title, content.project || design.project || "", content.jira, content.author || design.author, String(design.reviewer || ""), t, design.id),
  ]);
  return v;
}

// ---------------- Lark (Feishu) group custom bot ----------------
// Bật khi có secret LARK_WEBHOOK_URL. Nếu có LARK_SIGNING_SECRET thì ký theo cách của Lark custom bot:
// key = timestamp + "\n" + secret, message rỗng, HMAC-SHA256, base64; gửi timestamp + sign trong body.
const LARK_LABEL = { submitted: "Cần review", resubmitted: "Gửi lại review", approved: "Đã duyệt", changes_requested: "Yêu cầu sửa" };
const LARK_COLOR = { submitted: "blue", resubmitted: "orange", approved: "green", changes_requested: "red" };
async function larkSign(timestamp, secret) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(timestamp + "\n" + secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new Uint8Array(0));
  return btoa(String.fromCharCode(...new Uint8Array(sig)));
}
function larkEscape(s) { return String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&#38;", "<": "&#60;", ">": "&#62;" }[c])); }
function larkCard(info) {
  const label = LARK_LABEL[info.event] || info.event;
  const field = (name, value) => ({ is_short: true, text: { tag: "lark_md", content: "**" + name + "**\n" + larkEscape(value || "—") } });
  const fields = [
    field("Dự án", info.project),
    field("Tên tính năng", info.title),
    field("Jira", info.jira),
    field("Người viết", info.author),
    field("Phiên bản", info.version ? "v" + info.version : ""),
  ];
  if (info.event === "approved" || info.event === "changes_requested") fields.push(field("Người duyệt", info.reviewer));
  const elements = [{ tag: "div", fields }];
  if (info.comment) elements.push({ tag: "div", text: { tag: "lark_md", content: "**Nhận xét**\n" + larkEscape(info.comment) } });
  elements.push({ tag: "action", actions: [{ tag: "button", text: { tag: "plain_text", content: "Mở trang review" }, type: "primary", url: info.review_url }] });
  return {
    msg_type: "interactive",
    card: {
      config: { wide_screen_mode: true },
      header: { template: LARK_COLOR[info.event] || "blue", title: { tag: "plain_text", content: label + ": " + (info.title || "Detail Design") } },
      elements,
    },
  };
}
// Định tuyến Lark: webhook của dự án → secret Singular (chỉ Singular) → webhook mặc định.
function larkTargetFor(env, project) {
  return larkTargetForProject(env, resolveProject(env, project));
}
async function notifyLark(env, designId, info) {
  const target = larkTargetFor(env, info && info.project);
  if (!target.url) return; // chưa cấu hình: không làm gì
  let status = 0, err = null, code = null;
  try {
    const body = larkCard(info);
    if (env.LARK_SIGNING_SECRET) {
      const ts = String(Math.floor(Date.now() / 1000));
      body.timestamp = ts;
      body.sign = await larkSign(ts, env.LARK_SIGNING_SECRET);
    }
    const res = await fetch(target.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    status = res.status;
    const txt = await res.text();
    try { const j = JSON.parse(txt); code = j.code ?? j.StatusCode ?? null; if (code !== null && code !== 0) err = "Lark code " + code + ": " + (j.msg || j.StatusMessage || ""); } catch { /* non-JSON */ }
    if (!res.ok && !err) err = "HTTP " + res.status;
    if (err) console.error("lark notify failed", { designId, status, err });
  } catch (e) {
    err = String((e && e.message) || e);
    console.error("lark notify error", { designId, err });
  }
  try { await logEvent(env, designId, "lark_notify", { event: info.event, version: info.version, route: target.route, status, ok: status >= 200 && status < 300 && !err, error: err }); } catch (e) { console.error("log lark event failed", String(e)); }
}

// ---------------- Webhook ----------------
async function notifyReview(env, payload, designId) {
  let status = 0, err = null;
  try {
    if (!env.REVIEW_WEBHOOK_SECRET) throw new Error("REVIEW_WEBHOOK_SECRET chưa cấu hình");
    if (!env.REVIEW_WEBHOOK_URL) throw new Error("REVIEW_WEBHOOK_URL chưa cấu hình");
    const res = await fetch(env.REVIEW_WEBHOOK_URL, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + env.REVIEW_WEBHOOK_SECRET },
      body: JSON.stringify(payload),
    });
    status = res.status;
    if (!res.ok) { err = "HTTP " + res.status; console.error("review webhook failed", { designId, status }); }
    else console.log("review webhook ok", { designId, status, event: payload.event });
  } catch (e) {
    err = String(e && e.message || e);
    console.error("review webhook error", { designId, err });
  }
  try { await logEvent(env, designId, "webhook", { event: payload.event, version: payload.version, status, ok: status >= 200 && status < 300, error: err }); } catch (e) { console.error("log webhook event failed", String(e)); }
}

// ---------------- Cloudflare Access ----------------
// Access (Worker-level) chặn trước khi request tới Worker. Worker vẫn tự kiểm tra JWT
// Cf-Access-Jwt-Assertion (chữ ký RS256 bằng khoá công khai của team, aud, iss, hạn dùng)
// và chỉ chấp nhận email @holatech.tech hoặc @gmail.com. Chỉ APPROVER_EMAIL được duyệt design.
const ACCESS_TEAM_DOMAIN = "twilight-flower-7784.cloudflareaccess.com";
const ACCESS_AUD = "f43c271d464b90498a46c4de24e8a6926e70399b2d84358dcab7a76db4bacdfb";
const ALLOWED_EMAIL_DOMAINS = ["holatech.tech", "gmail.com"];
const APPROVER_EMAIL = "khanhpv@holatech.tech";
// Reviewer chỉ cho dự án Singular (23/12/2026): được đăng nhập bằng đúng email này, chỉ xem/nhận xét/duyệt design dự án "Singular Vaults & Options Trading Development".
const SINGULAR_REVIEWER_EMAIL = "dungnv@hola.tech";
const SINGULAR_PROJECT = "Singular Vaults & Options Trading Development";
const EXTRA_ALLOWED_EMAILS = [SINGULAR_REVIEWER_EMAIL];
function isSingularReviewer(user) { return !!user && !user.bot && user.email === SINGULAR_REVIEWER_EMAIL; }
function singularReviewerBlocked(user, project) { return isSingularReviewer(user) && String(project || "").trim() !== ((user && user.singularName) || SINGULAR_PROJECT); }
const SINGULAR_ONLY_MSG = "Bạn chỉ có quyền review design của dự án Singular Vaults & Options Trading Development";
// Chỉ dùng khi chạy local (wrangler dev): bỏ qua Access, coi như LOCAL_DEV_EMAIL.
const EMAIL_NAMES = { "khanhpv@holatech.tech": "Phạm Văn Khánh", "dungnv@hola.tech": "dungnv" };
let accessKeysCache = { at: 0, keys: {} };
function b64urlToBytes(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function accessKeys(force = false) {
  if (!force && Date.now() - accessKeysCache.at < 3600_000 && Object.keys(accessKeysCache.keys).length) return accessKeysCache.keys;
  const res = await fetch("https://" + ACCESS_TEAM_DOMAIN + "/cdn-cgi/access/certs");
  if (!res.ok) throw new Error("Không tải được khoá Access");
  const data = await res.json();
  const keys = {};
  for (const jwk of data.keys || []) {
    keys[jwk.kid] = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  }
  accessKeysCache = { at: Date.now(), keys };
  return keys;
}
async function verifyAccessJwt(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  let header, payload;
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1])));
  } catch { return null; }
  if (header.alg !== "RS256" || !header.kid) return null;
  let keys = await accessKeys();
  let key = keys[header.kid];
  if (!key) { keys = await accessKeys(true); key = keys[header.kid]; }
  if (!key) return null;
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlToBytes(parts[2]), new TextEncoder().encode(parts[0] + "." + parts[1]));
  if (!ok) return null;
  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp <= now) return null;
  if (typeof payload.nbf === "number" && payload.nbf > now + 60) return null;
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(ACCESS_AUD)) return null;
  if (payload.iss !== "https://" + ACCESS_TEAM_DOMAIN) return null;
  const email = String(payload.email || "").trim().toLowerCase();
  if (!email) {
    // Service token (Service Auth): không có email, có common_name = Client ID của service token.
    const commonName = String(payload.common_name || "").trim();
    if (commonName) return { commonName };
    return null;
  }
  return { email };
}
// So sánh chuỗi không phụ thuộc thời gian
function safeEqual(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
const REVIEW_BOT_NAME = "Design Review (bot)";
// Quyền của bot: chỉ đọc /api/designs* (GET) và POST /api/designs/:id/comments. Mọi thứ khác bị 403.
function reviewBotAllowed(method, path) {
  if (method === "GET" && (path === "/api/designs" || path.startsWith("/api/designs/"))) return true;
  if (method === "POST" && /^\/api\/designs\/[A-Za-z0-9_-]+\/comments$/.test(path)) return true;
  return false;
}
function accessCookie(req) {
  const c = req.headers.get("cookie") || "";
  const m = c.match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
  return m ? m[1] : "";
}
function displayNameFor(email) { return EMAIL_NAMES[email] || email; }
// Trả về { email, name, canApprove } hoặc null nếu không hợp lệ
async function authenticate(req, env, url) {
  if (env.LOCAL_DEV_EMAIL && (url.hostname === "localhost" || url.hostname === "127.0.0.1")) {
    const email = String(env.LOCAL_DEV_EMAIL).toLowerCase();
    return { email, name: displayNameFor(email), canApprove: email === APPROVER_EMAIL, local: true };
  }
  const token = req.headers.get("cf-access-jwt-assertion") || accessCookie(req);
  if (!token) return null;
  let id = null;
  try { id = await verifyAccessJwt(token); } catch (e) { console.error("access verify error", String(e)); return null; }
  if (!id) return null;
  if (id.commonName) {
    const expected = String(env.REVIEW_BOT_CLIENT_ID || "").trim();
    if (!expected || !safeEqual(id.commonName, expected)) return null;
    return { bot: true, email: "", name: REVIEW_BOT_NAME, canApprove: false };
  }
  if (!ALLOWED_EMAIL_DOMAINS.some((d) => id.email.endsWith("@" + d)) && !EXTRA_ALLOWED_EMAILS.includes(id.email)) return null;
  return { email: id.email, name: displayNameFor(id.email), canApprove: id.email === APPROVER_EMAIL };
}
function accessDenied(path) {
  if (path.startsWith("/api/")) return json({ error: "Cần đăng nhập bằng email @holatech.tech hoặc @gmail.com" }, 403);
  return new Response("<!DOCTYPE html><html lang=\"vi\"><meta charset=\"utf-8\"><title>Không có quyền</title><body style=\"font-family:sans-serif;padding:40px\"><h2>Không có quyền truy cập</h2><p>Trang này chỉ dành cho tài khoản email @holatech.tech hoặc @gmail.com.</p></body></html>", { status: 403, headers: { "content-type": "text/html; charset=utf-8" } });
}

// ---------------- Pages ----------------
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]); }
function page(title, bodyHtml, pageName, boot = {}) {
  return "<!DOCTYPE html>\n<html lang=\"vi\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<meta name=\"color-scheme\" content=\"light\">\n<title>" + esc(title) + "</title>\n<link rel=\"stylesheet\" href=\"/static/template.css\">\n<link rel=\"stylesheet\" href=\"/static/app.css\">\n<link rel=\"stylesheet\" href=\"/static/projects.css\">\n</head>\n<body data-page=\"" + esc(pageName) + "\">\n" + bodyHtml + "\n<script>window.__BOOT__ = " + JSON.stringify(boot).replace(/</g, "\\u003c") + ";<\/script>\n<script src=\"/static/app.js\"><\/script>\n<script src=\"/static/story-import.js\"><\/script>\n<script src=\"/static/projects.js\"><\/script>\n<script src=\"/static/tokens.js\"><\/script>\n</body>\n</html>";
}
function userBoot(u, project) {
  if (!u) return null;
  const sr = isSingularReviewer(u);
  return { email: u.email, name: u.name, canApprove: !!u.canApprove || (sr && String(project || "").trim() === (u.singularName || SINGULAR_PROJECT)), canDelete: u.email === APPROVER_EMAIL, canDeleteProject: canDeleteProject(u), reviewOnly: sr };
}

// Ghi nhận người đã đăng nhập (bảng users). Chỉ ghi khi mở trang hoặc gọi API (bỏ qua static), tối đa 1 lần / 10 phút mỗi email.
const seenUsers = new Map();
async function recordUser(env, user, path) {
  if (path.startsWith("/static/")) return;
  const now = Date.now();
  if (now - (seenUsers.get(user.email) || 0) < 600_000) return;
  seenUsers.set(user.email, now);
  try {
    const t = nowIso();
    await env.DB.prepare("INSERT INTO users (email, name, first_seen, last_seen, hits) VALUES (?, ?, ?, ?, 1) ON CONFLICT(email) DO UPDATE SET name = excluded.name, last_seen = excluded.last_seen, hits = hits + 1")
      .bind(user.email, user.name, t, t).run();
  } catch (e) { seenUsers.delete(user.email); console.error("record user failed", String(e)); }
}
// Danh sách chọn Người viết / Người duyệt: chỉ người đã đăng nhập qua Access + Richard (luôn có)
async function listUsers(env) {
  const out = [];
  const seen = new Set();
  try {
    const r = await env.DB.prepare("SELECT email, name, hits FROM users ORDER BY first_seen, email").all();
    for (const u of r.results) {
      const email = String(u.email || "").toLowerCase();
      if (!email) continue;
      seen.add(email);
      const item = { email, name: displayNameFor(email), logged_in: (u.hits || 0) > 0 };
      if (email === SINGULAR_REVIEWER_EMAIL) item.projects = [singularName(env)];
      out.push(item);
    }
  } catch (e) { console.error("list users failed", String(e)); }
  if (!seen.has(APPROVER_EMAIL)) out.unshift({ email: APPROVER_EMAIL, name: displayNameFor(APPROVER_EMAIL), logged_in: false });
  out.sort((a, b) => (a.email === APPROVER_EMAIL ? -1 : b.email === APPROVER_EMAIL ? 1 : a.name.localeCompare(b.name, "vi")));
  return out;
}
// Tên được chấp nhận cho Người viết / Người duyệt: tên hiển thị hoặc email của user đã đăng nhập, tên cũ hardcode, tên của Richard
async function allowedUserNames(env) {
  const set = new Set(AUTHORS);
  set.add(DEFAULT_REVIEWER);
  for (const u of await listUsers(env)) { set.add(u.name); set.add(u.email); }
  return set;
}
// Người duyệt giới hạn theo dự án (dungnv chỉ cho Singular). reviewer rỗng = mặc định Phạm Văn Khánh.
function reviewerProjectError(reviewer, project, env) {
  const r = String(reviewer || "").trim().toLowerCase();
  if ((r === "dungnv" || r === SINGULAR_REVIEWER_EMAIL) && String(project || "").trim() !== singularName(env)) return "dungnv chỉ duyệt design của dự án Singular Vaults & Options Trading Development";
  return "";
}
// Quyền sửa người duyệt (24/12/2026): khanhpv ở mọi trạng thái; người viết của design khi chưa duyệt; bot và dungnv (chỉ review) không được.
function isDesignAuthor(user, d) {
  if (!user || user.bot || !user.email) return false;
  const a = String(d.author || "").trim();
  return a !== "" && (a === user.name || a.toLowerCase() === user.email);
}
function canEditReviewer(user, d) {
  if (!user || user.bot || !user.email || isSingularReviewer(user)) return false;
  if (user.email === APPROVER_EMAIL) return true;
  return isDesignAuthor(user, d) && d.status !== "approved";
}
async function currentReviewer(env, d) {
  const rv = String(d.reviewer || "").trim();
  if (rv) return rv;
  try {
    const c = d.draft_json ? JSON.parse(d.draft_json) : await (async () => { const v = await getVersion(env, d.id, null); return v ? v.content : null; })();
    return (c && String(c.reviewer || "").trim()) || DEFAULT_REVIEWER;
  } catch { return DEFAULT_REVIEWER; }
}
// Khi lưu nội dung (draft / phiên bản / gửi review): đồng bộ designs.reviewer.
// - Đang chờ review hoặc đã duyệt: giữ người duyệt hiện tại (đổi bằng PATCH /reviewer), bỏ qua reviewer trong nội dung gửi lên
//   (tránh tab soạn cũ tự lưu đè lại người duyệt vừa đổi).
// - Nháp / cần sửa: nếu nội dung đổi người duyệt thì cập nhật designs.reviewer (chỉ khi đã từng đặt qua PATCH hoặc có giá trị).
function effectiveReviewerOf(d, c) {
  return String(d.reviewer || "").trim() || String((c && c.reviewer) || "").trim() || DEFAULT_REVIEWER;
}
// Áp dụng quy tắc đồng bộ ở trên lên nội dung sắp lưu; trả về giá trị mới cho designs.reviewer.
async function reviewerColumnOnSave(env, d, c) {
  let rvCol = String(d.reviewer || "");
  if (d.status === "review" || d.status === "approved") {
    const keep = effectiveReviewerOf(d, storedContent(d, await getVersion(env, d.id, null)));
    c.reviewer = keep;
    if (rvCol) rvCol = keep;
  } else if (rvCol) rvCol = String(c.reviewer || "").trim() || DEFAULT_REVIEWER;
  return rvCol;
}
function storedContent(d, latest) {
  try { if (d.draft_json) return JSON.parse(d.draft_json); } catch {}
  return latest ? latest.content : null;
}
function isTokenAdmin(user) { return !!user && !user.bot && user.email === APPROVER_EMAIL; }
function topbar(user) {
  return '<header class="topbar no-print"><div class="topbar-in"><a class="brand" href="/">Detail Design<span>Holatech</span></a><a class="topnav" href="/">Dự án</a><a class="topnav" href="/designs">Danh sách design</a>' + (isTokenAdmin(user) ? '<a class="topnav" href="/tokens">Token API</a>' : '') + '</div></header>';
}


// ---------------- Projects and user stories ----------------
class ApiError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}
const fail = (status, message, extra) => { throw new ApiError(status, message, extra); };
const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);
const dbAll = async (env, sql, ...args) => (await env.DB.prepare(sql).bind(...args).all()).results;
const dbOne = (env, sql, ...args) => env.DB.prepare(sql).bind(...args).first();
const stmt = (env, sql, ...args) => env.DB.prepare(sql).bind(...args);

async function loadProjects(env) {
  env.__projects = await dbAll(env, "SELECT * FROM projects ORDER BY sort_order, created_at, name");
  env.__aliases = await dbAll(env, "SELECT name, project_id FROM project_aliases");
  const s = env.__projects.find(p => p.id === "singular");
  env.__singularName = s ? s.name : "\u0000deleted-singular";
  return env.__projects;
}
function singularName(env) { return (env && env.__singularName) || SINGULAR_PROJECT; }
function resolveProject(env, value) {
  const v = String(value || "").trim();
  if (!v) return null;
  const list = env.__projects || [];
  const direct = list.find(p => p.name === v);
  if (direct) return direct;
  const alias = (env.__aliases || []).find(a => a.name === v);
  return alias ? list.find(p => p.id === alias.project_id) || null : null;
}
function projectById(env, id) { return (env.__projects || []).find(p => p.id === id) || null; }
function projectAllowed(user, p) { return !!p && (!isSingularReviewer(user) || p.id === "singular"); }
function canWriteStories(user) { return !!user && !user.bot && !!user.email && !isSingularReviewer(user); }
function canApproveProject(user, p) { return !!p && !user.bot && (user.email === APPROVER_EMAIL || (isSingularReviewer(user) && p.id === "singular")); }
function visibleProjects(env, user) { return (env.__projects || []).filter(p => projectAllowed(user, p)); }
function maskWebhook(url) { return url ? "https://••••••••/••••••••" : ""; }
function larkTargetForProject(env, p) {
  if (p && p.lark_webhook_url) return { url: p.lark_webhook_url, route: "project" };
  if (p && p.id === "singular" && env.LARK_WEBHOOK_URL_SINGULAR) return { url: env.LARK_WEBHOOK_URL_SINGULAR, route: "singular" };
  return { url: env.LARK_WEBHOOK_URL || "", route: "default" };
}
function publicProject(env, p, user) {
  const out = {
    id: p.id, name: p.name, description: p.description, owner: p.owner,
    default_reviewer: p.default_reviewer, jira_url: p.jira_url,
    goals: p.goals, scope_in: p.scope_in, scope_out: p.scope_out,
    group_id: p.group_id || null, sort_order: p.sort_order,
    archived: !!p.archived_at, archived_at: p.archived_at || null,
    created_at: p.created_at, updated_at: p.updated_at,
  };
  if (!isSingularReviewer(user) && !user.bot) {
    out.lark_webhook_masked = maskWebhook(p.lark_webhook_url);
    out.has_lark_webhook = !!p.lark_webhook_url;
    out.lark_route = larkTargetForProject(env, p).route;
  }
  return out;
}
function bootProjects(env, user) {
  const list = visibleProjects(env, user);
  return {
    projects: list.map(p => p.name),
    projectDetails: list.map(p => ({ id: p.id, name: p.name, archived: !!p.archived_at, default_reviewer: p.default_reviewer })),
  };
}
function canonicalContentProject(env, c) {
  if (c && c.project) {
    const p = resolveProject(env, c.project);
    if (p) c.project = p.name;
  }
  return c;
}
async function checkDesignMove(env, d, c) {
  const next = c.project || d.project || "";
  if (!next || next === d.project) return null;
  const p = resolveProject(env, next);
  if (p && p.archived_at) return json({ error: "Dự án đã lưu trữ, không thể chuyển design vào" }, 409);
  const links = await dbOne(env, "SELECT COUNT(*) AS n FROM story_design_links WHERE design_id = ?", d.id);
  if (links && links.n) return json({ error: "Design đang liên kết user story. Hãy gỡ liên kết trước khi chuyển sang dự án khác." }, 409);
  return null;
}
function textField(body, key, max, fallback = "") {
  if (body[key] === undefined) return fallback;
  if (typeof body[key] !== "string") fail(400, "Trường " + key + " phải là văn bản");
  const v = body[key].trim();
  if (v.length > max) fail(400, "Trường " + key + " vượt quá " + max + " ký tự");
  return v;
}
function validHttps(v) {
  try { const u = new URL(v); return u.protocol === "https:" && !u.username && !u.password; } catch { return false; }
}
function validLark(v, req, env) {
  if (env.LOCAL_DEV_EMAIL && ["localhost", "127.0.0.1"].includes(new URL(req.url).hostname)) {
    try { const u = new URL(v); if (u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname)) return true; } catch {}
  }
  if (!validHttps(v)) return false;
  const u = new URL(v);
  return ["open.larksuite.com", "open.feishu.cn"].includes(u.hostname) && /^\/open-apis\/bot\/v2\/hook\/[A-Za-z0-9_-]+$/.test(u.pathname) && !u.search && !u.hash;
}
async function projectValues(env, req, body, old = null) {
  const base = old || { name: "", description: "", owner: "", default_reviewer: DEFAULT_REVIEWER, lark_webhook_url: "", jira_url: "", goals: "", scope_in: "", scope_out: "" };
  const out = {
    name: textField(body, "name", 120, base.name),
    description: textField(body, "description", 5000, base.description),
    owner: textField(body, "owner", 120, base.owner),
    default_reviewer: textField(body, "default_reviewer", 120, base.default_reviewer) || DEFAULT_REVIEWER,
    lark_webhook_url: base.lark_webhook_url || "",
    jira_url: textField(body, "jira_url", 1000, base.jira_url),
    goals: textField(body, "goals", 10000, base.goals),
    scope_in: textField(body, "scope_in", 10000, base.scope_in),
    scope_out: textField(body, "scope_out", 10000, base.scope_out),
  };
  if (!out.name) fail(400, "Nhập tên dự án");
  if (out.name === "__none") fail(400, "Tên dự án không hợp lệ");
  const key = out.name.toLocaleLowerCase("vi");
  const duplicate = (env.__projects || []).find(p => (!old || p.id !== old.id) && p.name.toLocaleLowerCase("vi") === key);
  const alias = (env.__aliases || []).find(a => (!old || a.project_id !== old.id) && a.name.toLocaleLowerCase("vi") === key);
  if (duplicate || alias) fail(409, "Tên dự án đã tồn tại hoặc đã được dự án khác sử dụng");
  if (out.jira_url && !validHttps(out.jira_url)) fail(400, "Link Jira phải là URL HTTPS hợp lệ");
  if (body.clear_lark_webhook === true) out.lark_webhook_url = "";
  const hook = textField(body, "lark_webhook_url", 1000, "");
  if (hook) {
    if (body.clear_lark_webhook === true) fail(400, "Chỉ chọn thay thế hoặc xoá webhook");
    if (!validLark(hook, req, env)) fail(400, "Webhook Lark không hợp lệ. Dùng URL https://open.larksuite.com/open-apis/bot/v2/hook/…");
    out.lark_webhook_url = hook;
  }
  if (!old || out.default_reviewer !== old.default_reviewer) {
    const names = await allowedUserNames(env);
    names.add(APPROVER_EMAIL);
    if (!names.has(out.default_reviewer)) fail(400, "Người duyệt mặc định không hợp lệ");
  }
  const rv = out.default_reviewer.toLowerCase();
  if ((rv === "dungnv" || rv === SINGULAR_REVIEWER_EMAIL) && (!old || old.id !== "singular")) fail(400, "dungnv chỉ duyệt dự án Singular");
  return out;
}
function storyOut(s, links = []) {
  let acceptance = [];
  try { acceptance = JSON.parse(s.acceptance_json || "[]"); } catch {}
  return {
    id: s.id, project_id: s.project_id, number: s.number, code: "US-" + s.number,
    title: s.title, as_role: s.as_role, want: s.want, benefit: s.benefit,
    acceptance, status: s.status, priority: s.priority, author: s.author,
    revision: s.revision, created_at: s.created_at, updated_at: s.updated_at,
    design_ids: links.filter(l => l.story_id === s.id).map(l => l.design_id),
  };
}
function storyValues(body, old = null) {
  if (!body || typeof body !== "object" || Array.isArray(body)) fail(400, "User story không hợp lệ");
  let acceptance = [];
  if (old) { try { acceptance = JSON.parse(old.acceptance_json || "[]"); } catch {} }
  const out = {
    title: textField(body, "title", 300, old ? old.title : ""),
    as_role: textField(body, "as_role", 300, old ? old.as_role : ""),
    want: textField(body, "want", 3000, old ? old.want : ""),
    benefit: textField(body, "benefit", 3000, old ? old.benefit : ""),
    priority: textField(body, "priority", 20, old ? old.priority : "medium") || "medium",
    acceptance,
  };
  if (!out.title) fail(400, "Nhập tên user story");
  if (!["high", "medium", "low"].includes(out.priority)) fail(400, "Độ ưu tiên không hợp lệ");
  if (body.acceptance !== undefined) {
    if (!Array.isArray(body.acceptance) || body.acceptance.length > 100) fail(400, "Tiêu chí chấp nhận phải là danh sách tối đa 100 mục");
    out.acceptance = body.acceptance.map(a => {
      const text = typeof a === "string" ? a.trim() : a && typeof a.text === "string" ? a.text.trim() : null;
      if (text === null) fail(400, "Tiêu chí chấp nhận không hợp lệ");
      if (text.length > 2000) fail(400, "Tiêu chí chấp nhận vượt quá 2000 ký tự");
      return { text, done: !!(a && typeof a === "object" && a.done) };
    }).filter(a => a.text);
    if (JSON.stringify(out.acceptance).length > 50000) fail(400, "Tiêu chí chấp nhận quá dài");
  }
  return out;
}
function storyReady(s) {
  const ac = s.acceptance || JSON.parse(s.acceptance_json || "[]");
  return !!(String(s.as_role || "").trim() && String(s.want || "").trim() && String(s.benefit || "").trim() && ac.some(a => String(a.text || "").trim()));
}
function insertStoriesStmt(env, projectId, values, user, t) {
  const payload = values.map(v => ({ id: newId(), ...v }));
  const sql = "INSERT INTO user_stories (id, project_id, number, title, as_role, want, benefit, acceptance_json, status, priority, author, author_email, revision, created_at, updated_at) " +
    "SELECT json_extract(j.value,'$.id'), p.id, p.story_counter + CAST(j.key AS INTEGER) + 1, " +
    "json_extract(j.value,'$.title'), json_extract(j.value,'$.as_role'), json_extract(j.value,'$.want'), " +
    "json_extract(j.value,'$.benefit'), json_extract(j.value,'$.acceptance'), 'draft', " +
    "json_extract(j.value,'$.priority'), ?, ?, 1, ?, ? FROM json_each(?) j JOIN projects p ON p.id = ?";
  return {
    ids: payload.map(v => v.id),
    statements: [
      stmt(env, sql, user.name, user.email, t, t, JSON.stringify(payload), projectId),
      stmt(env, "UPDATE projects SET story_counter = story_counter + ? WHERE id = ?", payload.length, projectId),
    ],
  };
}
function validateStoryBatch(list) {
  if (!Array.isArray(list) || !list.length) fail(400, "Chưa có user story để lưu");
  if (list.length > 500) fail(400, "Mỗi lần chỉ lưu tối đa 500 user story");
  const values = [], errors = [];
  list.forEach((item, i) => {
    try { values.push(storyValues(item)); }
    catch (e) { if (e instanceof ApiError) errors.push({ row: i + 1, error: e.message }); else throw e; }
  });
  if (errors.length) fail(422, "Có user story không hợp lệ, chưa lưu dòng nào", { errors });
  if (JSON.stringify(values).length > 1000000) fail(413, "Dữ liệu quá lớn, hãy chia thành nhiều lần nhập");
  return values;
}
function transitionError(user, p, s, next, comment = "") {
  if (!["draft", "review", "approved"].includes(next)) return [400, "Trạng thái không hợp lệ"];
  if (p.archived_at) return [409, "Dự án đã lưu trữ"];
  if (s.status === next) return [409, "User story đã ở trạng thái này"];
  if (next === "approved") {
    if (!canApproveProject(user, p)) return [403, "Bạn không có quyền duyệt user story này"];
    if (s.status !== "review") return [409, "Cần gửi user story đi duyệt trước"];
  } else if (isSingularReviewer(user)) {
    if (!(canApproveProject(user, p) && s.status === "review" && next === "draft")) return [403, "Bạn chỉ được duyệt hoặc yêu cầu sửa user story"];
    if (!comment) return [400, "Yêu cầu sửa cần ghi nhận xét"];
  } else if (!canWriteStories(user)) return [403, "Không có quyền"];
  if (s.status === "approved" && user.email !== APPROVER_EMAIL) return [403, "Chỉ Phạm Văn Khánh được mở lại user story đã duyệt"];
  if ((next === "review" || next === "approved") && !storyReady(s)) return [422, "Cần điền đủ vai trò, mục tiêu, lợi ích và ít nhất một tiêu chí chấp nhận"];
  return null;
}
function requireProject(env, user, id, write = false) {
  const p = projectById(env, id);
  if (isSingularReviewer(user) && (!p || p.id !== "singular")) fail(403, SINGULAR_ONLY_MSG);
  if (!p) fail(404, "Không tìm thấy dự án");
  if (write && p.archived_at) fail(409, "Dự án đã lưu trữ. Hãy khôi phục dự án trước khi chỉnh sửa.");
  return p;
}
function requireWriter(user) {
  if (!canWriteStories(user)) fail(403, isSingularReviewer(user) ? "Bạn chỉ có quyền xem, nhận xét và duyệt dự án Singular" : "Không có quyền");
}
function uniqueIds(v, label) {
  if (!Array.isArray(v) || v.length > 500 || v.some(x => typeof x !== "string" || !x)) fail(400, label + " không hợp lệ");
  return [...new Set(v)];
}
async function projectLinks(env, pid) {
  return dbAll(env, "SELECT l.story_id, l.design_id FROM story_design_links l JOIN user_stories s ON s.id=l.story_id WHERE s.project_id=?", pid);
}
async function designStories(env, designId) {
  return dbAll(env, "SELECT s.id, s.number, s.title, s.status, s.priority, s.project_id FROM story_design_links l JOIN user_stories s ON s.id=l.story_id WHERE l.design_id=? ORDER BY s.number", designId);
}


const DOC_KINDS = new Set(["prd", "fdd", "questions", "other"]);
const DOC_KIND_ORDER = { prd: 0, questions: 1, fdd: 2, other: 3 };
const MAX_DOC_MD = 2_000_000;

function docSlug(s) {
  const base = String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d").replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return base || "doc-" + newId().slice(0, 8);
}

function docKind(v, fallback = "other") {
  if (v === undefined || v === null || v === "") return fallback;
  if (typeof v !== "string" || !DOC_KINDS.has(v)) fail(400, "Loại tài liệu không hợp lệ (prd, fdd, questions, other)");
  return v;
}

function docMarkdown(b) {
  if (typeof b.body_md !== "string") fail(400, "Nội dung markdown không hợp lệ");
  if (!b.body_md.trim()) fail(400, "Nội dung tài liệu không được trống");
  if (b.body_md.length > MAX_DOC_MD) fail(400, "Nội dung tài liệu quá lớn (tối đa 2 MB)");
  return b.body_md;
}

async function listProjectDocuments(env, pid) {
  const rows = await dbAll(env,
    "SELECT d.id, d.project_id, d.slug, d.title, d.kind, d.sort_order, d.created_by, d.created_at, d.updated_at, " +
    "(SELECT COUNT(*) FROM document_versions v WHERE v.document_id = d.id) AS version_count, " +
    "(SELECT v.id FROM document_versions v WHERE v.document_id = d.id ORDER BY v.created_at DESC, v.rowid DESC LIMIT 1) AS latest_version_id, " +
    "(SELECT v.version_label FROM document_versions v WHERE v.document_id = d.id ORDER BY v.created_at DESC, v.rowid DESC LIMIT 1) AS latest_version_label, " +
    "(SELECT v.created_by FROM document_versions v WHERE v.document_id = d.id ORDER BY v.created_at DESC, v.rowid DESC LIMIT 1) AS latest_created_by, " +
    "(SELECT v.created_at FROM document_versions v WHERE v.document_id = d.id ORDER BY v.created_at DESC, v.rowid DESC LIMIT 1) AS latest_created_at " +
    "FROM project_documents d WHERE d.project_id = ?", pid);
  rows.sort((a, b) =>
    (DOC_KIND_ORDER[a.kind] ?? 9) - (DOC_KIND_ORDER[b.kind] ?? 9) ||
    (a.sort_order - b.sort_order) ||
    a.title.localeCompare(b.title, "vi")
  );
  return rows;
}

async function findProjectDocument(env, pid, docIdOrSlug) {
  return dbOne(env, "SELECT * FROM project_documents WHERE project_id = ? AND (id = ? OR slug = ?) LIMIT 1", pid, docIdOrSlug, docIdOrSlug);
}

function canDeleteProject(user) {
  return !!user && !user.bot && user.email === APPROVER_EMAIL;
}
const sqlIdent = (s) => '"' + String(s).replace(/"/g, '""') + '"';
const sqlText = (s) => "'" + String(s).replace(/'/g, "''") + "'";

// Xác định mọi bảng phụ thuộc. ?1 luôn là id dự án.
async function projectDeletionPlan(env) {
  const tables = (await dbAll(env, "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name")).map(r => r.name);
  const info = await env.DB.batch(tables.map(t => env.DB.prepare("PRAGMA table_info(" + sqlIdent(t) + ")")));
  const cols = {};
  tables.forEach((t, i) => { cols[t] = info[i].results.map(c => c.name); });

  const designs = "SELECT id FROM designs WHERE project_id = ?1";
  const stories = "SELECT id FROM user_stories WHERE project_id = ?1";
  const docs = "SELECT id FROM project_documents WHERE project_id = ?1";
  const where = {
    projects: "id = ?1",
    project_aliases: "project_id = ?1",
    project_documents: "project_id = ?1",
    document_versions: "document_id IN (" + docs + ")",
    user_stories: "project_id = ?1",
    designs: "project_id = ?1",
    story_design_links: "story_id IN (" + stories + ") OR design_id IN (" + designs + ")",
    story_comments: "story_id IN (" + stories + ")",
  };
  for (const t of tables) {
    if (where[t] || t === "deleted_projects") continue;
    const parts = [];
    if (cols[t].includes("design_id")) parts.push("design_id IN (" + designs + ")");
    if (cols[t].includes("story_id")) parts.push("story_id IN (" + stories + ")");
    if (cols[t].includes("project_id")) parts.push("project_id = ?1");
    if (parts.length) where[t] = parts.join(" OR ");
  }

  // Khôi phục theo thứ tự cha trước con; xoá theo thứ tự ngược lại.
  const names = Object.keys(where).filter(t => cols[t]);
  const fk = await env.DB.batch(names.map(t => env.DB.prepare("PRAGMA foreign_key_list(" + sqlIdent(t) + ")")));
  const deps = {};
  names.forEach((t, i) => { deps[t] = fk[i].results.map(r => r.table).filter(p => p !== t && names.includes(p)); });
  const preferred = ["projects", "project_aliases", "project_documents", "document_versions", "user_stories", "designs", "versions", "comments", "events", "story_comments", "story_design_links"];
  const ordered = [];
  const visit = (t, stack = []) => {
    if (ordered.includes(t) || stack.includes(t)) return;
    for (const p of deps[t] || []) visit(p, stack.concat(t));
    ordered.push(t);
  };
  for (const t of preferred.concat(names)) if (names.includes(t)) visit(t);
  return ordered.map(t => ({ table: t, columns: cols[t], where: where[t] }));
}

async function projectDeletionCounts(env, pid, plan) {
  const rows = await env.DB.batch(plan.map(x => env.DB.prepare("SELECT COUNT(*) AS n FROM " + sqlIdent(x.table) + " WHERE " + x.where).bind(pid)));
  const all = {};
  plan.forEach((x, i) => { all[x.table] = rows[i].results[0].n; });
  return { designs: all.designs, stories: all.user_stories, links: all.story_design_links, documents: all.project_documents || 0, versions: all.versions, comments: all.comments, events: all.events, tables: all };
}

async function deleteProjectApi(env, user, pid, method, body, t) {
  if (!canDeleteProject(user)) fail(403, "Chỉ Phạm Văn Khánh (khanhpv@holatech.tech) mới được xoá dự án");
  const p = await dbOne(env, "SELECT id, name FROM projects WHERE id = ?", pid);
  if (!p) fail(404, "Không tìm thấy dự án");
  const plan = await projectDeletionPlan(env);
  if (method === "GET") {
    const c = await projectDeletionCounts(env, pid, plan);
    return json({ project: { id: p.id, name: p.name }, counts: c });
  }
  if (method !== "DELETE") fail(405, "Phương thức không được hỗ trợ");
  const b = await body();
  if (typeof b.confirm_name !== "string" || b.confirm_name !== p.name) fail(400, "Tên xác nhận không khớp với tên dự án");

  const counts = await projectDeletionCounts(env, pid, plan);
  if (b.counts !== undefined) {
    const c = b.counts || {};
    if (c.designs !== counts.designs || c.stories !== counts.stories || c.links !== counts.links) {
      fail(409, "Dữ liệu dự án đã thay đổi. Hãy mở lại hộp thoại xác nhận.");
    }
  }

  const deletionId = crypto.randomUUID();
  const tableJson = plan.map(x => sqlText(x.table) + ", json((SELECT json_group_array(json_object(" +
    x.columns.map(c => sqlText(c) + ", " + sqlIdent(c)).join(", ") +
    ")) FROM " + sqlIdent(x.table) + " WHERE " + x.where + "))").join(", ");

  // Nếu dự án đã đổi tên hoặc số lượng đã đổi, câu lệnh chèn NULL và toàn bộ batch bị huỷ.
  const guards = ["id = ?1", "name = ?2"];
  const args = [pid, p.name, deletionId, user.email, t];
  for (const [key, table] of [["designs", "designs"], ["stories", "user_stories"], ["links", "story_design_links"]]) {
    const x = plan.find(y => y.table === table);
    args.push(counts[key]);
    guards.push("(SELECT COUNT(*) FROM " + sqlIdent(table) + " WHERE " + x.where + ") = ?" + args.length);
  }
  const snapshotSql =
    "INSERT INTO deleted_projects (id, project_id, name, snapshot_json, deleted_by, deleted_at) VALUES (?3, ?1, " +
    "(SELECT name FROM projects WHERE " + guards.join(" AND ") + "), " +
    "(SELECT json_object('format', 1, 'order', json(" + sqlText(JSON.stringify(plan.map(x => x.table))) + "), 'tables', json_object(" + tableJson + "))), ?4, ?5)";

  const batch = [
    env.DB.prepare(snapshotSql).bind(...args),
    env.DB.prepare("INSERT INTO events (design_id, type, detail, created_at) VALUES (NULL, 'project_deleted', ?, ?)").bind(
      JSON.stringify({ project_id: pid, name: p.name, by: user.email, deleted_project_id: deletionId, designs: counts.designs, stories: counts.stories, links: counts.links }), t),
  ];
  for (const x of plan.slice().reverse()) {
    batch.push(env.DB.prepare("DELETE FROM " + sqlIdent(x.table) + " WHERE " + x.where).bind(pid));
  }
  try {
    await env.DB.batch(batch);
  } catch (e) {
    const msg = String(e && e.message || e);
    if (/NOT NULL constraint failed: deleted_projects\.name/i.test(msg)) fail(409, "Dữ liệu dự án đã thay đổi. Hãy mở lại hộp thoại xác nhận.");
    if (/too big|too large|SQLITE_TOOBIG|string or blob/i.test(msg)) fail(413, "Dữ liệu dự án quá lớn để lưu bản sao. Dự án chưa bị xoá.");
    throw e;
  }
  await loadProjects(env);
  return json({ ok: true, deleted_project_id: deletionId, counts });
}

async function projectsApi(req, env, user, path, method) {
  if (!(path === "/api/projects" || path.startsWith("/api/projects/") || path === "/api/stories" || path.startsWith("/api/stories/") || /^\/api\/designs\/[A-Za-z0-9_-]+\/stories$/.test(path))) return null;
  try {
    if (user.bot) fail(403, "Design Review (bot) chỉ được đọc design và gửi comment");
    if (method !== "GET") {
      const origin = req.headers.get("origin");
      if (origin && origin !== new URL(req.url).origin) fail(403, "Yêu cầu không cùng nguồn");
    }
    const t = nowIso();
    let bodyCache;
    const body = async () => {
      if (bodyCache === undefined) {
        bodyCache = await readJson(req);
        if (!bodyCache || typeof bodyCache !== "object" || Array.isArray(bodyCache)) fail(400, "Dữ liệu gửi lên không hợp lệ");
      }
      return bodyCache;
    };
    let m;

    if ((m = path.match(/^\/api\/projects\/([A-Za-z0-9_-]+)(?:\/(deletion))?$/)) &&
        ((method === "DELETE" && !m[2]) || m[2] === "deletion")) {
      if (m[2] === "deletion" && method !== "GET") {
        if (!canDeleteProject(user)) fail(403, "Chỉ Phạm Văn Khánh (khanhpv@holatech.tech) mới được xoá dự án");
        fail(405, "Phương thức không được hỗ trợ");
      }
      return await deleteProjectApi(env, user, m[1], method, body, t);
    }

    if (path === "/api/projects" && method === "GET") {
      const counts = await dbAll(env, "SELECT p.id, " +
        "(SELECT COUNT(*) FROM user_stories s WHERE s.project_id=p.id) AS story_count, " +
        "(SELECT COUNT(*) FROM user_stories s WHERE s.project_id=p.id AND s.status='approved') AS approved_story_count, " +
        "(SELECT COUNT(*) FROM user_stories s WHERE s.project_id=p.id AND s.status='review') AS review_story_count, " +
        "(SELECT COUNT(*) FROM user_stories s WHERE s.project_id=p.id AND NOT EXISTS (SELECT 1 FROM story_design_links l WHERE l.story_id=s.id)) AS uncovered_story_count, " +
        "(SELECT COUNT(*) FROM designs d WHERE d.project_id=p.id) AS design_count, " +
        "(SELECT COUNT(*) FROM designs d WHERE d.project_id=p.id AND d.status='review') AS review_design_count, " +
        "(SELECT COUNT(*) FROM project_documents doc WHERE doc.project_id=p.id) AS doc_count FROM projects p");
      const map = new Map(counts.map(c => [c.id, c]));
      return json({ projects: visibleProjects(env, user).map(p => ({ ...publicProject(env, p, user), ...map.get(p.id) })) });
    }

    if (path === "/api/projects" && method === "POST") {
      requireWriter(user);
      const b = await body();
      const v = await projectValues(env, req, b);
      if (!v.owner) v.owner = user.name;
      const id = "p-" + newId();
      const initial = b.stories === undefined || (Array.isArray(b.stories) && !b.stories.length) ? [] : validateStoryBatch(b.stories);
      const order = Math.max(0, ...env.__projects.map(p => p.sort_order || 0)) + 1;
      const batch = [stmt(env, "INSERT INTO projects (id,name,description,owner,default_reviewer,lark_webhook_url,jira_url,goals,scope_in,scope_out,sort_order,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        id, v.name, v.description, v.owner, v.default_reviewer, v.lark_webhook_url, v.jira_url, v.goals, v.scope_in, v.scope_out, order, user.email, t, t)];
      if (initial.length) batch.push(...insertStoriesStmt(env, id, initial, user, t).statements);
      await env.DB.batch(batch);
      await loadProjects(env);
      await logEvent(env, null, "project_created", { project_id: id, name: v.name, by: user.email });
      return json({ project: publicProject(env, projectById(env, id), user) }, 201);
    }

    if ((m = path.match(/^\/api\/projects\/([A-Za-z0-9_-]+)\/documents(?:\/([A-Za-z0-9_.-]+)(?:\/(versions))?)?$/))) {
      const pid = m[1], docRef = m[2] || "", sub = m[3] || "";
      const p = requireProject(env, user, pid);
      if (!docRef && method === "GET") {
        return json({ documents: await listProjectDocuments(env, pid) });
      }
      if (!docRef && method === "POST") {
        requireWriter(user);
        requireProject(env, user, pid, true);
        const b = await body();
        const title = textField(b, "title", 200, "");
        if (!title) fail(400, "Nhập tiêu đề tài liệu");
        const kind = docKind(b.kind, "other");
        const bodyMd = docMarkdown(b);
        const versionLabel = textField(b, "version_label", 60, "v1.0") || "v1.0";
        const sortOrder = Number.isFinite(Number(b.sort_order)) ? Math.trunc(Number(b.sort_order)) : 0;
        const explicitSlug = textField(b, "slug", 100, "");
        let slug = explicitSlug ? docSlug(explicitSlug) : docSlug(title);
        const existing = await dbOne(env, "SELECT id FROM project_documents WHERE project_id = ? AND slug = ?", pid, slug);
        if (existing) {
          if (explicitSlug) fail(409, "Slug tài liệu đã tồn tại trong dự án");
          slug = slug.slice(0, 70) + "-" + newId().slice(0, 6);
        }
        const docId = "doc-" + newId();
        const verId = "dv-" + newId();
        const author = textField(b, "created_by", 120, "") || user.name;
        await env.DB.batch([
          stmt(env, "INSERT INTO project_documents (id, project_id, slug, title, kind, sort_order, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
            docId, pid, slug, title, kind, sortOrder, author, t, t),
          stmt(env, "INSERT INTO document_versions (id, document_id, version_label, body_md, created_by, created_at) VALUES (?,?,?,?,?,?)",
            verId, docId, versionLabel, bodyMd, author, t),
        ]);
        await logEvent(env, null, "document_created", { project_id: pid, document_id: docId, title, kind, version_label: versionLabel, by: user.email });
        const doc = await dbOne(env, "SELECT * FROM project_documents WHERE id = ?", docId);
        return json({ document: { ...doc, version_count: 1, latest_version_id: verId, latest_version_label: versionLabel }, version: { id: verId, document_id: docId, version_label: versionLabel, created_by: author, created_at: t } }, 201);
      }
      if (docRef && !sub && method === "GET") {
        const doc = await findProjectDocument(env, pid, docRef);
        if (!doc) fail(404, "Không tìm thấy tài liệu");
        const versions = await dbAll(env, "SELECT id, document_id, version_label, created_by, created_at FROM document_versions WHERE document_id = ? ORDER BY created_at DESC, rowid DESC", doc.id);
        const reqVer = new URL(req.url).searchParams.get("version") || "";
        const chosen = reqVer ? versions.find(v => v.id === reqVer || v.version_label === reqVer) : versions[0];
        if (!chosen) fail(404, "Không tìm thấy phiên bản tài liệu");
        const full = await dbOne(env, "SELECT * FROM document_versions WHERE id = ?", chosen.id);
        return json({ document: doc, versions, current_version: full });
      }
      if (docRef && !sub && method === "PATCH") {
        requireWriter(user);
        requireProject(env, user, pid, true);
        const doc = await findProjectDocument(env, pid, docRef);
        if (!doc) fail(404, "Không tìm thấy tài liệu");
        const b = await body();
        const title = textField(b, "title", 200, doc.title);
        if (!title) fail(400, "Nhập tiêu đề tài liệu");
        const kind = b.kind !== undefined ? docKind(b.kind, doc.kind) : doc.kind;
        const sortOrder = b.sort_order !== undefined && Number.isFinite(Number(b.sort_order)) ? Math.trunc(Number(b.sort_order)) : doc.sort_order;
        await stmt(env, "UPDATE project_documents SET title=?, kind=?, sort_order=?, updated_at=? WHERE id=?", title, kind, sortOrder, t, doc.id).run();
        return json({ document: await dbOne(env, "SELECT * FROM project_documents WHERE id = ?", doc.id) });
      }
      if (docRef && !sub && method === "DELETE") {
        if (user.email !== APPROVER_EMAIL) fail(403, "Chỉ Phạm Văn Khánh được xoá tài liệu");
        requireProject(env, user, pid, true);
        const doc = await findProjectDocument(env, pid, docRef);
        if (!doc) fail(404, "Không tìm thấy tài liệu");
        await env.DB.batch([
          stmt(env, "DELETE FROM document_versions WHERE document_id = ?", doc.id),
          stmt(env, "DELETE FROM project_documents WHERE id = ?", doc.id),
        ]);
        await logEvent(env, null, "document_deleted", { project_id: pid, document_id: doc.id, title: doc.title, by: user.email });
        return json({ ok: true });
      }
      if (docRef && sub === "versions" && method === "POST") {
        requireWriter(user);
        requireProject(env, user, pid, true);
        const doc = await findProjectDocument(env, pid, docRef);
        if (!doc) fail(404, "Không tìm thấy tài liệu");
        const b = await body();
        const versionLabel = textField(b, "version_label", 60, "");
        if (!versionLabel) fail(400, "Nhập nhãn phiên bản (ví dụ: v0.4)");
        const dup = await dbOne(env, "SELECT id FROM document_versions WHERE document_id = ? AND version_label = ?", doc.id, versionLabel);
        if (dup) fail(409, "Phiên bản “" + versionLabel + "” đã tồn tại cho tài liệu này");
        const bodyMd = docMarkdown(b);
        const verId = "dv-" + newId();
        const author = textField(b, "created_by", 120, "") || user.name;
        const title = b.title !== undefined ? (textField(b, "title", 200, doc.title) || doc.title) : doc.title;
        const kind = b.kind !== undefined ? docKind(b.kind, doc.kind) : doc.kind;
        await env.DB.batch([
          stmt(env, "INSERT INTO document_versions (id, document_id, version_label, body_md, created_by, created_at) VALUES (?,?,?,?,?,?)",
            verId, doc.id, versionLabel, bodyMd, author, t),
          stmt(env, "UPDATE project_documents SET title=?, kind=?, updated_at=? WHERE id=?", title, kind, t, doc.id),
        ]);
        await logEvent(env, null, "document_version_created", { project_id: pid, document_id: doc.id, version_label: versionLabel, by: user.email });
        const updatedDoc = await dbOne(env, "SELECT * FROM project_documents WHERE id = ?", doc.id);
        return json({ document: updatedDoc, version: { id: verId, document_id: doc.id, version_label: versionLabel, created_by: author, created_at: t } }, 201);
      }
      fail(405, "Phương thức không được hỗ trợ");
    }

    if ((m = path.match(/^\/api\/projects\/([A-Za-z0-9_-]+)(?:\/(archive|restore|stories|import))?$/))) {
      const pid = m[1], action = m[2] || "";
      const p = requireProject(env, user, pid);
      if (!action && method === "GET") {
        const [stories, links, designs, documents] = await Promise.all([
          dbAll(env, "SELECT * FROM user_stories WHERE project_id=? ORDER BY number", pid),
          projectLinks(env, pid),
          dbAll(env, "SELECT * FROM designs WHERE project_id=? ORDER BY updated_at DESC,id", pid),
          listProjectDocuments(env, pid),
        ]);
        return json({ project: publicProject(env, p, user), stories: stories.map(s => storyOut(s, links)), designs: designs.map(designSummary), documents });
      }
      if (!action && method === "PATCH") {
        requireWriter(user);
        requireProject(env, user, pid, true);
        const b = await body();
        const v = await projectValues(env, req, b, p);
        const batch = [stmt(env, "UPDATE projects SET name=?,description=?,owner=?,default_reviewer=?,lark_webhook_url=?,jira_url=?,goals=?,scope_in=?,scope_out=?,updated_at=? WHERE id=?",
          v.name, v.description, v.owner, v.default_reviewer, v.lark_webhook_url, v.jira_url, v.goals, v.scope_in, v.scope_out, t, pid)];
        if (v.name !== p.name) {
          batch.push(
            stmt(env, "DELETE FROM project_aliases WHERE name=? AND project_id=?", v.name, pid),
            stmt(env, "INSERT OR REPLACE INTO project_aliases (name,project_id) VALUES (?,?)", p.name, pid),
            stmt(env, "UPDATE designs SET project=?, draft_json=CASE WHEN draft_json IS NOT NULL AND json_valid(draft_json) THEN json_set(draft_json,'$.project',?) ELSE draft_json END WHERE project_id=?", v.name, v.name, pid),
            stmt(env, "UPDATE versions SET content_json=json_set(content_json,'$.project',?) WHERE design_id IN (SELECT id FROM designs WHERE project_id=?) AND json_valid(content_json)", v.name, pid),
          );
        }
        await env.DB.batch(batch);
        await loadProjects(env);
        await logEvent(env, null, "project_updated", { project_id: pid, by: user.email, renamed: v.name !== p.name, webhook_changed: v.lark_webhook_url !== p.lark_webhook_url });
        return json({ project: publicProject(env, projectById(env, pid), user) });
      }
      if ((action === "archive" || action === "restore") && method === "POST") {
        requireWriter(user);
        await stmt(env, "UPDATE projects SET archived_at=?,updated_at=? WHERE id=?", action === "archive" ? (p.archived_at || t) : null, t, pid).run();
        await loadProjects(env);
        await logEvent(env, null, action === "archive" ? "project_archived" : "project_restored", { project_id: pid, by: user.email });
        return json({ project: publicProject(env, projectById(env, pid), user) });
      }
      if (action === "stories" && method === "GET") {
        const [stories, links] = await Promise.all([dbAll(env, "SELECT * FROM user_stories WHERE project_id=? ORDER BY number", pid), projectLinks(env, pid)]);
        return json({ stories: stories.map(s => storyOut(s, links)) });
      }
      if ((action === "stories" || action === "import") && method === "POST") {
        requireWriter(user);
        requireProject(env, user, pid, true);
        const b = await body();
        const values = validateStoryBatch(action === "import" ? b.stories : [b]);
        const ins = insertStoriesStmt(env, pid, values, user, t);
        await env.DB.batch(ins.statements);
        await logEvent(env, null, action === "import" ? "stories_imported" : "story_created", { project_id: pid, count: values.length, by: user.email });
        const rows = await dbAll(env, "SELECT * FROM user_stories WHERE id IN (SELECT value FROM json_each(?)) ORDER BY number", JSON.stringify(ins.ids));
        return json(action === "import" ? { stories: rows.map(s => storyOut(s)), count: rows.length } : { story: storyOut(rows[0]) }, 201);
      }
      if (action === "stories" && method === "PATCH") {
        const b = await body();
        requireProject(env, user, pid, true);
        const ids = uniqueIds(b.ids, "Danh sách user story");
        if (!ids.length) fail(400, "Chưa chọn user story");
        const rows = await dbAll(env, "SELECT * FROM user_stories WHERE project_id=? AND id IN (SELECT value FROM json_each(?))", pid, JSON.stringify(ids));
        if (rows.length !== ids.length) fail(404, "Có user story không thuộc dự án này");
        const batch = [];
        if (b.action === "delete") {
          if (user.email !== APPROVER_EMAIL) fail(403, "Chỉ Phạm Văn Khánh được xoá user story");
          batch.push(stmt(env, "DELETE FROM user_stories WHERE id IN (SELECT value FROM json_each(?))", JSON.stringify(ids)));
        } else if (b.action === "priority") {
          requireWriter(user);
          if (!["high", "medium", "low"].includes(b.priority)) fail(400, "Độ ưu tiên không hợp lệ");
          batch.push(stmt(env, "UPDATE user_stories SET priority=?,revision=revision+1,updated_at=? WHERE id IN (SELECT value FROM json_each(?))", b.priority, t, JSON.stringify(ids)));
        } else if (b.action === "status") {
          const comment = str(b.comment, 5000).trim();
          const errors = [];
          for (const s of rows) {
            const e = transitionError(user, p, s, b.status, comment);
            if (e) errors.push({ id: s.id, status: e[0], error: "US-" + s.number + ": " + e[1] });
          }
          if (errors.length) fail(errors.some(e => e.status === 403) ? 403 : errors[0].status, errors.map(e => e.error).join("; "), { errors });
          const changes = rows.map(s => ({ id: s.id, revision: s.revision }));
          batch.push(stmt(env, "UPDATE user_stories SET status=?,revision=revision+1,updated_at=? WHERE EXISTS (SELECT 1 FROM json_each(?) j WHERE json_extract(j.value,'$.id')=user_stories.id AND json_extract(j.value,'$.revision')=user_stories.revision)",
            b.status, t, JSON.stringify(changes)));
          if (comment) batch.push(stmt(env, "INSERT INTO story_comments (story_id,body,author,created_at) SELECT value,?,?,? FROM json_each(?)", comment, user.name, t, JSON.stringify(ids)));
        } else if (b.action === "link") {
          requireWriter(user);
          const dids = uniqueIds(b.design_ids, "Danh sách design");
          const ds = await dbAll(env, "SELECT id FROM designs WHERE project_id=? AND id IN (SELECT value FROM json_each(?))", pid, JSON.stringify(dids));
          if (ds.length !== dids.length) fail(400, "Chỉ liên kết được design trong cùng dự án");
          const pairs = ids.flatMap(sid => dids.map(did => ({ sid, did })));
          batch.push(stmt(env, "INSERT OR IGNORE INTO story_design_links (story_id,design_id,created_by,created_at) SELECT json_extract(value,'$.sid'),json_extract(value,'$.did'),?,? FROM json_each(?)", user.email, t, JSON.stringify(pairs)));
        } else fail(400, "Thao tác không hợp lệ");
        const results = await env.DB.batch(batch);
        if (b.action === "status" && results[0].meta && results[0].meta.changes !== rows.length) fail(409, "Một số user story vừa được người khác thay đổi. Hãy tải lại.");
        return json({ ok: true, count: rows.length });
      }
      fail(405, "Phương thức không được hỗ trợ");
    }

    if ((m = path.match(/^\/api\/stories\/([A-Za-z0-9_-]+)(?:\/(transition|designs|comments))?$/))) {
      const sid = m[1], action = m[2] || "";
      const s = await dbOne(env, "SELECT * FROM user_stories WHERE id=?", sid);
      if (!s) fail(isSingularReviewer(user) ? 403 : 404, isSingularReviewer(user) ? SINGULAR_ONLY_MSG : "Không tìm thấy user story");
      const p = requireProject(env, user, s.project_id);
      if (!action && method === "GET") {
        const [links, comments] = await Promise.all([
          dbAll(env, "SELECT story_id,design_id FROM story_design_links WHERE story_id=?", sid),
          dbAll(env, "SELECT id,body,author,created_at FROM story_comments WHERE story_id=? ORDER BY id", sid),
        ]);
        return json({ story: storyOut(s, links), comments });
      }
      requireProject(env, user, p.id, true);
      if (!action && method === "PATCH") {
        requireWriter(user);
        const b = await body();
        if (b.status !== undefined) fail(400, "Dùng chức năng chuyển trạng thái để đổi trạng thái");
        if (b.revision !== undefined && Number(b.revision) !== s.revision) fail(409, "User story vừa được người khác thay đổi. Hãy tải lại.");
        const v = storyValues(b, s);
        const old = storyOut(s);
        const contentChanged = v.title !== old.title || v.as_role !== old.as_role || v.want !== old.want || v.benefit !== old.benefit ||
          JSON.stringify(v.acceptance.map(a => a.text)) !== JSON.stringify(old.acceptance.map(a => a.text));
        if (contentChanged && s.status === "approved" && user.email !== APPROVER_EMAIL) fail(403, "User story đã duyệt, chỉ Phạm Văn Khánh được sửa nội dung");
        const status = contentChanged && s.status !== "draft" ? "draft" : s.status;
        const r = await stmt(env, "UPDATE user_stories SET title=?,as_role=?,want=?,benefit=?,acceptance_json=?,priority=?,status=?,revision=revision+1,updated_at=? WHERE id=? AND revision=?",
          v.title, v.as_role, v.want, v.benefit, JSON.stringify(v.acceptance), v.priority, status, t, sid, s.revision).run();
        if (!r.meta.changes) fail(409, "User story vừa được người khác thay đổi. Hãy tải lại.");
        const updated = await dbOne(env, "SELECT * FROM user_stories WHERE id=?", sid);
        const links = await dbAll(env, "SELECT story_id,design_id FROM story_design_links WHERE story_id=?", sid);
        return json({ story: storyOut(updated, links) });
      }
      if (!action && method === "DELETE") {
        if (user.email !== APPROVER_EMAIL) fail(403, "Chỉ Phạm Văn Khánh được xoá user story");
        await env.DB.batch([
          stmt(env, "DELETE FROM story_design_links WHERE story_id=?", sid),
          stmt(env, "DELETE FROM story_comments WHERE story_id=?", sid),
          stmt(env, "DELETE FROM user_stories WHERE id=?", sid),
        ]);
        return json({ ok: true });
      }
      if (action === "transition" && method === "POST") {
        const b = await body();
        const comment = textField(b, "comment", 5000, "");
        if (b.revision !== undefined && Number(b.revision) !== s.revision) fail(409, "User story vừa được người khác thay đổi. Hãy tải lại.");
        const e = transitionError(user, p, s, b.status, comment);
        if (e) fail(e[0], e[1]);
        const batch = [stmt(env, "UPDATE user_stories SET status=?,revision=revision+1,updated_at=? WHERE id=? AND revision=?", b.status, t, sid, s.revision)];
        if (comment) batch.push(stmt(env, "INSERT INTO story_comments (story_id,body,author,created_at) SELECT ?,?,?,? WHERE changes()=1", sid, comment, user.name, t));
        const r = await env.DB.batch(batch);
        if (!r[0].meta.changes) fail(409, "User story vừa được người khác thay đổi. Hãy tải lại.");
        return json({ ok: true, status: b.status });
      }
      if (action === "comments" && method === "POST") {
        const b = await body();
        const comment = textField(b, "body", 5000, "");
        if (!comment) fail(400, "Nhập nhận xét");
        await stmt(env, "INSERT INTO story_comments (story_id,body,author,created_at) VALUES (?,?,?,?)", sid, comment, user.name, t).run();
        return json({ ok: true }, 201);
      }
      if (action === "designs" && method === "PUT") {
        requireWriter(user);
        const b = await body();
        const ids = uniqueIds(b.design_ids, "Danh sách design");
        const ds = await dbAll(env, "SELECT id FROM designs WHERE project_id=? AND id IN (SELECT value FROM json_each(?))", p.id, JSON.stringify(ids));
        if (ds.length !== ids.length) fail(400, "Chỉ liên kết được design trong cùng dự án");
        await env.DB.batch([
          stmt(env, "DELETE FROM story_design_links WHERE story_id=?", sid),
          stmt(env, "INSERT INTO story_design_links (story_id,design_id,created_by,created_at) SELECT ?,value,?,? FROM json_each(?)", sid, user.email, t, JSON.stringify(ids)),
        ]);
        return json({ ok: true });
      }
      fail(405, "Phương thức không được hỗ trợ");
    }

    if ((m = path.match(/^\/api\/designs\/([A-Za-z0-9_-]+)\/stories$/))) {
      const did = m[1];
      const d = await getDesign(env, did);
      if (!d) fail(isSingularReviewer(user) ? 403 : 404, isSingularReviewer(user) ? SINGULAR_ONLY_MSG : "Không tìm thấy design");
      if (isSingularReviewer(user) && d.project_id !== "singular") fail(403, SINGULAR_ONLY_MSG);
      if (method === "GET") {
        const stories = d.project_id ? await dbAll(env, "SELECT id,number,title,status,priority FROM user_stories WHERE project_id=? ORDER BY number", d.project_id) : [];
        return json({ project_id: d.project_id, linked: await designStories(env, did), stories });
      }
      if (method === "PUT") {
        requireWriter(user);
        const p = requireProject(env, user, d.project_id, true);
        const b = await body();
        const ids = uniqueIds(b.story_ids, "Danh sách user story");
        const ss = await dbAll(env, "SELECT id FROM user_stories WHERE project_id=? AND id IN (SELECT value FROM json_each(?))", p.id, JSON.stringify(ids));
        if (ss.length !== ids.length) fail(400, "Chỉ liên kết được user story trong cùng dự án");
        await env.DB.batch([
          stmt(env, "DELETE FROM story_design_links WHERE design_id=?", did),
          stmt(env, "INSERT INTO story_design_links (story_id,design_id,created_by,created_at) SELECT value,?,?,? FROM json_each(?)", did, user.email, t, JSON.stringify(ids)),
        ]);
        return json({ ok: true });
      }
      fail(405, "Phương thức không được hỗ trợ");
    }
    fail(404, "Không tìm thấy");
  } catch (e) {
    if (e instanceof ApiError) return json({ error: e.message, ...e.extra }, e.status);
    if (/UNIQUE constraint failed: projects/i.test(String(e))) return json({ error: "Tên dự án đã tồn tại" }, 409);
    throw e;
  }
}

// ---------------- Personal API tokens, MCP server and REST API v1 ----------------
// Chỉ quản trị viên tạo token cá nhân (dd_...) tại /tokens. Claude Code / agent gọi
// POST /mcp (MCP Streamable HTTP, JSON-RPC) hoặc /api/v1/* (REST) với header "Authorization: Bearer dd_...".
// Mọi thao tác chạy lại đúng handler của web (routeApp) với danh tính chủ token, nên quyền giống hệt web.
const API_TOKEN_RE = /^dd_[A-Za-z0-9_-]{32,128}$/;
const MAX_ACTIVE_TOKENS = 20;
const MCP_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const MCP_LATEST_PROTOCOL = "2025-06-18";
const COMMENT_SECTIONS = ["general", "meta", "s1", "s2", "s3", "s4", "s5", "s6"];

function isTokenApiPath(path) {
  return path === "/mcp" || path.startsWith("/mcp/") || path === "/api/v1" || path.startsWith("/api/v1/");
}
function b64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function sha256Hex(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function emailAllowed(email) {
  return ALLOWED_EMAIL_DOMAINS.some((d) => email.endsWith("@" + d)) || EXTRA_ALLOWED_EMAILS.includes(email);
}
function tokenOut(t) {
  return { id: t.id, name: t.name, prefix: t.prefix, created_at: t.created_at, last_used_at: t.last_used_at || null, revoked_at: t.revoked_at || null };
}
function sameOriginOrNone(req) {
  const origin = req.headers.get("origin");
  return !origin || origin === new URL(req.url).origin;
}

// Quản lý token trên web (xác thực bằng Cloudflare Access như các trang khác).
async function tokensApi(req, env, user, path, method) {
  if (!(path === "/api/tokens" || path.startsWith("/api/tokens/") || path === "/tokens")) return null;
  if (user.bot || !user.email) return json({ error: "Chỉ người dùng đã đăng nhập mới quản lý được token" }, 403);
  if (!isTokenAdmin(user)) {
    if (path === "/tokens") return html(page("Không có quyền", topbar(user) + '<main class="wrap"><div class="alert err">Chỉ quản trị viên mới quản lý được Token API.</div></main>', "none"), 403);
    return json({ error: "Chỉ quản trị viên mới quản lý được Token API" }, 403);
  }
  if (path === "/tokens") {
    if (method !== "GET") return json({ error: "Phương thức không được hỗ trợ" }, 405);
    return html(page("Token API — Detail Design", topbar(user) + '<main class="wrap" id="tokens-app"><div class="empty">Đang tải…</div></main>', "tokens", { user: userBoot(user) }));
  }
  if (method !== "GET" && !sameOriginOrNone(req)) return json({ error: "Yêu cầu không cùng nguồn" }, 403);
  if (path === "/api/tokens" && method === "GET") {
    const rows = await dbAll(env, "SELECT * FROM api_tokens WHERE user_email = ? ORDER BY created_at DESC, id", user.email);
    return json({ tokens: rows.map(tokenOut) });
  }
  if (path === "/api/tokens" && method === "POST") {
    const body = (await readJson(req)) || {};
    const name = str(body.name, 80).trim() || "Claude";
    const active = await dbOne(env, "SELECT COUNT(*) AS n FROM api_tokens WHERE user_email = ? AND revoked_at IS NULL", user.email);
    if (active && active.n >= MAX_ACTIVE_TOKENS) return json({ error: "Bạn đã có " + MAX_ACTIVE_TOKENS + " token đang hoạt động. Hãy thu hồi bớt trước khi tạo mới." }, 409);
    const raw = new Uint8Array(32);
    crypto.getRandomValues(raw);
    const token = "dd_" + b64url(raw);
    const id = newId();
    const t = nowIso();
    await stmt(env, "INSERT INTO api_tokens (id, user_email, name, token_hash, prefix, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      id, user.email, name, await sha256Hex(token), token.slice(0, 9), t).run();
    await logEvent(env, null, "api_token_created", { token_id: id, name, by: user.email });
    return json({ token, info: tokenOut({ id, name, prefix: token.slice(0, 9), created_at: t }) }, 201);
  }
  const m = path.match(/^\/api\/tokens\/([A-Za-z0-9_-]+)$/);
  if (m && method === "DELETE") {
    const row = await dbOne(env, "SELECT * FROM api_tokens WHERE id = ? AND user_email = ?", m[1], user.email);
    if (!row) return json({ error: "Không tìm thấy token" }, 404);
    if (!row.revoked_at) {
      await stmt(env, "UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND user_email = ?", nowIso(), row.id, user.email).run();
      await logEvent(env, null, "api_token_revoked", { token_id: row.id, name: row.name, by: user.email });
    }
    return json({ ok: true });
  }
  return json({ error: "Không tìm thấy" }, 404);
}

// Xác thực Bearer token. Trả về { user, token } hoặc null.
async function authenticateApiToken(req, env) {
  const h = req.headers.get("authorization") || "";
  const m = h.match(/^Bearer\s+(\S+)\s*$/i);
  if (!m || !API_TOKEN_RE.test(m[1])) return null;
  const row = await dbOne(env, "SELECT * FROM api_tokens WHERE token_hash = ?", await sha256Hex(m[1]));
  if (!row || row.revoked_at) return null;
  const email = String(row.user_email || "").trim().toLowerCase();
  if (!email || !emailAllowed(email)) return null;
  try { await stmt(env, "UPDATE api_tokens SET last_used_at = ? WHERE id = ?", nowIso(), row.id).run(); } catch (e) { console.error("token last_used failed", String(e)); }
  return { user: { email, name: displayNameFor(email), canApprove: email === APPROVER_EMAIL, viaToken: row.id }, token: row };
}
function unauthorized(message) {
  return json({ error: message || "Cần token API cá nhân hợp lệ: header Authorization: Bearer dd_..." }, 401, { "www-authenticate": 'Bearer realm="detail-design"' });
}

// Gọi lại router của web với danh tính chủ token.
async function internalCall(env, ctx, origin, user, method, path, body) {
  const init = { method, headers: { "content-type": "application/json", accept: "application/json" } };
  if (body !== undefined) init.body = JSON.stringify(body);
  const res = await routeApp(new Request(origin + path, init), env, ctx, user);
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { text }; }
  return { status: res.status, ok: res.status >= 200 && res.status < 300, data };
}
class ToolError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}
function unwrap(r) {
  if (!r.ok) {
    const d = r.data && typeof r.data === "object" ? r.data : {};
    const { error, ...rest } = d;
    throw new ToolError(r.status, error || ("HTTP " + r.status), rest);
  }
  return r.data;
}
function argStr(args, key, max = 200) {
  const v = args[key];
  if (v === undefined || v === null) return "";
  if (typeof v !== "string") throw new ToolError(400, key + " phải là chuỗi");
  return v.trim().slice(0, max);
}
function argInt(args, key) {
  const v = args[key];
  if (v === undefined || v === null || v === "") return null;
  const n = typeof v === "number" ? v : parseInt(String(v), 10);
  if (!Number.isInteger(n)) throw new ToolError(400, key + " phải là số nguyên");
  return n;
}
function needStr(args, key, max = 200) {
  const v = argStr(args, key, max);
  if (!v) throw new ToolError(400, "Thiếu " + key);
  return v;
}
// Tham số project: id, tên hoặc tên cũ (alias). Trả về project hoặc null nếu bỏ trống.
function projectArg(env, user, args) {
  const v = argStr(args, "project", 200);
  if (!v) return null;
  const p = projectById(env, v) || resolveProject(env, v);
  if (isSingularReviewer(user) && (!p || p.id !== "singular")) throw new ToolError(403, SINGULAR_ONLY_MSG);
  if (!p) throw new ToolError(404, "Không tìm thấy dự án: " + v);
  return p;
}
function commentOut(c) {
  return { id: c.id, version: c.version, section: c.section, body: c.body, author: c.author, role: c.role, kind: c.kind, created_at: c.created_at };
}
async function designMarkdown(env, origin, user, id, version) {
  const r = await internalCall(env, null, origin, user, "GET", "/api/designs/" + encodeURIComponent(id) + "/export.md" + (version ? "?v=" + version : ""));
  if (!r.ok) return null;
  return r.data && typeof r.data.text === "string" ? r.data.text : null;
}

const TOOLS = [
  {
    name: "list_projects",
    description: "List the projects you can see, with ids, names, archive state and counts of stories, designs and documents. Use a project id or name as the 'project' argument of other tools.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: "list_designs",
    description: "List detail designs (id, title, project, Jira key, author, reviewer, status, latest version, updated time). Filter by project (id or name), status (draft, review, changes, approved) and a text query on title or Jira key. Paged.",
    inputSchema: { type: "object", properties: {
      project: { type: "string", description: "Project id or name. Omit for all projects." },
      status: { type: "string", enum: ["draft", "review", "changes", "approved"], description: "Filter by design status." },
      query: { type: "string", description: "Search text matched against title and Jira key." },
      page: { type: "integer", minimum: 1, description: "Page number, starting at 1." },
      page_size: { type: "integer", minimum: 1, maximum: 100, description: "Items per page (default 20, max 100)." },
    }, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: "get_design",
    description: "Read one detail design: metadata, version history, the content as Markdown (same layout as the web export), the structured content, linked user stories, and all comments with ids, authors, sections and kinds. Optionally pick an older version.",
    inputSchema: { type: "object", properties: {
      design_id: { type: "string", description: "Design id from list_designs." },
      version: { type: "integer", minimum: 1, description: "Version number to read. Omit for the latest submitted version." },
    }, required: ["design_id"], additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: "list_comments",
    description: "List all comments on a design, oldest first, with ids, authors, section anchors (general, meta, s1..s6), kind (comment, request_changes, approve) and version.",
    inputSchema: { type: "object", properties: {
      design_id: { type: "string", description: "Design id." },
    }, required: ["design_id"], additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: "add_comment",
    description: "Add a comment to a design as the token owner (shown with your name, exactly like commenting on the web). Optionally attach it to a section anchor. Threaded replies are not supported by the app.",
    inputSchema: { type: "object", properties: {
      design_id: { type: "string", description: "Design id." },
      body: { type: "string", description: "Comment text (max 5000 characters)." },
      section: { type: "string", enum: COMMENT_SECTIONS, description: "Section anchor: general (default), meta, s1..s6." },
      anchor: { type: "string", enum: COMMENT_SECTIONS, description: "Alias of section." },
      version: { type: "integer", minimum: 0, description: "Design version the comment refers to. Default: latest version." },
    }, required: ["design_id", "body"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "list_stories",
    description: "List the user stories of a project (code, title, role, want, benefit, acceptance criteria, status, priority, linked design ids).",
    inputSchema: { type: "object", properties: {
      project: { type: "string", description: "Project id or name." },
      status: { type: "string", enum: ["draft", "review", "approved"], description: "Optional status filter." },
    }, required: ["project"], additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: "get_story",
    description: "Read one user story with its acceptance criteria, linked designs and story comments.",
    inputSchema: { type: "object", properties: {
      story_id: { type: "string", description: "Story id." },
    }, required: ["story_id"], additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: "list_documents",
    description: "List the documents of a project (PRD, FDD, open questions, other), with ids, slugs, kinds and latest version labels.",
    inputSchema: { type: "object", properties: {
      project: { type: "string", description: "Project id or name." },
    }, required: ["project"], additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: "get_document",
    description: "Read one project document as Markdown, with its version list. Pick a version by version id or label; default is the latest.",
    inputSchema: { type: "object", properties: {
      project: { type: "string", description: "Project id or name." },
      document: { type: "string", description: "Document id or slug." },
      version: { type: "string", description: "Version id or version label. Omit for the latest." },
    }, required: ["project", "document"], additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: "submit_design",
    description: "Submit a detail design for review, exactly like the web 'Gửi review' button (same validation, status change, Lark, review webhook and Jira notifications). Without design_id it creates a new design and submits it; with design_id it submits a new version of that design. content is the structured design content (see get_design 'content'); if omitted for an existing design, its saved draft or latest version is submitted. Approving, requesting changes and deleting have their own tools (review_design, delete_design).",
    inputSchema: { type: "object", properties: {
      design_id: { type: "string", description: "Existing design id to submit a new version of. Omit to create a new design." },
      project: { type: "string", description: "Project id or name. Required for a new design unless content.project is set." },
      title: { type: "string", description: "Feature title for a new design (content.title wins if both are given)." },
      jira: { type: "string", description: "Jira key, e.g. JUUS-123." },
      author: { type: "string", description: "Author display name. Default for a new design: the token owner." },
      story_ids: { type: "array", items: { type: "string" }, description: "User story ids of the same project to link to a new design." },
      content: { type: "object", description: "Structured design content: title, project, jira, author, reviewer, s1 {problem, notDoing, acceptance[{text, done}]}, s2 [{part, impact, note}], s3 {steps[], rules, edges[{situation, handling, message}], diagram}, s4 {na, naReason, tables[{name, kind, columns[{col, meaning, type, nullable, def, note}], index, fk, migration}]}, s5 [{text, done}], s5na, s5naReason, s6 [{q, who, answer}]." },
      note: { type: "string", description: "Change note for the version history." },
    }, additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {"name":"get_project","description":"Read one project: details (goals, scope, owner, default reviewer, masked Lark webhook status), its user stories, designs and documents.","inputSchema":{"type":"object","properties":{"project":{"type":"string","description":"Project id or name."}},"additionalProperties":false,"required":["project"]},"annotations":{"readOnlyHint":true}},
  {"name":"list_users","description":"List users who can be chosen as design author or reviewer (display name and email).","inputSchema":{"type":"object","properties":{},"additionalProperties":false},"annotations":{"readOnlyHint":true}},
  {"name":"lookup_jira","description":"Look up a Jira issue (summary, status, assignee) the way the web editor does.","inputSchema":{"type":"object","properties":{"key":{"type":"string","description":"Jira issue key, e.g. JUUS-123."}},"additionalProperties":false,"required":["key"]},"annotations":{"readOnlyHint":true}},
  {"name":"get_design_version","description":"Read one saved version of a design (structured content).","inputSchema":{"type":"object","properties":{"design_id":{"type":"string","description":"Design id."},"version":{"type":"integer","minimum":1,"description":"Version number. Omit for the latest."}},"additionalProperties":false,"required":["design_id"]},"annotations":{"readOnlyHint":true}},
  {"name":"list_design_events","description":"Read the event log of a design (submissions, reviews, reviewer changes, notification results).","inputSchema":{"type":"object","properties":{"design_id":{"type":"string","description":"Design id."}},"additionalProperties":false,"required":["design_id"]},"annotations":{"readOnlyHint":true}},
  {"name":"get_design_stories","description":"List the user stories linked to a design, plus all stories of its project.","inputSchema":{"type":"object","properties":{"design_id":{"type":"string","description":"Design id."}},"additionalProperties":false,"required":["design_id"]},"annotations":{"readOnlyHint":true}},
  {"name":"create_project","description":"Create a project, optionally with initial user stories.","inputSchema":{"type":"object","properties":{"name":{"type":"string","description":"Project name (unique)."},"description":{"type":"string","description":"Short description."},"owner":{"type":"string","description":"Owner display name. Default: the token owner."},"default_reviewer":{"type":"string","description":"Default reviewer display name."},"jira_url":{"type":"string","description":"HTTPS Jira link."},"goals":{"type":"string","description":"Goals."},"scope_in":{"type":"string","description":"In scope."},"scope_out":{"type":"string","description":"Out of scope."},"lark_webhook_url":{"type":"string","description":"Lark group webhook URL for this project (write-only; never returned)."},"stories":{"type":"array","items":{"type":"object"},"description":"Optional initial stories: {title, as_role, want, benefit, acceptance, priority}."}},"additionalProperties":false,"required":["name"]},"annotations":{"readOnlyHint":false,"destructiveHint":false}},
  {"name":"update_project","description":"Edit project settings (name, description, owner, default reviewer, Jira link, goals, scope, Lark webhook). Only the given fields change. Renaming keeps design links.","inputSchema":{"type":"object","properties":{"project":{"type":"string","description":"Project id or name."},"name":{"type":"string","description":"New name."},"description":{"type":"string","description":"Short description."},"owner":{"type":"string","description":"Owner."},"default_reviewer":{"type":"string","description":"Default reviewer."},"jira_url":{"type":"string","description":"HTTPS Jira link."},"goals":{"type":"string","description":"Goals."},"scope_in":{"type":"string","description":"In scope."},"scope_out":{"type":"string","description":"Out of scope."},"lark_webhook_url":{"type":"string","description":"New Lark webhook URL (write-only; never returned)."},"clear_lark_webhook":{"type":"boolean","description":"Remove the project Lark webhook."}},"additionalProperties":false,"required":["project"]},"annotations":{"readOnlyHint":false,"destructiveHint":false}},
  {"name":"archive_project","description":"Archive a project (read-only until restored). Requires confirm: true.","inputSchema":{"type":"object","properties":{"project":{"type":"string","description":"Project id or name."},"confirm":{"type":"boolean","description":"Must be true to perform this destructive action."}},"additionalProperties":false,"required":["project","confirm"]},"annotations":{"readOnlyHint":false,"destructiveHint":true}},
  {"name":"restore_project","description":"Restore an archived project.","inputSchema":{"type":"object","properties":{"project":{"type":"string","description":"Project id or name."}},"additionalProperties":false,"required":["project"]},"annotations":{"readOnlyHint":false,"destructiveHint":false}},
  {"name":"get_project_deletion","description":"Preview what deleting a project would remove (counts of designs, stories, links). Admin only.","inputSchema":{"type":"object","properties":{"project":{"type":"string","description":"Project id or name."}},"additionalProperties":false,"required":["project"]},"annotations":{"readOnlyHint":true}},
  {"name":"delete_project","description":"Permanently delete a project and its designs, stories and documents (a snapshot is kept for restore). Admin only. Requires confirm: true and confirm_name equal to the project name.","inputSchema":{"type":"object","properties":{"project":{"type":"string","description":"Project id or name."},"confirm":{"type":"boolean","description":"Must be true to perform this destructive action."},"confirm_name":{"type":"string","description":"Exact current project name."}},"additionalProperties":false,"required":["project","confirm","confirm_name"]},"annotations":{"readOnlyHint":false,"destructiveHint":true}},
  {"name":"create_design","description":"Create a new detail design as a draft (not submitted). Same checks as the web 'Tạo design mới'.","inputSchema":{"type":"object","properties":{"project":{"type":"string","description":"Project id or name."},"title":{"type":"string","description":"Feature title."},"jira":{"type":"string","description":"Jira key."},"author":{"type":"string","description":"Author display name. Default: the token owner."},"story_ids":{"type":"array","items":{"type":"string"},"description":"User stories of the same project to link; their text pre-fills section 1."}},"additionalProperties":false,"required":["project"]},"annotations":{"readOnlyHint":false,"destructiveHint":false}},
  {"name":"save_design_draft","description":"Save the server-side draft of a design (autosave on the web), without creating a version.","inputSchema":{"type":"object","properties":{"design_id":{"type":"string","description":"Design id."},"content":{"type":"object","description":"Structured design content (same shape as get_design 'content')."}},"additionalProperties":false,"required":["design_id","content"]},"annotations":{"readOnlyHint":false,"destructiveHint":false}},
  {"name":"save_design_version","description":"Save a new version of a design without submitting it for review.","inputSchema":{"type":"object","properties":{"design_id":{"type":"string","description":"Design id."},"content":{"type":"object","description":"Structured design content (same shape as get_design 'content')."},"author":{"type":"string","description":"Author of this version."},"note":{"type":"string","description":"Change note."}},"additionalProperties":false,"required":["design_id","content"]},"annotations":{"readOnlyHint":false,"destructiveHint":false}},
  {"name":"review_design","description":"Approve a design or request changes, like the web review buttons (same permissions and Lark/Jira notifications). Approve: admin, or the Singular reviewer on Singular designs. Request changes needs a comment.","inputSchema":{"type":"object","properties":{"design_id":{"type":"string","description":"Design id."},"decision":{"type":"string","enum":["approve","request_changes"]},"comment":{"type":"string","description":"Review comment (required for request_changes)."},"version":{"type":"integer","minimum":0,"description":"Version reviewed. Default: latest."}},"additionalProperties":false,"required":["design_id","decision"]},"annotations":{"readOnlyHint":false,"destructiveHint":false}},
  {"name":"set_design_reviewer","description":"Change the reviewer of a design (admin, or the design author while not approved).","inputSchema":{"type":"object","properties":{"design_id":{"type":"string","description":"Design id."},"reviewer":{"type":"string","description":"Reviewer display name or email."}},"additionalProperties":false,"required":["design_id","reviewer"]},"annotations":{"readOnlyHint":false,"destructiveHint":false}},
  {"name":"delete_design","description":"Permanently delete a design with its versions and comments. Admin only. Requires confirm: true.","inputSchema":{"type":"object","properties":{"design_id":{"type":"string","description":"Design id."},"confirm":{"type":"boolean","description":"Must be true to perform this destructive action."}},"additionalProperties":false,"required":["design_id","confirm"]},"annotations":{"readOnlyHint":false,"destructiveHint":true}},
  {"name":"delete_comment","description":"Delete a comment on a design (own comments, or any comment for the admin). Requires confirm: true.","inputSchema":{"type":"object","properties":{"design_id":{"type":"string","description":"Design id."},"comment_id":{"type":"integer","description":"Comment id from list_comments."},"confirm":{"type":"boolean","description":"Must be true to perform this destructive action."}},"additionalProperties":false,"required":["design_id","comment_id","confirm"]},"annotations":{"readOnlyHint":false,"destructiveHint":true}},
  {"name":"link_design_stories","description":"Replace the set of user stories linked to a design (the web 'Chọn user story' → 'Lưu liên kết'). Pass an empty list to unlink all.","inputSchema":{"type":"object","properties":{"design_id":{"type":"string","description":"Design id."},"story_ids":{"type":"array","items":{"type":"string"},"description":"Story ids of the design's project."}},"additionalProperties":false,"required":["design_id","story_ids"]},"annotations":{"readOnlyHint":false,"destructiveHint":false}},
  {"name":"create_story","description":"Create one user story in a project.","inputSchema":{"type":"object","properties":{"project":{"type":"string","description":"Project id or name."},"title":{"type":"string","description":"Story title."},"as_role":{"type":"string","description":"As a (role)."},"want":{"type":"string","description":"I want."},"benefit":{"type":"string","description":"So that."},"acceptance":{"type":"array","items":{},"description":"Acceptance criteria: strings or {text, done}."},"priority":{"type":"string","enum":["high","medium","low"]}},"additionalProperties":false,"required":["project","title"]},"annotations":{"readOnlyHint":false,"destructiveHint":false}},
  {"name":"import_stories","description":"Import several user stories at once (all saved or none).","inputSchema":{"type":"object","properties":{"project":{"type":"string","description":"Project id or name."},"stories":{"type":"array","items":{"type":"object"},"description":"Stories: {title, as_role, want, benefit, acceptance, priority}."}},"additionalProperties":false,"required":["project","stories"]},"annotations":{"readOnlyHint":false,"destructiveHint":false}},
  {"name":"update_story","description":"Edit a user story's content or priority.","inputSchema":{"type":"object","properties":{"story_id":{"type":"string","description":"Story id."},"title":{"type":"string","description":"Story title."},"as_role":{"type":"string","description":"As a (role)."},"want":{"type":"string","description":"I want."},"benefit":{"type":"string","description":"So that."},"acceptance":{"type":"array","items":{},"description":"Acceptance criteria: strings or {text, done}."},"priority":{"type":"string","enum":["high","medium","low"]},"revision":{"type":"integer","description":"Revision last read; rejects the edit if someone else changed the story."}},"additionalProperties":false,"required":["story_id"]},"annotations":{"readOnlyHint":false,"destructiveHint":false}},
  {"name":"transition_story","description":"Change a user story's status (draft, review, approved), like the web status buttons. Approving: admin, or the Singular reviewer on Singular.","inputSchema":{"type":"object","properties":{"story_id":{"type":"string","description":"Story id."},"status":{"type":"string","enum":["draft","review","approved"]},"comment":{"type":"string","description":"Optional comment (required when the Singular reviewer sends a story back)."},"revision":{"type":"integer"}},"additionalProperties":false,"required":["story_id","status"]},"annotations":{"readOnlyHint":false,"destructiveHint":false}},
  {"name":"delete_story","description":"Permanently delete a user story. Admin only. Requires confirm: true.","inputSchema":{"type":"object","properties":{"story_id":{"type":"string","description":"Story id."},"confirm":{"type":"boolean","description":"Must be true to perform this destructive action."}},"additionalProperties":false,"required":["story_id","confirm"]},"annotations":{"readOnlyHint":false,"destructiveHint":true}},
  {"name":"add_story_comment","description":"Add a comment to a user story as the token owner.","inputSchema":{"type":"object","properties":{"story_id":{"type":"string","description":"Story id."},"body":{"type":"string","description":"Comment text."}},"additionalProperties":false,"required":["story_id","body"]},"annotations":{"readOnlyHint":false,"destructiveHint":false}},
  {"name":"link_story_designs","description":"Replace the set of designs linked to a user story.","inputSchema":{"type":"object","properties":{"story_id":{"type":"string","description":"Story id."},"design_ids":{"type":"array","items":{"type":"string"},"description":"Design ids of the story's project."}},"additionalProperties":false,"required":["story_id","design_ids"]},"annotations":{"readOnlyHint":false,"destructiveHint":false}},
  {"name":"bulk_update_stories","description":"Bulk action on several stories of a project: delete (admin, confirm: true), change priority, change status, or link them to designs.","inputSchema":{"type":"object","properties":{"project":{"type":"string","description":"Project id or name."},"ids":{"type":"array","items":{"type":"string"},"description":"Story ids."},"action":{"type":"string","enum":["delete","priority","status","link"]},"priority":{"type":"string","enum":["high","medium","low"]},"status":{"type":"string","enum":["draft","review","approved"]},"comment":{"type":"string","description":"Comment for status changes."},"design_ids":{"type":"array","items":{"type":"string"},"description":"Design ids for action link."},"confirm":{"type":"boolean","description":"Must be true to perform this destructive action."}},"additionalProperties":false,"required":["project","ids","action"]},"annotations":{"readOnlyHint":false,"destructiveHint":true}},
  {"name":"create_document","description":"Create a project document (PRD, FDD, questions, other) with its first version.","inputSchema":{"type":"object","properties":{"project":{"type":"string","description":"Project id or name."},"title":{"type":"string","description":"Document title."},"kind":{"type":"string","enum":["prd","fdd","questions","other"]},"body_md":{"type":"string","description":"Markdown content."},"version_label":{"type":"string","description":"First version label. Default v1.0."},"slug":{"type":"string","description":"Optional slug."},"sort_order":{"type":"integer"}},"additionalProperties":false,"required":["project","title","body_md"]},"annotations":{"readOnlyHint":false,"destructiveHint":false}},
  {"name":"update_document","description":"Edit a document's title, kind or sort order.","inputSchema":{"type":"object","properties":{"project":{"type":"string","description":"Project id or name."},"document":{"type":"string","description":"Document id or slug."},"title":{"type":"string","description":"Title."},"kind":{"type":"string","enum":["prd","fdd","questions","other"]},"sort_order":{"type":"integer"}},"additionalProperties":false,"required":["project","document"]},"annotations":{"readOnlyHint":false,"destructiveHint":false}},
  {"name":"add_document_version","description":"Add a new version (Markdown) to a document.","inputSchema":{"type":"object","properties":{"project":{"type":"string","description":"Project id or name."},"document":{"type":"string","description":"Document id or slug."},"version_label":{"type":"string","description":"New version label, e.g. v0.4."},"body_md":{"type":"string","description":"Markdown content."},"title":{"type":"string","description":"Optional new title."},"kind":{"type":"string","enum":["prd","fdd","questions","other"]}},"additionalProperties":false,"required":["project","document","version_label","body_md"]},"annotations":{"readOnlyHint":false,"destructiveHint":false}},
  {"name":"delete_document","description":"Permanently delete a document and all its versions. Admin only. Requires confirm: true.","inputSchema":{"type":"object","properties":{"project":{"type":"string","description":"Project id or name."},"document":{"type":"string","description":"Document id or slug."},"confirm":{"type":"boolean","description":"Must be true to perform this destructive action."}},"additionalProperties":false,"required":["project","document","confirm"]},"annotations":{"readOnlyHint":false,"destructiveHint":true}},
];

// ---------------- Full-parity tools (web actions exposed to MCP / REST) ----------------
function pick(args, keys) {
  const out = {};
  for (const k of keys) if (args[k] !== undefined) out[k] = args[k];
  return out;
}
function requireConfirm(args, what) {
  if (args.confirm !== true) throw new ToolError(400, "Thao tác " + what + " cần confirm: true (destructive action; pass confirm: true to proceed)");
}
function needProjectArg(env, user, args) {
  const p = projectArg(env, user, args);
  if (!p) throw new ToolError(400, "Thiếu project");
  return p;
}
function maskSecrets(v) {
  if (Array.isArray(v)) return v.map(maskSecrets);
  if (v && typeof v === "object") {
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      if (k === "lark_webhook_url") continue;
      out[k] = maskSecrets(x);
    }
    return out;
  }
  return v;
}
const enc = (s) => encodeURIComponent(String(s));
const STORY_FIELDS = ["title", "as_role", "want", "benefit", "acceptance", "priority"];
const PROJECT_FIELDS = ["name", "description", "owner", "default_reviewer", "jira_url", "goals", "scope_in", "scope_out", "lark_webhook_url", "clear_lark_webhook"];

async function runFullTool(name, args, env, ctx, user, origin) {
  const call = async (method, path, body) => maskSecrets(unwrap(await internalCall(env, ctx, origin, user, method, path, body)));
  const design = () => enc(needStr(args, "design_id", 64));
  const story = () => enc(needStr(args, "story_id", 64));
  const docPath = () => "/api/projects/" + enc(needProjectArg(env, user, args).id) + "/documents/" + enc(needStr(args, "document", 200));
  switch (name) {
    case "get_project": return call("GET", "/api/projects/" + enc(needProjectArg(env, user, args).id));
    case "list_users": return call("GET", "/api/users");
    case "lookup_jira": return call("GET", "/api/jira/" + enc(needStr(args, "key", 60)));
    case "get_design_version": { const v = argInt(args, "version"); return call("GET", "/api/designs/" + design() + "/version" + (v ? "?v=" + v : "")); }
    case "list_design_events": return call("GET", "/api/designs/" + design() + "/events");
    case "get_design_stories": return call("GET", "/api/designs/" + design() + "/stories");

    case "create_project": {
      const b = pick(args, [...PROJECT_FIELDS, "stories"]);
      if (typeof b.name !== "string" || !b.name.trim()) throw new ToolError(400, "Nhập tên dự án");
      return call("POST", "/api/projects", b);
    }
    case "update_project": return call("PATCH", "/api/projects/" + enc(needProjectArg(env, user, args).id), pick(args, PROJECT_FIELDS));
    case "archive_project": requireConfirm(args, "lưu trữ dự án"); return call("POST", "/api/projects/" + enc(needProjectArg(env, user, args).id) + "/archive", {});
    case "restore_project": return call("POST", "/api/projects/" + enc(needProjectArg(env, user, args).id) + "/restore", {});
    case "get_project_deletion": return call("GET", "/api/projects/" + enc(needProjectArg(env, user, args).id) + "/deletion");
    case "delete_project": {
      requireConfirm(args, "xoá dự án");
      const p = needProjectArg(env, user, args);
      if (typeof args.confirm_name !== "string" || !args.confirm_name) throw new ToolError(400, "Cần confirm_name là tên dự án");
      return call("DELETE", "/api/projects/" + enc(p.id), { confirm_name: args.confirm_name });
    }

    case "create_design": {
      const p = needProjectArg(env, user, args);
      const b = { project_id: p.id, author: argStr(args, "author", 120) || user.name, ...pick(args, ["title", "jira", "story_ids"]) };
      return call("POST", "/api/designs", b);
    }
    case "save_design_draft": {
      if (!args.content || typeof args.content !== "object" || Array.isArray(args.content)) throw new ToolError(400, "content phải là object");
      return call("PUT", "/api/designs/" + design() + "/draft", { content: args.content });
    }
    case "save_design_version": {
      if (!args.content || typeof args.content !== "object" || Array.isArray(args.content)) throw new ToolError(400, "content phải là object");
      return call("POST", "/api/designs/" + design() + "/versions", { content: args.content, ...pick(args, ["author", "note"]) });
    }
    case "review_design": {
      const decision = argStr(args, "decision", 30);
      if (decision !== "approve" && decision !== "request_changes") throw new ToolError(400, "decision phải là approve hoặc request_changes");
      return call("POST", "/api/designs/" + design() + "/review", { decision, ...pick(args, ["comment", "version"]) });
    }
    case "set_design_reviewer": return call("PATCH", "/api/designs/" + design() + "/reviewer", { reviewer: needStr(args, "reviewer", 120) });
    case "delete_design": requireConfirm(args, "xoá design"); return call("DELETE", "/api/designs/" + design());
    case "delete_comment": {
      requireConfirm(args, "xoá nhận xét");
      const cid = argInt(args, "comment_id");
      if (!cid || cid < 1) throw new ToolError(400, "comment_id không hợp lệ");
      return call("DELETE", "/api/designs/" + design() + "/comments/" + cid);
    }
    case "link_design_stories": {
      if (!Array.isArray(args.story_ids)) throw new ToolError(400, "story_ids phải là danh sách");
      return call("PUT", "/api/designs/" + design() + "/stories", { story_ids: args.story_ids });
    }

    case "create_story": return call("POST", "/api/projects/" + enc(needProjectArg(env, user, args).id) + "/stories", pick(args, STORY_FIELDS));
    case "import_stories": {
      if (!Array.isArray(args.stories)) throw new ToolError(400, "stories phải là danh sách");
      return call("POST", "/api/projects/" + enc(needProjectArg(env, user, args).id) + "/import", { stories: args.stories });
    }
    case "update_story": return call("PATCH", "/api/stories/" + story(), pick(args, [...STORY_FIELDS, "revision"]));
    case "transition_story": return call("POST", "/api/stories/" + story() + "/transition", { status: needStr(args, "status", 20), ...pick(args, ["comment", "revision"]) });
    case "delete_story": requireConfirm(args, "xoá user story"); return call("DELETE", "/api/stories/" + story());
    case "add_story_comment": return call("POST", "/api/stories/" + story() + "/comments", { body: typeof args.body === "string" ? args.body : "" });
    case "link_story_designs": {
      if (!Array.isArray(args.design_ids)) throw new ToolError(400, "design_ids phải là danh sách");
      return call("PUT", "/api/stories/" + story() + "/designs", { design_ids: args.design_ids });
    }
    case "bulk_update_stories": {
      const action = argStr(args, "action", 20);
      if (action === "delete") requireConfirm(args, "xoá nhiều user story");
      return call("PATCH", "/api/projects/" + enc(needProjectArg(env, user, args).id) + "/stories", { action, ...pick(args, ["ids", "priority", "status", "comment", "design_ids"]) });
    }

    case "create_document": return call("POST", "/api/projects/" + enc(needProjectArg(env, user, args).id) + "/documents", pick(args, ["title", "kind", "body_md", "version_label", "slug", "sort_order"]));
    case "update_document": return call("PATCH", docPath(), pick(args, ["title", "kind", "sort_order"]));
    case "add_document_version": return call("POST", docPath() + "/versions", pick(args, ["version_label", "body_md", "title", "kind"]));
    case "delete_document": requireConfirm(args, "xoá tài liệu"); return call("DELETE", docPath());
    default: return undefined;
  }
}
const FULL_TOOL_NAMES = new Set(["get_project","list_users","lookup_jira","get_design_version","list_design_events","get_design_stories","create_project","update_project","archive_project","restore_project","get_project_deletion","delete_project","create_design","save_design_draft","save_design_version","review_design","set_design_reviewer","delete_design","delete_comment","link_design_stories","create_story","import_stories","update_story","transition_story","delete_story","add_story_comment","link_story_designs","bulk_update_stories","create_document","update_document","add_document_version","delete_document"]);

async function runTool(name, args, env, ctx, user, origin) {
  args = args && typeof args === "object" && !Array.isArray(args) ? args : {};
  const call = (method, path, body) => internalCall(env, ctx, origin, user, method, path, body);
  if (FULL_TOOL_NAMES.has(name)) return runFullTool(name, args, env, ctx, user, origin);
  switch (name) {
    case "list_projects": {
      const d = unwrap(await call("GET", "/api/projects"));
      return { projects: (d.projects || []).map((p) => { const { lark_webhook_masked, ...rest } = p; return rest; }) };
    }
    case "list_designs": {
      const sp = new URLSearchParams();
      const p = projectArg(env, user, args);
      if (p) sp.set("project", p.name);
      const status = argStr(args, "status", 20);
      if (status) {
        if (!STATUS_LABEL[status]) throw new ToolError(400, "status không hợp lệ (draft, review, changes, approved)");
        sp.set("status", status);
      }
      const q = argStr(args, "query", 200);
      if (q) sp.set("q", q);
      const pageNo = argInt(args, "page"), size = argInt(args, "page_size");
      sp.set("page", String(pageNo && pageNo > 0 ? pageNo : 1));
      if (size) sp.set("page_size", String(size));
      const d = unwrap(await call("GET", "/api/designs?" + sp.toString()));
      return { designs: d.designs, page: d.page, page_size: d.page_size, total: d.total, pages: d.pages, counts: d.counts };
    }
    case "get_design": {
      const id = needStr(args, "design_id", 64);
      const version = argInt(args, "version");
      const d = unwrap(await call("GET", "/api/designs/" + encodeURIComponent(id)));
      let content = d.latest ? d.latest.content : null;
      let shown = d.latest ? d.latest.version : 0;
      let source = d.latest ? "version" : "none";
      if (version) {
        const v = unwrap(await call("GET", "/api/designs/" + encodeURIComponent(id) + "/version?v=" + version));
        content = v.content; shown = v.version; source = "version";
      } else if (!content && d.draft) { content = d.draft; source = "draft"; }
      const markdown = shown ? await designMarkdown(env, origin, user, id, shown) : null;
      const stories = unwrap(await call("GET", "/api/designs/" + encodeURIComponent(id) + "/stories"));
      return {
        design: d.design,
        url: origin + "/d/" + id + "/review",
        shown_version: shown,
        content_source: source,
        has_unsubmitted_draft: !!d.design.has_draft,
        versions: d.versions,
        linked_stories: stories.linked || [],
        content,
        markdown,
        comments: (d.comments || []).map(commentOut),
      };
    }
    case "list_comments": {
      const id = needStr(args, "design_id", 64);
      const d = unwrap(await call("GET", "/api/designs/" + encodeURIComponent(id)));
      return { design_id: id, comments: (d.comments || []).map(commentOut) };
    }
    case "add_comment": {
      const id = needStr(args, "design_id", 64);
      if (typeof args.body !== "string" || !args.body.trim()) throw new ToolError(400, "Nội dung comment trống");
      if (args.reply_to !== undefined && args.reply_to !== null) throw new ToolError(400, "Ứng dụng không hỗ trợ trả lời theo luồng (reply_to); hãy gửi comment mới và nhắc tới comment cũ trong nội dung");
      const section = argStr(args, "section", 20) || argStr(args, "anchor", 20);
      if (section && !COMMENT_SECTIONS.includes(section)) throw new ToolError(400, "section không hợp lệ (" + COMMENT_SECTIONS.join(", ") + ")");
      const payload = { body: args.body };
      if (section) payload.section = section;
      const version = argInt(args, "version");
      if (version !== null) payload.version = version;
      const before = unwrap(await call("GET", "/api/designs/" + encodeURIComponent(id)));
      const known = new Set((before.comments || []).map((c) => c.id));
      const r = unwrap(await call("POST", "/api/designs/" + encodeURIComponent(id) + "/comments", payload));
      const comments = (r.comments || []).map(commentOut);
      const created = comments.filter((c) => !known.has(c.id));
      return { ok: true, design_id: id, comment: created[created.length - 1] || null, comments };
    }
    case "list_stories": {
      const p = projectArg(env, user, args);
      if (!p) throw new ToolError(400, "Thiếu project");
      const d = unwrap(await call("GET", "/api/projects/" + encodeURIComponent(p.id) + "/stories"));
      const status = argStr(args, "status", 20);
      const stories = status ? (d.stories || []).filter((s) => s.status === status) : d.stories;
      return { project: { id: p.id, name: p.name }, stories };
    }
    case "get_story": {
      const sid = needStr(args, "story_id", 64);
      return unwrap(await call("GET", "/api/stories/" + encodeURIComponent(sid)));
    }
    case "list_documents": {
      const p = projectArg(env, user, args);
      if (!p) throw new ToolError(400, "Thiếu project");
      const d = unwrap(await call("GET", "/api/projects/" + encodeURIComponent(p.id) + "/documents"));
      return { project: { id: p.id, name: p.name }, documents: d.documents };
    }
    case "get_document": {
      const p = projectArg(env, user, args);
      if (!p) throw new ToolError(400, "Thiếu project");
      const ref = needStr(args, "document", 200);
      const version = argStr(args, "version", 200);
      const d = unwrap(await call("GET", "/api/projects/" + encodeURIComponent(p.id) + "/documents/" + encodeURIComponent(ref) + (version ? "?version=" + encodeURIComponent(version) : "")));
      return { project: { id: p.id, name: p.name }, ...d, markdown: d.current_version ? d.current_version.body_md : null };
    }
    case "submit_design":
      return submitDesignTool(args, env, ctx, user, origin);
    default:
      throw new ToolError(404, "Unknown tool: " + name);
  }
}

async function submitDesignTool(args, env, ctx, user, origin) {
  const call = (method, path, body) => internalCall(env, ctx, origin, user, method, path, body);
  if (args.content !== undefined && (typeof args.content !== "object" || args.content === null || Array.isArray(args.content))) throw new ToolError(400, "content phải là object");
  const note = typeof args.note === "string" ? args.note : "";
  let id = argStr(args, "design_id", 64);
  let created = false;
  if (id) {
    // Kiểm tra quyền xem trước khi ghi.
    unwrap(await call("GET", "/api/designs/" + encodeURIComponent(id)));
  } else {
    const c = args.content || {};
    const p = projectArg(env, user, args) || (typeof c.project === "string" && c.project.trim() ? projectArg(env, user, { project: c.project }) : null);
    if (!p) throw new ToolError(400, "Thiếu project cho design mới");
    const createBody = { project_id: p.id };
    const title = argStr(args, "title", 300) || (typeof c.title === "string" ? c.title : "");
    const jira = argStr(args, "jira", 60) || (typeof c.jira === "string" ? c.jira : "");
    const author = argStr(args, "author", 120) || (typeof c.author === "string" && c.author.trim() ? c.author.trim() : user.name);
    if (title) createBody.title = title;
    if (jira) createBody.jira = jira;
    createBody.author = author;
    if (args.story_ids !== undefined) createBody.story_ids = args.story_ids;
    const r = unwrap(await call("POST", "/api/designs", createBody));
    id = r.id;
    created = true;
  }
  const submitBody = {};
  if (!args.content && !created) {
    // Web luôn gửi nội dung từ trình soạn; agent có thể bỏ trống: dùng bản nháp đã lưu, nếu không có thì phiên bản mới nhất.
    const d = await getDesign(env, id);
    let base = null;
    try { base = d && d.draft_json ? JSON.parse(d.draft_json) : null; } catch { base = null; }
    if (!base) { const v = await getVersion(env, id, null); base = v ? withProject(v, d).content : null; }
    if (base) submitBody.content = base;
  }
  if (args.content) {
    const content = { ...args.content };
    if (!content.project) {
      const p = projectArg(env, user, args);
      if (p) content.project = p.name;
    }
    submitBody.content = content;
  }
  if (note) submitBody.note = note;
  const r = await call("POST", "/api/designs/" + encodeURIComponent(id) + "/submit", submitBody);
  if (!r.ok) {
    const d = r.data && typeof r.data === "object" ? r.data : {};
    const { error, ...rest } = d;
    throw new ToolError(r.status, error || ("HTTP " + r.status), { ...rest, design_id: id, created_draft: created });
  }
  return { ok: true, design_id: id, created, version: r.data.version, status: r.data.status, event: r.data.event, review_url: origin + "/d/" + id + "/review" };
}

// ---------------- MCP (Streamable HTTP, JSON responses) ----------------
function rpcError(id, code, message, data) {
  const e = { code, message };
  if (data !== undefined) e.data = data;
  return { jsonrpc: "2.0", id: id === undefined ? null : id, error: e };
}
function rpcResult(id, result) { return { jsonrpc: "2.0", id, result }; }

async function mcpMessage(msg, env, ctx, user, origin) {
  if (!msg || typeof msg !== "object" || Array.isArray(msg) || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return rpcError(msg && msg.id, -32600, "Invalid Request");
  }
  const isNotification = msg.id === undefined || msg.id === null;
  if (isNotification) return null; // notifications/initialized và các notification khác: không trả lời
  switch (msg.method) {
    case "initialize": {
      const want = msg.params && typeof msg.params.protocolVersion === "string" ? msg.params.protocolVersion : "";
      return rpcResult(msg.id, {
        protocolVersion: MCP_PROTOCOL_VERSIONS.includes(want) ? want : MCP_LATEST_PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "detail-design", title: "Detail Design", version: "1.0.0" },
        instructions: "Detail Design (Holatech). Acting as " + user.name + " (" + user.email + "). Read designs, stories, documents and comments; add comments; submit designs for review. Approving and deleting are only possible on the web.",
      });
    }
    case "ping":
      return rpcResult(msg.id, {});
    case "tools/list":
      return rpcResult(msg.id, { tools: TOOLS.map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, annotations })) });
    case "tools/call": {
      const params = msg.params || {};
      const name = typeof params.name === "string" ? params.name : "";
      if (!TOOLS.some((t) => t.name === name)) return rpcError(msg.id, -32602, "Unknown tool: " + name);
      try {
        const out = await runTool(name, params.arguments, env, ctx, user, origin);
        return rpcResult(msg.id, { content: [{ type: "text", text: JSON.stringify(out, null, 2) }], structuredContent: out, isError: false });
      } catch (e) {
        if (e instanceof ToolError) {
          const err = { error: e.message, status: e.status, ...e.extra };
          return rpcResult(msg.id, { content: [{ type: "text", text: JSON.stringify(err, null, 2) }], structuredContent: err, isError: true });
        }
        console.error("mcp tool error", name, String(e && e.stack || e));
        return rpcResult(msg.id, { content: [{ type: "text", text: "Lỗi máy chủ" }], isError: true });
      }
    }
    default:
      return rpcError(msg.id, -32601, "Method not found: " + msg.method);
  }
}

async function mcpEndpoint(req, env, ctx, user, url) {
  if (req.method === "GET" || req.method === "DELETE") {
    return new Response(null, { status: 405, headers: { allow: "POST", "cache-control": "no-store" } });
  }
  if (req.method !== "POST") return json({ error: "Phương thức không được hỗ trợ" }, 405, { allow: "POST" });
  const origin = req.headers.get("origin");
  if (origin && origin !== url.origin) return json({ error: "Origin không được phép" }, 403);
  let body;
  try { body = await req.json(); } catch { return json(rpcError(null, -32700, "Parse error"), 400); }
  if (Array.isArray(body)) {
    if (!body.length) return json(rpcError(null, -32600, "Invalid Request"), 400);
    const out = [];
    for (const m of body) { const r = await mcpMessage(m, env, ctx, user, url.origin); if (r) out.push(r); }
    return out.length ? json(out) : new Response(null, { status: 202 });
  }
  const r = await mcpMessage(body, env, ctx, user, url.origin);
  return r ? json(r) : new Response(null, { status: 202 });
}

// ---------------- REST API v1 ----------------
async function restV1(req, env, ctx, user, url) {
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = req.method;
  const origin = url.origin;
  const sp = url.searchParams;
  const body = method === "GET" ? undefined : ((await readJson(req)) || {});
  const q = (k) => sp.get(k) || undefined;
  let tool = null, args = {};
  let m;
  if (path === "/api/v1" || path === "/api/v1/") {
    return json({ name: "detail-design", api: "v1", user: { email: user.email, name: user.name }, mcp: origin + "/mcp",
      endpoints: ["GET /api/v1/me", "GET /api/v1/tools", "POST /api/v1/tools/{tool} (JSON body = tool arguments; every MCP tool)", "GET /api/v1/projects", "GET /api/v1/designs", "GET /api/v1/designs/{id}", "GET /api/v1/designs/{id}/comments", "POST /api/v1/designs/{id}/comments",
        "POST /api/v1/designs", "POST /api/v1/designs/{id}/submit", "GET /api/v1/projects/{project}/stories", "GET /api/v1/stories/{id}",
        "GET /api/v1/projects/{project}/documents", "GET /api/v1/projects/{project}/documents/{document}"] });
  }
  if (path === "/api/v1/me" && method === "GET") return json({ email: user.email, name: user.name });
  if (path === "/api/v1/tools" && method === "GET") return json({ tools: TOOLS.map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, annotations })) });
  let tm;
  if ((tm = path.match(/^\/api\/v1\/tools\/([a-z_]+)$/)) && method === "POST") {
    if (!TOOLS.some((t) => t.name === tm[1])) return json({ error: "Unknown tool: " + tm[1] }, 404);
    tool = tm[1];
    args = body && typeof body === "object" ? body : {};
  }
  if (path === "/api/v1/projects" && method === "GET") { tool = "list_projects"; }
  else if (path === "/api/v1/designs" && method === "GET") { tool = "list_designs"; args = { project: q("project"), status: q("status"), query: q("query") ?? q("q"), page: q("page"), page_size: q("page_size") }; }
  else if (path === "/api/v1/designs" && method === "POST") { tool = "submit_design"; args = { ...(body || {}) }; delete args.design_id; }
  else if ((m = path.match(/^\/api\/v1\/designs\/([A-Za-z0-9_-]+)$/)) && method === "GET") { tool = "get_design"; args = { design_id: m[1], version: q("version") ?? q("v") }; }
  else if ((m = path.match(/^\/api\/v1\/designs\/([A-Za-z0-9_-]+)\/submit$/)) && method === "POST") { tool = "submit_design"; args = { ...(body || {}), design_id: m[1] }; }
  else if ((m = path.match(/^\/api\/v1\/designs\/([A-Za-z0-9_-]+)\/comments$/))) {
    if (method === "GET") { tool = "list_comments"; args = { design_id: m[1] }; }
    else if (method === "POST") { tool = "add_comment"; args = { ...(body || {}), design_id: m[1] }; }
  }
  else if ((m = path.match(/^\/api\/v1\/projects\/([^/]+)\/stories$/)) && method === "GET") { tool = "list_stories"; args = { project: decodeURIComponent(m[1]), status: q("status") }; }
  else if ((m = path.match(/^\/api\/v1\/stories\/([A-Za-z0-9_-]+)$/)) && method === "GET") { tool = "get_story"; args = { story_id: m[1] }; }
  else if ((m = path.match(/^\/api\/v1\/projects\/([^/]+)\/documents$/)) && method === "GET") { tool = "list_documents"; args = { project: decodeURIComponent(m[1]) }; }
  else if ((m = path.match(/^\/api\/v1\/projects\/([^/]+)\/documents\/([^/]+)$/)) && method === "GET") { tool = "get_document"; args = { project: decodeURIComponent(m[1]), document: decodeURIComponent(m[2]), version: q("version") }; }
  if (!tool) return json({ error: "Không tìm thấy endpoint" }, 404);
  try {
    const out = await runTool(tool, args, env, ctx, user, origin);
    return json(out, tool === "add_comment" || (tool === "submit_design") ? (method === "POST" ? 201 : 200) : 200);
  } catch (e) {
    if (e instanceof ToolError) return json({ error: e.message, ...e.extra }, e.status >= 400 && e.status < 600 ? e.status : 400);
    throw e;
  }
}

async function tokenApiEntry(req, baseEnv, ctx) {
  const env = Object.create(baseEnv);
  const url = new URL(req.url);
  const path = url.pathname;
  try {
    if (path !== "/mcp" && !path.startsWith("/api/v1")) return unauthorized("Không tìm thấy");
    const auth = await authenticateApiToken(req, env);
    if (!auth) return unauthorized();
    const user = auth.user;
    await loadProjects(env);
    user.singularName = singularName(env);
    await recordUser(env, user, path);
    if (path === "/mcp") return await mcpEndpoint(req, env, ctx, user, url);
    return await restV1(req, env, ctx, user, url);
  } catch (e) {
    console.error("token api unhandled", String(e && e.stack || e));
    return json({ error: "Lỗi máy chủ" }, 500);
  }
}

// ---------------- Router ----------------
export default {
  async fetch(req, baseEnv, ctx) {
    // /mcp và /api/v1: chỉ xác thực bằng token API cá nhân (không qua Cloudflare Access).
    if (isTokenApiPath(new URL(req.url).pathname)) return tokenApiEntry(req, baseEnv, ctx);
    return routeApp(req, baseEnv, ctx, null);
  },
};

// forcedUser: danh tính chủ token khi MCP/REST gọi lại handler của web.
async function routeApp(req, baseEnv, ctx, forcedUser) {
    const env = Object.create(baseEnv);
    const url = new URL(req.url);
    const path = url.pathname;
    const method = req.method;
    const user = forcedUser || await authenticate(req, env, url);
    if (!user) return accessDenied(path);
    if (user.bot) {
      if (!reviewBotAllowed(method, path)) return json({ error: "Design Review (bot) chỉ được đọc design và gửi comment" }, 403);
    } else {
      await recordUser(env, user, path);
    }
    try {
      if (!path.startsWith("/static/")) {
        await loadProjects(env);
        user.singularName = singularName(env);
      }
      const PROJECTS = (env.__projects || []).map(p => p.name);
      if (path.startsWith("/static/")) {
        const res = await env.ASSETS.fetch(req);
        const h = new Headers(res.headers); h.set("cache-control", "public, max-age=300");
        return new Response(res.body, { status: res.status, headers: h });
      }
      if (path === "/login") return Response.redirect(new URL("/", url).toString(), 302);

      const tokensResponse = await tokensApi(req, env, user, path, method);
      if (tokensResponse) return tokensResponse;

      const projectsResponse = await projectsApi(req, env, user, path, method);
      if (projectsResponse) return projectsResponse;

      if ((path === "/projects" || path === "/projects/") && method === "GET") {
        return new Response(null, { status: 302, headers: { Location: "/", "cache-control": "no-store" } });
      }
      if (path === "/" && method === "GET" && ["status", "project", "author", "page", "page_size", "q"].some(k => url.searchParams.has(k))) {
        return new Response(null, { status: 302, headers: { Location: "/designs" + url.search, "cache-control": "no-store" } });
      }
      if ((path === "/" || /^\/projects\/(new|[A-Za-z0-9_-]+)$/.test(path)) && method === "GET") {
        const pid = path === "/" ? "" : path.slice("/projects/".length);
        if (isSingularReviewer(user) && pid && pid !== "singular") {
          return html(page("Không có quyền", topbar(user) + "<main class=\"wrap\"><div class=\"alert err\">" + SINGULAR_ONLY_MSG + "</div></main>", "none"), 403);
        }
        if (pid && pid !== "new" && !projectById(env, pid)) {
          return html(page("Không tìm thấy", topbar(user) + "<main class=\"wrap\"><div class=\"alert err\">Không tìm thấy dự án này.</div></main>", "none"), 404);
        }
        const users = await listUsers(env);
        return html(page("Dự án — Detail Design", topbar(user) + "<main class=\"wrap\" id=\"projects-app\"><div class=\"empty\">Đang tải…</div></main>", "projects",
          { ...bootProjects(env, user), projectId: pid, authors: users.map(u => u.name), users: isSingularReviewer(user) ? users.filter(u => u.email === SINGULAR_REVIEWER_EMAIL || u.email === APPROVER_EMAIL) : users, user: userBoot(user, isSingularReviewer(user) ? singularName(env) : "") }));
      }

      if (path === "/designs" && method === "GET") {
        return html(page("Danh sách Detail Design", topbar(user) + "\n<main class=\"wrap\">\n  <div class=\"page-head\"><h1>Danh sách Detail Design</h1><span style=\"flex:1\"></span>" + (isSingularReviewer(user) ? "" : "<button class=\"btn primary\" id=\"new-design\">+ Tạo design mới</button>") + "</div>\n  <div class=\"filters\" id=\"filters\"></div>\n  <div class=\"card\" id=\"list\"><div class=\"empty\">Đang tải…</div></div>\n<div id=\"pager\"></div>\n  </main>", "list", { ...bootProjects(env, user), authors: (await listUsers(env)).map((u) => u.name), users: await listUsers(env), jira: jiraEnabled(env), user: userBoot(user) }));
      }
      let m;
      if ((m = path.match(/^\/d\/([A-Za-z0-9_-]+)(\/review|\/print)?$/)) && method === "GET") {
        const d = await getDesign(env, m[1]);
        if (!d) return html(page("Không tìm thấy", topbar(user) + "<main class=\"wrap\"><div class=\"alert err\">Không tìm thấy design này. <a href=\"/designs\">Về danh sách</a></div></main>", "none"), 404);
        if (singularReviewerBlocked(user, d.project)) return html(page("Không có quyền", topbar(user) + "<main class=\"wrap\"><div class=\"alert err\">" + SINGULAR_ONLY_MSG + ". <a href=\"/designs\">Về danh sách</a></div></main>", "none"), 403);
        let view = m[2] === "/review" ? "review" : m[2] === "/print" ? "print" : "editor";
        if (view === "editor" && isSingularReviewer(user)) return Response.redirect(new URL("/d/" + d.id + "/review", url).toString(), 302);
        const titles = { review: "Review", print: "Bản in", editor: "Soạn" };
        return html(page(titles[view] + ": " + (d.title || "Detail Design"), (view === "print" ? "" : topbar(user)) + "<main class=\"wrap\" id=\"app\"><div class=\"empty\">Đang tải…</div></main>", view, { id: d.id, ...bootProjects(env, user), authors: (await listUsers(env)).map((u) => u.name), users: await listUsers(env), jira: jiraEnabled(env), user: userBoot(user, d.project) }));
      }

      if ((m = path.match(/^\/api\/jira\/([^/]+)$/)) && method === "GET") {
        if (isSingularReviewer(user)) {
          let requested = "";
          try { requested = decodeURIComponent(m[1]).trim().toUpperCase(); } catch {}
          const allowed = await dbOne(env, "SELECT id FROM designs WHERE project_id='singular' AND upper(jira)=? LIMIT 1", requested);
          if (!allowed) return json({ error: SINGULAR_ONLY_MSG }, 403);
        }
        if (!jiraEnabled(env)) return json({ ok: false, disabled: true, warning: "Chưa cấu hình kết nối Jira." });
        let key = "";
        try { key = decodeURIComponent(m[1]).trim().toUpperCase(); } catch { key = ""; }
        if (!JIRA_KEY_RE.test(key)) return json({ ok: false, warning: "Mã Jira không đúng dạng (VD: JUUS-123)." });
        try {
          let res;
          try { res = await jiraFetch(env, "/rest/api/2/issue/" + encodeURIComponent(key) + "?fields=summary,status,assignee"); }
          catch (e1) { res = await jiraFetch(env, "/rest/api/2/issue/" + encodeURIComponent(key) + "?fields=summary,status,assignee"); }
          if (res.status === 404) return json({ ok: false, warning: "Không tìm thấy ticket " + key + " trên Jira (hoặc không có quyền xem)." });
          if (res.status === 401 || res.status === 403) return json({ ok: false, warning: "Jira từ chối xác thực (HTTP " + res.status + ")." });
          if (!res.ok) return json({ ok: false, warning: "Jira trả lỗi HTTP " + res.status + "." });
          const d = await res.json();
          const f = d.fields || {};
          return json({ ok: true, issue: { key: d.key || key, summary: f.summary || "", status: f.status ? f.status.name : "", assignee: f.assignee ? (f.assignee.displayName || f.assignee.name || "") : "", url: jiraBase(env) + "/browse/" + (d.key || key) } });
        } catch (e) {
          return json({ ok: false, warning: "Không kết nối được Jira." });
        }
      }

      if (path === "/api/users" && method === "GET") {
        const users = await listUsers(env);
        return json({ users: isSingularReviewer(user) ? users.filter(u => u.email === SINGULAR_REVIEWER_EMAIL || u.email === APPROVER_EMAIL) : users });
      }
      if (path === "/api/designs" && method === "GET") {
        const sp = url.searchParams;
        const st = sp.get("status");
        const status = st && STATUS_LABEL[st] ? st : "";
        const project = str(sp.get("project"), 120);
        const author = str(sp.get("author"), 120);
        const q = str(sp.get("q"), 200).trim();
        const paged = sp.has("page") || sp.has("page_size");
        const base = [], baseArgs = [];
        if (isSingularReviewer(user)) { base.push("project = ?"); baseArgs.push(singularName(env)); }
        if (project === "__none") base.push("COALESCE(project, '') = ''");
        else if (project) { base.push("project = ?"); baseArgs.push(project); }
        if (author === "__none") base.push("COALESCE(author, '') = ''");
        else if (author) { base.push("author = ?"); baseArgs.push(author); }
        if (q) { base.push("(title LIKE ? ESCAPE '\\' OR jira LIKE ? ESCAPE '\\')"); const like = "%" + q.replace(/[\\%_]/g, (m) => "\\" + m) + "%"; baseArgs.push(like, like); }
        const whereBase = base.length ? " WHERE " + base.join(" AND ") : "";
        if (!paged) {
          const w = status ? (base.length ? whereBase + " AND status = ?" : " WHERE status = ?") : whereBase;
          const r = await env.DB.prepare("SELECT * FROM designs" + w + " ORDER BY updated_at DESC, id").bind(...baseArgs, ...(status ? [status] : [])).all();
          return json({ designs: r.results.map(designSummary) });
        }
        let pageSize = parseInt(sp.get("page_size") || "", 10) || PAGE_SIZE;
        pageSize = Math.min(Math.max(pageSize, 1), 100);
        let page = Math.max(parseInt(sp.get("page") || "", 10) || 1, 1);
        const cnt = await env.DB.prepare("SELECT status, COUNT(*) AS n FROM designs" + whereBase + " GROUP BY status").bind(...baseArgs).all();
        const counts = { "": 0, draft: 0, review: 0, changes: 0, approved: 0 };
        for (const row of cnt.results) { counts[""] += row.n; if (row.status in counts) counts[row.status] += row.n; }
        const total = status ? counts[status] : counts[""];
        const pages = Math.max(1, Math.ceil(total / pageSize));
        if (page > pages) page = pages;
        const w = status ? (base.length ? whereBase + " AND status = ?" : " WHERE status = ?") : whereBase;
        const r = await env.DB.prepare("SELECT * FROM designs" + w + " ORDER BY updated_at DESC, id LIMIT ? OFFSET ?").bind(...baseArgs, ...(status ? [status] : []), pageSize, (page - 1) * pageSize).all();
        const scope = isSingularReviewer(user) ? " AND project_id = 'singular'" : "";
        const fa = await env.DB.prepare("SELECT DISTINCT author FROM designs WHERE COALESCE(author, '') <> ''" + scope + " ORDER BY author").all();
        const flags = await env.DB.prepare("SELECT SUM(CASE WHEN COALESCE(project, '') = '' THEN 1 ELSE 0 END) AS np, SUM(CASE WHEN COALESCE(author, '') = '' THEN 1 ELSE 0 END) AS na FROM designs WHERE 1 = 1" + scope).first();
        return json({
          designs: r.results.map(designSummary), page, page_size: pageSize, total, pages, counts,
          authors: fa.results.map((x) => x.author), has_no_project: !!(flags && flags.np), has_no_author: !!(flags && flags.na),
        });
      }
      if (path === "/api/designs" && method === "POST") {
        if (isSingularReviewer(user)) return json({ error: SINGULAR_ONLY_MSG + " (không tạo design)" }, 403);
        const body = (await readJson(req)) || {};
        const id = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
        const t = nowIso();
        const c = emptyContent();
        c.title = str(body.title, 300).trim(); c.jira = str(body.jira, 60).trim().toUpperCase(); c.author = str(body.author, 120).trim();
        c.project = str(body.project, 120).trim();
        if (body.project_id) {
          const selected = projectById(env, str(body.project_id, 120));
          if (!selected) return json({ error: "Dự án không hợp lệ" }, 400);
          c.project = selected.name;
        }
        if (!PROJECTS.includes(c.project)) return json({ error: "Vui lòng chọn Dự án trong danh sách" }, 400);
        const selectedProject = resolveProject(env, c.project);
        if (selectedProject.archived_at) return json({ error: "Dự án đã lưu trữ, không thể tạo design mới" }, 409);
        let linkedStories = [];
        if (body.story_ids !== undefined) {
          if (!Array.isArray(body.story_ids) || body.story_ids.length > 100 || body.story_ids.some(x => typeof x !== "string")) return json({ error: "Danh sách user story không hợp lệ" }, 400);
          const ids = [...new Set(body.story_ids)];
          linkedStories = await dbAll(env, "SELECT * FROM user_stories WHERE project_id=? AND id IN (SELECT value FROM json_each(?)) ORDER BY number", selectedProject.id, JSON.stringify(ids));
          if (linkedStories.length !== ids.length) return json({ error: "Chỉ liên kết được user story trong cùng dự án" }, 400);
        }
        {
          // Design mới: Người viết phải là người đã đăng nhập (hoặc Richard). Tên cũ hardcode chỉ giữ cho design đã có.
          const names = new Set();
          for (const u of await listUsers(env)) { names.add(u.name); names.add(u.email); }
          if (!c.author || !names.has(c.author)) return json({ error: "Vui lòng chọn Người viết trong danh sách" }, 400);
        }
        if (c.jira && !JIRA_FORM_RE.test(c.jira)) return json({ error: "Mã Jira không đúng dạng (VD: JUUS-123)" }, 400);
        const customReviewer = selectedProject.default_reviewer && selectedProject.default_reviewer !== DEFAULT_REVIEWER;
        c.reviewer = selectedProject.default_reviewer || DEFAULT_REVIEWER;
        let draft = null;
        if (linkedStories.length) {
          const ss = linkedStories.map(x => storyOut(x));
          c.s1.problem = ss.map(x => "Là " + x.as_role + ", tôi muốn " + x.want + ", để " + x.benefit + ".").join("\n").slice(0, 20000);
          const ac = ss.flatMap(x => x.acceptance.map(a => ({ text: a.text, done: false })));
          c.s1.acceptance = ac.length ? ac.slice(0, 100) : [{ text: "", done: false }];
          draft = JSON.stringify(c);
        }
        const create = [stmt(env, "INSERT INTO designs (id, title, project, jira, author, status, latest_version, draft_json, draft_updated_at, created_by_role, created_at, updated_at, reviewer) VALUES (?, ?, ?, ?, ?, 'draft', 0, ?, ?, ?, ?, ?, ?)",
          id, c.title, c.project, c.jira, c.author, draft, draft ? t : null, null, t, t, customReviewer ? c.reviewer : "")];
        if (linkedStories.length) create.push(stmt(env, "INSERT INTO story_design_links (story_id,design_id,created_by,created_at) SELECT value,?,?,? FROM json_each(?)", id, user.email, t, JSON.stringify(linkedStories.map(x => x.id))));
        await env.DB.batch(create);
        return json({ id }, 201);
      }

      if ((m = path.match(/^\/api\/designs\/([A-Za-z0-9_-]+)\/reviewer$/)) && method === "PATCH") {
        const id = m[1];
        if (user.bot) return json({ error: "Design Review (bot) chỉ được đọc design và gửi comment" }, 403);
        const d = await getDesign(env, id);
        if (!d) return json({ error: "Không tìm thấy design" }, 404);
        if (singularReviewerBlocked(user, d.project)) return json({ error: SINGULAR_ONLY_MSG }, 403);
        if (!canEditReviewer(user, d)) {
          if (d.status === "approved" && isDesignAuthor(user, d) && !isSingularReviewer(user)) return json({ error: "Design đã duyệt, chỉ Phạm Văn Khánh mới được đổi người duyệt" }, 409);
          return json({ error: "Chỉ người viết design hoặc Phạm Văn Khánh mới được đổi người duyệt" }, 403);
        }
        const body = (await readJson(req)) || {};
        const rv = str(body.reviewer, 120).trim();
        if (!rv) return json({ error: "Chưa chọn người duyệt" }, 400);
        const project = d.project || "";
        const re = reviewerProjectError(rv, project, env);
        if (re) return json({ error: re }, 400);
        // Danh sách hợp lệ: người đã đăng nhập (tên hoặc email), giống ô Người duyệt trong trình soạn.
        const okNames = new Set([DEFAULT_REVIEWER, APPROVER_EMAIL]);
        for (const u of await listUsers(env)) { okNames.add(u.name); okNames.add(u.email); }
        if (!okNames.has(rv)) return json({ error: "Người duyệt không hợp lệ" }, 400);
        const from = await currentReviewer(env, d);
        if (rv === from) return json({ ok: true, reviewer: rv, unchanged: true });
        // Ghi vào designs.reviewer và vào nội dung draft + mọi phiên bản để mọi nơi đọc (soạn, review, in, export) đều thấy người duyệt mới.
        const stmts = [env.DB.prepare("UPDATE designs SET reviewer = ?, updated_at = ? WHERE id = ?").bind(rv, nowIso(), id)];
        if (d.draft_json) {
          try { const dc = JSON.parse(d.draft_json); dc.reviewer = rv; stmts.push(env.DB.prepare("UPDATE designs SET draft_json = ? WHERE id = ?").bind(JSON.stringify(dc), id)); } catch (e) { console.error("reviewer draft parse failed", String(e)); }
        }
        const vs = await env.DB.prepare("SELECT version, content_json FROM versions WHERE design_id = ?").bind(id).all();
        for (const row of vs.results) {
          try { const vc = JSON.parse(row.content_json); vc.reviewer = rv; stmts.push(env.DB.prepare("UPDATE versions SET content_json = ? WHERE design_id = ? AND version = ?").bind(JSON.stringify(vc), id, row.version)); } catch (e) { console.error("reviewer version parse failed", String(e)); }
        }
        await env.DB.batch(stmts);
        await logEvent(env, id, "reviewer_changed", { from, to: rv, by: user.email, status: d.status });
        return json({ ok: true, reviewer: rv, from });
      }

      if ((m = path.match(/^\/api\/designs\/([A-Za-z0-9_-]+)\/comments\/(\d+)$/)) && method === "DELETE") {
        const id = m[1], cid = parseInt(m[2], 10);
        if (user.bot) return json({ error: "Design Review (bot) chỉ được đọc design và gửi comment" }, 403);
        const d = await getDesign(env, id);
        if (!d) return json({ error: "Không tìm thấy design" }, 404);
        if (singularReviewerBlocked(user, d.project)) return json({ error: SINGULAR_ONLY_MSG }, 403);
        const cm = await env.DB.prepare("SELECT id, version, section, body, author, role, kind, created_at FROM comments WHERE id = ? AND design_id = ?").bind(cid, id).first();
        if (!cm) return json({ error: "Không tìm thấy nhận xét" }, 404);
        if (!canDeleteComment(user, cm)) return json({ error: "Bạn chỉ được xoá nhận xét của chính mình" }, 403);
        // comments không có trả lời lồng nhau (không có cột parent), nên chỉ xoá đúng 1 dòng
        await env.DB.prepare("DELETE FROM comments WHERE id = ? AND design_id = ?").bind(cid, id).run();
        await logEvent(env, id, "comment_deleted", { comment_id: cm.id, comment_author: cm.author, section: cm.section, kind: cm.kind, version: cm.version, by: user.email, body: cm.body });
        return json({ ok: true, comments: await getComments(env, id, user) });
      }

      if ((m = path.match(/^\/api\/designs\/([A-Za-z0-9_-]+)(?:\/([a-z.]+))?$/))) {
        const id = m[1], action = m[2] || "";
        const d = await getDesign(env, id);
        if (!d) return json({ error: "Không tìm thấy design" }, 404);
        if (singularReviewerBlocked(user, d.project)) return json({ error: SINGULAR_ONLY_MSG }, 403);
        if (isSingularReviewer(user) && method !== "GET" && !(action === "comments" && method === "POST") && !(action === "review" && method === "POST")) {
          return json({ error: SINGULAR_ONLY_MSG + " (chỉ nhận xét / duyệt)" }, 403);
        }

        if (!action && method === "GET") {
          return json({
            design: designSummary(d),
            draft: withProject(d.draft_json ? JSON.parse(d.draft_json) : null, d),
            versions: await getVersions(env, id),
            latest: withProject(await getVersion(env, id, null), d),
            comments: await getComments(env, id, user),
            can_edit_reviewer: canEditReviewer(user, d),
            empty: emptyContent(),
          });
        }
        if (!action && method === "DELETE") {
          if (user.email !== APPROVER_EMAIL) return json({ error: "Chỉ Phạm Văn Khánh (khanhpv@holatech.tech) mới được xoá design" }, 403);
          await env.DB.batch([
            env.DB.prepare("DELETE FROM comments WHERE design_id = ?").bind(id),
            env.DB.prepare("DELETE FROM versions WHERE design_id = ?").bind(id),
            env.DB.prepare("DELETE FROM designs WHERE id = ?").bind(id),
          ]);
          await logEvent(env, id, "deleted", { title: d.title });
          return json({ ok: true });
        }
        if (action === "draft" && method === "PUT") {
          const body = await readJson(req);
          if (!body || !body.content) return json({ error: "Thiếu nội dung" }, 400);
          const c = canonicalContentProject(env, normalize(body.content));
          if (c.project && !PROJECTS.includes(c.project)) return json({ error: "Dự án không hợp lệ" }, 400);
          { const moveError = await checkDesignMove(env, d, c); if (moveError) return moveError; }
          {
            const prev = d.draft_json ? normalize(JSON.parse(d.draft_json)) : normalize(await (async () => { const v = await getVersion(env, id, null); return v ? v.content : null; })());
            if (c.reviewer && c.reviewer !== prev.reviewer && !(await allowedUserNames(env)).has(c.reviewer)) return json({ error: "Người duyệt không hợp lệ" }, 400);
          }
          if (c.author && c.author !== d.author && !(await allowedUserNames(env)).has(c.author)) return json({ error: "Người viết không hợp lệ" }, 400);
          { const re = reviewerProjectError(c.reviewer, c.project || d.project, env); if (re) return json({ error: re }, 400); }
          const t = nowIso();
          const rvCol = await reviewerColumnOnSave(env, d, c);
          await env.DB.prepare("UPDATE designs SET draft_json = ?, draft_updated_at = ?, project = ?, reviewer = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(c), t, c.project || d.project || "", rvCol, t, id).run();
          return json({ ok: true, draft_updated_at: t });
        }
        if (action === "versions" && method === "POST") {
          const body = await readJson(req);
          if (!body || !body.content) return json({ error: "Thiếu nội dung" }, 400);
          const c = canonicalContentProject(env, normalize(body.content));
          if (c.project && !PROJECTS.includes(c.project)) return json({ error: "Dự án không hợp lệ" }, 400);
          { const moveError = await checkDesignMove(env, d, c); if (moveError) return moveError; }
          if (!c.project) c.project = d.project || "";
          if (c.author && c.author !== d.author && !(await allowedUserNames(env)).has(c.author)) return json({ error: "Người viết không hợp lệ" }, 400);
          { const re = reviewerProjectError(c.reviewer, c.project, env); if (re) return json({ error: re }, 400); }
          d.reviewer = await reviewerColumnOnSave(env, d, c);
          const v = await insertVersion(env, d, c, str(body.author, 120).trim() || c.author, str(body.note, 1000).trim(), null);
          return json({ ok: true, version: v }, 201);
        }
        if (action === "submit" && method === "POST") {
          const body = (await readJson(req)) || {};
          const c = canonicalContentProject(env, normalize(body.content || (d.draft_json ? JSON.parse(d.draft_json) : null)));
          if (!c.project) c.project = d.project || "";
          { const moveError = await checkDesignMove(env, d, c); if (moveError) return moveError; }
          if (!c.author) c.author = d.author || "";
          const errs = validateForSubmit(c, PROJECTS);
          if (filled(c.author) && c.author !== d.author && !(await allowedUserNames(env)).has(c.author)) errs.push("Người viết không có trong danh sách, vui lòng chọn lại");
          { const re = reviewerProjectError(c.reviewer, c.project, env); if (re) errs.push(re); }
          if (errs.length) return json({ error: "Chưa đủ điều kiện gửi review", errors: errs }, 422);
          if (d.status === "review") return json({ error: "Design đang chờ review, không cần gửi lại" }, 409);
          d.reviewer = await reviewerColumnOnSave(env, d, c);
          const v = await insertVersion(env, d, c, str(body.author, 120).trim() || c.author, str(body.note, 1000).trim() || "Gửi review", null);
          const resubmitted = d.submitted_count > 0;
          const t = nowIso();
          await env.DB.prepare("UPDATE designs SET status = 'review', submitted_count = submitted_count + 1, updated_at = ? WHERE id = ?").bind(t, id).run();
          await logEvent(env, id, resubmitted ? "resubmitted" : "submitted", { version: v });
          const summary = (c.s1.problem || "").trim().replace(/\s+/g, " ");
          const payload = {
            event: resubmitted ? "resubmitted" : "submitted", id, title: c.title, project: c.project, jira: c.jira, author: c.author, version: v,
            review_url: url.origin + "/d/" + id + "/review",
            summary: summary.length > 200 ? summary.slice(0, 199) + "…" : summary,
          };
          ctx.waitUntil(notifyReview(env, payload, id));
          ctx.waitUntil(notifyLark(env, id, { event: payload.event, project: c.project, title: c.title, jira: c.jira, author: c.author, version: v, review_url: payload.review_url }));
          if (jiraCommentsEnabled(env) && String(c.jira || d.jira || "").trim()) {
            const jtext = "Detail design v" + v + (resubmitted ? " gửi review lại: " : " gửi review: ") + payload.review_url;
            ctx.waitUntil(postJiraComment(env, id, c.jira || d.jira, jtext));
          }
          return json({ ok: true, version: v, status: "review", event: payload.event });
        }
        if (action === "comments" && method === "POST") {
          const body = await readJson(req);
          const text = str(body && body.body, 5000).trim();
          if (!text) return json({ error: "Nội dung comment trống" }, 400);
          const section = ["general", "meta", "s1", "s2", "s3", "s4", "s5", "s6"].includes(body.section) ? body.section : "general";
          const ver = Number.isInteger(body.version) ? body.version : d.latest_version;
          const who = user.name;
          await env.DB.prepare("INSERT INTO comments (design_id, version, section, body, author, role, kind, created_at) VALUES (?, ?, ?, ?, ?, 'user', 'comment', ?)")
            .bind(id, ver, section, text, who, nowIso()).run();
          return json({ ok: true, comments: await getComments(env, id, user) }, 201);
        }
        if (action === "review" && method === "POST") {
          const body = (await readJson(req)) || {};
          const decision = body.decision;
          if (decision !== "approve" && decision !== "request_changes") return json({ error: "Quyết định không hợp lệ" }, 400);
          const text = str(body.comment, 5000).trim();
          if (decision === "request_changes" && !text) return json({ error: "Yêu cầu sửa cần ghi comment" }, 400);
          if (decision === "approve" && !user.canApprove && !(isSingularReviewer(user) && String(d.project || "").trim() === singularName(env))) return json({ error: "Chỉ Phạm Văn Khánh (khanhpv@holatech.tech) mới được duyệt design" }, 403);
          const who = user.name;
          const status = decision === "approve" ? "approved" : "changes";
          const ver = Number.isInteger(body.version) ? body.version : d.latest_version;
          const t = nowIso();
          await env.DB.batch([
            env.DB.prepare("UPDATE designs SET status = ?, updated_at = ? WHERE id = ?").bind(status, t, id),
            env.DB.prepare("INSERT INTO comments (design_id, version, section, body, author, role, kind, created_at) VALUES (?, ?, 'general', ?, ?, 'reviewer', ?, ?)")
              .bind(id, ver, text || "Đã duyệt", who, decision === "approve" ? "approve" : "request_changes", t),
          ]);
          await logEvent(env, id, decision, { version: ver });
          {
            let vc = null;
            try { const vr = await getVersion(env, id, ver); vc = vr && vr.content; } catch (e) { vc = null; }
            ctx.waitUntil(notifyLark(env, id, {
              event: decision === "approve" ? "approved" : "changes_requested",
              project: d.project || (vc && vc.project), title: (vc && vc.title) || d.title, jira: (vc && vc.jira) || d.jira,
              author: (vc && vc.author) || d.author, version: ver, reviewer: who, comment: decision === "approve" ? (text === "" ? "" : text) : text,
              review_url: url.origin + "/d/" + id + "/review",
            }));
          }
          if (decision === "approve" && jiraCommentsEnabled(env) && String(d.jira || "").trim()) {
            ctx.waitUntil(postJiraComment(env, id, d.jira, "Detail design đã được duyệt: " + url.origin + "/d/" + id + "/review"));
          }
          return json({ ok: true, status });
        }
        if (action === "export.md" && method === "GET") {
          const v = parseInt(url.searchParams.get("v") || "", 10) || null;
          const ver = withProject(await getVersion(env, id, v), d);
          if (!ver) return json({ error: "Chưa có phiên bản nào được lưu" }, 404);
          let md = toMarkdown(d, await getVersions(env, id), ver);
          const linked = await designStories(env, id);
          if (linked.length) md += "\n## User story liên kết\n" + linked.map(x => "- US-" + x.number + ": " + x.title.replace(/[\r\n]+/g, " ")).join("\n") + "\n";
          const fname = "detail-design-" + (d.jira || id).replace(/[^A-Za-z0-9_-]+/g, "_") + "-v" + ver.version + ".md";
          return new Response(md, { headers: { "content-type": "text/markdown; charset=utf-8", "content-disposition": "attachment; filename=\"" + fname + "\"", "cache-control": "no-store" } });
        }
        if (action === "version" && method === "GET") {
          const v = parseInt(url.searchParams.get("v") || "", 10) || null;
          const ver = withProject(await getVersion(env, id, v), d);
          if (!ver) return json({ error: "Không có phiên bản" }, 404);
          return json(ver);
        }
        if (action === "events" && method === "GET") {
          const r = await env.DB.prepare("SELECT type, detail, created_at FROM events WHERE design_id = ? ORDER BY id").bind(id).all();
          return json({ events: r.results.map((e) => ({ ...e, detail: e.detail ? JSON.parse(e.detail) : null })) });
        }
      }
      return path.startsWith("/api/") ? json({ error: "Không tìm thấy" }, 404) : html(page("Không tìm thấy", topbar(user) + "<main class=\"wrap\"><div class=\"alert err\">Trang không tồn tại. <a href=\"/designs\">Về danh sách</a></div></main>", "none"), 404);
    } catch (e) {
      console.error("unhandled", String(e && e.stack || e));
      return path.startsWith("/api/") ? json({ error: "Lỗi máy chủ" }, 500) : new Response("Lỗi máy chủ", { status: 500 });
    }
}
