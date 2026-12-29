
/* Quản lý dự án và user story */
(function () {
  "use strict";
  var B = window.__BOOT__ || {}, U = B.user || {};
  var ST = { draft: "Nháp", review: "Chờ duyệt", approved: "Đã duyệt" };
  var DS = { draft: "Nháp", review: "Chờ review", changes: "Cần sửa", approved: "Đã duyệt" };
  var PR = { high: "Cao", medium: "Trung bình", low: "Thấp" };
  var DOC_KINDS = { prd: "PRD", questions: "Câu hỏi & Quyết định", fdd: "FDD", other: "Tài liệu khác" };
  var DOC_KIND_ORDER = ["prd", "questions", "fdd", "other"];
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function norm(s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase(); }
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  async function api(path, method, body) {
    var opt = { method: method || "GET", credentials: "same-origin", headers: {} };
    if (body !== undefined) { opt.headers["content-type"] = "application/json"; opt.body = JSON.stringify(body); }
    var r = await fetch(path, opt), d = await r.json().catch(function () { return {}; });
    if (!r.ok) { var e = new Error(d.error || ("Lỗi " + r.status)); e.status = r.status; throw e; }
    return d;
  }
  function options(map, value) {
    var a = Array.isArray(map) ? map.map(function (x) { return [x, x]; }) : Object.keys(map).map(function (k) { return [k, map[k]]; });
    return a.map(function (x) { return '<option value="' + esc(x[0]) + '"' + (String(x[0]) === String(value == null ? "" : value) ? " selected" : "") + ">" + esc(x[1]) + "</option>"; }).join("");
  }
  function button(label, act, arg, cls, disabled) {
    return '<button type="button" class="btn ' + (cls || "") + '" data-pa="' + act + '" data-arg="' + esc(arg || "") + '"' + (disabled ? " disabled" : "") + ">" + label + "</button>";
  }
  function badge(s, design) { return '<span class="badge ' + esc(s) + '">' + esc((design ? DS : ST)[s] || s) + "</span>"; }
  function field(label, name, value, type, extra) {
    var id = "pf-" + name, dis = extra || "";
    return '<div class="pm-field"><label for="' + id + '">' + label + '</label>' +
      (type === "textarea" ? '<textarea id="' + id + '" name="' + name + '" ' + dis + '>' + esc(value) + '</textarea>' :
        '<input id="' + id + '" name="' + name + '" type="' + (type || "text") + '" value="' + esc(value) + '" ' + dis + '>') + "</div>";
  }
  function selectField(label, name, map, value, extra) {
    return '<div class="pm-field"><label for="pf-' + name + '">' + label + '</label><select id="pf-' + name + '" name="' + name + '" ' + (extra || "") + ">" + options(map, value) + "</select></div>";
  }
  function toast(msg, error) {
    var el = $("#pm-toast");
    if (!el) { el = document.createElement("div"); el.id = "pm-toast"; el.setAttribute("role", "status"); document.body.appendChild(el); }
    el.textContent = msg; el.className = error ? "error" : ""; el.hidden = false;
    clearTimeout(toast.timer); toast.timer = setTimeout(function () { el.hidden = true; }, error ? 6000 : 3000);
  }
  function report(e) { toast(e && e.message ? e.message : String(e), true); }
  function closeDialog() { var d = $("#pm-dialog"); if (d) d.remove(); }
  function dialog(title, body, foot, wide) {
    closeDialog();
    var d = document.createElement("div"); d.id = "pm-dialog"; d.className = "pm-overlay";
    d.innerHTML = '<section class="pm-dialog ' + (wide ? "wide" : "") + '" role="dialog" aria-modal="true" aria-label="' + esc(title) + '"><div class="pm-dialog-head"><h2>' + esc(title) + '</h2><button type="button" class="btn small" data-close aria-label="Đóng">×</button></div><div class="pm-dialog-body">' + body + '</div><div class="pm-dialog-foot">' + (foot || '<button type="button" class="btn" data-close>Đóng</button>') + '</div></section>';
    document.body.appendChild(d);
    d.addEventListener("click", function (e) { if (e.target === d || e.target.closest("[data-close]")) closeDialog(); });
    var first = $("input:not([type=checkbox]):not([type=file]),textarea", d);
    if (first) first.focus();
    return d;
  }
  function download(content, name, type) {
    var blob = content instanceof Blob ? content : new Blob([content], { type: type });
    var a = document.createElement("a"), url = URL.createObjectURL(blob);
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  var restricted = !!U.reviewOnly;
  var admin = U.email === "khanhpv@holatech.tech";

  // Liên kết story trên các trang design hiện có.
  if (document.body.getAttribute("data-page") !== "projects") {
    if (["editor", "review", "print"].indexOf(document.body.getAttribute("data-page")) >= 0 && B.id) initDesignPanel();
    return;
  }

  var app = $("#projects-app");
  var state = {
    projects: [], data: null, tab: "overview", storyId: "", detail: null,
    q: "", owner: "", filter: "all", archived: false,
    sq: "", ss: "", sp: "", sc: "", mode: "list", selected: [], focus: -1,
    docId: "", docVersion: "", docRef: "", docData: null, docLoading: false, docFilter: "",
    wizard: null, dirty: false, busy: false
  };
  try { state.mode = localStorage.getItem("dd-story-view") === "kanban" ? "kanban" : "list"; } catch (e) {}

  function P() { return state.data && state.data.project; }
  function writable() { return !restricted && P() && !P().archived; }
  function canApprove() { return !!P() && !P().archived && (admin || (restricted && P().id === "singular")); }
  function S(id) { return state.data.stories.find(function (s) { return s.id === (id || state.storyId); }); }
  function D(id) { return state.data.designs.find(function (d) { return d.id === id; }); }
  function designUrl(d) { return "/d/" + encodeURIComponent(d.id) + (restricted ? "/review" : ""); }
  function projectUrl(id, tab) { return "/projects/" + encodeURIComponent(id) + (tab ? "#" + tab : ""); }
  function sentence(s) { return "Là <b>" + esc(s.as_role || "…") + "</b>, tôi muốn <b>" + esc(s.want || "…") + "</b>, để <b>" + esc(s.benefit || "…") + "</b>."; }
  function lines(s) { return String(s || "").split("\n").map(function (x) { return x.trim(); }).filter(Boolean); }
  function ul(s) { var a = lines(s); return a.length ? "<ul>" + a.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>" : '<p class="muted">Chưa có nội dung.</p>'; }
  function parseStory(text) {
    var m = text.trim().match(/^Là\s+(.+?),\s*tôi muốn\s+(.+?),\s*để\s+(.+?)[.!]?$/iu);
    if (m) return { title: m[2].charAt(0).toUpperCase() + m[2].slice(1), as_role: m[1], want: m[2], benefit: m[3], priority: "medium", acceptance: [] };
    return { title: text.trim(), as_role: "", want: "", benefit: "", priority: "medium", acceptance: [] };
  }
  var templates = [
    { title: "Đăng nhập bằng mã OTP", as_role: "người dùng", want: "đăng nhập bằng mã OTP", benefit: "truy cập hệ thống an toàn", priority: "high", acceptance: [{ text: "Mã OTP hết hạn sau 5 phút.", done: false }] },
    { title: "Tìm kiếm và lọc dữ liệu", as_role: "người dùng", want: "tìm kiếm và lọc dữ liệu", benefit: "nhanh chóng tìm được thông tin cần thiết", priority: "medium", acceptance: [{ text: "Tìm kiếm được theo từ khoá.", done: false }] },
    { title: "Nhận thông báo", as_role: "người dùng", want: "nhận thông báo khi có cập nhật", benefit: "không bỏ lỡ thay đổi quan trọng", priority: "medium", acceptance: [{ text: "Thông báo mở đúng nội dung liên quan.", done: false }] },
    { title: "Quản lý dữ liệu", as_role: "quản trị viên", want: "tạo và chỉnh sửa dữ liệu", benefit: "duy trì thông tin chính xác", priority: "medium", acceptance: [{ text: "Chỉ quản trị viên được chỉnh sửa.", done: false }] }
  ];
  function copy(x) { return JSON.parse(JSON.stringify(x)); }

  async function load() {
    if (!B.projectId) {
      state.projects = (await api("/api/projects")).projects;
    } else if (B.projectId === "new") {
      if (!state.wizard) state.wizard = { step: 0, name: "", description: "", owner: U.name || "", default_reviewer: "Phạm Văn Khánh", jira_url: "", lark_webhook_url: "", goals: "", scope_in: "", scope_out: "", stories: [] };
    } else {
      state.data = await api("/api/projects/" + encodeURIComponent(B.projectId));
      if (!state.data.documents) state.data.documents = [];
      if (state.storyId) {
        if (state.data.stories.some(function (s) { return s.id === state.storyId; })) state.detail = await api("/api/stories/" + encodeURIComponent(state.storyId));
        else { state.storyId = ""; state.detail = null; }
      } else if (state.tab === "docs") {
        await ensureDocLoaded();
      }
    }
    render();
    scrollDocRefIfNeeded();
  }
  function readHash() {
    var h = location.hash.slice(1);
    state.storyId = ""; state.docRef = "";
    if (h.indexOf("story=") === 0) {
      state.storyId = decodeURIComponent(h.slice(6)); state.tab = "stories";
    } else if (h.indexOf("doc=") === 0) {
      state.tab = "docs";
      var params = new URLSearchParams(h);
      state.docId = params.get("doc") || "";
      state.docVersion = params.get("v") || "";
      state.docRef = params.get("ref") || "";
    } else {
      state.tab = ["overview", "stories", "docs", "designs", "settings"].indexOf(h) >= 0 ? h : "overview";
    }
    if (restricted && state.tab === "settings") state.tab = "overview";
  }
  async function ensureDocLoaded(force) {
    var docs = (state.data && state.data.documents) || [];
    if (!docs.length) { state.docId = ""; state.docData = null; return; }
    var target = state.docId;
    if (!target || !docs.some(function (d) { return d.id === target || d.slug === target; })) {
      target = docs[0].id;
      state.docId = target;
      state.docVersion = "";
    }
    if (!force && state.docData && state.docData.document &&
        (state.docData.document.id === target || state.docData.document.slug === target) &&
        (!state.docVersion || (state.docData.current_version && (state.docData.current_version.id === state.docVersion || state.docData.current_version.version_label === state.docVersion)))) {
      return;
    }
    state.docLoading = true;
    try {
      var q = state.docVersion ? "?version=" + encodeURIComponent(state.docVersion) : "";
      state.docData = await api("/api/projects/" + encodeURIComponent(P().id) + "/documents/" + encodeURIComponent(target) + q);
      state.docId = state.docData.document.id;
      state.docVersion = state.docData.current_version ? state.docData.current_version.version_label : "";
    } finally {
      state.docLoading = false;
    }
  }
  function scrollDocRefIfNeeded() {
    if (state.tab !== "docs" || !state.docRef) return;
    var ref = state.docRef;
    state.docRef = "";
    requestAnimationFrame(function () {
      var el = document.getElementById("ref-" + ref);
      if (el) {
        var row = el.closest("tr") || el;
        row.scrollIntoView({ behavior: "smooth", block: "center" });
        row.classList.add("pm-ref-flash");
        setTimeout(function () { row.classList.remove("pm-ref-flash"); }, 2600);
      }
    });
  }
  async function openDoc(docId, version, refId) {
    state.tab = "docs"; state.storyId = ""; state.dirty = false;
    state.docId = docId || ""; state.docVersion = version || ""; state.docRef = refId || "";
    var h = "doc=" + encodeURIComponent(state.docId);
    if (state.docVersion) h += "&v=" + encodeURIComponent(state.docVersion);
    if (state.docRef) h += "&ref=" + encodeURIComponent(state.docRef);
    if (location.hash.slice(1) !== h) history.pushState(null, "", "#" + h);
    render();
    await ensureDocLoaded(true);
    render();
    if (refId) scrollDocRefIfNeeded();
    else window.scrollTo(0, 0);
  }
  async function navigate(tab, sid) {
    var h = sid ? "story=" + encodeURIComponent(sid) : tab;
    if (location.hash.slice(1) !== h) history.pushState(null, "", "#" + h);
    state.tab = tab; state.storyId = sid || ""; state.dirty = false;
    if (sid) state.detail = await api("/api/stories/" + encodeURIComponent(sid));
    if (tab === "docs" && !sid) await ensureDocLoaded();
    render(); window.scrollTo(0, 0);
  }
  function render() {
    var active = document.activeElement, id = active && active.id, start = null;
    try { if (active && typeof active.selectionStart === "number") start = active.selectionStart; } catch (e) {}
    var h;
    if (!B.projectId) h = dashboard();
    else if (B.projectId === "new") h = wizard();
    else if (state.storyId) h = storyView();
    else {
      h = header();
      if (state.tab === "stories") h += storiesView();
      else if (state.tab === "docs") h += docsView();
      else if (state.tab === "designs") h += designsView();
      else if (state.tab === "settings") h += settingsView();
      else h += overview();
    }
    app.innerHTML = h;
    if (id) { var el = document.getElementById(id); if (el) { el.focus({ preventScroll: true }); try { if (start !== null) el.setSelectionRange(start, start); } catch (e) {} } }
  }

  function dashboard() {
    var all = state.projects, active = all.filter(function (p) { return !p.archived; });
    function sum(k) { return active.reduce(function (n, p) { return n + (p[k] || 0); }, 0); }
    var owners = {};
    all.forEach(function (p) { if (p.owner) owners[p.owner] = p.owner; });
    return '<div class="page-head"><div><h1>' + (restricted ? "Dự án của tôi" : "Dự án") + '</h1><p class="muted">Theo dõi user story và detail design của từng dự án.</p></div><span class="pm-spacer"></span>' +
      (!restricted ? '<a class="btn primary" href="/projects/new">+ Tạo dự án mới</a>' : "") + "</div>" +
      '<div class="pm-stats">' + stat(active.length, "Dự án đang hoạt động") + stat(sum("story_count"), "User story") + stat(sum("review_story_count") + sum("review_design_count"), "Mục chờ duyệt") + stat(sum("uncovered_story_count"), "Story chưa có design") + "</div>" +
      '<div class="pm-toolbar"><input id="pm-search" data-search="q" aria-label="Tìm dự án" placeholder="Tìm dự án theo tên hoặc mô tả… (/)" value="' + esc(state.q) + '"><select data-filter="owner" aria-label="Người phụ trách">' + options(Object.assign({ "": "Tất cả người phụ trách" }, owners), state.owner) + "</select></div>" +
      '<div class="filters">' + [["all", "Tất cả"], ["review", "Có mục chờ duyệt"], ["missing", "Thiếu design"], ["mine", "Tôi phụ trách"]].map(function (x) { return '<button type="button" data-pa="filter" data-arg="' + x[0] + '" class="' + (state.filter === x[0] ? "on" : "") + '">' + x[1] + "</button>"; }).join("") +
      '<span class="pm-spacer"></span><label class="pm-check"><input type="checkbox" data-archived ' + (state.archived ? "checked" : "") + "> Chỉ xem dự án đã lưu trữ (" + all.filter(function (p) { return p.archived; }).length + ")</label></div>" +
      '<div id="pm-project-results">' + projectResults() + "</div>" + permission();
  }
  function stat(n, l) { return '<div class="card pm-stat"><span class="muted">' + l + "</span><b>" + n + "</b></div>"; }
  function projectResults() {
    var a = state.projects.filter(function (p) {
      return p.archived === state.archived && (!state.q || norm(p.name + " " + p.description).indexOf(norm(state.q)) >= 0) &&
        (!state.owner || p.owner === state.owner) &&
        (state.filter !== "review" || p.review_story_count + p.review_design_count > 0) &&
        (state.filter !== "missing" || p.uncovered_story_count > 0) &&
        (state.filter !== "mine" || p.owner === U.name || p.owner === U.email);
    });
    if (!a.length) return '<div class="card empty">Không tìm thấy dự án phù hợp.</div>';
    return '<div class="pm-grid">' + a.map(function (p) {
      var pc = p.story_count ? Math.round(p.approved_story_count / p.story_count * 100) : 0;
      return '<article class="card pm-project"><h2><a href="' + projectUrl(p.id) + '">' + esc(p.name) + '</a></h2><div class="muted pm-small">Phụ trách: ' + esc(p.owner || "—") + '</div><p class="pm-desc">' + esc(p.description || "Chưa có mô tả.") + '</p>' +
        '<div class="pm-counts"><a href="' + projectUrl(p.id, "stories") + '"><b>' + p.story_count + "</b>User story</a>" +
        '<a href="' + projectUrl(p.id, "designs") + '"><b>' + p.design_count + "</b>Detail design</a>" +
        '<a href="' + projectUrl(p.id) + '"><b>' + (p.review_story_count + p.review_design_count) + "</b>Chờ duyệt</a></div>" +
        '<div class="pm-small muted">' + p.approved_story_count + "/" + p.story_count + ' story đã duyệt</div><div class="pm-progress"><i style="width:' + pc + '%"></i></div>' +
        '<div class="pm-row"><span class="muted pm-small">' + p.uncovered_story_count + ' story chưa có design</span><span class="pm-spacer"></span>' +
        (p.archived && !restricted ? button("Khôi phục", "restore", p.id, "small") : '<a class="btn small" href="' + projectUrl(p.id) + '">Mở dự án →</a>') +
        (p.archived && U.canDeleteProject && U.email === "khanhpv@holatech.tech" ? button("Xoá", "delete-project", p.id, "small danger") : "") + "</div></article>";
    }).join("") + "</div>";
  }
  function header() {
    var p = P();
    return '<div class="pm-crumbs"><a href="/">Dự án</a> / ' + esc(p.name) + '</div><div class="page-head"><div><h1>' + esc(p.name) + '</h1><p class="muted">' + esc(p.description) + '</p></div><span class="pm-spacer"></span>' +
      (p.jira_url ? '<a class="btn" target="_blank" rel="noopener noreferrer" href="' + esc(p.jira_url) + '">Mở Jira ↗</a>' : "") +
      (writable() ? button("+ Thêm story", "new-story", "", "primary") : "") + "</div>" +
      (p.archived ? '<div class="pm-notice pm-row">Dự án đã lưu trữ. User story và cài đặt đang ở chế độ chỉ đọc.<span class="pm-spacer"></span>' + (!restricted ? button("Khôi phục dự án", "restore", p.id, "small") : "") + "</div>" : "") +
      '<nav class="pm-tabs">' + [["overview", "Tổng quan"], ["stories", "User story (" + state.data.stories.length + ")"], ["docs", "Tài liệu (" + ((state.data.documents && state.data.documents.length) || 0) + ")"], ["designs", "Detail design (" + state.data.designs.length + ")"]].concat(restricted ? [] : [["settings", "Cài đặt"]]).map(function (t) {
        return '<button type="button" data-pa="tab" data-arg="' + t[0] + '" class="' + (state.tab === t[0] ? "on" : "") + '">' + t[1] + "</button>";
      }).join("") + "</nav>";
  }
  function overview() {
    var p = P(), ss = state.data.stories, ds = state.data.designs;
    var covered = ss.filter(function (s) { return s.design_ids.length; }).length;
    var todo = ss.filter(function (s) { return s.status === "review" || !s.design_ids.length; });
    return '<div class="pm-stats">' + stat(ss.length, "User story") + stat(ss.filter(function (s) { return s.status === "review"; }).length, "Story chờ duyệt") + stat(ds.length, "Detail design") + stat(covered + "/" + ss.length, "Story đã có design") + "</div>" +
      '<div class="pm-two"><div class="pm-stack"><section class="card pm-pad"><h2>Mục tiêu và phạm vi</h2><h3>Mục tiêu</h3>' + ul(p.goals) + '<div class="pm-formgrid"><div><h3>Trong phạm vi</h3>' + ul(p.scope_in) + "</div><div><h3>Ngoài phạm vi</h3>" + ul(p.scope_out) + "</div></div></section>" +
      '<section class="card"><div class="pm-cardhead"><h2>Việc cần xử lý</h2><span class="pm-spacer"></span>' + (ss.length ? '<button type="button" class="btn small" data-pa="tab" data-arg="stories">Xem tất cả (' + ss.length + ') →</button>' : '') + '</div>' + (todo.length ? todo.slice(0, 10).map(function (s) {
        return '<div class="pm-item"><div>' + storyLink(s) + '</div><div class="pm-row">' + badge(s.status) + (!s.design_ids.length && writable() ? button("Tạo design", "create-design", s.id, "small") : "") + "</div></div>";
      }).join("") : '<div class="empty">Không còn việc cần xử lý.</div>') + "</section></div>" +
      '<aside class="card pm-pad"><h2>Thông tin dự án</h2><dl class="pm-dl"><dt>Người phụ trách</dt><dd>' + esc(p.owner || "—") + "</dd><dt>Người duyệt mặc định</dt><dd>" + esc(p.default_reviewer) + "</dd><dt>Jira</dt><dd>" +
      (p.jira_url ? '<a href="' + esc(p.jira_url) + '" target="_blank" rel="noopener noreferrer">Mở Jira ↗</a>' : "Chưa liên kết") + "</dd>" +
      (!restricted ? "<dt>Lark</dt><dd>" + esc(larkLabel(p)) + "</dd>" : "") + "</dl></aside></div>" + permission();
  }
  function storyLink(s) { return '<a class="pm-storylink" href="' + projectUrl(P().id, "story=" + encodeURIComponent(s.id)) + '" data-pa="open-story" data-arg="' + esc(s.id) + '"><span class="pm-code">' + esc(s.code) + "</span> " + esc(s.title) + "</a>"; }
  function larkLabel(p) {
    if (p.has_lark_webhook) return "Webhook riêng " + p.lark_webhook_masked;
    if (p.lark_route === "singular") return "Webhook Singular ••••••••";
    return "Webhook mặc định ••••••••";
  }
  function filtered() {
    return state.data.stories.filter(function (s) {
      return (!state.sq || norm([s.code, s.title, s.as_role, s.want, s.benefit].join(" ")).indexOf(norm(state.sq)) >= 0) &&
        (!state.ss || s.status === state.ss) && (!state.sp || s.priority === state.sp) &&
        (!state.sc || (state.sc === "none" ? !s.design_ids.length : !!s.design_ids.length));
    });
  }
  function storiesView() {
    var h = "";
    if (writable()) h += '<div class="card pm-quick"><div class="pm-row"><input id="pm-quick" aria-label="Thêm nhanh user story" placeholder="+ Thêm nhanh: nhập tên story rồi nhấn Enter…">' +
      '<select id="pm-quick-priority" aria-label="Độ ưu tiên">' + options(PR, "medium") + "</select>" + button("Thêm", "quick-add", "", "primary") + button("Dùng mẫu", "templates") + button("Nhập từ tệp", "import") +
      '</div><div class="muted pm-small">Lưu thành bản nháp. Dán nhiều dòng để tạo nhiều story. Nhấn <kbd>N</kbd> để thêm nhanh.</div></div>';
    h += '<div class="pm-toolbar"><input id="pm-search" data-search="sq" aria-label="Tìm user story" placeholder="Tìm user story… (/)" value="' + esc(state.sq) + '">' +
      '<select data-filter="ss" aria-label="Lọc trạng thái">' + options(Object.assign({ "": "Mọi trạng thái" }, ST), state.ss) + "</select>" +
      '<select data-filter="sp" aria-label="Lọc độ ưu tiên">' + options(Object.assign({ "": "Mọi độ ưu tiên" }, PR), state.sp) + "</select>" +
      '<select data-filter="sc" aria-label="Lọc liên kết">' + options({ "": "Mọi mức liên kết", none: "Chưa có design", linked: "Đã có design" }, state.sc) + "</select>" +
      '<div class="pm-seg">' + button("Danh sách", "mode", "list", state.mode === "list" ? "on" : "") + button("Kanban", "mode", "kanban", state.mode === "kanban" ? "on" : "") + "</div></div>" +
      '<div id="pm-story-results">' + storyResults() + "</div>" + permission();
    return h;
  }
  function priorityControl(s) {
    return '<select class="pm-inline pm-' + s.priority + '" data-story-change="priority" data-id="' + esc(s.id) + '" aria-label="Độ ưu tiên ' + esc(s.title) + '"' + (writable() ? "" : " disabled") + ">" + options(PR, s.priority) + "</select>";
  }
  function statusControl(s) {
    if (!writable()) return badge(s.status);
    return '<select class="pm-inline" data-story-change="status" data-id="' + esc(s.id) + '" aria-label="Trạng thái ' + esc(s.title) + '">' + options(ST, s.status) + "</select>";
  }
  function designTags(s) {
    return s.design_ids.length ? s.design_ids.map(function (id) { var d = D(id); return d ? '<a class="pm-tag" href="' + designUrl(d) + '">' + esc(d.title || "(Chưa đặt tên)") + "</a>" : ""; }).join("") : '<span class="pm-tag warn">Chưa có design</span>';
  }
  function storyResults() {
    var a = filtered(), h = "";
    state.selected = state.selected.filter(function (id) { return !!S(id); });
    if (state.selected.length && writable()) {
      h += '<div class="pm-bulk"><b>Đã chọn ' + state.selected.length + '</b><select data-bulk-priority aria-label="Đổi ưu tiên hàng loạt"><option value="">Đổi ưu tiên…</option>' + options(PR, "") + "</select>" +
        button("Gửi duyệt", "bulk", "review", "small") + (canApprove() ? button("Duyệt", "bulk", "approved", "small ok") : "") +
        button("Liên kết design", "bulk-link", "", "small") + button("Tạo design chung", "bulk-design", "", "small") +
        (admin ? button("Xoá", "bulk", "delete", "small danger") : "") + button("Bỏ chọn", "clear", "", "small") + "</div>";
    }
    if (state.mode === "list") {
      if (!a.length) return h + '<div class="card empty">Chưa có user story phù hợp.</div>';
      h += '<div class="card pm-table"><table><thead><tr>' + (writable() ? '<th><input type="checkbox" data-select-all aria-label="Chọn tất cả"' + (a.every(function (s) { return state.selected.indexOf(s.id) >= 0; }) ? " checked" : "") + "></th>" : "") +
        "<th>User story</th><th>Ưu tiên</th><th>Trạng thái</th><th>Tiêu chí chấp nhận</th><th>Detail design</th></tr></thead><tbody>" +
        a.map(function (s, i) {
          return '<tr data-row="' + i + '" class="' + (state.focus === i ? "pm-focused" : "") + '">' +
            (writable() ? '<td><input type="checkbox" data-select="' + esc(s.id) + '" aria-label="Chọn ' + esc(s.title) + '"' + (state.selected.indexOf(s.id) >= 0 ? " checked" : "") + "></td>" : "") +
            '<td class="pm-titlecell">' + storyLink(s) + (writable() ? ' <button type="button" class="pm-icon" data-pa="rename" data-arg="' + esc(s.id) + '" aria-label="Sửa tên ' + esc(s.title) + '">✎</button>' : "") +
            '<div class="muted pm-small">' + (s.as_role ? "Là " + esc(s.as_role) + ", tôi muốn " + esc(s.want || "…") : "Chưa bổ sung nội dung story") + "</div></td>" +
            "<td>" + priorityControl(s) + "</td><td>" + statusControl(s) + "</td><td>" + button(s.acLabel || (s.acceptance.length ? s.acceptance.filter(function (c) { return c.done; }).length + "/" + s.acceptance.length + " hoàn thành" : "Chưa có tiêu chí"), "criteria", s.id, "small") + "</td>" +
            "<td>" + designTags(s) + (writable() ? "<div>" + button("Liên kết", "link", s.id, "small pm-linkbtn") + "</div>" : "") + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    } else {
      h += '<div class="pm-kanban">' + Object.keys(ST).map(function (k) {
        var col = a.filter(function (s) { return s.status === k; });
        return '<section class="pm-col" data-drop="' + k + '"><div class="pm-row">' + badge(k) + '<span class="pm-spacer"></span><span class="muted">' + col.length + "</span></div>" +
          col.map(function (s) {
            return '<article class="card pm-kcard" draggable="' + (writable() ? "true" : "false") + '" data-drag="' + esc(s.id) + '"><div class="pm-row">' +
              (writable() ? '<input type="checkbox" data-select="' + esc(s.id) + '" aria-label="Chọn ' + esc(s.title) + '"' + (state.selected.indexOf(s.id) >= 0 ? " checked" : "") + ">" : "") +
              storyLink(s) + '</div><p class="muted pm-small">' + sentence(s) + "</p><div>" + designTags(s) + '</div><div class="pm-row">' + priorityControl(s) + '<span class="pm-spacer"></span>' + statusControl(s) + "</div></article>";
          }).join("") + "</section>";
      }).join("") + "</div>";
    }
    return h + '<p class="muted pm-small">' + a.length + "/" + state.data.stories.length + " story · <kbd>J</kbd> <kbd>K</kbd> di chuyển · <kbd>Enter</kbd> mở · <kbd>X</kbd> chọn</p>";
  }
  function refreshStories() { var el = $("#pm-story-results"); if (el) el.innerHTML = storyResults(); }

  function storyView() {
    var s = S(), w = writable();
    if (!s) return '<div class="empty">Không tìm thấy user story.</div>';
    var dis = w ? "" : "disabled";
    var comments = state.detail ? state.detail.comments : [];
    return '<div class="pm-crumbs"><a href="/">Dự án</a> / <a href="' + projectUrl(P().id) + '">' + esc(P().name) + '</a> / ' + button("User story", "tab", "stories", "small") + " / " + esc(s.code) + "</div>" +
      '<div class="page-head"><div><h1>' + esc(s.title) + '</h1><div class="pm-row">' + badge(s.status) + "</div></div><span class=\"pm-spacer\"></span>" +
      (w ? button("Lưu thay đổi", "save-story", s.id, "primary") : "") +
      (w && s.status === "draft" ? button("Gửi duyệt", "transition", "review") : "") +
      (canApprove() && s.status === "review" ? button("Yêu cầu sửa", "request-changes") + button("✓ Duyệt story", "transition", "approved", "ok") : "") +
      (admin && !P().archived && s.status === "approved" ? button("Mở lại bản nháp", "transition", "draft") : "") +
      "</div>" +
      '<div class="pm-two"><div class="pm-stack"><form id="pm-story-form" class="card pm-pad"><h2>Nội dung user story</h2>' +
      field("Tên story", "title", s.title, "text", dis + ' maxlength="300"') +
      '<div class="pm-formgrid">' + field("Là (vai trò)", "as_role", s.as_role, "text", dis) + field("Tôi muốn (mục tiêu)", "want", s.want, "text", dis) + "</div>" +
      field("Để (lợi ích)", "benefit", s.benefit, "text", dis) +
      '<div class="pm-sentence" id="pm-sentence">' + sentence(s) + "</div>" +
      '<h2 class="pm-mt">Tiêu chí chấp nhận</h2><div id="pm-criteria">' + s.acceptance.map(criterion).join("") + "</div>" +
      (w ? '<div class="pm-row pm-mt"><input id="pm-new-ac" class="pm-grow" aria-label="Tiêu chí mới" placeholder="Thêm tiêu chí rồi nhấn Enter…">' + button("Thêm tiêu chí", "add-ac") + "</div>" : "") +
      '<div class="pm-formgrid pm-mt">' + selectField("Độ ưu tiên", "priority", PR, s.priority, dis) + "</div>" +
      (s.status !== "draft" && w ? '<p class="muted pm-small">Thay đổi nội dung sẽ đưa user story về bản nháp để duyệt lại.</p>' : "") +
      "</form><section class=\"card pm-pad\"><h2>Nhận xét (" + comments.length + ")</h2>" +
      (comments.length ? comments.map(function (c) { return '<div class="pm-comment"><b>' + esc(c.author) + '</b><p>' + esc(c.body) + "</p></div>"; }).join("") : '<p class="muted">Chưa có nhận xét.</p>') +
      (!P().archived ? '<div class="pm-mt"><textarea id="pm-comment" aria-label="Thêm nhận xét" placeholder="Viết nhận xét…"></textarea></div><div class="pm-mt">' + button("Gửi nhận xét", "comment", "", "small") + "</div>" : "") +
      "</section></div><aside class=\"pm-stack\"><section class=\"card pm-pad\"><h2>Detail design liên kết</h2>" +
      (s.design_ids.length ? s.design_ids.map(function (id) { var d = D(id); return d ? '<div class="pm-linked"><a href="' + designUrl(d) + '">' + esc(d.title || "(Chưa đặt tên)") + "</a> " + badge(d.status, true) + "</div>" : ""; }).join("") : '<p class="muted">Chưa có detail design.</p>') +
      (w ? '<div class="pm-stack pm-mt">' + button("+ Tạo design từ story", "create-design", s.id, "primary") + button("Liên kết design có sẵn", "link", s.id) + "</div>" : "") +
      '</section>' + storyPrdSourceBox(s) + '<section class="card pm-pad"><dl class="pm-dl"><dt>Người viết</dt><dd>' + esc(s.author) + "</dd><dt>Người duyệt mặc định</dt><dd>" + esc(P().default_reviewer) + "</dd></dl>" +
      '<div class="pm-row pm-mt">' + (w ? button("Nhân bản", "duplicate", s.id, "small") : "") + (admin && !P().archived ? button("Xoá story", "delete-story", s.id, "small danger") : "") + "</div></section></aside></div>" + permission();
  }
  function criterion(c) {
    var dis = writable() ? "" : "disabled";
    return '<div class="pm-criterion"><input type="checkbox" data-ac-done aria-label="Đã hoàn thành"' + (c.done ? " checked" : "") + " " + dis + '><input data-ac-text aria-label="Tiêu chí chấp nhận" value="' + esc(c.text) + '" ' + dis + ">" +
      (writable() ? '<button type="button" class="pm-icon" data-remove-ac aria-label="Xoá tiêu chí">×</button>' : "") + "</div>";
  }
  function collectStory() {
    var f = $("#pm-story-form"), s = S();
    var out = { revision: s.revision };
    ["title", "as_role", "want", "benefit", "priority"].forEach(function (k) { out[k] = f.elements[k].value; });
    var pending = $("#pm-new-ac");
    out.acceptance = $$(".pm-criterion", f).map(function (r) { return { text: $("[data-ac-text]", r).value, done: $("[data-ac-done]", r).checked }; }).filter(function (c) { return c.text.trim(); });
    if (pending && pending.value.trim()) out.acceptance.push({ text: pending.value.trim(), done: false });
    return out;
  }
  async function saveStory() {
    var s = S();
    await api("/api/stories/" + s.id, "PATCH", collectStory());
    state.dirty = false;
  }
  function designsView() {
    var ds = state.data.designs;
    return '<div class="pm-toolbar"><span class="muted">Mỗi design hiển thị các user story mà nó đáp ứng.</span><span class="pm-spacer"></span>' + (writable() ? button("+ Tạo design mới", "create-design", "", "primary") : "") + "</div>" +
      (ds.length ? '<div class="card pm-table"><table><thead><tr><th>Tên tính năng</th><th>User story được đáp ứng</th><th>Người viết</th><th>Trạng thái</th></tr></thead><tbody>' +
        ds.map(function (d) {
          var ss = state.data.stories.filter(function (s) { return s.design_ids.indexOf(d.id) >= 0; });
          return '<tr><td><a class="pm-storylink" href="' + designUrl(d) + '">' + esc(d.title || "(Chưa đặt tên)") + '</a><div class="muted pm-small">' + esc(d.jira || "") + "</div></td><td>" +
            (ss.length ? ss.map(function (s) { return '<div>' + storyLink(s) + "</div>"; }).join("") : '<span class="muted">Chưa liên kết</span>') +
            (writable() ? "<div>" + button("Chọn user story", "design-links", d.id, "small pm-linkbtn") + "</div>" : "") +
            "</td><td>" + esc(d.author) + "</td><td>" + badge(d.status, true) + "</td></tr>";
        }).join("") + "</tbody></table></div>" : '<div class="card empty">Chưa có detail design.</div>') + permission();
  }
  function reviewerList(pid, current) {
    var list = (B.users || []).filter(function (u) { return u.email !== "dungnv@hola.tech" || pid === "singular"; }).map(function (u) { return u.name; });
    if (list.indexOf("Phạm Văn Khánh") < 0) list.unshift("Phạm Văn Khánh");
    if (current && list.indexOf(current) < 0) list.push(current);
    return list;
  }
  function projectFields(p, dis) {
    var d = dis ? "disabled" : "";
    return '<form id="pm-project-form" onsubmit="return false">' +
      field("Tên dự án *", "name", p.name, "text", d + ' maxlength="120"') +
      field("Mô tả", "description", p.description, "textarea", d) +
      '<div class="pm-formgrid">' + field("Người phụ trách", "owner", p.owner, "text", d + ' list="pm-owners"') +
      selectField("Người duyệt mặc định", "default_reviewer", reviewerList(p.id, p.default_reviewer), p.default_reviewer, d) + "</div>" +
      '<datalist id="pm-owners">' + (B.authors || []).map(function (a) { return '<option value="' + esc(a) + '">'; }).join("") + "</datalist>" +
      field("Link Jira", "jira_url", p.jira_url, "url", d + ' placeholder="https://jr.hola.tech/browse/JUUS"') +
      '<div class="pm-field"><label for="pf-lark_webhook_url">Lark webhook</label>' +
      (p.id ? '<div class="muted pm-small">Hiện tại: ' + esc(larkLabel(p)) + "</div>" : "") +
      '<input id="pf-lark_webhook_url" name="lark_webhook_url" type="password" autocomplete="new-password" value="' + esc(p.id ? "" : (p.lark_webhook_url || "")) + '" placeholder="' + (p.has_lark_webhook ? "Để trống để giữ webhook hiện tại" : "Để trống để dùng webhook mặc định") + '" ' + d + ">" +
      (p.has_lark_webhook ? '<label class="pm-check"><input type="checkbox" name="clear_lark_webhook" ' + d + "> Xoá webhook riêng và dùng webhook mặc định</label>" : "") +
      '<div class="muted pm-small">URL đã lưu sẽ không hiển thị lại. ' + (p.id === "singular" ? "Nếu không có webhook riêng, dùng webhook Singular; nếu webhook này cũng chưa cấu hình thì dùng webhook mặc định." : "") + "</div></div>" +
      "</form>";
  }
  function collectForm(id) {
    var f = document.getElementById(id), out = {};
    if (!f) return out;
    $$("[name]", f).forEach(function (el) { out[el.name] = el.type === "checkbox" ? el.checked : el.value; });
    return out;
  }
  function settingsView() {
    var p = P(), dis = !writable();
    return '<div class="pm-two"><div class="card pm-pad"><h2>Cài đặt dự án</h2>' + projectFields(p, dis) +
      '<form id="pm-scope-form" onsubmit="return false">' + scopeFields(p, dis) + "</form>" +
      (!dis ? '<div class="pm-row pm-end">' + button("Huỷ thay đổi", "cancel-settings") + button("Lưu cài đặt", "save-settings", "", "primary") + "</div>" : "") +
      '</div><aside class="card pm-pad"><h2>Lưu trữ dự án</h2><p class="muted">Lưu trữ ẩn dự án khỏi danh sách đang hoạt động. Toàn bộ user story và detail design vẫn được giữ lại.</p>' +
      (!restricted ? (p.archived ? button("Khôi phục dự án", "restore", p.id) : button("Lưu trữ dự án", "archive", p.id, "danger")) : "") + "</aside></div>" +
      (U.canDeleteProject && U.email === "khanhpv@holatech.tech" ? '<section class="card pm-pad pm-danger pm-mt"><div class="pm-row"><div class="pm-grow"><h2>Vùng nguy hiểm</h2><p class="muted">Xoá vĩnh viễn dự án cùng toàn bộ user story, detail design và dữ liệu liên quan.</p></div>' +
        button("Xoá dự án", "delete-project", p.id, "danger") + "</div></section>" : "") + permission();
  }


  var docRenderCache = {};
  function prdStoryMap() {
    var map = {};
    ((state.data && state.data.stories) || []).forEach(function (s) {
      var m = String(s.title || "").match(/^([A-Z]{2,4}-\d{2})\b/);
      if (m && !map[m[1]]) map[m[1]] = s;
    });
    return map;
  }
  function docSlugMap() {
    var map = {};
    ((state.data && state.data.documents) || []).forEach(function (d) {
      map[d.slug.toLowerCase()] = d;
      map[d.slug.toLowerCase() + ".md"] = d;
    });
    return map;
  }
  function storyPrdSourceBox(s) {
    var docs = (state.data && state.data.documents) || [];
    if (!docs.length) return "";
    var m = String(s.title || "").match(/^([A-Z]{2,4}-\d{2})\b/);
    if (!m) return "";
    var prdDoc = docs.find(function (d) { return d.kind === "prd"; }) || docs[0];
    return '<section class="card pm-pad"><h2>Nguồn PRD</h2><p class="muted pm-small">Yêu cầu <b>' + esc(m[1]) + '</b> trong tài liệu ' + esc(prdDoc.title) + '.</p><div class="pm-mt">' +
      button("Xem " + esc(m[1]) + " trong PRD →", "open-doc-ref", prdDoc.id + "|" + m[1], "small") + "</div></section>";
  }
  function fmtDateShort(iso) {
    if (!iso) return "";
    try { return new Date(iso).toLocaleDateString("vi-VN"); } catch (e) { return String(iso).slice(0, 10); }
  }
  function renderMarkdown(md, prdMap, slugMap) {
    var raw = String(md || "").replace(/\r\n?/g, "\n");
    var linesArr = raw.split("\n");
    var toc = [];
    var usedSlugs = {};
    var seenRefs = {};
    function headingSlug(text) {
      var base = norm(text).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "sec";
      var id = "h-" + base, n = 2;
      while (usedSlugs[id]) { id = "h-" + base + "-" + (n++); }
      usedSlugs[id] = true;
      return id;
    }
    function linkPrdIds(escapedText) {
      return escapedText.replace(/\b([A-Z]{2,4}-\d{2})\b/g, function (match, id) {
        var s = prdMap[id];
        if (!s) return match;
        var idAttr = seenRefs[id] ? "" : ' id="ref-' + esc(id) + '"';
        seenRefs[id] = true;
        return '<a class="pm-prd-ref"' + idAttr + ' href="#story=' + encodeURIComponent(s.id) + '" data-pa="open-story" data-arg="' + esc(s.id) + '" title="' + esc(s.code + " · " + s.title) + '">' + match + "</a>";
      });
    }
    function renderInline(text) {
      var tokens = [];
      var s = esc(text);
      s = s.replace(/`([^`]+)`/g, function (_, code) {
        var idx = tokens.length;
        tokens.push("<code>" + code + "</code>");
        return "\x00T" + idx + "\x00";
      });
      s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, function (_, label, href) {
        var rawHref = href.replace(/&amp;/g, "&");
        var out = "";
        if (/^https?:\/\//i.test(rawHref)) {
          out = '<a href="' + href + '" target="_blank" rel="noopener noreferrer">' + label + "</a>";
        } else if (rawHref.charAt(0) === "#") {
          out = '<a href="javascript:void(0)" data-pa="scroll-toc" data-arg="h-' + esc(norm(rawHref.slice(1)).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")) + '">' + label + "</a>";
        } else {
          var baseName = rawHref.split("#")[0].split("/").pop().toLowerCase();
          var targetDoc = slugMap[baseName] || slugMap[baseName.replace(/\.md$/, "")];
          if (targetDoc) {
            out = '<a href="#doc=' + encodeURIComponent(targetDoc.id) + '" data-pa="open-doc" data-arg="' + esc(targetDoc.id) + '">' + label + "</a>";
          } else {
            out = label;
          }
        }
        var idx = tokens.length;
        tokens.push(out);
        return "\x00T" + idx + "\x00";
      });
      s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
      s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
      s = s.replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:!?]|$)/g, "$1<em>$2</em>");
      s = s.split(/(<[^>]+>|\x00T\d+\x00)/g).map(function (part) {
        if (!part || part.charAt(0) === "<" || part.charAt(0) === "\x00") return part;
        return linkPrdIds(part);
      }).join("");
      s = s.replace(/\x00T(\d+)\x00/g, function (_, idx) { return tokens[Number(idx)]; });
      return s;
    }
    function splitRow(line) {
      var trimmed = line.trim();
      if (trimmed.charAt(0) === "|") trimmed = trimmed.slice(1);
      if (trimmed.charAt(trimmed.length - 1) === "|") trimmed = trimmed.slice(0, -1);
      return trimmed.split("|").map(function (c) { return c.trim(); });
    }
    function isTableSep(line) {
      return /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(line.trim());
    }

    var out = [], i = 0, n = linesArr.length;
    while (i < n) {
      var line = linesArr[i];
      if (!line.trim()) { i++; continue; }
      var fence = line.match(/^\s*```([A-Za-z0-9_-]*)/);
      if (fence) {
        var lang = fence[1] || "";
        var codeLines = [];
        i++;
        while (i < n && !/^\s*```\s*$/.test(linesArr[i])) { codeLines.push(linesArr[i]); i++; }
        if (i < n) i++;
        out.push('<pre class="pm-code"><code' + (lang ? ' data-lang="' + esc(lang) + '"' : "") + ">" + esc(codeLines.join("\n")) + "</code></pre>");
        continue;
      }
      var hm = line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
      if (hm) {
        var lvl = hm[1].length, text = hm[2].trim(), hid = headingSlug(text);
        if (lvl <= 3) toc.push({ level: lvl, id: hid, text: text.replace(/\*\*|`|__/g, "") });
        out.push("<h" + lvl + ' id="' + hid + '">' + renderInline(text) + "</h" + lvl + ">");
        i++; continue;
      }
      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        out.push("<hr>"); i++; continue;
      }
      if (line.indexOf("|") >= 0 && i + 1 < n && isTableSep(linesArr[i + 1])) {
        var headers = splitRow(line);
        i += 2;
        var rowsHtml = [];
        while (i < n && linesArr[i].trim() && linesArr[i].indexOf("|") >= 0) {
          var cells = splitRow(linesArr[i]);
          rowsHtml.push("<tr>" + headers.map(function (_, ci) { return "<td>" + renderInline(cells[ci] || "") + "</td>"; }).join("") + "</tr>");
          i++;
        }
        out.push('<div class="pm-table-wrap"><table><thead><tr>' + headers.map(function (h) { return "<th>" + renderInline(h) + "</th>"; }).join("") + "</tr></thead><tbody>" + rowsHtml.join("") + "</tbody></table></div>");
        continue;
      }
      if (/^\s*>/.test(line)) {
        var bq = [];
        while (i < n && /^\s*>/.test(linesArr[i])) { bq.push(linesArr[i].replace(/^\s*>\s?/, "")); i++; }
        out.push("<blockquote>" + bq.map(renderInline).join("<br>") + "</blockquote>");
        continue;
      }
      var lm = line.match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
      if (lm) {
        var ordered = /\d+\./.test(lm[2]);
        var tag = ordered ? "ol" : "ul";
        var items = [];
        while (i < n) {
          var cur = linesArr[i].match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
          if (!cur || (/\d+\./.test(cur[2]) !== ordered)) break;
          items.push("<li>" + renderInline(cur[3]) + "</li>");
          i++;
        }
        out.push("<" + tag + ">" + items.join("") + "</" + tag + ">");
        continue;
      }
      var para = [line];
      i++;
      while (i < n && linesArr[i].trim() && !/^(#{1,6}\s|\s*```|\s*>|\s*([-*+]|\d+\.)\s|\s*(-{3,}|\*{3,})\s*$)/.test(linesArr[i])) {
        if (linesArr[i].indexOf("|") >= 0 && i + 1 < n && isTableSep(linesArr[i + 1])) break;
        para.push(linesArr[i]);
        i++;
      }
      out.push("<p>" + renderInline(para.join(" ")) + "</p>");
    }
    return { html: out.join("\n"), toc: toc };
  }

  function docListHtml() {
    var docs = (state.data && state.data.documents) || [];
    var q = norm(state.docFilter);
    var filteredDocs = q ? docs.filter(function (d) { return norm(d.title + " " + d.slug + " " + (DOC_KINDS[d.kind] || "")).indexOf(q) >= 0; }) : docs;
    if (!filteredDocs.length) return '<div class="muted pm-small" style="padding:10px 4px">' + (docs.length ? "Không tìm thấy tài liệu phù hợp." : "Chưa có tài liệu nào.") + "</div>";
    return DOC_KIND_ORDER.map(function (k) {
      var group = filteredDocs.filter(function (d) { return d.kind === k; });
      if (!group.length) return "";
      return '<div class="pm-doc-group"><div class="pm-doc-group-title">' + esc(DOC_KINDS[k]) + " (" + group.length + ")</div>" +
        group.map(function (d) {
          var on = state.docId === d.id;
          return '<button type="button" class="pm-doc-item' + (on ? " on" : "") + '" data-pa="open-doc" data-arg="' + esc(d.id) + '">' +
            '<span class="pm-doc-item-title">' + esc(d.title) + '</span>' +
            (d.latest_version_label ? '<span class="pm-doc-ver">' + esc(d.latest_version_label) + "</span>" : "") + "</button>";
        }).join("") + "</div>";
    }).join("");
  }

  function docsView() {
    var docs = (state.data && state.data.documents) || [];
    var w = writable();
    if (!docs.length) {
      return '<section class="card pm-pad"><div class="empty"><p>Dự án chưa có tài liệu (PRD, FDD, câu hỏi mở…).</p>' +
        (w ? '<div class="pm-mt">' + button("+ Tải lên / thêm tài liệu", "new-doc", "", "primary") + "</div>" : "") + "</div></section>";
    }
    var sidebar = '<aside class="card pm-doc-nav">' +
      '<div class="pm-doc-nav-head">' +
        '<input id="pm-doc-search" type="search" data-search="docFilter" value="' + esc(state.docFilter) + '" placeholder="Lọc tài liệu…">' +
        (w ? button("+ Thêm", "new-doc", "", "small primary") : "") +
      '</div><div id="pm-doc-list" class="pm-doc-list">' + docListHtml() + "</div></aside>";

    var main = "";
    if (state.docLoading || !state.docData || !state.docData.document) {
      main = '<section class="card pm-pad"><div class="empty">Đang tải tài liệu…</div></section>';
    } else {
      var doc = state.docData.document;
      var ver = state.docData.current_version;
      var versions = state.docData.versions || [];
      var cacheKey = doc.id + ":" + (ver ? ver.id : "") + ":" + (state.data.stories ? state.data.stories.length : 0);
      var rendered = docRenderCache[cacheKey];
      if (!rendered) {
        rendered = renderMarkdown(ver ? ver.body_md : "", prdStoryMap(), docSlugMap());
        docRenderCache[cacheKey] = rendered;
      }
      var verSelect = '<select id="pm-doc-ver-select" data-doc-version aria-label="Chọn phiên bản">' +
        versions.map(function (v) {
          var lbl = v.version_label + " · " + fmtDateShort(v.created_at) + (v.created_by ? " · " + v.created_by : "");
          return '<option value="' + esc(v.version_label) + '"' + (ver && v.id === ver.id ? " selected" : "") + ">" + esc(lbl) + "</option>";
        }).join("") + "</select>";
      var tocHtml = rendered.toc.length > 1 ? '<nav class="pm-doc-toc"><div class="pm-doc-toc-title">Mục lục</div>' +
        rendered.toc.map(function (h) {
          return '<button type="button" class="pm-toc-l' + h.level + '" data-pa="scroll-toc" data-arg="' + esc(h.id) + '">' + esc(h.text) + "</button>";
        }).join("") + "</nav>" : "";

      main = '<section class="card pm-doc-main">' +
        '<div class="pm-doc-head"><div><div class="pm-row"><span class="pm-kind-pill">' + esc(DOC_KINDS[doc.kind] || doc.kind) + '</span><h2>' + esc(doc.title) + '</h2></div>' +
        '<div class="pm-row pm-mt" style="gap:8px;flex-wrap:wrap">' + verSelect +
        '<span class="muted pm-small">' + versions.length + " phiên bản</span></div></div>" +
        '<span class="pm-spacer"></span><div class="pm-row">' +
        (w ? button("+ Phiên bản mới", "new-doc-version", doc.id, "small") : "") +
        button("Tải .md", "download-doc", doc.id, "small") +
        (admin && !P().archived ? button("Xoá", "delete-doc", doc.id, "small danger") : "") +
        "</div></div>" +
        '<div class="pm-doc-body-wrap">' + tocHtml + '<article class="pm-md">' + rendered.html + "</article></div></section>";
    }
    return '<div class="pm-docs-layout">' + sidebar + main + "</div>" + permission();
  }

  function inferDocMeta(filename, text) {
    var h1 = String(text || "").match(/^#\s+(.+)$/m);
    var title = h1 ? h1[1].trim() : filename.replace(/\.(md|markdown|txt)$/i, "");
    var low = filename.toLowerCase();
    var kind = "other";
    if (low.indexOf("prd") >= 0) kind = "prd";
    else if (low.indexOf("question") >= 0 || low.indexOf("decision") >= 0) kind = "questions";
    else if (/^\d{2}-/.test(low) || low.indexOf("fdd") >= 0) kind = "fdd";
    return { title: title.slice(0, 200), kind: kind };
  }

  function openNewDocDialog() {
    var bodyHtml =
      '<div class="pm-field"><label for="pm-doc-files">Chọn file .md (có thể chọn nhiều file cùng lúc)</label><input id="pm-doc-files" type="file" accept=".md,.markdown,.txt" multiple></div>' +
      '<div id="pm-doc-multi-note" class="muted pm-small" style="margin-bottom:10px"></div>' +
      '<div class="pm-formgrid">' + field("Tiêu đề tài liệu", "doc_title", "", "text", 'placeholder="Ví dụ: Product Requirements Document"') +
      selectField("Phân loại", "doc_kind", DOC_KINDS, "prd") + "</div>" +
      field("Nhãn phiên bản", "doc_version", "v1.0", "text", 'placeholder="Ví dụ: v0.3"') +
      field("Nội dung Markdown (hoặc dán trực tiếp)", "doc_body", "", "textarea", 'style="min-height:220px;font-family:var(--mono);font-size:12.5px" placeholder="# Tiêu đề..."');
    var d = dialog("Thêm tài liệu dự án", bodyHtml, '<button type="button" class="btn" data-close>Huỷ</button><button type="button" class="btn primary" id="pm-doc-save">Lưu tài liệu</button>', true);
    var fileInput = d.querySelector("#pm-doc-files");
    var multiFiles = [];
    fileInput.addEventListener("change", async function () {
      multiFiles = [];
      var files = Array.prototype.slice.call(fileInput.files || []);
      for (var i = 0; i < files.length; i++) {
        var txt = await files[i].text();
        multiFiles.push({ name: files[i].name, text: txt, meta: inferDocMeta(files[i].name, txt) });
      }
      var note = d.querySelector("#pm-doc-multi-note");
      if (multiFiles.length === 1) {
        note.textContent = "Đã đọc file: " + multiFiles[0].name;
        if (!d.querySelector("#pf-doc_title").value.trim()) d.querySelector("#pf-doc_title").value = multiFiles[0].meta.title;
        d.querySelector("#pf-doc_kind").value = multiFiles[0].meta.kind;
        d.querySelector("#pf-doc_body").value = multiFiles[0].text;
      } else if (multiFiles.length > 1) {
        note.textContent = "Đã chọn " + multiFiles.length + " file .md — hệ thống sẽ tạo riêng từng tài liệu với phiên bản bên dưới.";
      } else {
        note.textContent = "";
      }
    });
    modalAction("pm-doc-save", async function () {
      var versionLabel = d.querySelector("#pf-doc_version").value.trim() || "v1.0";
      if (multiFiles.length > 1) {
        var created = 0, lastId = "";
        for (var i = 0; i < multiFiles.length; i++) {
          var f = multiFiles[i];
          var res = await api("/api/projects/" + encodeURIComponent(P().id) + "/documents", "POST", {
            title: f.meta.title, kind: f.meta.kind, version_label: versionLabel, body_md: f.text
          });
          lastId = res.document.id; created++;
        }
        closeDialog();
        state.docId = lastId; state.docVersion = versionLabel;
        await load(); toast("Đã thêm " + created + " tài liệu.");
      } else {
        var title = d.querySelector("#pf-doc_title").value.trim();
        var kind = d.querySelector("#pf-doc_kind").value;
        var bodyMd = d.querySelector("#pf-doc_body").value;
        if (!title) throw new Error("Nhập tiêu đề tài liệu.");
        if (!bodyMd.trim()) throw new Error("Chọn file .md hoặc dán nội dung markdown.");
        var res = await api("/api/projects/" + encodeURIComponent(P().id) + "/documents", "POST", {
          title: title, kind: kind, version_label: versionLabel, body_md: bodyMd
        });
        closeDialog();
        state.docId = res.document.id; state.docVersion = versionLabel;
        await load(); toast("Đã thêm tài liệu.");
      }
    });
  }

  function openNewVersionDialog(doc) {
    var curVer = state.docData && state.docData.current_version ? state.docData.current_version.version_label : "";
    var bodyHtml =
      '<p class="muted pm-small">Tài liệu: <b>' + esc(doc.title) + "</b>" + (curVer ? " (phiên bản hiện tại: " + esc(curVer) + ")" : "") + "</p>" +
      '<div class="pm-field"><label for="pm-ver-file">Chọn file .md mới</label><input id="pm-ver-file" type="file" accept=".md,.markdown,.txt"></div>' +
      field("Nhãn phiên bản mới", "ver_label", "", "text", 'placeholder="Ví dụ: v0.4"') +
      field("Nội dung Markdown", "ver_body", "", "textarea", 'style="min-height:220px;font-family:var(--mono);font-size:12.5px" placeholder="Dán nội dung phiên bản mới..."');
    var d = dialog("Thêm phiên bản tài liệu", bodyHtml, '<button type="button" class="btn" data-close>Huỷ</button><button type="button" class="btn primary" id="pm-ver-save">Lưu phiên bản</button>', true);
    var fileInput = d.querySelector("#pm-ver-file");
    fileInput.addEventListener("change", async function () {
      var f = fileInput.files && fileInput.files[0];
      if (!f) return;
      d.querySelector("#pf-ver_body").value = await f.text();
    });
    modalAction("pm-ver-save", async function () {
      var versionLabel = d.querySelector("#pf-ver_label").value.trim();
      var bodyMd = d.querySelector("#pf-ver_body").value;
      if (!versionLabel) throw new Error("Nhập nhãn phiên bản (ví dụ: v0.4).");
      if (!bodyMd.trim()) throw new Error("Chọn file .md hoặc dán nội dung markdown.");
      await api("/api/projects/" + encodeURIComponent(P().id) + "/documents/" + encodeURIComponent(doc.id) + "/versions", "POST", {
        version_label: versionLabel, body_md: bodyMd
      });
      closeDialog();
      state.docId = doc.id; state.docVersion = versionLabel;
      await load(); toast("Đã thêm phiên bản " + versionLabel + ".");
    });
  }

  async function openDeleteProject(id) {
    if (!U.canDeleteProject) return;
    var data = await api("/api/projects/" + encodeURIComponent(id) + "/deletion");
    var p = data.project, c = data.counts;
    var d = dialog("Xoá vĩnh viễn dự án",
      '<p>Bạn sắp xoá dự án <b>' + esc(p.name) + '</b>. Các dữ liệu sau sẽ bị xoá:</p><ul id="pm-delete-counts"><li><b>' + c.designs + "</b> detail design</li><li><b>" + c.stories + "</b> user story</li><li><b>" + c.links + "</b> liên kết giữa user story và design</li>" + (c.documents ? "<li><b>" + c.documents + "</b> tài liệu dự án</li>" : "") + "</ul>" +
      '<p class="muted pm-small">Phiên bản, nhận xét và lịch sử của các design cũng bị xoá. Hệ thống lưu một bản sao trong cơ sở dữ liệu để quản trị viên khôi phục thủ công khi cần.</p>' +
      '<div class="pm-field"><label for="pm-delete-name">Nhập chính xác tên dự án để xác nhận: <b>' + esc(p.name) + '</b></label><input id="pm-delete-name" type="text" autocomplete="off" spellcheck="false"></div>',
      '<button type="button" class="btn" data-close>Huỷ</button><button type="button" class="btn danger" id="pm-delete-confirm" disabled>Xoá vĩnh viễn</button>');
    var input = d.querySelector("#pm-delete-name"), confirm = d.querySelector("#pm-delete-confirm");
    input.addEventListener("input", function () { confirm.disabled = input.value !== p.name; });
    input.focus();
    modalAction("pm-delete-confirm", async function () {
      if (input.value !== p.name) throw new Error("Tên xác nhận không khớp với tên dự án");
      try {
        await api("/api/projects/" + encodeURIComponent(p.id), "DELETE", { confirm_name: input.value, counts: { designs: c.designs, stories: c.stories, links: c.links } });
      } catch (e) { confirm.disabled = false; throw e; }
      closeDialog();
      state.dirty = false;
      if (B.projectId) { location.href = "/"; return; }
      await afterChange("Đã xoá dự án “" + p.name + "”.");
    });
  }
  function scopeFields(p, dis) {
    var d = dis ? "disabled" : "";
    return field("Mục tiêu", "goals", p.goals, "textarea", d) + field("Trong phạm vi", "scope_in", p.scope_in, "textarea", d) + field("Ngoài phạm vi", "scope_out", p.scope_out, "textarea", d);
  }
  function captureWizard() {
    var w = state.wizard;
    if (!w) return;
    Object.assign(w, collectForm("pm-project-form"), collectForm("pm-scope-form"));
  }
  function wizard() {
    var w = state.wizard;
    var h = '<div class="pm-crumbs"><a href="/">Dự án</a> / Tạo dự án mới</div><div class="page-head"><div><h1>Tạo dự án mới</h1><p class="muted">Dự án được lưu khi bạn xác nhận ở bước cuối.</p></div></div>' +
      '<div class="pm-steps">' + ["Thông tin chung", "Mục tiêu và phạm vi", "User story ban đầu", "Xem lại và tạo"].map(function (x, i) {
        return '<div class="' + (i === w.step ? "on" : "") + '"><b>' + (i + 1) + "</b> " + x + "</div>";
      }).join("") + '</div><section class="card pm-pad">';
    if (w.step === 0) {
      h += '<div class="pm-templates">' + [["blank", "Dự án trống", "Tự nhập thông tin và story."], ["mobile", "Ứng dụng di động", "Có sẵn mục tiêu và 3 story cơ bản."], ["internal", "Công cụ nội bộ", "Có sẵn phạm vi và story quản trị."]].map(function (t) {
        return '<button type="button" class="pm-template" data-pa="wiz-template" data-arg="' + t[0] + '"><b>' + t[1] + "</b><span>" + t[2] + "</span></button>";
      }).join("") + "</div>" + projectFields(w, false);
    } else if (w.step === 1) {
      h += '<form id="pm-scope-form" onsubmit="return false">' + scopeFields(w, false) + "</form>";
    } else if (w.step === 2) {
      h += '<div class="pm-row"><h2>User story ban đầu (' + w.stories.length + ')</h2><span class="pm-spacer"></span>' + button("Dùng mẫu", "templates") + button("Nhập từ tệp", "import", "", "primary") + "</div>" +
        (w.stories.length ? '<div class="pm-mt">' + w.stories.map(function (s, i) {
          return '<div class="pm-item"><div><b>' + esc(s.title) + '</b><div class="muted pm-small">' + sentence(s) + "</div></div>" + button("Bỏ", "wiz-remove", String(i), "small") + "</div>";
        }).join("") + "</div>" : '<div class="empty">Chưa có story. Bạn có thể bỏ qua bước này.</div>') +
        '<div class="pm-row pm-mt"><input id="pm-wiz-quick" class="pm-grow" aria-label="Thêm story ban đầu" placeholder="Nhập tên story hoặc câu đầy đủ, nhấn Enter…">' + button("Thêm", "wiz-add") + "</div>";
    } else {
      h += "<h2>" + esc(w.name) + '</h2><p class="muted">' + esc(w.description || "Chưa có mô tả.") + '</p><dl class="pm-dl"><dt>Người phụ trách</dt><dd>' + esc(w.owner) + "</dd><dt>Người duyệt mặc định</dt><dd>" + esc(w.default_reviewer) + "</dd><dt>Jira</dt><dd>" + esc(w.jira_url || "Chưa liên kết") + "</dd><dt>Lark</dt><dd>" + (w.lark_webhook_url ? "Webhook riêng ••••••••" : "Webhook mặc định") + "</dd><dt>Mục tiêu</dt><dd>" + ul(w.goals) + "</dd><dt>Trong phạm vi</dt><dd>" + ul(w.scope_in) + "</dd><dt>Ngoài phạm vi</dt><dd>" + ul(w.scope_out) + "</dd></dl>" +
        '<h3 class="pm-mt">' + w.stories.length + " user story ban đầu</h3>" + (w.stories.length ? "<ul>" + w.stories.map(function (s) { return "<li>" + esc(s.title) + "</li>"; }).join("") + "</ul>" : "") +
        '<p class="muted pm-small">Tất cả story ban đầu được lưu ở trạng thái nháp.</p>';
    }
    h += '</section><div class="pm-row pm-mt">' + (w.step ? button("← Quay lại", "wiz-back") : "") + '<a class="btn" href="/">Huỷ</a><span class="pm-spacer"></span>' +
      (w.step < 3 ? button("Tiếp tục →", "wiz-next", "", "primary") : button("Tạo dự án", "wiz-create", "", "primary")) + "</div>" + permission();
    return h;
  }
  function permission() {
    return '<div class="pm-perm"><b>Quyền:</b> Người dùng đã đăng nhập có thể tạo, sửa và lưu trữ dự án, viết user story. Chỉ Phạm Văn Khánh được duyệt hoặc xoá; Dung chỉ xem, nhận xét và duyệt trong dự án Singular.</div>';
  }

  function openImport(onSave) {
    var parsed = null;
    var d = dialog("Nhập user story từ tệp",
      '<p>Tải tệp CSV hoặc XLSX, tối đa 500 story và 5 MB. Với XLSX, hệ thống đọc trang tính đầu tiên. Mỗi tiêu chí chấp nhận viết trên một dòng trong cùng ô.</p>' +
      '<div class="pm-row">' + '<button type="button" class="btn small" id="pm-dl-csv">Tải mẫu CSV</button><button type="button" class="btn small" id="pm-dl-xlsx">Tải mẫu XLSX</button></div>' +
      '<div class="pm-field pm-mt"><label for="pm-import-file">Chọn tệp</label><input type="file" id="pm-import-file" accept=".csv,.xlsx"></div><div id="pm-import-preview"></div>',
      '<button type="button" class="btn" data-close>Huỷ</button><button type="button" class="btn primary" id="pm-import-save" disabled>Lưu user story</button>', true);
    $("#pm-dl-csv", d).onclick = function () { download(window.StoryImport.csvTemplate(), "mau-user-story.csv", "text/csv;charset=utf-8"); };
    $("#pm-dl-xlsx", d).onclick = function () { download(window.StoryImport.xlsxTemplate(), "mau-user-story.xlsx"); };
    var save = $("#pm-import-save", d), sequence = 0;
    $("#pm-import-file", d).onchange = async function () {
      var seq = ++sequence;
      parsed = null; save.disabled = true;
      var box = $("#pm-import-preview", d);
      box.innerHTML = '<p class="muted">Đang đọc tệp…</p>';
      try {
        var rows = await window.StoryImport.readFile(this.files[0]);
        if (seq !== sequence) return;
        parsed = rows;
        var bad = rows.filter(function (r) { return r.errors.length; }).length;
        box.innerHTML = '<p class="' + (bad ? "pm-error" : "pm-success") + '">' + rows.length + " dòng · " + (rows.length - bad) + " hợp lệ · " + bad + " lỗi. " +
          (bad ? "Sửa tệp và chọn lại để lưu. Chưa có dữ liệu nào được lưu." : "Tất cả story sẽ được lưu thành bản nháp.") + "</p>" +
          '<div class="pm-table"><table><thead><tr><th>Dòng</th><th>User story</th><th>Ưu tiên</th><th>Tiêu chí</th><th>Kiểm tra</th></tr></thead><tbody>' +
          rows.map(function (r) {
            return '<tr class="' + (r.errors.length ? "pm-invalid" : "") + '"><td>' + r.line + "</td><td><b>" + esc(r.story.title || "(Thiếu tên)") + '</b><div class="muted pm-small">' + sentence(r.story) + "</div></td><td>" + PR[r.story.priority] + "</td><td>" + r.story.acceptance.length + "</td><td>" +
              (r.errors.length ? '<span class="pm-error">' + r.errors.map(esc).join("<br>") + "</span>" : '<span class="pm-success">Hợp lệ</span>') +
              (r.warnings.length ? '<div class="muted pm-small">' + r.warnings.map(esc).join("<br>") + "</div>" : "") + "</td></tr>";
          }).join("") + "</tbody></table></div>";
        save.disabled = bad > 0;
        save.textContent = "Lưu " + rows.length + " user story";
      } catch (e) {
        if (seq === sequence) box.innerHTML = '<p class="pm-error">' + esc(e.message) + "</p>";
      }
    };
    save.onclick = async function () {
      if (!parsed || parsed.some(function (r) { return r.errors.length; })) return;
      save.disabled = true;
      try {
        await onSave(parsed.map(function (r) { return r.story; }));
        closeDialog();
      } catch (e) { report(e); save.disabled = false; }
    };
  }

  function confirmDiscard() {
    return !state.dirty || window.confirm("Bạn có thay đổi chưa lưu. Bỏ các thay đổi này?");
  }
  async function afterChange(message) {
    await load();
    if (message) toast(message);
  }
  function modalAction(id, fn) {
    var b = document.getElementById(id);
    b.onclick = async function () {
      b.disabled = true;
      try { await fn(); } catch (e) { report(e); b.disabled = false; }
    };
  }
  function footer(label, cls) {
    return '<button type="button" class="btn" data-close>Huỷ</button><button type="button" class="btn ' + (cls || "primary") + '" id="pm-confirm">' + label + "</button>";
  }
  async function addStories(list) {
    if (B.projectId === "new") {
      state.wizard.stories = state.wizard.stories.concat(list);
      state.dirty = true; render();
      toast("Đã thêm " + list.length + " story vào bản nháp dự án.");
      return;
    }
    var r = await api("/api/projects/" + P().id + "/import", "POST", { stories: list });
    await afterChange("Đã thêm " + r.count + " user story nháp.");
  }
  async function quickAdd() {
    var input = $("#pm-quick"), a = lines(input.value);
    if (!a.length) { toast("Nhập tên user story.", true); return; }
    var pr = $("#pm-quick-priority").value;
    var list = a.map(function (x) { var s = parseStory(x); s.priority = pr; return s; });
    if (list.length === 1) await api("/api/projects/" + P().id + "/stories", "POST", list[0]);
    else await api("/api/projects/" + P().id + "/import", "POST", { stories: list });
    state.sq = ""; state.ss = ""; state.sp = ""; state.sc = "";
    await afterChange("Đã thêm " + list.length + " user story nháp.");
    var next = $("#pm-quick"); if (next) next.focus();
  }
  function wizardAdd() {
    var input = $("#pm-wiz-quick"), a = lines(input.value);
    if (!a.length) return;
    a.forEach(function (x) { state.wizard.stories.push(parseStory(x)); });
    state.dirty = true; render();
    $("#pm-wiz-quick").focus();
  }
  async function transition(id, status) {
    var s = S(id), body = { status: status, revision: s.revision };
    if (state.storyId && state.dirty) {
      await saveStory();
      await load();
      s = S(id); body.revision = s.revision;
      if (status === "approved" && s.status !== "review") throw new Error("Nội dung đã thay đổi và chuyển về nháp. Hãy gửi duyệt lại.");
    }
    await api("/api/stories/" + id + "/transition", "POST", body);
    await afterChange("Đã chuyển sang “" + ST[status] + "”.");
  }
  function linkDialog(ids) {
    var multiple = ids.length > 1, s = S(ids[0]);
    var ds = state.data.designs;
    dialog("Liên kết detail design", '<p class="muted">' + (multiple ? "Thêm liên kết cho " + ids.length + " user story đã chọn." : "Chọn design cho story “" + esc(s.title) + "”.") + "</p>" +
      (ds.length ? ds.map(function (d) {
        return '<label class="pm-choice"><input type="checkbox" value="' + esc(d.id) + '"' + (ids.every(function (id) { return S(id).design_ids.indexOf(d.id) >= 0; }) ? " checked" : "") + "><span>" + esc(d.title || "(Chưa đặt tên)") + "</span>" + badge(d.status, true) + "</label>";
      }).join("") : '<p class="muted">Dự án chưa có detail design.</p>'), footer("Lưu liên kết"));
    modalAction("pm-confirm", async function () {
      var chosen = $$("#pm-dialog input:checked").map(function (x) { return x.value; });
      if (multiple) await api("/api/projects/" + P().id + "/stories", "PATCH", { action: "link", ids: ids, design_ids: chosen });
      else await api("/api/stories/" + ids[0] + "/designs", "PUT", { design_ids: chosen });
      closeDialog(); state.selected = []; await afterChange("Đã cập nhật liên kết.");
    });
  }
  function createDesign(ids) {
    var ss = ids.map(function (id) { return S(id); }).filter(Boolean);
    if (ss.length > 100) { toast("Mỗi design chỉ tạo từ tối đa 100 user story.", true); return; }
    var title = ss.length === 1 ? ss[0].title : ss.length ? "Thiết kế cho " + ss.length + " user story" : "";
    var authors = (B.authors || []).slice();
    dialog("Tạo detail design", field("Tên tính năng", "design-title", title) +
      selectField("Người viết", "design-author", authors, authors.indexOf(U.name) >= 0 ? U.name : authors[0]) +
      '<p class="muted pm-small">Dự án: ' + esc(P().name) + "<br>Người duyệt: " + esc(P().default_reviewer) + "</p>" +
      (ss.length ? '<p class="muted pm-small">Nội dung và tiêu chí chấp nhận của ' + ss.length + " user story sẽ được điền vào design.</p>" : ""), footer("Tạo design"));
    modalAction("pm-confirm", async function () {
      var t = $("#pf-design-title").value.trim();
      if (!t) throw new Error("Nhập tên tính năng.");
      var r = await api("/api/designs", "POST", { title: t, project_id: P().id, project: P().name, author: $("#pf-design-author").value, story_ids: ids });
      state.dirty = false;
      location.href = "/d/" + encodeURIComponent(r.id);
    });
  }
  async function bulk(action, extra) {
    var ids = state.selected.slice();
    if (!ids.length) return;
    var body = Object.assign({ ids: ids, action: action }, extra || {});
    await api("/api/projects/" + P().id + "/stories", "PATCH", body);
    state.selected = [];
    await afterChange("Đã cập nhật " + ids.length + " user story.");
  }

  document.addEventListener("click", async function (e) {
    var remove = e.target.closest("[data-remove-ac]");
    if (remove) { remove.closest(".pm-criterion").remove(); state.dirty = true; return; }
    var b = e.target.closest("[data-pa]");
    if (!b || b.disabled) return;
    e.preventDefault();
    var act = b.getAttribute("data-pa"), arg = b.getAttribute("data-arg") || "";
    if (state.busy) return;
    state.busy = true;
    try {
      switch (act) {
        case "filter": state.filter = arg; render(); break;
        case "tab": if (confirmDiscard()) await navigate(arg); break;
        case "open-story": if (confirmDiscard()) await navigate("stories", arg); break;
        case "new-story":
          await navigate("stories");
          var q = $("#pm-quick"); if (q) q.focus();
          break;
        case "mode":
          state.mode = arg; state.focus = -1;
          try { localStorage.setItem("dd-story-view", arg); } catch (err) {}
          render(); break;
        case "quick-add": await quickAdd(); break;
        case "import": openImport(addStories); break;
        case "templates":
          dialog("Thêm user story từ mẫu", templates.map(function (t, i) {
            return '<label class="pm-choice"><input type="checkbox" value="' + i + '"><span><b>' + esc(t.title) + '</b><br><span class="muted pm-small">' + sentence(t) + "</span></span></label>";
          }).join(""), footer("Thêm story đã chọn"));
          modalAction("pm-confirm", async function () {
            var list = $$("#pm-dialog input:checked").map(function (x) { return copy(templates[Number(x.value)]); });
            if (!list.length) throw new Error("Chọn ít nhất một mẫu.");
            await addStories(list); closeDialog();
          });
          break;
        case "rename": {
          var rs = S(arg);
          dialog("Sửa tên user story", field("Tên story", "rename", rs.title, "text", 'maxlength="300"'), footer("Lưu"));
          modalAction("pm-confirm", async function () {
            await api("/api/stories/" + rs.id, "PATCH", { title: $("#pf-rename").value, revision: rs.revision });
            closeDialog(); await afterChange("Đã lưu tên story.");
          });
          break;
        }
        case "criteria": {
          var cs = S(arg);
          dialog("Tiêu chí chấp nhận · " + cs.code, cs.acceptance.length ? cs.acceptance.map(function (c, i) {
            return '<label class="pm-choice"><input type="checkbox" data-ci="' + i + '"' + (c.done ? " checked" : "") + (writable() ? "" : " disabled") + "><span>" + esc(c.text) + "</span></label>";
          }).join("") : '<p class="muted">Chưa có tiêu chí chấp nhận.</p>', writable() && cs.acceptance.length ? footer("Lưu") : "");
          if ($("#pm-confirm")) modalAction("pm-confirm", async function () {
            var ac = cs.acceptance.map(function (c, i) { return { text: c.text, done: $('#pm-dialog [data-ci="' + i + '"]').checked }; });
            await api("/api/stories/" + cs.id, "PATCH", { acceptance: ac, revision: cs.revision });
            closeDialog(); await afterChange("Đã lưu tiêu chí.");
          });
          break;
        }
        case "add-ac": {
          var acInput = $("#pm-new-ac");
          if (!acInput.value.trim()) { acInput.focus(); break; }
          $("#pm-criteria").insertAdjacentHTML("beforeend", criterion({ text: acInput.value.trim(), done: false }));
          acInput.value = ""; state.dirty = true; acInput.focus(); break;
        }
        case "save-story": await saveStory(); await afterChange("Đã lưu user story."); break;
        case "transition": await transition(state.storyId, arg); break;
        case "request-changes":
          dialog("Yêu cầu sửa user story", field("Nội dung cần sửa", "request", "", "textarea"), footer("Gửi yêu cầu"));
          modalAction("pm-confirm", async function () {
            var text = $("#pf-request").value.trim();
            if (!text) throw new Error("Nhập nội dung cần sửa.");
            var s = S();
            await api("/api/stories/" + s.id + "/transition", "POST", { status: "draft", comment: "Yêu cầu sửa: " + text, revision: s.revision });
            closeDialog(); await afterChange("Đã chuyển user story về nháp.");
          });
          break;
        case "comment": {
          var text = $("#pm-comment").value.trim();
          if (!text) throw new Error("Nhập nhận xét.");
          if (state.dirty) await saveStory();
          await api("/api/stories/" + state.storyId + "/comments", "POST", { body: text });
          await afterChange("Đã gửi nhận xét."); break;
        }
        case "link":
          if (state.dirty) { await saveStory(); await load(); }
          linkDialog([arg]); break;
        case "bulk-link": linkDialog(state.selected.slice()); break;
        case "design-links": {
          var d = D(arg);
          dialog("Chọn user story cho design", state.data.stories.length ? state.data.stories.map(function (s) {
            return '<label class="pm-choice"><input type="checkbox" value="' + esc(s.id) + '"' + (s.design_ids.indexOf(d.id) >= 0 ? " checked" : "") + "><span>" + esc(s.code + " · " + s.title) + "</span></label>";
          }).join("") : '<p class="muted">Dự án chưa có user story.</p>', footer("Lưu liên kết"));
          modalAction("pm-confirm", async function () {
            await api("/api/designs/" + d.id + "/stories", "PUT", { story_ids: $$("#pm-dialog input:checked").map(function (x) { return x.value; }) });
            closeDialog(); await afterChange("Đã cập nhật liên kết.");
          });
          break;
        }
        case "create-design":
          if (state.dirty) { await saveStory(); await load(); }
          createDesign(arg ? [arg] : []); break;
        case "bulk-design": createDesign(state.selected.slice()); break;
        case "clear": state.selected = []; refreshStories(); break;
        case "bulk":
          if (arg === "delete") {
            if (window.confirm("Xoá " + state.selected.length + " user story đã chọn? Detail design liên kết vẫn được giữ lại.")) await bulk("delete");
          } else await bulk("status", { status: arg });
          break;
        case "duplicate": {
          var original = S(arg);
          var data = state.dirty ? collectStory() : original;
          var created = await api("/api/projects/" + P().id + "/stories", "POST", {
            title: (data.title + " (bản sao)").slice(0, 300), as_role: data.as_role, want: data.want, benefit: data.benefit,
            priority: data.priority, acceptance: data.acceptance.map(function (c) { return { text: c.text, done: false }; })
          });
          if (state.dirty) await saveStory();
          state.dirty = false;
          await load(); await navigate("stories", created.story.id); toast("Đã nhân bản user story."); break;
        }
        case "delete-story":
          if (window.confirm("Xoá user story này? Detail design liên kết vẫn được giữ lại.")) {
            await api("/api/stories/" + arg, "DELETE");
            state.dirty = false; await navigate("stories"); await afterChange("Đã xoá user story.");
          }
          break;
        case "cancel-settings": state.dirty = false; render(); break;
        case "save-settings": {
          var values = Object.assign(collectForm("pm-project-form"), collectForm("pm-scope-form"));
          if (!values.lark_webhook_url) delete values.lark_webhook_url;
          await api("/api/projects/" + P().id, "PATCH", values);
          state.dirty = false; await afterChange("Đã lưu cài đặt dự án."); break;
        }
        case "archive":
          if (window.confirm("Lưu trữ dự án “" + P().name + "”? Bạn có thể khôi phục lại sau.")) {
            await api("/api/projects/" + arg + "/archive", "POST", {});
            state.dirty = false; await afterChange("Đã lưu trữ dự án.");
          }
          break;
        case "delete-project": await openDeleteProject(arg); break;
        case "open-doc": await openDoc(arg, "", ""); break;
        case "open-doc-ref": {
          var parts = arg.split("|");
          await openDoc(parts[0], "", parts[1] || "");
          break;
        }
        case "open-story": await navigate("stories", arg); break;
        case "new-doc": openNewDocDialog(); break;
        case "new-doc-version":
          if (state.docData && state.docData.document) openNewVersionDialog(state.docData.document);
          break;
        case "download-doc":
          if (state.docData && state.docData.document && state.docData.current_version) {
            var fn = state.docData.document.slug + "-" + state.docData.current_version.version_label + ".md";
            download(state.docData.current_version.body_md, fn, "text/markdown;charset=utf-8");
          }
          break;
        case "delete-doc":
          if (state.docData && state.docData.document && window.confirm("Xoá tài liệu “" + state.docData.document.title + "” và toàn bộ các phiên bản?")) {
            await api("/api/projects/" + encodeURIComponent(P().id) + "/documents/" + encodeURIComponent(arg), "DELETE");
            state.docId = ""; state.docVersion = ""; state.docData = null;
            await load(); toast("Đã xoá tài liệu.");
          }
          break;
        case "scroll-toc": {
          var targetEl = document.getElementById(arg);
          if (targetEl) targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
          break;
        }
        case "restore":
          await api("/api/projects/" + arg + "/restore", "POST", {});
          await afterChange("Đã khôi phục dự án."); break;
        case "wiz-template": {
          captureWizard();
          var w = state.wizard;
          if (arg === "blank") break;
          if ((w.goals || w.scope_in || w.scope_out) && !window.confirm("Thay thế mục tiêu và phạm vi hiện tại bằng nội dung mẫu?")) break;
          w.goals = arg === "mobile" ? "Giúp người dùng hoàn thành các tác vụ chính trên điện thoại." : "Giảm thao tác thủ công cho đội ngũ nội bộ.";
          w.scope_in = arg === "mobile" ? "Đăng nhập\nTìm kiếm nội dung\nThông báo" : "Đăng nhập\nQuản lý dữ liệu\nTìm kiếm và lọc";
          w.scope_out = arg === "mobile" ? "Chưa hỗ trợ chế độ ngoại tuyến." : "Chưa mở cho người dùng bên ngoài.";
          (arg === "mobile" ? [0, 1, 2] : [0, 3, 1]).forEach(function (i) {
            if (!w.stories.some(function (s) { return s.title === templates[i].title; })) w.stories.push(copy(templates[i]));
          });
          state.dirty = true; render(); break;
        }
        case "wiz-back": captureWizard(); state.wizard.step--; render(); break;
        case "wiz-next":
          captureWizard();
          if (!state.wizard.name.trim()) throw new Error("Nhập tên dự án để tiếp tục.");
          if (state.wizard.step === 2 && $("#pm-wiz-quick").value.trim()) wizardAdd();
          state.wizard.step++; render(); window.scrollTo(0, 0); break;
        case "wiz-add": wizardAdd(); break;
        case "wiz-remove": state.wizard.stories.splice(Number(arg), 1); render(); break;
        case "wiz-create": {
          var payload = copy(state.wizard); delete payload.step;
          if (!payload.lark_webhook_url) delete payload.lark_webhook_url;
          var result = await api("/api/projects", "POST", payload);
          state.dirty = false;
          location.href = projectUrl(result.project.id);
          break;
        }
      }
    } catch (err) { report(err); }
    finally { state.busy = false; }
  });

  document.addEventListener("input", function (e) {
    var t = e.target;
    if (t.hasAttribute("data-search")) {
      state[t.getAttribute("data-search")] = t.value;
      var sk = t.getAttribute("data-search");
      if (sk === "q") $("#pm-project-results").innerHTML = projectResults();
      else if (sk === "docFilter") { var dl = $("#pm-doc-list"); if (dl) dl.innerHTML = docListHtml(); }
      else { state.focus = -1; refreshStories(); }
      return;
    }
    if (t.closest("#pm-story-form,#pm-project-form,#pm-scope-form")) state.dirty = true;
    if (t.closest("#pm-story-form")) {
      var f = $("#pm-story-form");
      $("#pm-sentence").innerHTML = sentence({ as_role: f.elements.as_role.value, want: f.elements.want.value, benefit: f.elements.benefit.value });
    }
  });
  document.addEventListener("change", async function (e) {
    var t = e.target;
    try {
      if (t.hasAttribute("data-filter")) { state[t.getAttribute("data-filter")] = t.value; state.focus = -1; if (state.data) refreshStories(); else $("#pm-project-results").innerHTML = projectResults(); }
      else if (t.hasAttribute("data-archived")) { state.archived = t.checked; render(); }
      else if (t.hasAttribute("data-select")) {
        var id = t.getAttribute("data-select");
        state.selected = state.selected.filter(function (x) { return x !== id; });
        if (t.checked) state.selected.push(id);
        refreshStories();
      } else if (t.hasAttribute("data-select-all")) {
        var ids = filtered().map(function (s) { return s.id; });
        state.selected = t.checked ? Array.from(new Set(state.selected.concat(ids))) : state.selected.filter(function (x) { return ids.indexOf(x) < 0; });
        refreshStories();
      } else if (t.hasAttribute("data-story-change")) {
        var s = S(t.getAttribute("data-id"));
        try {
          if (t.getAttribute("data-story-change") === "priority") {
            await api("/api/stories/" + s.id, "PATCH", { priority: t.value, revision: s.revision });
            await afterChange("Đã đổi độ ưu tiên.");
          } else await transition(s.id, t.value);
        } catch (err) { report(err); render(); }
      } else if (t.hasAttribute("data-doc-version")) await openDoc(state.docId, t.value, "");
      else if (t.hasAttribute("data-bulk-priority") && t.value) await bulk("priority", { priority: t.value });
      else if (t.closest("#pm-story-form,#pm-project-form,#pm-scope-form")) state.dirty = true;
    } catch (err) { report(err); }
  });
  document.addEventListener("paste", function (e) {
    if (e.target.id !== "pm-quick" && e.target.id !== "pm-wiz-quick") return;
    var text = e.clipboardData ? e.clipboardData.getData("text") : "";
    if (lines(text).length < 2) return;
    e.preventDefault();
    var list = lines(text).map(parseStory);
    if (e.target.id === "pm-wiz-quick") {
      state.wizard.stories = state.wizard.stories.concat(list); state.dirty = true; render();
    } else {
      var pr = $("#pm-quick-priority").value;
      list.forEach(function (s) { s.priority = pr; });
      addStories(list).catch(report);
    }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && $("#pm-dialog")) { closeDialog(); return; }
    if (e.isComposing) return;
    var t = e.target;
    if ($("#pm-dialog")) {
      if (e.key === "Enter" && t.tagName === "INPUT" && $("#pm-confirm")) { e.preventDefault(); $("#pm-confirm").click(); }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      var save = $('[data-pa="save-story"]') || $('[data-pa="save-settings"]') || $('[data-pa="wiz-next"]');
      if (save) { e.preventDefault(); save.click(); }
      return;
    }
    if (e.key === "Enter" && t.id === "pm-quick") { e.preventDefault(); $('[data-pa="quick-add"]').click(); return; }
    if (e.key === "Enter" && t.id === "pm-wiz-quick") { e.preventDefault(); wizardAdd(); return; }
    if (e.key === "Enter" && t.id === "pm-new-ac") { e.preventDefault(); $('[data-pa="add-ac"]').click(); return; }
    if (t.matches("input,textarea,select,[contenteditable=true]") || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "/") { var search = $("#pm-search"); if (search) { e.preventDefault(); search.focus(); } return; }
    if (e.key.toLowerCase() === "n" && writable() && !state.storyId && (state.tab === "stories" || state.tab === "overview")) {
      e.preventDefault(); navigate("stories").then(function () { $("#pm-quick").focus(); }); return;
    }
    if (state.data && state.tab === "stories" && !state.storyId) {
      var a = filtered(); if (!a.length) return;
      if (["j", "k", "ArrowDown", "ArrowUp"].indexOf(e.key) >= 0) {
        e.preventDefault();
        state.focus = e.key === "j" || e.key === "ArrowDown" ? Math.min(a.length - 1, state.focus + 1) : Math.max(0, state.focus - 1);
        refreshStories();
        var row = $('[data-row="' + state.focus + '"]'); if (row) row.scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter" && state.focus >= 0 && !t.matches("button,a")) {
        e.preventDefault(); navigate("stories", a[state.focus].id).catch(report);
      } else if (e.key.toLowerCase() === "x" && state.focus >= 0 && writable()) {
        var id = a[state.focus].id;
        state.selected = state.selected.indexOf(id) >= 0 ? state.selected.filter(function (x) { return x !== id; }) : state.selected.concat([id]);
        refreshStories();
      } else if (e.key === "Escape") { state.selected = []; refreshStories(); }
    }
  });
  var dragged = null;
  document.addEventListener("dragstart", function (e) {
    var c = e.target.closest && e.target.closest("[data-drag]");
    if (c) { dragged = c.getAttribute("data-drag"); e.dataTransfer.setData("text/plain", dragged); }
  });
  document.addEventListener("dragover", function (e) { if (dragged && e.target.closest("[data-drop]")) e.preventDefault(); });
  document.addEventListener("drop", function (e) {
    var c = e.target.closest("[data-drop]");
    if (!c || !dragged) return;
    e.preventDefault();
    var id = dragged; dragged = null;
    if (S(id).status !== c.getAttribute("data-drop")) transition(id, c.getAttribute("data-drop")).catch(report);
  });
  document.addEventListener("dragend", function () { dragged = null; });
  window.addEventListener("beforeunload", function (e) { if (state.dirty) { e.preventDefault(); e.returnValue = ""; } });
  window.addEventListener("popstate", function () { state.dirty = false; readHash(); load().catch(report); });
  readHash();
  load().catch(function (e) { app.innerHTML = '<div class="alert err">' + esc(e.message) + "</div>"; });


  function initDesignPanel() {
    var panel = document.createElement("section");
    panel.className = "card pm-pad pm-design-panel";
    panel.id = "pm-design-stories";
    var main = document.querySelector("main");
    if (!main) return;
    panel.classList.add("wrap"); main.insertAdjacentElement("afterend", panel);

    async function refresh() {
      try {
        var data = await api("/api/designs/" + encodeURIComponent(B.id) + "/stories");
        var project = (B.projectDetails || []).find(function (p) { return p.id === data.project_id; });
        var editable = !restricted && project && !project.archived;
        panel.innerHTML = '<div class="pm-row"><h2>User story liên kết (' + data.linked.length + ')</h2><span class="pm-spacer"></span>' +
          (project ? '<a class="btn small no-print" href="/projects/' + encodeURIComponent(project.id) + '#stories">' + esc(project.name) + "</a>" : "") +
          (editable && document.body.getAttribute("data-page") !== "print" ? '<button type="button" class="btn small no-print" id="pm-edit-design-links">Chọn user story</button>' : "") + "</div>" +
          (data.linked.length ? "<ul>" + data.linked.map(function (s) {
            return '<li><a href="/projects/' + encodeURIComponent(s.project_id) + "#story=" + encodeURIComponent(s.id) + '">US-' + s.number + " · " + esc(s.title) + "</a> " + badge(s.status) + "</li>";
          }).join("") + "</ul>" : '<p class="muted pm-small">Chưa liên kết user story.</p>');
        var edit = panel.querySelector("#pm-edit-design-links");
        if (edit) edit.onclick = function () {
          var linked = data.linked.map(function (s) { return s.id; });
          var d = dialog("Chọn user story cho design", data.stories.length ? data.stories.map(function (s) {
            return '<label class="pm-choice"><input type="checkbox" value="' + esc(s.id) + '"' + (linked.indexOf(s.id) >= 0 ? " checked" : "") + "><span>US-" + s.number + " · " + esc(s.title) + "</span></label>";
          }).join("") : '<p class="muted">Dự án chưa có user story.</p>',
            '<button type="button" class="btn" data-close>Huỷ</button><button type="button" class="btn primary" id="pm-save-design-links">Lưu liên kết</button>');
          d.querySelector("#pm-save-design-links").onclick = async function () {
            var btn = this; btn.disabled = true;
            try {
              await api("/api/designs/" + encodeURIComponent(B.id) + "/stories", "PUT", { story_ids: $$("#pm-dialog input:checked").map(function (x) { return x.value; }) });
              closeDialog(); await refresh(); toast("Đã cập nhật liên kết.");
            } catch (e) { btn.disabled = false; report(e); }
          };
        };
      } catch (e) {
        panel.innerHTML = '<p class="muted">Không tải được user story liên kết: ' + esc(e.message) + "</p>";
      }
    }
    refresh();
    // Cập nhật khi design chuyển sang dự án khác sau khi lưu.
    var last = "";
    setInterval(function () {
      var sel = document.querySelector('[data-path="project"]');
      if (sel && last && sel.value !== last) setTimeout(refresh, 1500);
      if (sel) last = sel.value;
    }, 2000);
  }

})();
