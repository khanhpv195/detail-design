/* Token API cá nhân — trang /tokens */
(function () {
  "use strict";
  if (document.body.getAttribute("data-page") !== "tokens") return;
  var root = document.getElementById("tokens-app");
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function fmt(iso) {
    if (!iso) return "—";
    return new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Saigon", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  }
  function api(path, opts) {
    opts = opts || {};
    var init = { method: opts.method || "GET", headers: { accept: "application/json" }, credentials: "same-origin" };
    if (opts.body !== undefined) { init.headers["content-type"] = "application/json"; init.body = JSON.stringify(opts.body); }
    return fetch(path, init).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) throw new Error(d.error || ("HTTP " + r.status));
        return d;
      });
    });
  }
  var fresh = null; // token vừa tạo, chỉ hiện một lần
  function render(tokens) {
    var h = [];
    h.push('<div class="page-head"><h1>Token API cá nhân</h1></div>');
    h.push('<p class="muted">Dùng token để Claude Code hoặc agent khác kết nối tới MCP <code>' + esc(location.origin) + '/mcp</code> hoặc REST <code>' + esc(location.origin) + '/api/v1</code>. Token mang đúng quyền của bạn (' + esc((window.__BOOT__.user || {}).email || "") + '). Không chia sẻ token; thu hồi ngay nếu bị lộ.</p>');
    if (fresh) {
      h.push('<div class="card" id="fresh-token" style="padding:16px;margin:12px 0;border:2px solid #2e7d32"><b>Token mới "' + esc(fresh.info.name) + '"</b><p>Chỉ hiện một lần. Hãy sao chép và lưu ở nơi an toàn.</p>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><code id="fresh-token-value" style="user-select:all;word-break:break-all">' + esc(fresh.token) + '</code><button class="btn small" id="copy-token">Sao chép</button><button class="btn small" id="hide-token">Đã lưu, ẩn đi</button></div>' +
        '<p class="muted" style="margin-top:8px">Ví dụ: <code>claude mcp add --transport http detail-design ' + esc(location.origin) + '/mcp --header "Authorization: Bearer ' + esc(fresh.token) + '"</code></p></div>');
    }
    h.push('<form id="token-form" class="card" style="padding:16px;margin:12px 0;display:flex;gap:8px;flex-wrap:wrap;align-items:center"><label for="token-name">Tên token</label><input id="token-name" maxlength="80" placeholder="VD: Claude Code laptop"><button class="btn primary" type="submit">+ Tạo token</button><span id="token-msg" class="muted"></span></form>');
    h.push('<div class="card"><table class="tbl" id="token-list" style="width:100%"><thead><tr><th>Tên</th><th>Token</th><th>Tạo lúc</th><th>Dùng lần cuối</th><th>Trạng thái</th><th></th></tr></thead><tbody>');
    if (!tokens.length) h.push('<tr><td colspan="6" class="empty">Chưa có token nào.</td></tr>');
    tokens.forEach(function (t) {
      h.push('<tr data-id="' + esc(t.id) + '"><td>' + esc(t.name) + '</td><td><code>' + esc(t.prefix) + '…</code></td><td>' + esc(fmt(t.created_at)) + '</td><td>' + esc(fmt(t.last_used_at)) + '</td><td>' + (t.revoked_at ? 'Đã thu hồi ' + esc(fmt(t.revoked_at)) : 'Đang hoạt động') + '</td><td>' +
        (t.revoked_at ? '' : '<button class="btn small danger" data-revoke="' + esc(t.id) + '">Thu hồi</button>') + '</td></tr>');
    });
    h.push('</tbody></table></div>');
    root.innerHTML = h.join("");
    document.getElementById("token-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var name = document.getElementById("token-name").value;
      api("/api/tokens", { method: "POST", body: { name: name } }).then(function (d) { fresh = d; return load(); }).catch(function (err) { document.getElementById("token-msg").textContent = err.message; });
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-revoke]"), function (b) {
      b.addEventListener("click", function () {
        if (!confirm("Thu hồi token này? Agent đang dùng token sẽ bị từ chối ngay.")) return;
        api("/api/tokens/" + b.getAttribute("data-revoke"), { method: "DELETE" }).then(function () { if (fresh && fresh.info.id === b.getAttribute("data-revoke")) fresh = null; return load(); }).catch(function (err) { alert(err.message); });
      });
    });
    var copy = document.getElementById("copy-token");
    if (copy) copy.addEventListener("click", function () { if (navigator.clipboard) navigator.clipboard.writeText(fresh.token).then(function () { copy.textContent = "Đã sao chép"; }); });
    var hide = document.getElementById("hide-token");
    if (hide) hide.addEventListener("click", function () { fresh = null; load(); });
  }
  function load() {
    return api("/api/tokens").then(function (d) { render(d.tokens || []); }).catch(function (err) { root.innerHTML = '<div class="alert err">' + esc(err.message) + "</div>"; });
  }
  load();
})();
