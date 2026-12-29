
/* Đọc CSV và XLSX ngay trên trình duyệt. */
(function (root) {
  "use strict";
  var HEADERS = ["Tên story", "Là (vai trò)", "Tôi muốn (mục tiêu)", "Để (lợi ích)", "Tiêu chí chấp nhận", "Độ ưu tiên"];
  function key(s) {
    return String(s == null ? "" : s).replace(/^\uFEFF/, "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }
  var ALIASES = {
    title: ["ten story", "ten user story", "tieu de", "title", "name"],
    as_role: ["la vai tro", "vai tro", "as role", "role", "as a"],
    want: ["toi muon muc tieu", "toi muon", "muc tieu", "want", "i want"],
    benefit: ["de loi ich", "loi ich", "benefit", "so that"],
    acceptance: ["tieu chi chap nhan", "tieu chi nghiem thu", "acceptance", "acceptance criteria"],
    priority: ["do uu tien", "uu tien", "priority"]
  };
  function parseCSV(text) {
    text = String(text || "").replace(/^\uFEFF/, "");
    var first = "", quoted = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (ch === '"') quoted = !quoted;
      if (!quoted && (ch === "\n" || ch === "\r")) break;
      first += ch;
    }
    var counts = { ",": 0, ";": 0, "\t": 0 };
    quoted = false;
    for (var j = 0; j < first.length; j++) {
      if (first[j] === '"') quoted = !quoted;
      else if (!quoted && Object.prototype.hasOwnProperty.call(counts, first[j])) counts[first[j]]++;
    }
    var delim = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; })[0];
    var rows = [], row = [], cell = "", inQuote = false, line = 1, rowLine = 1;
    function endRow() { row.line = rowLine; rows.push(row); row = []; cell = ""; }
    for (var k = 0; k < text.length; k++) {
      var c = text[k];
      if (inQuote) {
        if (c === '"') {
          if (text[k + 1] === '"') { cell += '"'; k++; }
          else inQuote = false;
        } else {
          cell += c;
          if (c === "\n") line++;
        }
      } else if (c === '"') {
        if (cell !== "") throw new Error("Dấu ngoặc kép không hợp lệ ở dòng " + line + ".");
        inQuote = true;
      } else if (c === delim) {
        row.push(cell); cell = "";
      } else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[k + 1] === "\n") k++;
        endRow(); line++; rowLine = line;
      } else cell += c;
    }
    if (inQuote) throw new Error("Tệp CSV thiếu dấu ngoặc kép đóng.");
    if (cell !== "" || row.length) endRow();
    return rows;
  }

  async function unzip(buffer) {
    var bytes = new Uint8Array(buffer), view = new DataView(buffer);
    var eocd = -1;
    for (var i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("Tệp XLSX không hợp lệ hoặc đã được mã hoá.");
    var count = view.getUint16(eocd + 10, true), offset = view.getUint32(eocd + 16, true);
    if (count > 2000) throw new Error("Tệp XLSX có quá nhiều thành phần.");
    var entries = {}, total = 0, dec = new TextDecoder("utf-8");
    for (var n = 0; n < count; n++) {
      if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) throw new Error("Cấu trúc tệp XLSX không hợp lệ.");
      var flags = view.getUint16(offset + 8, true), method = view.getUint16(offset + 10, true);
      var csize = view.getUint32(offset + 20, true), usize = view.getUint32(offset + 24, true);
      var nlen = view.getUint16(offset + 28, true), xlen = view.getUint16(offset + 30, true), clen = view.getUint16(offset + 32, true);
      var local = view.getUint32(offset + 42, true);
      var name = dec.decode(bytes.subarray(offset + 46, offset + 46 + nlen));
      offset += 46 + nlen + xlen + clen;
      if (!(name === "xl/workbook.xml" || name === "xl/_rels/workbook.xml.rels" || name === "xl/sharedStrings.xml" || /^xl\/worksheets\/[^/]+\.xml$/.test(name))) continue;
      if (flags & 1) throw new Error("Không hỗ trợ tệp XLSX được mã hoá.");
      total += usize;
      if (total > 20 * 1024 * 1024) throw new Error("Nội dung tệp XLSX quá lớn.");
      if (local + 30 > bytes.length || view.getUint32(local, true) !== 0x04034b50) throw new Error("Cấu trúc tệp XLSX không hợp lệ.");
      var start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      var data = bytes.subarray(start, start + csize);
      if (method === 0) entries[name] = dec.decode(data);
      else if (method === 8) {
        if (typeof DecompressionStream === "undefined") throw new Error("Trình duyệt không hỗ trợ đọc XLSX. Hãy cập nhật trình duyệt hoặc lưu tệp thành CSV.");
        var stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
        var reader = stream.getReader(), chunks = [], size = 0;
        while (true) {
          var part = await reader.read();
          if (part.done) break;
          size += part.value.length;
          if (size > 20 * 1024 * 1024) { await reader.cancel(); throw new Error("Nội dung tệp XLSX quá lớn."); }
          chunks.push(part.value);
        }
        var out = new Uint8Array(size), pos = 0;
        chunks.forEach(function (chunk) { out.set(chunk, pos); pos += chunk.length; });
        entries[name] = dec.decode(out);
      } else throw new Error("Tệp XLSX dùng kiểu nén không được hỗ trợ.");
    }
    return entries;
  }
  function xml(text) {
    if (!text) throw new Error("Tệp XLSX thiếu dữ liệu bảng tính.");
    var doc = new DOMParser().parseFromString(text, "application/xml");
    if (doc.getElementsByTagName("parsererror").length) throw new Error("Không đọc được nội dung XLSX.");
    return doc;
  }
  function tags(el, name) { return Array.prototype.slice.call(el.getElementsByTagNameNS("*", name)); }
  function richText(el) {
    return tags(el, "t").filter(function (t) { return !t.parentNode || t.parentNode.localName !== "rPh"; }).map(function (t) { return t.textContent; }).join("");
  }
  async function parseXLSX(buffer) {
    var files = await unzip(buffer);
    var wb = xml(files["xl/workbook.xml"]);
    var sheet = tags(wb, "sheet")[0];
    if (!sheet) throw new Error("Tệp XLSX không có trang tính.");
    var rid = sheet.getAttribute("r:id") || sheet.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
    var target = "xl/worksheets/sheet1.xml";
    if (files["xl/_rels/workbook.xml.rels"]) {
      var rels = tags(xml(files["xl/_rels/workbook.xml.rels"]), "Relationship");
      var rel = rels.find(function (r) { return r.getAttribute("Id") === rid; });
      if (rel) {
        var t = rel.getAttribute("Target") || "";
        target = t.charAt(0) === "/" ? t.slice(1) : "xl/" + t.replace(/^\.\//, "");
      }
    }
    var shared = files["xl/sharedStrings.xml"] ? tags(xml(files["xl/sharedStrings.xml"]), "si").map(richText) : [];
    var doc = xml(files[target]);
    return tags(doc, "row").map(function (r, index) {
      var row = [];
      row.line = Number(r.getAttribute("r")) || index + 1;
      tags(r, "c").forEach(function (c, ci) {
        var ref = c.getAttribute("r") || "", col = 0;
        var letters = ref.match(/^[A-Z]+/i);
        if (letters) {
          letters[0].toUpperCase().split("").forEach(function (ch) { col = col * 26 + ch.charCodeAt(0) - 64; });
          col--;
        } else col = ci;
        if (col > 100) return;
        var type = c.getAttribute("t"), v = tags(c, "v")[0], value = v ? v.textContent : "";
        if (type === "s") value = shared[Number(value)] || "";
        else if (type === "inlineStr") value = richText(c);
        else if (type === "e") { row.errors = (row.errors || []).concat(["Ô " + ref + " chứa lỗi Excel."]); }
        if (tags(c, "f").length) row.errors = (row.errors || []).concat(["Ô " + ref + " chứa công thức; hãy chuyển thành giá trị."]);
        row[col] = value;
      });
      return row;
    });
  }
  function priority(v) {
    var k = key(v);
    if (!k) return "medium";
    return ({ "cao": "high", "high": "high", "trung binh": "medium", "medium": "medium", "thap": "low", "low": "low" })[k] || null;
  }
  function validateRows(rows) {
    var nonEmpty = rows.filter(function (r) { return Array.prototype.some.call(r, function (c) { return String(c == null ? "" : c).trim() !== ""; }) || (r.errors && r.errors.length); });
    if (!nonEmpty.length) throw new Error("Tệp không có dữ liệu.");
    var header = nonEmpty[0], map = {};
    Array.prototype.forEach.call(header, function (h, i) {
      var k = key(h);
      Object.keys(ALIASES).forEach(function (f) {
        if (ALIASES[f].indexOf(k) >= 0) {
          if (map[f] !== undefined) throw new Error("Cột bị trùng: " + h);
          map[f] = i;
        }
      });
    });
    if (map.title === undefined) throw new Error("Thiếu cột “Tên story”. Hãy dùng tệp mẫu.");
    var data = nonEmpty.slice(1);
    if (!data.length) throw new Error("Tệp chưa có user story nào.");
    if (data.length > 500) throw new Error("Mỗi lần chỉ nhập tối đa 500 user story.");
    return data.map(function (r, idx) {
      function get(f) { return map[f] === undefined ? "" : String(r[map[f]] == null ? "" : r[map[f]]).trim(); }
      var errors = (r.errors || []).slice(), warnings = [];
      var pr = priority(get("priority"));
      var story = {
        title: get("title"), as_role: get("as_role"), want: get("want"), benefit: get("benefit"),
        acceptance: get("acceptance").split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean).map(function (x) { return { text: x, done: false }; }),
        priority: pr || "medium"
      };
      if (!story.title) errors.push("Thiếu tên story.");
      if (story.title.length > 300) errors.push("Tên story quá 300 ký tự.");
      if (story.as_role.length > 300) errors.push("Vai trò quá 300 ký tự.");
      if (story.want.length > 3000) errors.push("Mục tiêu quá 3000 ký tự.");
      if (story.benefit.length > 3000) errors.push("Lợi ích quá 3000 ký tự.");
      if (story.acceptance.length > 100 || story.acceptance.some(function (a) { return a.text.length > 2000; })) errors.push("Tiêu chí chấp nhận quá dài hoặc quá nhiều.");
      if (!pr) errors.push("Độ ưu tiên phải là Cao, Trung bình hoặc Thấp.");
      for (var c = 0; c < r.length; c++) {
        if (String(r[c] == null ? "" : r[c]).trim() && Object.keys(map).every(function (f) { return map[f] !== c; })) {
          warnings.push("Bỏ qua dữ liệu ở cột " + (c + 1) + " không có trong mẫu.");
        }
      }
      if (!story.as_role || !story.want || !story.benefit || !story.acceptance.length) warnings.push("Cần bổ sung nội dung trước khi gửi duyệt.");
      return { line: r.line || idx + 2, story: story, errors: errors, warnings: warnings };
    });
  }
  async function readFile(file) {
    if (!file) throw new Error("Chưa chọn tệp.");
    if (file.size > 5 * 1024 * 1024) throw new Error("Tệp vượt quá 5 MB.");
    var name = file.name.toLowerCase(), rows;
    if (name.endsWith(".csv")) {
      var text;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()); }
      catch (e) { throw new Error("Tệp CSV cần được lưu với mã hoá UTF-8."); }
      rows = parseCSV(text);
    } else if (name.endsWith(".xlsx")) rows = await parseXLSX(await file.arrayBuffer());
    else throw new Error("Chỉ hỗ trợ tệp .csv hoặc .xlsx.");
    return validateRows(rows);
  }
  function sampleRows() {
    return [HEADERS, ["Đăng nhập bằng mã OTP", "người dùng", "đăng nhập bằng mã OTP", "truy cập ứng dụng an toàn", "Mã OTP hết hạn sau 5 phút.\nMỗi mã chỉ dùng được một lần.", "Cao"]];
  }
  function csvTemplate() {
    return "\uFEFF" + sampleRows().map(function (r) { return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(","); }).join("\r\n") + "\r\n";
  }
  function crc32(bytes) {
    var crc = -1;
    for (var i = 0; i < bytes.length; i++) {
      crc ^= bytes[i];
      for (var j = 0; j < 8; j++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
    return (crc ^ -1) >>> 0;
  }
  function xlsxTemplate() {
    var x = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]; }); };
    var sheet = '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="6" width="30" customWidth="1"/></cols><sheetData>' +
      sampleRows().map(function (r, i) {
        return '<row r="' + (i + 1) + '">' + r.map(function (c, j) {
          return '<c r="' + String.fromCharCode(65 + j) + (i + 1) + '" t="inlineStr"><is><t xml:space="preserve">' + x(c) + '</t></is></c>';
        }).join("") + '</row>';
      }).join("") + '</sheetData></worksheet>';
    var files = [
      ["[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'],
      ["_rels/.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ["xl/workbook.xml", '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="User story" sheetId="1" r:id="rId1"/></sheets></workbook>'],
      ["xl/_rels/workbook.xml.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
      ["xl/worksheets/sheet1.xml", sheet]
    ];
    var enc = new TextEncoder(), local = [], central = [], offset = 0;
    files.forEach(function (f) {
      var name = enc.encode(f[0]), data = enc.encode(f[1]), crc = crc32(data);
      var h = new Uint8Array(30 + name.length), v = new DataView(h.buffer);
      v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint32(14, crc, true);
      v.setUint32(18, data.length, true); v.setUint32(22, data.length, true); v.setUint16(26, name.length, true); h.set(name, 30);
      var c = new Uint8Array(46 + name.length), w = new DataView(c.buffer);
      w.setUint32(0, 0x02014b50, true); w.setUint16(4, 20, true); w.setUint16(6, 20, true);
      w.setUint32(16, crc, true); w.setUint32(20, data.length, true); w.setUint32(24, data.length, true);
      w.setUint16(28, name.length, true); w.setUint32(42, offset, true); c.set(name, 46);
      local.push(h, data); central.push(c); offset += h.length + data.length;
    });
    var csize = central.reduce(function (n, c) { return n + c.length; }, 0);
    var end = new Uint8Array(22), e = new DataView(end.buffer);
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, csize, true); e.setUint32(16, offset, true);
    return new Blob(local.concat(central, [end]), { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }
  var api = { parseCSV: parseCSV, parseXLSX: parseXLSX, validateRows: validateRows, readFile: readFile, csvTemplate: csvTemplate, xlsxTemplate: xlsxTemplate };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.StoryImport = api;
})(typeof window !== "undefined" ? window : globalThis);
