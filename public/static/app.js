/* Detail Design app — client */
(function () {
  "use strict";
  var BOOT = window.__BOOT__ || {};
  var PAGE = document.body.getAttribute("data-page");
  var PROJECTS = BOOT.projects || [];
  var AUTHORS = BOOT.authors || [];
  var USER = BOOT.user || null; // người đang đăng nhập (Cloudflare Access)
  function signedInField(label) {
    return '<label class="name-label">' + esc(label) + '</label><div class="signed-in" title="' + esc(USER.email) + '">' + esc(USER.name) + (USER.name !== USER.email ? ' <span class="muted">(' + esc(USER.email) + ')</span>' : '') + '</div>';
  }
  var STATUS = { draft: "Nháp", review: "Chờ review", changes: "Cần sửa", approved: "Đã duyệt" };
  var SECTIONS = [
    ["general", "Chung"], ["meta", "Thông tin chung"], ["s1", "1. Mục đích"], ["s2", "2. Phạm vi ảnh hưởng"],
    ["s3", "3. Logic tổng quan"], ["s4", "4. Thiết kế bảng DB"], ["s5", "5. Kiểm thử"], ["s6", "6. Câu hỏi mở"]
  ];
  var KIND = { comment: "Nhận xét", request_changes: "Yêu cầu sửa", approve: "Đã duyệt" };

  // ---------- utils ----------
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function fmtTime(iso) {
    if (!iso) return "";
    return new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Saigon", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) ;
  }
  function fmtShort(iso) {
    if (!iso) return "";
    var p = {};
    new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Saigon", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso)).forEach(function (x) { p[x.type] = x.value; });
    return p.day + "/" + p.month + " " + p.hour + ":" + p.minute;
  }
  function fmtDate(iso) {
    if (!iso) return "";
    return new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Saigon", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));
  }
  function badge(st) { return '<span class="badge ' + esc(st) + '">' + esc(STATUS[st] || st) + "</span>"; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function api(path, opts) {
    opts = opts || {};
    var init = { method: opts.method || "GET", credentials: "same-origin", headers: {} };
    if (opts.body !== undefined) { init.headers["content-type"] = "application/json"; init.body = JSON.stringify(opts.body); }
    return fetch(path, init).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) { var e = new Error(data.error || ("Lỗi " + r.status)); e.status = r.status; e.data = data; throw e; }
        return data;
      });
    });
  }
  function inlineMd(s) {
    return esc(s).replace(/\u0060([^\u0060]+)\u0060/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  }
  function filled(s) { return typeof s === "string" && s.trim() !== "" && s.trim() !== "..."; }

  // autosize textareas
  function autosize(t) { t.style.height = "auto"; t.style.height = (t.scrollHeight + 2) + "px"; }
  document.addEventListener("input", function (e) { if (e.target && e.target.tagName === "TEXTAREA") autosize(e.target); });
  function autosizeAll(root) { $$("textarea", root).forEach(autosize); }
  window.addEventListener("resize", function () { autosizeAll(document); });


  // ---------- modal ----------
  function modal(opts) {
    return new Promise(function (resolve) {
      var bg = document.createElement("div");
      bg.className = "modal-bg";
      bg.innerHTML = '<div class="modal" role="dialog" aria-modal="true"><h3>' + esc(opts.title) + "</h3>" + (opts.html || "") +
        '<div class="row"><button type="button" class="btn" data-x="cancel">Huỷ</button><button type="button" class="btn ' + (opts.danger ? "danger" : "primary") + '" data-x="ok">' + esc(opts.ok || "OK") + "</button></div></div>";
      document.body.appendChild(bg);
      var first = $("input, textarea", bg); if (first) first.focus();
      function close(val) { bg.remove(); resolve(val); }
      bg.addEventListener("click", function (e) {
        if (e.target === bg || e.target.getAttribute("data-x") === "cancel") return close(null);
        if (e.target.getAttribute("data-x") === "ok") {
          var val = opts.collect ? opts.collect(bg) : true;
          if (opts.validate && !opts.validate(val, bg)) return;
          close(val);
        }
      });
      bg.addEventListener("keydown", function (e) {
        if (e.key === "Escape") close(null);
        if (e.key === "Enter" && e.target.tagName === "INPUT") {
          e.preventDefault();
          var val = opts.collect ? opts.collect(bg) : true;
          if (opts.validate && !opts.validate(val, bg)) return;
          close(val);
        }
      });
    });
  }

  // ================= LIST =================
  if (PAGE === "list") {
    var qs0 = new URLSearchParams(location.search);
    var filter = qs0.get("status") || "";
    var pfilter = qs0.get("project") || "";
    var afilter = qs0.get("author") || "";
    var page = Math.max(parseInt(qs0.get("page") || "", 10) || 1, 1);
    var PAGE_SIZE = 20;
    var all = [];
    var meta = { page: 1, pages: 1, total: 0, page_size: PAGE_SIZE, counts: null, authors: [], has_no_project: false, has_no_author: false };
    var loadSeq = 0;
    var WIDE_MQ = window.matchMedia("(min-width: 1280px)");
    if (WIDE_MQ.addEventListener) WIDE_MQ.addEventListener("change", function () { if (all.length) renderList(); });
    function syncUrl() {
      var q = [];
      if (filter) q.push("status=" + encodeURIComponent(filter));
      if (pfilter) q.push("project=" + encodeURIComponent(pfilter));
      if (afilter) q.push("author=" + encodeURIComponent(afilter));
      if (page > 1) q.push("page=" + page);
      history.replaceState(null, "", "/designs" + (q.length ? "?" + q.join("&") : ""));
    }
    function renderFilters() {
      var items = [["", "Tất cả"], ["draft", "Nháp"], ["review", "Chờ review"], ["changes", "Cần sửa"], ["approved", "Đã duyệt"]];
      var counts = meta.counts;
      $("#filters").innerHTML = items.map(function (it) {
        var n = counts ? (counts[it[0]] || 0) : all.filter(function (d) { return !it[0] || d.status === it[0]; }).length;
        return '<button type="button" data-st="' + it[0] + '" class="' + (filter === it[0] ? "on" : "") + '">' + it[1] + " (" + n + ")</button>";
      }).join("") + '<label class="proj-filter">Dự án <select class="inp plain" id="project-filter"><option value="">Tất cả dự án</option>' +
        PROJECTS.map(function (p) { return '<option value="' + esc(p) + '"' + (pfilter === p ? " selected" : "") + ">" + esc(p) + "</option>"; }).join("") +
        (meta.has_no_project || pfilter === "__none" ? '<option value="__none"' + (pfilter === "__none" ? " selected" : "") + ">(Chưa chọn dự án)</option>" : "") +
        "</select></label>" + (function () {
          var opts = [];
          AUTHORS.concat(meta.authors || []).forEach(function (a) { if (a && opts.indexOf(a) < 0) opts.push(a); });
          if (afilter && afilter !== "__none" && opts.indexOf(afilter) < 0) opts.push(afilter);
          return '<label class="proj-filter">Người viết <select class="inp plain" id="author-filter"><option value="">Tất cả người viết</option>' +
            opts.map(function (a) { return '<option value="' + esc(a) + '"' + (afilter === a ? " selected" : "") + ">" + esc(a) + "</option>"; }).join("") +
            (meta.has_no_author || afilter === "__none" ? '<option value="__none"' + (afilter === "__none" ? " selected" : "") + ">(Chưa có người viết)</option>" : "") +
            "</select></label>";
        })();
    }
    function pagerHtml() {
      var pages = meta.pages || 1, cur = meta.page || 1, size = meta.page_size || PAGE_SIZE, total = meta.total || 0;
      if (!total) return "";
      var from = (cur - 1) * size + 1, to = Math.min(total, cur * size);
      var nums = [];
      for (var i = 1; i <= pages; i++) {
        if (i === 1 || i === pages || Math.abs(i - cur) <= 1) nums.push(i);
        else if (nums[nums.length - 1] !== "…") nums.push("…");
      }
      return '<nav class="pager" aria-label="Phân trang"><span class="pager-info">' + from + "–" + to + " / " + total + " design</span>" +
        (pages > 1 ? '<div class="pager-btns"><button type="button" class="btn small" data-pg="' + (cur - 1) + '"' + (cur <= 1 ? " disabled" : "") + ' aria-label="Trang trước">‹ Trước</button>' +
        nums.map(function (n) { return n === "…" ? '<span class="pager-gap">…</span>' : '<button type="button" class="btn small pg-num' + (n === cur ? " on" : "") + '" data-pg="' + n + '"' + (n === cur ? ' aria-current="page"' : "") + ">" + n + "</button>"; }).join("") +
        '<span class="pager-cur">Trang ' + cur + "/" + pages + "</span>" +
        '<button type="button" class="btn small" data-pg="' + (cur + 1) + '"' + (cur >= pages ? " disabled" : "") + ' aria-label="Trang sau">Sau ›</button></div>' : "") + "</nav>";
    }
    function renderList() {
      var rows = all;
      var wideCols = WIDE_MQ.matches;
      var sttBase = ((meta.page || 1) - 1) * (meta.page_size || PAGE_SIZE);
      var pager = pagerHtml();
      if (!rows.length) { $("#list").innerHTML = '<div class="empty">' + ((meta.counts && meta.counts[""]) || filter || pfilter || afilter ? "Không có design nào khớp bộ lọc." : 'Chưa có design nào. Bấm "+ Tạo design mới" để bắt đầu.') + "</div>"; $("#pager").innerHTML = ""; return; }
      $("#list").innerHTML = '<div class="list-table"><table class="design-list"><colgroup><col class="c-stt"><col class="c-feat">' + (wideCols ? '<col class="c-proj"><col class="c-author">' : "") + '<col class="c-st"><col class="c-upd"><col class="c-act"></colgroup><thead><tr><th class="stt">STT</th><th>Tên tính năng</th>' + (wideCols ? '<th class="proj">Dự án</th><th class="author">Người viết</th>' : "") + '<th>Trạng thái</th><th>Cập nhật</th><th class="act"><span class="vh">Thao tác</span></th></tr></thead><tbody>' +
        rows.map(function (d, i) {
          var id = esc(d.id);
          var meta = [];
          meta.push('<span class="m-proj">' + (d.project ? esc(d.project) : "Chưa chọn dự án") + "</span>");
          if (d.jira) meta.push('<code class="jira-chip">' + esc(d.jira) + "</code>");
          meta.push('<span class="m-author">' + esc(d.author || "Chưa có người viết") + "</span>");
          if (d.latest_version) meta.push('<span class="m-ver">v' + esc(d.latest_version) + "</span>");
          if (d.has_draft) meta.push('<span class="m-draft" title="Có bản nháp chưa lưu thành phiên bản">có nháp</span>');
          return '<tr class="drow" data-href="/d/' + id + '"><td class="stt">' + (sttBase + i + 1) + "</td>" +
            '<td class="feat"><a class="feat-title" href="/d/' + id + '">' + esc(d.title || "(Chưa đặt tên)") + "</a>" +
            '<div class="feat-meta">' + meta.join("") + "</div></td>" +
            (wideCols ? '<td class="proj">' + (d.project ? esc(d.project) : '<span class="muted">—</span>') + "</td>" +
            '<td class="author">' + (d.author ? esc(d.author) : '<span class="muted">—</span>') + "</td>" : "") +
            '<td class="st">' + badge(d.status) + "</td>" +
            '<td class="upd" title="' + esc(fmtTime(d.updated_at)) + '">' + esc(fmtShort(d.updated_at)) + "</td>" +
            '<td class="act"><a class="btn small" href="/d/' + id + '/review">Review</a></td></tr>';
        }).join("") + "</tbody></table></div>" +
        '<div class="list-cards">' + rows.map(function (d, i) {
          return '<div class="dcard"><div class="dcard-top"><span class="dcard-name"><span class="dcard-stt">' + (sttBase + i + 1) + '</span><a class="dcard-title" href="/d/' + esc(d.id) + '">' + esc(d.title || "(Chưa đặt tên)") + "</a></span>" + badge(d.status) + "</div>" +
            (d.has_draft ? '<div class="muted dcard-draft">Có bản nháp chưa lưu thành phiên bản</div>' : "") +
            '<dl class="dcard-meta"><div><dt>Dự án</dt><dd>' + (d.project ? esc(d.project) : "—") + "</dd></div>" +
            "<div><dt>Jira</dt><dd>" + (d.jira ? "<code>" + esc(d.jira) + "</code>" : "—") + "</dd></div>" +
            "<div><dt>Người viết</dt><dd>" + esc(d.author || "—") + "</dd></div>" +
            "<div><dt>Phiên bản</dt><dd>" + (d.latest_version ? "v" + d.latest_version : "—") + "</dd></div>" +
            '<div class="wide"><dt>Cập nhật</dt><dd>' + esc(fmtTime(d.updated_at)) + "</dd></div></dl>" +
            '<div class="dcard-actions"><a class="btn small" href="/d/' + esc(d.id) + '">Mở</a> <a class="btn small" href="/d/' + esc(d.id) + '/review">Review</a></div></div>';
        }).join("") + "</div>";
      $("#pager").innerHTML = pager;
    }
    function loadList() {
      var seq = ++loadSeq;
      var q = ["page=" + page, "page_size=" + PAGE_SIZE];
      if (filter) q.push("status=" + encodeURIComponent(filter));
      if (pfilter) q.push("project=" + encodeURIComponent(pfilter));
      if (afilter) q.push("author=" + encodeURIComponent(afilter));
      return api("/api/designs?" + q.join("&")).then(function (r) {
        if (seq !== loadSeq) return;
        all = r.designs || [];
        meta = { page: r.page || 1, pages: r.pages || 1, total: r.total || 0, page_size: r.page_size || PAGE_SIZE, counts: r.counts || null, authors: r.authors || [], has_no_project: !!r.has_no_project, has_no_author: !!r.has_no_author };
        page = meta.page;
        syncUrl(); renderFilters(); renderList();
      }).catch(function (e) { $("#list").innerHTML = '<div class="empty">' + esc(e.message) + "</div>"; });
    }
    $("#filters").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      filter = b.getAttribute("data-st");
      page = 1;
      loadList();
    });
    $("#filters").addEventListener("change", function (e) {
      if (e.target.id === "author-filter") { afilter = e.target.value; page = 1; loadList(); return; }
      if (e.target.id !== "project-filter") return;
      pfilter = e.target.value;
      page = 1;
      loadList();
    });
    document.addEventListener("click", function (e) {
      var b = e.target.closest("#pager button[data-pg]"); if (!b || b.disabled) return;
      var n = parseInt(b.getAttribute("data-pg"), 10);
      if (!n || n === page) return;
      page = n;
      loadList().then(function () { var l = $("#list"); if (l && l.scrollIntoView) l.scrollIntoView({ block: "start" }); });
    });
    $("#list").addEventListener("click", function (e) {
      if (e.target.closest("a, button, input, select, textarea")) return;
      if (window.getSelection && String(window.getSelection())) return;
      var tr = e.target.closest("tr.drow[data-href]");
      if (!tr) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey) { window.open(tr.getAttribute("data-href"), "_blank"); return; }
      location.href = tr.getAttribute("data-href");
    });
    var JIRA_FORM_RE = /^[A-Z][A-Z0-9]+-\d+$/;
    if ($("#new-design")) $("#new-design").addEventListener("click", function () {
      var titleAuto = false, lookupSeq = 0;
      modal({
        title: "Tạo design mới", ok: "Tạo",
        html: '<label for="m-jira">Mã Jira <span class="muted">(tuỳ chọn)</span></label><input class="inp plain mono" id="m-jira" placeholder="JUUS-123" autocomplete="off" autocapitalize="characters" spellcheck="false">' +
          '<div class="jira-info" id="m-jira-info"></div><div class="field-err" id="m-err-jira" hidden></div>' +
          '<label for="m-title">Tên tính năng</label><input class="inp plain" id="m-title" placeholder="VD: Tự động duyệt deposit testnet">' +
          '<div class="field-err" id="m-err-title" hidden></div>' +
          '<label for="m-project">Dự án <span class="req">*</span></label><select class="inp plain" id="m-project" required><option value="">— Chọn dự án —</option>' +
          PROJECTS.filter(function (p) { return !(BOOT.projectDetails || []).some(function (d) { return d.name === p && d.archived; }); }).map(function (p) { return '<option value="' + esc(p) + '">' + esc(p) + "</option>"; }).join("") + "</select>" +
          '<div class="field-err" id="m-err-project" hidden></div>' +
          '<label for="m-author">Người viết <span class="req">*</span></label><select class="inp plain" id="m-author" required><option value="">— Chọn người viết —</option>' +
          AUTHORS.map(function (a) { return '<option value="' + esc(a) + '">' + esc(a) + "</option>"; }).join("") + "</select>" +
          '<div class="field-err" id="m-err-author" hidden></div>',
        collect: function (bg) { return { project: $("#m-project", bg).value, title: $("#m-title", bg).value.trim(), jira: $("#m-jira", bg).value.trim().toUpperCase(), author: $("#m-author", bg).value }; },
        validate: function (v, bg) {
          var bad = null;
          function show(id, msg) { var e = $("#" + id, bg); e.textContent = msg || ""; e.hidden = !msg; }
          show("m-err-jira", ""); show("m-err-project", ""); show("m-err-author", "");
          if (v.jira && !JIRA_FORM_RE.test(v.jira)) { show("m-err-jira", "Mã Jira không đúng dạng (VD: JUUS-123)."); bad = bad || "#m-jira"; }
          if (!v.project) { show("m-err-project", "Vui lòng chọn Dự án."); bad = bad || "#m-project"; }
          if (!v.author) { show("m-err-author", "Vui lòng chọn Người viết."); bad = bad || "#m-author"; }
          if (bad) { $(bad, bg).focus(); return false; }
          return true;
        }
      }).then(function (v) {
        if (!v) return;
        api("/api/designs", { method: "POST", body: v }).then(function (r) { location.href = "/d/" + r.id; }).catch(function (e) { alert(e.message); });
      });
      var bg = $$(".modal-bg").pop();
      if (!bg) return;
      var ji = $("#m-jira", bg), ti = $("#m-title", bg), info = $("#m-jira-info", bg);
      $("#m-jira", bg).focus();
      function lookup() {
        var key = ji.value.trim().toUpperCase(), seq = ++lookupSeq;
        $("#m-err-jira", bg).hidden = true;
        if (!key) { info.innerHTML = ""; return; }
        if (!JIRA_FORM_RE.test(key)) { info.innerHTML = '<span class="jira-warn">⚠ Mã Jira không đúng dạng (VD: JUUS-123).</span>'; return; }
        if (!JIRA_ON) return;
        info.innerHTML = '<span class="muted">Đang tra Jira…</span>';
        api("/api/jira/" + encodeURIComponent(key)).then(function (r) {
          if (seq !== lookupSeq) return;
          if (!r.ok) { info.innerHTML = '<span class="jira-warn">⚠ ' + esc(r.warning || "Không tra được Jira.") + "</span>"; return; }
          var issue = r.issue, canFill = !ti.value.trim() || titleAuto;
          if (canFill && issue.summary) { ti.value = issue.summary; titleAuto = true; }
          info.innerHTML = '<span class="jira-ok"><a href="' + esc(issue.url) + '" target="_blank" rel="noopener"><code>' + esc(issue.key) + "</code> " + esc(issue.summary) + '</a>' +
            (issue.status ? ' · <span class="badge draft">' + esc(issue.status) + "</span>" : "") +
            (canFill && issue.summary ? ' · <span class="muted">Đã điền vào Tên tính năng</span>' : "") + "</span>";
        }).catch(function () { if (seq === lookupSeq) info.innerHTML = ""; });
      }
      var lt = null;
      ji.addEventListener("input", function () {
        var up = ji.value.toUpperCase();
        if (up !== ji.value) { var pos = ji.selectionStart; ji.value = up; try { ji.setSelectionRange(pos, pos); } catch (e) {} }
        clearTimeout(lt); lt = setTimeout(lookup, 450);
      });
      ji.addEventListener("blur", function () { clearTimeout(lt); lookup(); });
      ti.addEventListener("input", function () { titleAuto = false; });
    });
    loadList();
  }

  // ================= Mermaid =================
  var MERMAID_CDN = "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js";
  var mermaidLoading = null, mermaidSeq = 0;
  function loadMermaid() {
    if (window.mermaid) return Promise.resolve(window.mermaid);
    if (mermaidLoading) return mermaidLoading;
    mermaidLoading = new Promise(function (resolve, reject) {
      var sc = document.createElement("script");
      sc.src = MERMAID_CDN; sc.async = true;
      sc.onload = function () {
        try { window.mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: "neutral" }); resolve(window.mermaid); }
        catch (e) { reject(e); }
      };
      sc.onerror = function () { mermaidLoading = null; reject(new Error("Không tải được thư viện mermaid (CDN)")); };
      document.head.appendChild(sc);
    });
    return mermaidLoading;
  }
  function drawMermaid(target, src) {
    if (!target) return Promise.resolve(false);
    src = (src || "").trim();
    if (!src) { target.innerHTML = '<p class="muted" style="margin:0">Chưa có sơ đồ.</p>'; return Promise.resolve(false); }
    target.setAttribute("data-src", src);
    var id = "dd-mmd-" + (++mermaidSeq);
    return loadMermaid().then(function (m) {
      return m.parse(src, { suppressErrors: true }).then(function (ok) {
        if (ok === false) throw new Error("Sai cú pháp mermaid");
        return m.render(id, src);
      });
    }).then(function (res) {
      if (target.getAttribute("data-src") !== src) return false;
      target.innerHTML = '<div class="mermaid-svg">' + res.svg + "</div>";
      target.classList.remove("mermaid-failed");
      return true;
    }).catch(function (e) {
      var bad = document.getElementById("d" + id); if (bad) bad.remove();
      if (target.getAttribute("data-src") !== src) return false;
      var msg = String((e && (e.str || e.message)) || e).split("\n").slice(0, 6).join("\n");
      target.classList.add("mermaid-failed");
      target.innerHTML = '<div class="alert err" style="margin:0 0 8px"><strong>Không vẽ được sơ đồ:</strong> ' + esc(msg) + '</div><pre class="mermaid-src">' + esc(src) + "</pre>";
      return false;
    });
  }
  function renderMermaidIn(root) {
    return Promise.all($$(".mermaid-diagram", root || document).map(function (el) { return drawMermaid(el, el.getAttribute("data-src") || ""); }));
  }
  var previewTimer = null;
  function updateEditorPreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(function () { var t = $('[data-path="s3.diagram"]'); drawMermaid($("#mermaid-preview"), t ? t.value : ""); }, 350);
  }

  // ================= Jira =================
  var JIRA_ON = !!BOOT.jira;
  var jiraTimer = null, jiraSeq = 0;
  function jiraLookup(key, box) {
    if (!JIRA_ON || !box) return;
    key = (key || "").trim().toUpperCase();
    var seq = ++jiraSeq;
    if (!key) { box.innerHTML = ""; return; }
    if (!/^[A-Z][A-Z0-9]+-\d+$/.test(key)) { box.innerHTML = '<span class="jira-warn">⚠ Mã Jira không đúng dạng (VD: JUUS-123). Vẫn lưu được.</span>'; return; }
    box.innerHTML = '<span class="muted">Đang tra Jira…</span>';
    api("/api/jira/" + encodeURIComponent(key)).then(function (r) {
      if (seq !== jiraSeq) return;
      if (!r.ok) { box.innerHTML = '<span class="jira-warn">⚠ ' + esc(r.warning || "Không tra được Jira.") + " Vẫn lưu được.</span>"; return; }
      var i = r.issue;
      box.innerHTML = '<span class="jira-ok"><a href="' + esc(i.url) + '" target="_blank" rel="noopener"><code>' + esc(i.key) + "</code> " + esc(i.summary) + '</a>' +
        (i.status ? ' · <span class="badge draft">' + esc(i.status) + "</span>" : "") +
        ' · <span class="muted">Phụ trách: ' + esc(i.assignee || "Chưa giao") + "</span></span>";
    }).catch(function (e) { if (seq === jiraSeq) box.innerHTML = '<span class="jira-warn">⚠ Không tra được Jira (' + esc(e.message) + "). Vẫn lưu được.</span>"; });
  }
  function scheduleJira(key, box) { clearTimeout(jiraTimer); jiraTimer = setTimeout(function () { jiraLookup(key, box); }, 500); }

  // ================= shared content rendering (read-only) =================
  function ro(s, cls) {
    var empty = !filled(s);
    return '<span class="ro' + (empty ? " empty-val" : "") + (cls ? " " + cls : "") + '">' + (empty ? "—" : inlineMd(s)) + "</span>";
  }
  function roTable(headers, rows, cls) {
    return '<div class="tbl"><div class="tbl-scroll' + (cls ? " " + cls : "") + '"><table><thead><tr>' + headers.map(function (h) { return "<th>" + esc(h) + "</th>"; }).join("") + "</tr></thead><tbody>" +
      (rows.length ? rows.map(function (r) { return "<tr>" + r.map(function (c, i) { return '<td class="ro-cell' + (i === 0 ? "" : "") + '">' + c + "</td>"; }).join("") + "</tr>"; }).join("") : '<tr><td colspan="' + headers.length + '" class="muted">—</td></tr>') +
      "</tbody></table></div></div>";
  }
  function statusMd(st) { return ({ draft: "Draft", review: "Reviewing", changes: "Cần sửa", approved: "Approved" })[st] || st; }
  // Render một phiên bản ở chế độ chỉ đọc. commentsBySec: map section -> html
  function renderDoc(c, design, versions, upTo, commentsBySec) {
    commentsBySec = commentsBySec || {};
    var cb = function (k) { return commentsBySec[k] || ""; };
    var h = '<article class="doc rv">';
    h += '<header class="doc-head"><h1>Detail Design: ' + (filled(c.title) ? esc(c.title) : '<span class="ph">&lt;Tên tính năng&gt;</span>') + "</h1></header>";
    h += '<p class="callout">Điền trước khi code, review xong mới mở MR. Mục nào không áp dụng ghi <code>N/A</code> kèm lý do.</p>';
    h += roTable(["Trường", "Giá trị"], [
      ["Dự án", c.project ? esc(c.project) : '<span class="muted">—</span>'],
      ["Mã Jira", (c.jira ? "<code>" + esc(c.jira) + "</code>" : "—") + (JIRA_ON && c.jira ? '<div class="jira-info" id="jira-info-ro"></div>' : "")],
      ["Người viết", esc(c.author || "@") + " / Người duyệt: " + esc(reviewerOf(c))],
      ["Trạng thái", badge(design.status) + ' <span class="muted">(' + esc(statusMd(design.status)) + ")</span>"]
    ]);
    var vs = versions.filter(function (v) { return !upTo || v.version <= upTo; });
    h += roTable(["Phiên bản", "Ngày", "Người sửa", "Thay đổi", "Lý do"], vs.map(function (v) { return [v.version + ".0", esc(fmtDate(v.created_at)), esc(v.author), v.version === 1 ? "Tạo mới" : "Cập nhật", esc(v.note)]; }));
    h += cb("meta");
    h += '<hr class="sep">';
    h += '<section><h2><span class="num">1.</span> <span>Mục đích</span></h2><ul>' +
      "<li>Giải quyết vấn đề gì (1–3 câu): " + ro(c.s1.problem) + "</li>" +
      "<li>Không làm: " + ro(c.s1.notDoing) + "</li>" +
      '<li>Tiêu chí nghiệm thu:<ul class="tasks">' + (c.s1.acceptance.filter(function (a) { return filled(a.text); }).map(function (a) { return '<li><span class="box' + (a.done ? " on" : "") + '"></span><span class="task-body">' + inlineMd(a.text) + "</span></li>"; }).join("") || '<li class="muted">—</li>') + "</ul></li></ul>" + cb("s1") + "</section>";
    h += '<section><h2><span class="num">2.</span> <span>Phạm vi ảnh hưởng</span></h2>' + roTable(["Phần", "Ảnh hưởng", "Ghi chú"], c.s2.map(function (r) { return [esc(r.part), inlineMd(r.impact), inlineMd(r.note)]; })) + cb("s2") + "</section>";
    h += '<section><h2><span class="num">3.</span> <span>Logic tổng quan</span></h2><p class="subhead">Luồng chính</p><ol class="steps">' +
      (c.s3.steps.filter(filled).map(function (s) { return "<li>" + inlineMd(s) + "</li>"; }).join("") || '<li class="muted">—</li>') + "</ol>" +
      "<p><strong>Quy tắc nghiệp vụ:</strong> " + (filled(c.s3.rules) ? inlineMd(c.s3.rules) : '<span class="muted">—</span>') + "</p>" +
      '<p class="subhead">Trường hợp biên và lỗi</p>' + roTable(["Tình huống", "Xử lý", "Thông báo / mã lỗi"], c.s3.edges.map(function (r) { return [esc(r.situation), inlineMd(r.handling), inlineMd(r.message)]; }));
    if (filled(c.s3.diagram)) h += '<p class="subhead">Sơ đồ (tuỳ chọn)</p><div class="mermaid-diagram" data-src="' + esc(c.s3.diagram) + '"><p class="muted" style="margin:0">Đang vẽ sơ đồ…</p></div>' +
        '<details class="mermaid-source no-print"><summary>Xem mã nguồn mermaid</summary><pre>' + esc(c.s3.diagram) + "</pre></details>";
    h += cb("s3") + "</section>";
    h += '<section><h2><span class="num">4.</span> <span>Thiết kế bảng DB</span></h2>';
    if (c.s4.na) h += "<p><code>N/A</code> — " + ro(c.s4.naReason) + "</p>";
    else c.s4.tables.forEach(function (t) {
      h += "<h3>Bảng <code>" + esc(t.name || "<table>") + "</code> (" + esc(t.kind || "mới / sửa") + ")</h3>" +
        roTable(["Cột", "Ý nghĩa", "Kiểu", "Null", "Mặc định", "Ghi chú"], t.columns.map(function (k) { return [k.col ? "<code>" + esc(k.col) + "</code>" : "", inlineMd(k.meaning), esc(k.type), esc(k.nullable), k.def ? "<code>" + esc(k.def) + "</code>" : "", inlineMd(k.note)]; }), "hint") +
        "<ul><li>Index / unique: " + ro(t.index) + "</li><li>Quan hệ (FK): " + ro(t.fk) + "</li><li>Migration: tương thích ngược? cần backfill? cách rollback? " + ro(t.migration) + "</li></ul>";
    });
    h += cb("s4") + "</section>";
    h += '<section><h2><span class="num">5.</span> <span>Kiểm thử</span></h2>' + (c.s5na ? "<p><code>N/A</code> — " + ro(c.s5naReason) + "</p>" : '<ul class="tasks">' + c.s5.map(function (t) { return '<li><span class="box' + (t.done ? " on" : "") + '"></span><span class="task-body">' + inlineMd(t.text) + "</span></li>"; }).join("") + "</ul>") + cb("s5") + "</section>";
    h += '<section><h2><span class="num">6.</span> <span>Câu hỏi mở</span></h2>' + roTable(["Câu hỏi", "Người trả lời", "Trả lời"], c.s6.map(function (r) { return [inlineMd(r.q), esc(r.who), inlineMd(r.answer)]; })) + cb("s6") + "</section>";
    h += "</article>";
    return h;
  }

  // Tên người dùng tự nhập (không có đăng nhập), nhớ trên trình duyệt
  var DEFAULT_REVIEWER = "Phạm Văn Khánh";
  function myName() { try { return localStorage.getItem("dd-my-name") || ""; } catch (e) { return ""; } }
  // Tên người duyệt hiển thị: dùng giá trị đã lưu, nếu chưa có thì mặc định Phạm Văn Khánh
  function reviewerOf(c) { return (c && c.reviewer && c.reviewer.trim()) || DEFAULT_REVIEWER; }
  function rememberName(n) { try { if (n) localStorage.setItem("dd-my-name", n); } catch (e) {} }
  // Người duyệt giới hạn theo dự án: user có "projects" (vd dungnv -> ["Singular"]) chỉ hiện khi design thuộc dự án đó
  var USERS = BOOT.users || [];
  function reviewerNamesFor(project) {
    return AUTHORS.filter(function (a) {
      for (var i = 0; i < USERS.length; i++) {
        var u = USERS[i];
        if (u && u.projects && (u.name === a || u.email === a)) return u.projects.indexOf(project) >= 0;
      }
      return true;
    });
  }
  function reviewerSelect(c) {
    var cur = reviewerOf(c);
    var list = reviewerNamesFor(c && c.project);
    var legacy = cur && list.indexOf(cur) < 0;
    return '<select class="inp" data-path="reviewer" aria-label="Người duyệt">' +
      (legacy ? '<option value="' + esc(cur) + '" selected>' + esc(cur) + " (ngoài danh sách)</option>" : "") +
      list.map(function (a) { return '<option value="' + esc(a) + '"' + (cur === a ? " selected" : "") + ">" + esc(a) + "</option>"; }).join("") + "</select>";
  }
  // Sửa người duyệt (24/12/2026): panel ở trang soạn và trang review. Quyền do server tính (can_edit_reviewer).
  function reviewerPanelHtml(data, c) {
    var d = data.design, cur = reviewerOf(c);
    var h = '<div class="panel" id="reviewer-panel"><h3>Người duyệt</h3><p style="margin:0;font-size:13px"><strong id="reviewer-cur">' + esc(cur) + '</strong></p>';
    if (data.can_edit_reviewer) {
      var list = reviewerNamesFor(d.project || (c && c.project) || "");
      if (list.indexOf(cur) < 0) list = [cur].concat(list);
      h += '<div class="reviewer-edit no-print" style="margin-top:8px"><select class="inp" id="reviewer-edit-sel" aria-label="Đổi người duyệt">' +
        list.map(function (a) { return '<option value="' + esc(a) + '"' + (a === cur ? " selected" : "") + ">" + esc(a) + "</option>"; }).join("") + "</select>" +
        '<div class="row" style="margin-top:6px"><button type="button" class="btn small primary" id="reviewer-edit-save">Lưu người duyệt</button></div><p class="muted" id="reviewer-edit-msg" style="margin:6px 0 0;font-size:12.5px"></p></div>';
    } else if (d.status === "approved") {
      h += '<p class="muted" style="margin:6px 0 0;font-size:12.5px">Design đã duyệt.</p>';
    }
    return h + "</div>";
  }
  function bindReviewerPanel(id, onSaved) {
    var btn = $("#reviewer-edit-save");
    if (!btn) return;
    btn.addEventListener("click", function () {
      var sel = $("#reviewer-edit-sel"), msg = $("#reviewer-edit-msg");
      btn.disabled = true;
      api("/api/designs/" + encodeURIComponent(id) + "/reviewer", { method: "PATCH", body: { reviewer: sel.value } }).then(function (r) {
        return onSaved(r);
      }).catch(function (e) { btn.disabled = false; if (msg) msg.textContent = e.message; });
    });
  }
  function authorSelect(cur) {
    var legacy = cur && AUTHORS.indexOf(cur) < 0;
    return '<select class="inp" data-path="author"' + (cur ? "" : ' style="border-color:#d9a441"') + '><option value="">— Chọn người viết —</option>' +
      (legacy ? '<option value="' + esc(cur) + '" selected>' + esc(cur) + " (ngoài danh sách)</option>" : "") +
      AUTHORS.map(function (a) { return '<option value="' + esc(a) + '"' + (cur === a ? " selected" : "") + ">" + esc(a) + "</option>"; }).join("") + "</select>";
  }
  // Ô tên người nhận xét / người duyệt: chọn trong danh sách, hoặc "Khác" để tự nhập
  function nameField(id, label, dflt) {
    var cur = myName() || dflt || "", inList = cur && AUTHORS.indexOf(cur) >= 0;
    return '<label class="name-label" for="' + id + '-sel">' + esc(label) + '</label><select class="inp plain name-inp name-sel" id="' + id + '-sel" data-name-for="' + id + '"><option value="">— Chọn tên —</option>' +
      AUTHORS.map(function (a) { return '<option value="' + esc(a) + '"' + (cur === a ? " selected" : "") + ">" + esc(a) + "</option>"; }).join("") +
      '<option value="__other"' + (cur && !inList ? " selected" : "") + ">Khác (tự nhập)</option></select>" +
      '<input class="inp plain name-inp name-other" id="' + id + '" value="' + esc(cur && !inList ? cur : "") + '" placeholder="Nhập tên" maxlength="120"' + (cur && !inList ? "" : " hidden") + ">";
  }
  function nameValue(id) {
    var sel = $("#" + id + "-sel"); if (!sel) { var inp0 = $("#" + id); return inp0 ? inp0.value.trim() : ""; }
    if (sel.value === "__other") { var o = $("#" + id); return o ? o.value.trim() : ""; }
    return sel.value.trim();
  }
  document.addEventListener("change", function (e) {
    var sel = e.target;
    if (!sel.classList || !sel.classList.contains("name-sel")) return;
    var other = $("#" + sel.getAttribute("data-name-for"));
    if (!other) return;
    other.hidden = sel.value !== "__other";
    if (!other.hidden) other.focus();
  });

  // Server trả can_delete cho từng comment (Phạm Văn Khánh xoá được mọi comment, người khác chỉ comment của mình)
  var refreshComments = null;
  function commentHtml(cm) {
    var del = cm.can_delete && refreshComments ? '<button type="button" class="cmt-del no-print" data-del-comment="' + esc(cm.id) + '" title="Xoá nhận xét" aria-label="Xoá nhận xét">Xoá</button>' : "";
    return '<div class="cmt ' + esc(cm.kind) + '"><div class="meta"><strong>' + esc(cm.author || "Ẩn danh") + "</strong> · " +
      esc(KIND[cm.kind] || cm.kind) + (cm.version ? " · trên v" + cm.version : "") + " · " + esc(fmtTime(cm.created_at)) + del + "</div>" +
      '<div class="body">' + esc(cm.body) + "</div></div>";
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-del-comment]");
    if (!b || !refreshComments) return;
    e.preventDefault();
    if (!confirm("Xoá nhận xét này? Thao tác này không hoàn tác được.")) return;
    b.disabled = true;
    api("/api/designs/" + encodeURIComponent(BOOT.id) + "/comments/" + encodeURIComponent(b.getAttribute("data-del-comment")), { method: "DELETE" })
      .then(function () { return refreshComments(); })
      .catch(function (err) { b.disabled = false; alert(err.message); });
  });


  // ================= Tiến độ / điều kiện gửi review =================
  var JIRA_FORM_RE = /^[A-Z][A-Z0-9]+-\d+$/;
  var DEFAULT_DIAGRAM = "sequenceDiagram\n  actor U as User\n  participant FE\n  participant BE\n  participant DB\n  U->>FE: thao tác\n  FE->>BE: request\n  BE->>DB: ghi / đọc\n  BE-->>FE: kết quả";
  var TOC_SECTIONS = [["s1", "1. Mục đích"], ["s2", "2. Phạm vi ảnh hưởng"], ["s3", "3. Logic tổng quan"], ["s4", "4. Thiết kế bảng DB"], ["s5", "5. Kiểm thử"], ["s6", "6. Câu hỏi mở"]];
  // Cùng quy tắc với sectionStates() phía server
  function sectionStates(c) {
    var st = {};
    st.s1 = filled(c.s1.problem) || filled(c.s1.notDoing) || c.s1.acceptance.some(function (a) { return filled(a.text); }) ? "filled" : "empty";
    st.s2 = c.s2.some(function (r) { return filled(r.impact) || filled(r.note); }) ? "filled" : "empty";
    st.s3 = c.s3.steps.some(filled) || filled(c.s3.rules) || c.s3.edges.some(function (r) { return filled(r.handling) || filled(r.message); }) || (filled(c.s3.diagram) && c.s3.diagram.trim() !== DEFAULT_DIAGRAM) ? "filled" : "empty";
    st.s4 = c.s4.na ? "na" : c.s4.tables.some(function (t) { return filled(t.name) && t.columns.some(function (k) { return filled(k.col); }); }) ? "filled" : "empty";
    st.s5 = c.s5na ? "na" : c.s5.some(function (t) { return filled(t.text); }) ? "filled" : "empty";
    st.s6 = c.s6.some(function (r) { return filled(r.q) || filled(r.who) || filled(r.answer); }) ? "filled" : "empty";
    return st;
  }
  // Danh sách thiếu để gửi review: {msg, target (selector), field (selector tô đỏ), err (thông báo dưới ô)}
  function submitMissing(c) {
    var m = [];
    if (!filled(c.title)) m.push({ msg: "Thiếu tên tính năng", target: '[data-path="title"]', field: '[data-path="title"]', err: "Vui lòng nhập tên tính năng." });
    if (filled(c.jira) && !JIRA_FORM_RE.test(c.jira.trim().toUpperCase())) m.push({ msg: "Mã Jira không đúng dạng (VD: JUUS-123)", target: '[data-path="jira"]', field: '[data-path="jira"]', err: "Mã Jira không đúng dạng (VD: JUUS-123)." });
    if (!filled(c.project) || PROJECTS.indexOf(c.project) < 0) m.push({ msg: "Chưa chọn Dự án", target: '[data-path="project"]', field: '[data-path="project"]', err: "Vui lòng chọn Dự án." });
    if (!filled(c.author)) m.push({ msg: "Chưa chọn Người viết", target: '[data-path="author"]', field: '[data-path="author"]', err: "Vui lòng chọn Người viết." });
    var st = sectionStates(c);
    if (!filled(c.s1.problem)) m.push({ msg: "Mục 1: chưa ghi vấn đề cần giải quyết", target: "#sec-s1", field: '[data-path="s1.problem"]', err: "Vui lòng ghi vấn đề cần giải quyết." });
    if (!c.s1.acceptance.some(function (a) { return filled(a.text); })) m.push({ msg: "Mục 1: cần ít nhất một tiêu chí nghiệm thu", target: "#sec-s1", field: '[data-path="s1.acceptance.0.text"]', err: "Cần ít nhất một tiêu chí nghiệm thu." });
    if (st.s2 !== "filled") m.push({ msg: "Mục 2: Phạm vi ảnh hưởng chưa điền", target: "#sec-s2", field: "#sec-s2 td textarea.inp", err: "Điền ít nhất một dòng ảnh hưởng hoặc ghi chú." });
    if (!c.s3.steps.some(filled)) m.push({ msg: "Mục 3: cần ít nhất một bước trong luồng chính", target: "#sec-s3", field: '[data-path="s3.steps.0"]', err: "Cần ít nhất một bước trong luồng chính." });
    if (c.s4.na) { if (!filled(c.s4.naReason)) m.push({ msg: "Mục 4: đánh dấu N/A nhưng chưa ghi lý do", target: "#sec-s4", field: '[data-path="s4.naReason"]', err: "Vui lòng ghi lý do N/A." }); }
    else if (st.s4 !== "filled") m.push({ msg: "Mục 4: cần ít nhất một bảng DB (có tên bảng và cột), hoặc đánh dấu N/A kèm lý do", target: "#sec-s4", field: '[data-path="s4.tables.0.name"]', err: "Cần ít nhất một bảng DB có tên bảng và cột, hoặc đánh dấu N/A kèm lý do." });
    if (c.s5na) { if (!filled(c.s5naReason)) m.push({ msg: "Mục 5: đánh dấu N/A nhưng chưa ghi lý do", target: "#sec-s5", field: '[data-path="s5naReason"]', err: "Vui lòng ghi lý do N/A." }); }
    else if (st.s5 !== "filled") m.push({ msg: "Mục 5: cần ít nhất một mục kiểm thử, hoặc đánh dấu N/A kèm lý do", target: "#sec-s5", field: '[data-path="s5.0.text"]', err: "Cần ít nhất một mục kiểm thử, hoặc đánh dấu N/A kèm lý do." });
    return m;
  }
  function tocMark(state) { return state === "filled" ? '<span class="toc-mark ok" aria-label="đã điền">✓</span>' : state === "na" ? '<span class="toc-mark na">N/A</span>' : '<span class="toc-mark todo" aria-label="chưa điền">○</span>'; }
  function tocHtml(c) {
    var st = sectionStates(c);
    var done = TOC_SECTIONS.filter(function (x) { return st[x[0]] !== "empty"; }).length;
    return '<div class="toc-head"><strong>Tiến độ</strong><span class="toc-count" id="toc-count">' + done + '/6 mục</span></div>' +
      '<div class="toc-bar"><div class="toc-bar-fill" id="toc-bar-fill" style="width:' + Math.round(done / 6 * 100) + '%"></div></div>' +
      '<ol class="toc-list">' + TOC_SECTIONS.map(function (x) {
        return '<li><a href="#sec-' + x[0] + '" data-toc="' + x[0] + '" class="toc-' + st[x[0]] + '">' + tocMark(st[x[0]]) + "<span>" + esc(x[1]) + "</span></a></li>";
      }).join("") + "</ol>";
  }

  // ================= EDITOR =================
  if (PAGE === "editor") {
    refreshComments = function () { return load(false); };
    var ID = BOOT.id;
    var LS_KEY = "dd-draft-" + ID;
    var state = { data: null, c: null, dirty: false, timer: null, srvTimer: null };

    function lsGet() { try { return JSON.parse(localStorage.getItem(LS_KEY) || "null"); } catch (e) { return null; } }
    function lsSet(v) { try { localStorage.setItem(LS_KEY, JSON.stringify(v)); } catch (e) {} }
    function lsClear() { try { localStorage.removeItem(LS_KEY); } catch (e) {} }

    function ta(path, val, ph, cls) { return '<textarea class="inp ' + (cls || "") + '" data-path="' + path + '" rows="1" placeholder="' + esc(ph || "") + '">' + esc(val) + "</textarea>"; }
    function inp(path, val, ph, cls) { return '<input class="inp ' + (cls || "") + '" data-path="' + path + '" value="' + esc(val) + '" placeholder="' + esc(ph || "") + '">'; }
    function delCell() { return '<td class="row-del no-print"><button type="button" class="icon-btn" data-act="del-row" title="Xoá dòng" aria-label="Xoá dòng">×</button></td>'; }
    function addBtn(act, label) { return '<div class="tbl-actions no-print"><button type="button" class="add-row" data-act="' + act + '">' + (label || "+ Thêm dòng") + "</button></div>"; }
    function editTable(headers, rowsHtml, act, minWidth) {
      return '<div class="tbl"><div class="tbl-scroll hint"><table' + (minWidth ? ' style="min-width:' + minWidth + '"' : "") + "><thead><tr>" + headers.map(function (h) { return "<th>" + esc(h) + "</th>"; }).join("") + '<th class="row-del no-print"></th></tr></thead><tbody>' + rowsHtml + "</tbody></table></div>" + addBtn(act) + "</div>";
    }

    function renderEditor() {
      var c = state.c, d = state.data.design, versions = state.data.versions, comments = state.data.comments;
      var bySec = {};
      comments.forEach(function (cm) { (bySec[cm.section] = bySec[cm.section] || []).push(cm); });
      var secC = function (k) {
        var list = bySec[k] || [];
        return list.length ? '<div class="sec-comments"><p class="subhead" style="margin-bottom:2px">Nhận xét: ' + esc((SECTIONS.filter(function (s) { return s[0] === k; })[0] || [])[1] || k) + "</p>" + list.map(commentHtml).join("") + "</div>" : "";
      };
      var cnt = function (k) { return (bySec[k] || []).length ? ' <span class="cmt-count">' + bySec[k].length + " nhận xét</span>" : ""; };

      var h = "";
      // action bar
      h += '<div class="actionbar no-print"><a class="btn small" href="/designs">← Danh sách</a>' + badge(d.status) +
        '<span class="muted" style="font-size:13px">' + (d.latest_version ? "Bản mới nhất: v" + d.latest_version : "Chưa lưu phiên bản nào") + "</span>" +
        '<span class="spacer"></span><span class="save-state" id="save-state"></span>' +
        '<button class="btn" id="btn-save">Lưu phiên bản</button>' +
        '<span class="submit-wrap" id="submit-wrap"><button class="btn primary" id="btn-submit"' + (d.status === "review" ? " disabled title=\"Đang chờ review\"" : "") + '>Gửi review</button><span class="submit-hint" id="submit-hint" role="tooltip" hidden></span></span>' +
        (d.latest_version ? '<a class="btn small" href="/api/designs/' + ID + '/export.md">Tải .md</a><a class="btn small" href="/d/' + ID + '/print" target="_blank">Bản in</a>' : "") +
        '<a class="btn small" href="/d/' + ID + '/review">Xem review</a></div>';
      h += '<div id="alerts"></div>';
      h += '<div class="toc-mobile no-print" id="toc-mobile">' + tocHtml(c) + "</div>";
      h += '<div class="editor-layout"><div>';
      h += '<article class="doc">';
      h += '<header class="doc-head"><p class="doc-kicker">Detail Design</p><h1 style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span>Detail Design:</span><input class="inp" data-path="title" value="' + esc(c.title) + '" placeholder="&lt;Tên tính năng&gt;" style="flex:1 1 260px;font-size:24px;font-weight:700;width:auto"></h1><div class="field-err" data-err-for="title" hidden></div></header>';
      h += '<p class="callout">Điền trước khi code, review xong mới mở MR. Mục nào không áp dụng ghi <code>N/A</code> kèm lý do.</p>';
      h += '<div class="tbl"><div class="tbl-scroll"><table class="kv meta"><thead><tr><th>Trường</th><th>Giá trị</th></tr></thead><tbody>' +
        '<tr><td>Dự án <span class="req">*</span></td><td><select class="inp" data-path="project"' + (c.project ? "" : ' style="border-color:#d9a441"') + '><option value="">— Chọn dự án —</option>' +
          PROJECTS.map(function (p) { return '<option value="' + esc(p) + '"' + (c.project === p ? " selected" : "") + ">" + esc(p) + "</option>"; }).join("") +
          (c.project && PROJECTS.indexOf(c.project) < 0 ? '<option selected>' + esc(c.project) + "</option>" : "") + "</select></td></tr>" +
        "<tr><td>Mã Jira</td><td>" + inp("jira", c.jira, "JUUS-___", "mono") + (JIRA_ON ? '<div class="jira-info" id="jira-info"></div>' : "") + "</td></tr>" +
        '<tr><td>Người viết <span class="req">*</span></td><td><div class="author-pair">' + authorSelect(c.author) + "<span>/</span>" + reviewerSelect(c) + "</div></td></tr>" +
        "<tr><td>Trạng thái</td><td>" + badge(d.status) + ' <span class="muted">(tự cập nhật khi gửi review / duyệt)</span></td></tr>' +
        "</tbody></table></div></div>";
      h += roTable(["Phiên bản", "Ngày", "Người sửa", "Thay đổi", "Lý do"], versions.map(function (v) { return [v.version + ".0", esc(fmtDate(v.created_at)), esc(v.author), v.version === 1 ? "Tạo mới" : "Cập nhật", esc(v.note)]; }));
      h += secC("meta");
      h += '<hr class="sep">';

      // 1
      h += '<section id="sec-s1"><h2><span class="num">1.</span> <span>Mục đích</span>' + cnt("s1") + "</h2><ul>" +
        "<li>Giải quyết vấn đề gì (1–3 câu):" + ta("s1.problem", c.s1.problem, "1–3 câu") + "</li>" +
        "<li>Không làm:" + ta("s1.notDoing", c.s1.notDoing, "") + "</li>" +
        "<li>Tiêu chí nghiệm thu:" + c.s1.acceptance.map(function (a, i) {
          return '<div class="task-line"><input type="checkbox" class="cb" data-path="s1.acceptance.' + i + '.done"' + (a.done ? " checked" : "") + ' aria-label="Đã đạt">' + ta("s1.acceptance." + i + ".text", a.text, "Tiêu chí nghiệm thu") +
            '<button type="button" class="icon-btn no-print" data-act="del-acc" data-i="' + i + '" title="Xoá" aria-label="Xoá tiêu chí">×</button></div>';
        }).join("") + '<div class="tbl-actions no-print" style="justify-content:flex-start"><button type="button" class="add-row" data-act="add-acc">+ Thêm tiêu chí</button></div></li></ul>' + secC("s1") + "</section>";

      // 2
      h += '<section id="sec-s2"><h2><span class="num">2.</span> <span>Phạm vi ảnh hưởng</span>' + cnt("s2") + "</h2>" + editTable(["Phần", "Ảnh hưởng", "Ghi chú"],
        c.s2.map(function (r, i) { return "<tr><td>" + inp("s2." + i + ".part", r.part) + "</td><td>" + ta("s2." + i + ".impact", r.impact) + "</td><td>" + ta("s2." + i + ".note", r.note) + "</td>" + delCell() + "</tr>"; }).join(""), "add-s2") + secC("s2") + "</section>";

      // 3
      h += '<section id="sec-s3"><h2><span class="num">3.</span> <span>Logic tổng quan</span>' + cnt("s3") + '</h2><p class="subhead">Luồng chính</p><ol class="steps-edit">' +
        c.s3.steps.map(function (s, i) { return "<li>" + ta("s3.steps." + i, s, "Bước " + (i + 1)) + '<button type="button" class="icon-btn no-print" data-act="del-step" data-i="' + i + '" title="Xoá bước" aria-label="Xoá bước">×</button></li>'; }).join("") +
        '</ol><div class="tbl-actions no-print" style="justify-content:flex-start"><button type="button" class="add-row" data-act="add-step">+ Thêm bước</button></div>' +
        '<p class="subhead">Quy tắc nghiệp vụ</p>' + ta("s3.rules", c.s3.rules, "Hạn mức, phí, trạng thái (PENDING → DONE / FAILED)...") +
        '<p class="subhead">Trường hợp biên và lỗi</p>' + editTable(["Tình huống", "Xử lý", "Thông báo / mã lỗi"],
          c.s3.edges.map(function (r, i) { return "<tr><td>" + ta("s3.edges." + i + ".situation", r.situation) + "</td><td>" + ta("s3.edges." + i + ".handling", r.handling) + "</td><td>" + ta("s3.edges." + i + ".message", r.message) + "</td>" + delCell() + "</tr>"; }).join(""), "add-edge") +
        '<p class="subhead">Sơ đồ (tuỳ chọn)</p><div class="code-block"><div class="code-bar"><span>mermaid</span><span class="code-note">Mã nguồn mermaid (không bắt buộc, để trống nếu không dùng)</span></div>' +
        '<textarea class="inp mono" data-path="s3.diagram" rows="6" style="border:0;border-radius:0;background:#fbfcfe" spellcheck="false">' + esc(c.s3.diagram) + "</textarea></div>" +
        '<div class="mermaid-preview-wrap"><p class="subhead" style="margin-bottom:4px">Xem trước sơ đồ</p><div class="mermaid-diagram" id="mermaid-preview"></div></div>' + secC("s3") + "</section>";

      // 4
      h += '<section id="sec-s4"><h2><span class="num">4.</span> <span>Thiết kế bảng DB</span>' + cnt("s4") + "</h2>" +
        '<div class="na-box"><label><input type="checkbox" class="cb" data-path="s4.na"' + (c.s4.na ? " checked" : "") + '> Không áp dụng (N/A)</label>' +
        (c.s4.na ? inp("s4.naReason", c.s4.naReason, "Lý do N/A (bắt buộc)") : "") + "</div>";
      if (!c.s4.na) {
        c.s4.tables.forEach(function (t, ti) {
          h += '<div class="db-table-block"><h3><span>Bảng</span>' + inp("s4.tables." + ti + ".name", t.name, "<table>", "mono") +
            '<select class="inp plain" data-path="s4.tables.' + ti + '.kind" style="width:auto">' + ["mới", "sửa"].map(function (k) { return '<option' + (t.kind === k ? " selected" : "") + ">" + k + "</option>"; }).join("") + "</select>" +
            (c.s4.tables.length > 1 ? '<button type="button" class="btn small danger no-print" data-act="del-table" data-i="' + ti + '">Xoá bảng</button>' : "") + "</h3>" +
            editTable(["Cột", "Ý nghĩa", "Kiểu", "Null", "Mặc định", "Ghi chú"],
              t.columns.map(function (k, ki) { var p = "s4.tables." + ti + ".columns." + ki + "."; return "<tr><td>" + inp(p + "col", k.col, "", "mono") + "</td><td>" + ta(p + "meaning", k.meaning) + "</td><td>" + inp(p + "type", k.type, "", "mono") + "</td><td>" + inp(p + "nullable", k.nullable) + "</td><td>" + inp(p + "def", k.def, "", "mono") + "</td><td>" + ta(p + "note", k.note) + "</td>" + delCell() + "</tr>"; }).join(""),
              "add-col:" + ti, "640px") +
            "<ul><li>Index / unique:" + ta("s4.tables." + ti + ".index", t.index) + "</li><li>Quan hệ (FK):" + ta("s4.tables." + ti + ".fk", t.fk) + "</li><li>Migration: tương thích ngược? cần backfill? cách rollback?" + ta("s4.tables." + ti + ".migration", t.migration) + "</li></ul></div>";
        });
        h += '<div class="tbl-actions no-print" style="justify-content:flex-start"><button type="button" class="add-row" data-act="add-table">+ Thêm bảng</button></div>';
      }
      h += secC("s4") + "</section>";

      // 5
      h += '<section id="sec-s5"><h2><span class="num">5.</span> <span>Kiểm thử</span>' + cnt("s5") + "</h2>" +
        '<div class="na-box"><label><input type="checkbox" class="cb" data-path="s5na"' + (c.s5na ? " checked" : "") + '> Không áp dụng (N/A)</label>' +
        (c.s5na ? inp("s5naReason", c.s5naReason, "Lý do N/A (bắt buộc)") : "") + "</div>" + (c.s5na ? "" : c.s5.map(function (t, i) {
        return '<div class="task-line"><input type="checkbox" class="cb" data-path="s5.' + i + '.done"' + (t.done ? " checked" : "") + ' aria-label="Đã kiểm thử">' + ta("s5." + i + ".text", t.text) +
          '<button type="button" class="icon-btn no-print" data-act="del-test" data-i="' + i + '" title="Xoá" aria-label="Xoá mục kiểm thử">×</button></div>';
      }).join("") + '<div class="tbl-actions no-print" style="justify-content:flex-start"><button type="button" class="add-row" data-act="add-test">+ Thêm mục</button></div>') + secC("s5") + "</section>";

      // 6
      h += '<section id="sec-s6"><h2><span class="num">6.</span> <span>Câu hỏi mở</span>' + cnt("s6") + "</h2>" + editTable(["Câu hỏi", "Người trả lời", "Trả lời"],
        c.s6.map(function (r, i) { return "<tr><td>" + ta("s6." + i + ".q", r.q) + "</td><td>" + inp("s6." + i + ".who", r.who) + "</td><td>" + ta("s6." + i + ".answer", r.answer) + "</td>" + delCell() + "</tr>"; }).join(""), "add-q") + secC("s6") + "</section>";
      h += "</article></div>";

      // side
      h += '<aside class="side no-print"><nav class="panel toc" id="toc-side" aria-label="Mục lục">' + tocHtml(c) + "</nav>" + '<div class="panel"><h3>Trạng thái</h3>' + badge(d.status) +
        (d.status === "changes" ? '<p style="margin:8px 0 0;font-size:13px">Người duyệt yêu cầu sửa. Xem nhận xét, sửa rồi bấm <strong>Gửi review</strong> lại.</p>' : "") +
        (d.status === "review" ? '<p style="margin:8px 0 0;font-size:13px">Đang chờ người duyệt. Vẫn lưu phiên bản được.</p>' : "") +
        (d.status === "approved" ? '<p style="margin:8px 0 0;font-size:13px">Đã duyệt. Nếu sửa tiếp, lưu phiên bản mới và gửi review lại.</p>' : "") + "</div>";
      h += reviewerPanelHtml(state.data, state.c);
      h += '<div class="panel"><h3>Nhận xét chung</h3>' + ((bySec.general || []).length ? bySec.general.slice().reverse().map(commentHtml).join("") : '<p class="muted" style="font-size:13px;margin:0">Chưa có nhận xét.</p>') +
        '<div style="margin-top:6px">' + (USER ? signedInField("Tên của bạn") : nameField("dev-cmt-name", "Tên của bạn")) + '</div><div class="comment-form"><textarea class="inp plain" id="dev-cmt" placeholder="Trả lời / ghi chú"></textarea></div><div style="text-align:right;margin-top:6px"><button class="btn small" id="dev-cmt-send">Gửi nhận xét</button></div></div>';
      h += '<div class="panel"><h3>Lịch sử phiên bản</h3>' + (versions.length ? '<ul class="vlist">' + versions.slice().reverse().map(function (v) {
        return '<li><span class="v">v' + v.version + "</span> · " + esc(v.author || "—") + '<br><span class="muted">' + esc(fmtTime(v.created_at)) + (v.note ? " · " + esc(v.note) : "") + '</span><br><a href="/api/designs/' + ID + "/export.md?v=" + v.version + '">.md</a> · <a href="/d/' + ID + "/print?v=" + v.version + '" target="_blank">bản in</a> · <a href="/d/' + ID + "/review?v=" + v.version + '">xem</a></li>';
      }).join("") + "</ul>" : '<p class="muted" style="font-size:13px;margin:0">Chưa có phiên bản nào.</p>') + "</div>";
      if (!USER || USER.canDelete) h += '<div class="panel"><h3>Khác</h3><button class="btn small danger" id="btn-delete">Xoá design này</button></div>';
      h += "</aside></div>";
      $("#app").innerHTML = h;
      autosizeAll($("#app"));
      bindEditor();
      bindReviewerPanel(ID, function () { state.dirty = false; lsClear(); return load(true); });
      refreshProgress();
      drawMermaid($("#mermaid-preview"), c.s3.diagram);
      if (JIRA_ON) jiraLookup(c.jira, $("#jira-info"));
    }

    function getPath(o, p) { return p.split(".").reduce(function (a, k) { return a == null ? a : a[k]; }, o); }
    function setPath(o, p, v) { var ks = p.split("."); var last = ks.pop(); var t = ks.reduce(function (a, k) { return a[k]; }, o); t[last] = v; }

    function setSaveState(text, err) { var el = $("#save-state"); if (el) { el.textContent = text; el.classList.toggle("err", !!err); } }
    function markDirty() {
      state.dirty = true;
      lsSet({ content: state.c, t: Date.now() });
      setSaveState("Đã lưu nháp trên trình duyệt " + new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Saigon", hour: "2-digit", minute: "2-digit" }).format(new Date()));
      clearTimeout(state.srvTimer);
      state.srvTimer = setTimeout(saveServerDraft, 1500);
    }
    function saveServerDraft() {
      if (!state.dirty) return Promise.resolve();
      var snapshot = clone(state.c);
      return api("/api/designs/" + ID + "/draft", { method: "PUT", body: { content: snapshot } }).then(function () {
        if (JSON.stringify(snapshot) === JSON.stringify(state.c)) state.dirty = false;
        setSaveState("Đã tự lưu nháp " + new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Saigon", hour: "2-digit", minute: "2-digit" }).format(new Date()));
      }).catch(function (e) { setSaveState("Chưa lưu được lên server: " + e.message, true); });
    }

    function showAlert(kind, title, items) {
      $("#alerts").innerHTML = '<div class="alert ' + kind + '">' + esc(title) + (items && items.length ? "<ul>" + items.map(function (i) { return "<li>" + esc(i) + "</li>"; }).join("") + "</ul>" : "") + "</div>";
      window.scrollTo({ top: 0, behavior: "smooth" });
    }


    var showErrors = false;
    function fieldStateClasses() {
      $$("#app .doc input.inp, #app .doc textarea.inp, #app .doc select.inp").forEach(function (el) {
        if (el.type === "checkbox") return;
        var empty = String(el.value || "").trim() === "";
        el.classList.toggle("is-empty", empty);
        el.classList.toggle("is-filled", !empty);
      });
    }
    function clearFieldErrors() {
      $$("#app .is-invalid").forEach(function (el) { el.classList.remove("is-invalid"); });
      $$("#app .field-err[data-auto]").forEach(function (el) { el.remove(); });
      $$('#app .field-err[data-err-for]').forEach(function (el) { el.hidden = true; });
    }
    function placeError(field, msg) {
      if (!field) return;
      field.classList.add("is-invalid");
      var p = field.getAttribute("data-path");
      if (p === "title") { var t = $('[data-err-for="title"]'); if (t) { t.textContent = msg; t.hidden = false; } return; }
      var e = document.createElement("div");
      e.className = "field-err"; e.setAttribute("data-auto", "1"); e.textContent = msg;
      var anchor = field.closest(".author-pair") || field;
      if (field.closest("td") && field.closest("#sec-s2")) anchor = field.closest(".tbl");
      anchor.parentNode.insertBefore(e, anchor.nextSibling);
    }
    function updateSubmitState(missing) {
      var btn = $("#btn-submit"), wrap = $("#submit-wrap"), hint = $("#submit-hint");
      if (!btn) return;
      var inReview = state.data.design.status === "review";
      var blocked = !inReview && missing.length > 0;
      btn.classList.toggle("is-blocked", blocked);
      btn.setAttribute("aria-disabled", blocked ? "true" : "false");
      wrap.classList.toggle("blocked", blocked);
      if (blocked) {
        hint.innerHTML = '<strong>Chưa gửi review được, còn thiếu:</strong><ul>' + missing.map(function (x, i) { return '<li><button type="button" class="hint-jump" data-miss="' + i + '">' + esc(x.msg) + "</button></li>"; }).join("") + "</ul>";
      } else { hint.hidden = true; hint.innerHTML = ""; }
    }
    function refreshProgress() {
      var c = state.c;
      ["#toc-side", "#toc-mobile"].forEach(function (sel) { var el = $(sel); if (el) el.innerHTML = tocHtml(c); });
      fieldStateClasses();
      var missing = submitMissing(c);
      updateSubmitState(missing);
      if (showErrors) { clearFieldErrors(); missing.forEach(function (x) { placeError($(x.field), x.err); }); }
    }
    function jumpTo(sel) {
      var el = $(sel); if (!el) return;
      var hint = $("#submit-hint"); if (hint) hint.hidden = true;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setTimeout(function () { try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); } }, 350);
    }
    function revealMissing() {
      showErrors = true;
      var missing = submitMissing(state.c);
      clearFieldErrors();
      missing.forEach(function (x) { placeError($(x.field), x.err); });
      return missing;
    }

    function bindEditor() {
      var app = $("#app");
      app.oninput = function (e) {
        var t = e.target, p = t.getAttribute && t.getAttribute("data-path");
        if (!p) return;
        if (t.type === "checkbox") return;
        setPath(state.c, p, t.value);
        markDirty();
        if (p === "s3.diagram") updateEditorPreview();
        if (p === "jira") {
          var up = t.value.toUpperCase();
          if (up !== t.value) { var pos = t.selectionStart; t.value = up; try { t.setSelectionRange(pos, pos); } catch (e2) {} }
          setPath(state.c, p, t.value);
          if (JIRA_ON) scheduleJira(t.value, $("#jira-info"));
        }
        refreshProgress();
      };
      app.onchange = function (e) {
        var t = e.target, p = t.getAttribute && t.getAttribute("data-path");
        if (!p) return;
        if (t.type === "checkbox") { setPath(state.c, p, t.checked); markDirty(); if (p === "s4.na" || p === "s5na") renderEditor(); }
        else if (t.tagName === "SELECT") {
          setPath(state.c, p, t.value); markDirty();
          // Đổi dự án: cập nhật lại danh sách Người duyệt (một số người duyệt chỉ áp dụng cho một dự án)
          if (p === "project") {
            if (reviewerNamesFor(state.c.project).indexOf(reviewerOf(state.c)) < 0 && state.c.reviewer && state.c.reviewer !== DEFAULT_REVIEWER) state.c.reviewer = DEFAULT_REVIEWER;
            var rs = $('[data-path="reviewer"]');
            if (rs) { var tmp = document.createElement("div"); tmp.innerHTML = reviewerSelect(state.c); rs.parentNode.replaceChild(tmp.firstChild, rs); }
          }
        }
        refreshProgress();
      };
      app.onclick = function (e) {
        var b = e.target.closest("[data-act]"); if (!b) return;
        var act = b.getAttribute("data-act"), i = parseInt(b.getAttribute("data-i") || "0", 10), c = state.c;
        if (act === "del-row") {
          var tr = b.closest("tr"), tb = tr.parentNode, idx = Array.prototype.indexOf.call(tb.rows, tr);
          var tblAct = b.closest(".tbl").querySelector(".add-row").getAttribute("data-act");
          if (tblAct === "add-s2") c.s2.splice(idx, 1);
          else if (tblAct === "add-edge") c.s3.edges.splice(idx, 1);
          else if (tblAct === "add-q") c.s6.splice(idx, 1);
          else if (tblAct.indexOf("add-col:") === 0) c.s4.tables[+tblAct.split(":")[1]].columns.splice(idx, 1);
        }
        else if (act === "add-s2") c.s2.push({ part: "", impact: "", note: "" });
        else if (act === "add-edge") c.s3.edges.push({ situation: "", handling: "", message: "" });
        else if (act === "add-q") c.s6.push({ q: "", who: "", answer: "" });
        else if (act.indexOf("add-col:") === 0) c.s4.tables[+act.split(":")[1]].columns.push({ col: "", meaning: "", type: "", nullable: "", def: "", note: "" });
        else if (act === "add-acc") c.s1.acceptance.push({ text: "", done: false });
        else if (act === "del-acc") c.s1.acceptance.splice(i, 1);
        else if (act === "add-step") c.s3.steps.push("");
        else if (act === "del-step") c.s3.steps.splice(i, 1);
        else if (act === "add-test") c.s5.push({ text: "", done: false });
        else if (act === "del-test") c.s5.splice(i, 1);
        else if (act === "add-table") c.s4.tables.push({ name: "", kind: "mới", columns: [{ col: "", meaning: "", type: "", nullable: "", def: "", note: "" }], index: "", fk: "", migration: "" });
        else if (act === "del-table") { if (!confirm("Xoá bảng này?")) return; c.s4.tables.splice(i, 1); }
        else if (act === "restore-local") { state.c = clone(state.pendingLocal); state.pendingLocal = null; markDirty(); renderEditor(); return; }
        else if (act === "discard-local") { lsClear(); state.pendingLocal = null; renderEditor(); return; }
        else return;
        markDirty(); renderEditor();
      };
      $("#btn-save").addEventListener("click", function () {
        modal({
          title: "Lưu phiên bản v" + (state.data.design.latest_version + 1), ok: "Lưu phiên bản",
          html: '<label>Người sửa</label>' + (function () { var cur = state.c.author; var legacy = cur && AUTHORS.indexOf(cur) < 0; return '<select class="inp plain" id="m-author">' + (legacy ? '<option value="' + esc(cur) + '" selected>' + esc(cur) + " (ngoài danh sách)</option>" : "") + AUTHORS.map(function (a) { return '<option value="' + esc(a) + '"' + (cur === a ? " selected" : "") + ">" + esc(a) + "</option>"; }).join("") + "</select>"; })() + '<label>Ghi chú thay đổi / lý do</label><textarea class="inp plain" id="m-note" placeholder="VD: Tạo mới, hoặc sửa theo nhận xét"></textarea>',
          collect: function (bg) { return { author: $("#m-author", bg).value, note: $("#m-note", bg).value }; }
        }).then(function (v) {
          if (!v) return;
          clearTimeout(state.srvTimer);
          api("/api/designs/" + ID + "/versions", { method: "POST", body: { content: state.c, author: v.author, note: v.note } }).then(function (r) {
            state.dirty = false; lsClear();
            return load(true).then(function () { showAlert("ok", "Đã lưu phiên bản v" + r.version + "."); });
          }).catch(function (e) { showAlert("err", e.message); });
        });
      });
      $("#btn-submit").addEventListener("click", function () {
        if (this.classList.contains("is-blocked")) { revealMissing(); var h = $("#submit-hint"); if (h) h.hidden = false; return; }
        modal({
          title: "Gửi review", ok: "Gửi review",
          html: '<p class="muted" style="margin:0">Nội dung hiện tại sẽ được lưu thành phiên bản v' + (state.data.design.latest_version + 1) + ' và chuyển sang trạng thái "Chờ review". Người duyệt sẽ nhận thông báo.</p><label>Ghi chú (tuỳ chọn)</label><textarea class="inp plain" id="m-note"></textarea>',
          collect: function (bg) { return { note: $("#m-note", bg).value }; }
        }).then(function (v) {
          if (!v) return;
          clearTimeout(state.srvTimer);
          api("/api/designs/" + ID + "/submit", { method: "POST", body: { content: state.c, note: v.note } }).then(function (r) {
            state.dirty = false; lsClear();
            return load(true).then(function () { showAlert("ok", "Đã gửi review (v" + r.version + "). Trạng thái: Chờ review."); });
          }).catch(function (e) {
            if (e.status === 422) { revealMissing(); showAlert("err", "Chưa gửi được, cần bổ sung:", e.data.errors || []); }
            else showAlert("err", e.message);
          });
        });
      });
      app.addEventListener("click", function (e) {
        var toc = e.target.closest("[data-toc]");
        if (toc) { e.preventDefault(); jumpTo("#sec-" + toc.getAttribute("data-toc")); return; }
        var jump = e.target.closest("[data-miss]");
        if (jump) {
          e.preventDefault(); e.stopPropagation();
          var miss = revealMissing(); var x = miss[+jump.getAttribute("data-miss")];
          if (x) jumpTo(x.field || x.target);
          return;
        }
        var wrap = $("#submit-wrap");
        if (wrap && wrap.classList.contains("blocked") && wrap.contains(e.target)) {
          var hint = $("#submit-hint"); revealMissing(); if (hint) hint.hidden = false;
        } else if (wrap && !wrap.contains(e.target)) { var h2 = $("#submit-hint"); if (h2) h2.hidden = true; }
      });
      var sw = $("#submit-wrap");
      if (sw) {
        sw.addEventListener("mouseenter", function () { var h = $("#submit-hint"); if (h && sw.classList.contains("blocked")) h.hidden = false; });
        sw.addEventListener("mouseleave", function () { var h = $("#submit-hint"); if (h) h.hidden = true; });
        sw.addEventListener("focusin", function () { var h = $("#submit-hint"); if (h && sw.classList.contains("blocked")) h.hidden = false; });
      }
      var send = $("#dev-cmt-send");
      if (send) send.addEventListener("click", function () {
        var body = $("#dev-cmt").value.trim(); if (!body) return;
        var who = USER ? USER.name : nameValue("dev-cmt-name");
        if (!who) { alert("Vui lòng nhập tên của bạn."); $("#dev-cmt-name").focus(); return; }
        rememberName(who);
        api("/api/designs/" + ID + "/comments", { method: "POST", body: { section: "general", body: body, author: who } }).then(function () { return load(false); }).catch(function (e) { alert(e.message); });
      });
      var del = $("#btn-delete");
      if (del) del.addEventListener("click", function () {
        if (!confirm("Xoá design này cùng toàn bộ phiên bản và nhận xét?")) return;
        api("/api/designs/" + ID, { method: "DELETE" }).then(function () { lsClear(); location.href = "/designs"; }).catch(function (e) { alert(e.message); });
      });
    }

    function load(keepLocal) {
      return api("/api/designs/" + ID).then(function (data) {
        state.data = data;
        var base = data.draft || (data.latest && data.latest.content) || null;
        if (!base) { base = clone(data.empty); base.title = data.design.title || ""; base.jira = data.design.jira || ""; base.author = data.design.author || ""; base.project = data.design.project || ""; }
        if (!keepLocal && state.c) base = state.c; // giữ nội dung đang sửa khi chỉ reload comment
        state.c = clone(base);
        // đảm bảo shape
        var e = data.empty;
        ["s1", "s3", "s4"].forEach(function (k) { state.c[k] = state.c[k] || clone(e[k]); });
        ["s2", "s5", "s6"].forEach(function (k) { state.c[k] = state.c[k] || clone(e[k]); });
        renderEditor();
        if (keepLocal !== false) checkLocal();
      });
    }
    function checkLocal() {
      var l = lsGet();
      if (!l || !l.content) return;
      if (JSON.stringify(l.content) === JSON.stringify(state.c)) { lsClear(); return; }
      state.pendingLocal = l.content;
      $("#alerts").innerHTML = '<div class="alert info">Có bản nháp lưu trên trình duyệt lúc ' + esc(fmtTime(new Date(l.t).toISOString())) + ' khác với bản trên server. <button class="btn small" data-act="restore-local">Khôi phục nháp</button> <button class="btn small" data-act="discard-local">Bỏ nháp</button></div>';
    }
    load().catch(function (e) { $("#app").innerHTML = '<div class="alert err">' + esc(e.message) + "</div>"; });
  }

  // ================= REVIEW =================
  if (PAGE === "review") {
    refreshComments = function () { return reloadData(); };
    var RID = BOOT.id;
    var R = { data: null, v: null, cmp: null, diff: false };

    function sectionTexts(c) {
      var out = {};
      out.meta = ["Tên: " + c.title, "Dự án: " + (c.project || ""), "Jira: " + c.jira, "Người viết: " + c.author].concat(c.reviewer ? ["Người duyệt: " + c.reviewer] : []).join("\n");
      out.s1 = ["Vấn đề: " + c.s1.problem, "Không làm: " + c.s1.notDoing].concat(c.s1.acceptance.map(function (a) { return "[" + (a.done ? "x" : " ") + "] " + a.text; })).join("\n");
      out.s2 = c.s2.map(function (r) { return r.part + " | " + r.impact + " | " + r.note; }).join("\n");
      out.s3 = ["Luồng chính:"].concat(c.s3.steps.map(function (s, i) { return (i + 1) + ". " + s; })).concat(["Quy tắc: " + c.s3.rules, "Biên:"], c.s3.edges.map(function (r) { return r.situation + " | " + r.handling + " | " + r.message; }), ["Sơ đồ:", c.s3.diagram]).join("\n");
      out.s4 = c.s4.na ? "N/A — " + c.s4.naReason : c.s4.tables.map(function (t) {
        return ["Bảng " + t.name + " (" + t.kind + ")"].concat(t.columns.map(function (k) { return [k.col, k.meaning, k.type, k.nullable, k.def, k.note].join(" | "); })).concat(["Index: " + t.index, "FK: " + t.fk, "Migration: " + t.migration]).join("\n");
      }).join("\n\n");
      out.s5 = c.s5na ? "N/A — " + (c.s5naReason || "") : c.s5.map(function (t) { return "[" + (t.done ? "x" : " ") + "] " + t.text; }).join("\n");
      out.s6 = c.s6.map(function (r) { return r.q + " | " + r.who + " | " + r.answer; }).join("\n");
      return out;
    }
    function lineDiff(a, b) {
      var A = a.split("\n"), B = b.split("\n"), n = A.length, m = B.length;
      var dp = []; for (var i = 0; i <= n; i++) { dp.push(new Array(m + 1).fill(0)); }
      for (i = n - 1; i >= 0; i--) for (var j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      var out = []; i = 0; j = 0;
      while (i < n && j < m) {
        if (A[i] === B[j]) { out.push(["same", A[i]]); i++; j++; }
        else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push(["del", A[i]]); i++; }
        else { out.push(["add", B[j]]); j++; }
      }
      while (i < n) out.push(["del", A[i++]]);
      while (j < m) out.push(["add", B[j++]]);
      return out;
    }
    function renderDiff(oldC, newC, ov, nv) {
      var a = sectionTexts(oldC), b = sectionTexts(newC);
      var h = '<article class="doc diff"><header class="doc-head"><h1>So sánh v' + ov + " → v" + nv + '</h1><p class="muted" style="margin:6px 0 0">Dòng <span class="diff"><span class="ln del" style="display:inline">gạch đỏ</span></span> là nội dung bị xoá ở v' + ov + ', dòng <span class="diff"><span class="ln add" style="display:inline">xanh</span></span> là nội dung thêm ở v' + nv + ".</p></header>";
      var changed = 0;
      SECTIONS.filter(function (s) { return s[0] !== "general"; }).forEach(function (s) {
        var d = lineDiff(a[s[0]] || "", b[s[0]] || "");
        var any = d.some(function (x) { return x[0] !== "same"; });
        h += "<h3>" + esc(s[1]) + "</h3>";
        if (!any) { h += '<p class="nochange">Không đổi</p>'; return; }
        changed++;
        h += "<pre>" + d.map(function (x) { return '<span class="ln ' + x[0] + '">' + (x[0] === "add" ? "+ " : x[0] === "del" ? "− " : "  ") + esc(x[1]) + "</span>"; }).join("") + "</pre>";
      });
      if (!changed) h += '<p class="nochange">Hai phiên bản giống hệt nhau.</p>';
      return h + "</article>";
    }

    function loadVersion(v) { return api("/api/designs/" + RID + "/version?v=" + v); }

    function render() {
      var d = R.data.design, versions = R.data.versions, comments = R.data.comments;
      var opts = function (sel) { return versions.map(function (v) { return '<option value="' + v.version + '"' + (v.version === sel ? " selected" : "") + ">v" + v.version + " · " + esc(v.author || "") + " · " + esc(fmtDate(v.created_at)) + "</option>"; }).join(""); };
      var bySec = {};
      comments.forEach(function (cm) { (bySec[cm.section] = bySec[cm.section] || []).push(cm); });

      var h = '<div class="actionbar no-print"><a class="btn small" href="/designs">← Danh sách</a>' + badge(d.status) +
        '<span style="font-weight:600">' + esc(d.title || "(Chưa đặt tên)") + "</span>" +
        '<span class="spacer"></span>';
      if (versions.length) {
        h += '<label class="diff-ctl">Phiên bản <select class="inp plain" id="ver-pick">' + opts(R.v) + "</select></label>";
        if (versions.length > 1) h += '<label class="diff-ctl"><input type="checkbox" class="cb" id="diff-on"' + (R.diff ? " checked" : "") + '> So sánh với <select class="inp plain" id="cmp-pick">' + opts(R.cmp) + "</select></label>";
        h += '<a class="btn small" href="/api/designs/' + RID + "/export.md?v=" + R.v + '">Tải .md</a><a class="btn small" href="/d/' + RID + "/print?v=" + R.v + '" target="_blank">Bản in</a>';
      }
      h += '<a class="btn small" href="/d/' + RID + '/review">Tải lại</a><a class="btn small" href="/d/' + RID + '">Mở trình soạn</a></div>';
      h += '<div id="alerts"></div>';
      h += '<div class="review-layout"><div id="doc-area">';
      if (!versions.length) h += '<div class="card empty">Design này chưa có phiên bản nào được lưu.</div>';
      else if (R.diff && R.cmpData && R.cmp !== R.v) h += renderDiff(R.cmp < R.v ? R.cmpData.content : R.cur.content, R.cmp < R.v ? R.cur.content : R.cmpData.content, Math.min(R.cmp, R.v), Math.max(R.cmp, R.v));
      else {
        var cbs = {};
        SECTIONS.forEach(function (s) {
          var list = bySec[s[0]] || [];
          var inner = list.map(commentHtml).join("");
          inner += '<div class="comment-form no-print"><textarea class="inp plain" data-cmt-sec="' + s[0] + '" placeholder="Nhận xét cho ' + esc(s[1].toLowerCase()) + '…"></textarea><button type="button" class="btn small" data-cmt-send="' + s[0] + '">Gửi</button></div>';
          cbs[s[0]] = '<div class="sec-comments comment-box">' + (list.length ? '<p class="subhead" style="margin-bottom:2px">Nhận xét</p>' : "") + inner + "</div>";
        });
        // comment chung đặt trước meta
        h += '<div class="card" style="padding:12px 16px;margin-bottom:14px"><h3 style="margin:0 0 4px">Nhận xét chung</h3>' + ((bySec.general || []).map(commentHtml).join("") || '<p class="muted" style="font-size:13px;margin:0">Chưa có nhận xét chung.</p>') +
          '<div class="comment-form no-print"><textarea class="inp plain" data-cmt-sec="general" placeholder="Nhận xét chung…"></textarea><button type="button" class="btn small" data-cmt-send="general">Gửi</button></div></div>';
        h += renderDoc(R.cur.content, d, versions, R.v, cbs);
      }
      h += '</div><aside class="side no-print">';
      h += '<div class="panel"><h3>Quyết định</h3><p style="margin:0 0 8px;font-size:13px">Trạng thái hiện tại: ' + badge(d.status) + "</p>";
      h += '<div class="decision">' + (USER ? signedInField("Bạn đang đăng nhập") : nameField("reviewer-name", "Tên người duyệt / người nhận xét", DEFAULT_REVIEWER)) + '<textarea class="inp plain" id="decision-cmt" placeholder="Nhận xét (bắt buộc khi yêu cầu sửa)"></textarea>' + (USER && !USER.canApprove ? '<p class="muted approve-note" style="margin:0 0 6px;font-size:12.5px">Chỉ Phạm Văn Khánh được duyệt design. Bạn vẫn có thể nhận xét và Yêu cầu sửa.</p>' : "") + '<div class="row">' + (USER && !USER.canApprove ? "" : '<button class="btn ok" id="btn-approve"' + (!versions.length ? " disabled" : "") + '>Duyệt</button>') + '<button class="btn warn" id="btn-changes"' + (!versions.length ? " disabled" : "") + ">Yêu cầu sửa</button></div></div>";
      h += "</div>";
      h += reviewerPanelHtml(R.data, R.cur ? R.cur.content : (R.data.draft || R.data.empty));
      h += '<div class="panel"><h3>Phiên bản đang xem</h3>' + (R.cur ? '<p style="margin:0;font-size:13px"><span class="v" style="font-family:var(--mono);font-weight:600">v' + R.cur.version + "</span> · " + esc(R.cur.author || "—") + "<br><span class=\"muted\">" + esc(fmtTime(R.cur.created_at)) + (R.cur.note ? " · " + esc(R.cur.note) : "") + "</span></p>" : '<p class="muted" style="margin:0">—</p>') + "</div>";
      if (!USER || USER.canDelete) h += '<div class="panel"><h3>Khác</h3><button class="btn small danger" id="btn-delete">Xoá design này</button></div>';
      h += "</aside></div>";
      $("#app").innerHTML = h;
      autosizeAll($("#app"));
      bind();
      renderMermaidIn($("#app"));
      if (JIRA_ON && R.cur) jiraLookup(R.cur.content.jira, $("#jira-info-ro"));
    }

    function alertBox(kind, msg) { $("#alerts").innerHTML = '<div class="alert ' + kind + '">' + esc(msg) + "</div>"; }

    function bind() {
      bindReviewerPanel(RID, function () { return reloadData(); });
      var vp = $("#ver-pick");
      if (vp) vp.addEventListener("change", function () { R.v = +vp.value; history.replaceState(null, "", "/d/" + RID + "/review?v=" + R.v); refresh(); });
      var don = $("#diff-on");
      if (don) don.addEventListener("change", function () { R.diff = don.checked; refresh(); });
      var cp = $("#cmp-pick");
      if (cp) cp.addEventListener("change", function () { R.cmp = +cp.value; if (R.diff) refresh(); });
      $$("[data-cmt-send]").forEach(function (b) {
        b.addEventListener("click", function () {
          var sec = b.getAttribute("data-cmt-send");
          var ta = $('[data-cmt-sec="' + sec + '"]');
          var body = ta.value.trim(); if (!body) return;
          var who = USER ? USER.name : nameValue("reviewer-name");
          if (!who) { alertBox("err", "Vui lòng nhập tên người nhận xét ở khung Quyết định."); if ($("#reviewer-name")) $("#reviewer-name").focus(); return; }
          rememberName(who);
          api("/api/designs/" + RID + "/comments", { method: "POST", body: { section: sec, body: body, version: R.v, author: who } }).then(function () { return reloadData(); }).catch(function (e) { alert(e.message); });
        });
      });
      function decide(decision) {
        var c = $("#decision-cmt").value.trim();
        if (decision === "request_changes" && !c) { alertBox("err", "Yêu cầu sửa cần ghi comment."); $("#decision-cmt").focus(); return; }
        var who = USER ? USER.name : nameValue("reviewer-name");
        if (!who) { alertBox("err", "Vui lòng nhập tên người duyệt."); $("#reviewer-name").focus(); return; }
        rememberName(who);
        api("/api/designs/" + RID + "/review", { method: "POST", body: { decision: decision, comment: c, version: R.v, author: who } }).then(function () { return reloadData(); }).then(function () {
          alertBox("ok", decision === "approve" ? "Đã duyệt design." : "Đã yêu cầu sửa. Dev sẽ thấy nhận xét trong trình soạn.");
        }).catch(function (e) { alertBox("err", e.message); });
      }
      var ap = $("#btn-approve"); if (ap) ap.addEventListener("click", function () { decide("approve"); });
      var rc = $("#btn-changes"); if (rc) rc.addEventListener("click", function () { decide("request_changes"); });
      var del = $("#btn-delete");
      if (del) del.addEventListener("click", function () {
        if (!confirm("Xoá design này cùng toàn bộ phiên bản và nhận xét?")) return;
        api("/api/designs/" + RID, { method: "DELETE" }).then(function () { location.href = "/designs"; }).catch(function (e) { alert(e.message); });
      });
    }

    function refresh() {
      var jobs = [loadVersion(R.v).then(function (v) { R.cur = v; })];
      if (R.diff && R.cmp) jobs.push(loadVersion(R.cmp).then(function (v) { R.cmpData = v; }));
      return Promise.all(jobs).then(render);
    }
    function reloadData() {
      return api("/api/designs/" + RID).then(function (data) { R.data = data; return refresh(); });
    }
    api("/api/designs/" + RID).then(function (data) {
      R.data = data;
      var vs = data.versions;
      var qv = parseInt(new URLSearchParams(location.search).get("v") || "", 10);
      R.v = vs.some(function (v) { return v.version === qv; }) ? qv : data.design.latest_version;
      R.cmp = R.v > 1 ? R.v - 1 : (vs.length > 1 ? vs[vs.length - 1].version : R.v);
      if (!vs.length) { R.cur = null; render(); return; }
      return refresh();
    }).catch(function (e) { $("#app").innerHTML = '<div class="alert err">' + esc(e.message) + "</div>"; });
  }

  // ================= PRINT =================
  if (PAGE === "print") {
    var PID = BOOT.id;
    var pv = parseInt(new URLSearchParams(location.search).get("v") || "", 10) || null;
    api("/api/designs/" + PID).then(function (data) {
      var v = pv || data.design.latest_version;
      if (!v) { $("#app").innerHTML = '<div class="alert err">Chưa có phiên bản nào được lưu.</div>'; return; }
      return api("/api/designs/" + PID + "/version?v=" + v).then(function (ver) {
        $("#app").innerHTML = '<div class="actionbar no-print"><a class="btn small" href="/d/' + PID + '/review?v=' + v + '">← Review</a><span>Bản in · v' + v + '</span><span class="spacer"></span><a class="btn small" href="/api/designs/' + PID + "/export.md?v=" + v + '">Tải .md</a><button class="btn primary small" id="do-print">In / Lưu PDF</button></div>' +
          renderDoc(ver.content, data.design, data.versions, v, {});
        if (JIRA_ON) jiraLookup(ver.content.jira, $("#jira-info-ro"));
        // Vẽ sơ đồ xong mới cho in, để bản in/PDF có hình
        var pb = $("#do-print"); pb.disabled = true;
        renderMermaidIn($("#app")).then(function () { pb.disabled = false; });
        pb.addEventListener("click", function () { window.print(); });
        window.addEventListener("beforeprint", function () { $$("details.mermaid-source").forEach(function (d) { d.open = false; }); });
      });
    }).catch(function (e) { $("#app").innerHTML = '<div class="alert err">' + esc(e.message) + "</div>"; });
  }
})();
