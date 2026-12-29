import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const puppeteer = require(process.env.PUPPETEER_PATH || fileURLToPath(new URL("../tools/node_modules/puppeteer-core", import.meta.url)));
const A = process.env.DD_ADMIN || "http://127.0.0.1:19121";
const M = process.env.DD_MEMBER || "http://127.0.0.1:19122";
const D = process.env.DD_DUNG || "http://127.0.0.1:19123";
const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dd-browser-"));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const errors = [];
let passed = 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function open(base, url) {
  const p = await browser.newPage();
  await p.setViewport({ width: 1440, height: 1000 });
  p.on("pageerror", e => errors.push(url + ": " + e.message));
  p.on("dialog", d => d.accept());
  await p.goto(base + url, { waitUntil: "networkidle0" });
  return p;
}
async function click(p, act, arg) {
  const sel = '[data-pa="' + act + '"]' + (arg !== undefined ? '[data-arg="' + arg + '"]' : "");
  await p.waitForSelector(sel, { timeout: 10000 });
  await p.$eval(sel, e => e.click());
  await sleep(100);
}
async function has(p, text) {
  await p.waitForFunction(t => document.body.innerText.includes(t), { timeout: 10000 }, text);
}
async function test(name, fn) { await fn(); passed++; console.log("PASS browser: " + name); }
async function upload(p, file) {
  const input = await p.$("#pm-import-file");
  await input.uploadFile(file);
}
async function api(base, method, url, body) {
  const r = await fetch(base + url, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json(); assert(r.ok, JSON.stringify(d)); return d;
}

try {
  let p, pid;
  await test("tạo dự án qua wizard và nhập CSV", async () => {
    p = await open(M, "/");
    await has(p, "Juuse");
    await p.goto(M + "/projects/new", { waitUntil: "networkidle0" });
    await p.waitForSelector("#pf-name");
    await p.type("#pf-name", "Dự án trình duyệt");
    await click(p, "wiz-next");
    await p.type("#pf-goals", "Mục tiêu kiểm thử");
    await click(p, "wiz-next");
    await click(p, "import");
    const csv = path.join(tmp, "stories.csv");
    fs.writeFileSync(csv, '\uFEFFTên story,Là (vai trò),Tôi muốn (mục tiêu),Để (lợi ích),Tiêu chí chấp nhận,Độ ưu tiên\r\n"Story CSV","người dùng","xem, tìm kiếm","tiết kiệm thời gian","Tiêu chí 1\nTiêu chí 2",Cao\r\n');
    await upload(p, csv);
    await has(p, "1 dòng · 1 hợp lệ · 0 lỗi");
    await p.click("#pm-import-save");
    await has(p, "User story ban đầu (1)");
    await click(p, "wiz-next");
    await click(p, "wiz-create");
    await p.waitForFunction(() => /^\/projects\/p-/.test(location.pathname), { timeout: 10000 });
    await p.waitForSelector(".pm-tabs");
    pid = new URL(p.url()).pathname.split("/").pop();
  });

  await test("thêm nhanh, sửa, Kanban và tạo design", async () => {
    await click(p, "tab", "stories");
    await p.type("#pm-quick", "Story thêm nhanh");
    await p.keyboard.press("Enter");
    await has(p, "Story thêm nhanh");
    await click(p, "mode", "kanban");
    await p.waitForSelector(".pm-kanban");
    await click(p, "mode", "list");
    const data = await api(M, "GET", "/api/projects/" + pid);
    const quick = data.stories.find(s => s.title === "Story thêm nhanh");
    await click(p, "open-story", quick.id);
    await p.waitForSelector("#pf-as_role");
    await p.type("#pf-as_role", "người dùng");
    await p.type("#pf-want", "lưu dữ liệu");
    await p.type("#pf-benefit", "dùng lại");
    await p.type("#pm-new-ac", "Dữ liệu được lưu");
    await p.keyboard.press("Enter");
    await click(p, "save-story");
    await has(p, "Đã lưu user story.");
    await click(p, "transition", "review");
    await p.waitForFunction(() => !document.querySelector('[data-pa="transition"][data-arg="review"]'));
    await click(p, "create-design", quick.id);
    await p.click("#pm-confirm");
    await p.waitForFunction(() => location.pathname.startsWith("/d/"), { timeout: 10000 });
    await has(p, "User story liên kết (1)");
    await p.waitForSelector('[data-path="title"]');
    assert.equal(await p.$eval('[data-path="title"]', e => e.value), "Story thêm nhanh");
  });

  await test("xem trước XLSX, báo lỗi và lưu", async () => {
    await p.goto(M + "/projects/" + pid + "#stories", { waitUntil: "networkidle0" });
    await click(p, "import");
    const valid = path.join(tmp, "valid.xlsx"), invalid = path.join(tmp, "invalid.xlsx");
    execFileSync("python3", [path.join(here, "make-xlsx.py"), valid, invalid]);
    await upload(p, invalid);
    await has(p, "1 lỗi");
    assert.equal(await p.$eval("#pm-import-save", e => e.disabled), true);
    assert.equal((await api(M, "GET", "/api/projects/" + pid)).stories.length, 2);
    await upload(p, valid);
    await has(p, "1 dòng · 1 hợp lệ · 0 lỗi");
    await p.click("#pm-import-save");
    await p.waitForFunction(() => !document.querySelector("#pm-dialog")); await p.waitForSelector("#pm-dialog", { hidden: true });
    await has(p, "Story XLSX");
    assert.equal((await api(M, "GET", "/api/projects/" + pid)).stories.length, 3);

    const templateOk = await p.evaluate(async () => {
      const blob = window.StoryImport.xlsxTemplate();
      const rows = await window.StoryImport.readFile(new File([blob], "mau.xlsx"));
      const csv = await window.StoryImport.readFile(new File([window.StoryImport.csvTemplate()], "mau.csv"));
      return rows.length === 1 && csv.length === 1 && !rows[0].errors.length && !csv[0].errors.length;
    });
    assert(templateOk);
  });

  await test("cài đặt webhook, lưu trữ và khôi phục", async () => {
    await click(p, "tab", "settings");
    await p.waitForSelector("#pf-lark_webhook_url");
    const hook = "https://open.larksuite.com/open-apis/bot/v2/hook/browser-test-secret";
    await p.type("#pf-lark_webhook_url", hook);
    await click(p, "save-settings");
    await has(p, "Đã lưu cài đặt dự án.");
    assert(!(await p.content()).includes("browser-test-secret"));
    await click(p, "archive");
    await sleep(200);
    if (await p.$("#pm-confirm")) await p.click("#pm-confirm");
    await has(p, "Dự án đã lưu trữ");
    await click(p, "restore");
    await has(p, "Đã khôi phục dự án.");
    await p.close();
  });

  await test("Khánh duyệt story", async () => {
    const data = await api(A, "GET", "/api/projects/" + pid);
    const s = data.stories.find(x => x.status === "review");
    assert(s);
    const a = await open(A, "/projects/" + pid + "#story=" + s.id);
    await click(a, "transition", "approved");
    await has(a, "Đã chuyển sang “Đã duyệt”.");
    await a.goto(A + "/designs", { waitUntil: "networkidle0" });
    await a.waitForSelector("#new-design");
    await a.click("#new-design");
    await a.waitForSelector("#m-project");
    await a.close();
  });

  await test("Dung chỉ xem Singular", async () => {
    const d = await open(D, "/");
    await d.waitForSelector(".pm-project");
    const names = await d.$$eval(".pm-project h2", els => els.map(e => e.textContent));
    assert.deepEqual(names, ["Singular Vaults & Options Trading Development"]);
    await d.goto(D + "/projects/singular#stories", { waitUntil: "networkidle0" });
    await d.waitForSelector(".pm-tabs");
    assert.equal(await d.$("#pm-quick"), null);
    await d.close();
  });

  await test("điều hướng và xoá dự án trên giao diện", async () => {
    const created = await api(A, "POST", "/api/projects", { name: "Dự án xoá trên trình duyệt", stories: [{ title: "Story sẽ xoá" }] });
    const id = created.project.id;
    const design = await api(A, "POST", "/api/designs", { title: "Design sẽ xoá", project_id: id, author: "Phạm Văn Khánh" });

    const m = await open(M, "/projects/" + id + "#settings");
    await m.waitForSelector("#pm-project-form");
    assert.equal(await m.$('[data-pa="delete-project"]'), null);
    await m.close();

    const a = await open(A, "/?status=draft&page=1");
    assert.equal(new URL(a.url()).pathname, "/designs");
    assert.equal(new URL(a.url()).search, "?status=draft");
    await a.waitForSelector("#new-design");
    assert.deepEqual(await a.$$eval(".topnav", els => els.map(e => e.textContent.trim())), ["Dự án", "Danh sách design", "Token API"]);

    await a.goto(A + "/projects/" + id + "#settings", { waitUntil: "networkidle0" });
    await click(a, "delete-project", id);
    await a.waitForSelector("#pm-delete-name");
    const counts = await a.$eval("#pm-delete-counts", e => e.innerText);
    assert(counts.includes("1 detail design") && counts.includes("1 user story") && counts.includes("0 liên kết"), counts);
    assert.equal(await a.$eval("#pm-delete-confirm", e => e.disabled), true);
    await a.type("#pm-delete-name", "sai tên");
    assert.equal(await a.$eval("#pm-delete-confirm", e => e.disabled), true);
    await a.$eval("#pm-delete-name", e => { e.value = ""; });
    await a.type("#pm-delete-name", "Dự án xoá trên trình duyệt");
    assert.equal(await a.$eval("#pm-delete-confirm", e => e.disabled), false);
    await a.click("#pm-delete-confirm");
    await a.waitForFunction(() => location.pathname === "/");
    await a.waitForSelector(".pm-project");
    assert.equal((await fetch(A + "/api/projects/" + id)).status, 404);
    assert.equal((await fetch(A + "/api/designs/" + design.id)).status, 404);

    const archived = await api(A, "POST", "/api/projects", { name: "Dự án lưu trữ sẽ xoá" });
    await api(A, "POST", "/api/projects/" + archived.project.id + "/archive", {});
    await a.reload({ waitUntil: "networkidle0" });
    await a.waitForSelector("[data-archived]");
    await a.$eval("[data-archived]", e => { e.checked = true; e.dispatchEvent(new Event("change", { bubbles: true })); });
    await click(a, "delete-project", archived.project.id);
    await a.waitForSelector("#pm-delete-name");
    await a.type("#pm-delete-name", "Dự án lưu trữ sẽ xoá");
    await a.click("#pm-delete-confirm");
    await has(a, "Đã xoá dự án");
    await a.close();
  });

  await test("trang review: Chọn user story và Lưu liên kết", async () => {
    const created = await api(M, "POST", "/api/projects", {
      name: "Dự án kiểm thử liên kết review",
      stories: [{ title: "Story liên kết từ review" }, { title: "Story không chọn" }],
    });
    const projectId = created.project.id;
    const data = await api(M, "GET", "/api/projects/" + projectId);
    const story = data.stories.find(x => x.title === "Story liên kết từ review");
    assert.ok(story);
    const design = await api(M, "POST", "/api/designs", { title: "Design kiểm thử liên kết", project_id: projectId, author: "member@holatech.tech" });
    assert.deepEqual((await api(M, "GET", "/api/designs/" + design.id + "/stories")).linked, []);

    const review = await open(M, "/d/" + design.id + "/review");
    try {
      assert.equal(new URL(review.url()).pathname, "/d/" + design.id + "/review");
      await review.waitForSelector("#pm-edit-design-links", { visible: true, timeout: 10000 });
      await review.click("#pm-edit-design-links");
      const checkbox = '#pm-dialog input[value="' + story.id + '"]';
      await review.waitForSelector(checkbox, { visible: true, timeout: 10000 });
      await review.click(checkbox);
      assert.equal(await review.$eval(checkbox, e => e.checked), true);
      await review.click("#pm-save-design-links");
      await review.waitForFunction(() => {
        const t = document.querySelector("#pm-toast");
        return t && !t.hidden && t.textContent.trim() !== "";
      }, { timeout: 10000 });
      const toast = await review.$eval("#pm-toast", e => ({ text: e.textContent, error: e.className === "error" }));
      assert.deepEqual(toast, { text: "Đã cập nhật liên kết.", error: false });

      const saved = await api(M, "GET", "/api/designs/" + design.id + "/stories");
      assert.deepEqual(saved.linked.map(x => x.id), [story.id]);
      const savedStory = await api(M, "GET", "/api/stories/" + story.id);
      assert.deepEqual(savedStory.story.design_ids, [design.id]);

      await review.reload({ waitUntil: "networkidle0" });
      await review.waitForFunction(t => (document.querySelector("#pm-design-stories")?.textContent || "").includes(t), { timeout: 10000 }, story.title);
      assert.ok(!(await review.$eval("#pm-design-stories", e => e.textContent)).includes("Story không chọn"));
      await review.click("#pm-edit-design-links");
      await review.waitForSelector(checkbox, { timeout: 10000 });
      assert.deepEqual(await review.evaluate(() => Array.from(document.querySelectorAll("#pm-dialog input:checked"), e => e.value)), [story.id]);
      assert.deepEqual(errors, []);
    } finally {
      await review.close();
    }
  });

  assert.deepEqual(errors, []);
  console.log("Browser: " + passed + " passed");
} catch (e) {
  console.error(e);
  if (errors.length) console.error("Page errors:", errors);
  for (const pg of await browser.pages()) {
    try { console.error("Page:", pg.url(), (await pg.evaluate(() => document.body.innerText)).slice(0, 1800)); } catch {}
  }
  process.exitCode = 1;
} finally {
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
