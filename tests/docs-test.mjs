import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const puppeteer = require(process.env.PUPPETEER_PATH || fileURLToPath(new URL("../tools/node_modules/puppeteer-core", import.meta.url)));

const A = process.env.DD_ADMIN || "http://127.0.0.1:19121";
const M = process.env.DD_MEMBER || "http://127.0.0.1:19122";
const D = process.env.DD_DUNG || "http://127.0.0.1:19123";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const screensDir = path.join(root, "screens");
fs.mkdirSync(screensDir, { recursive: true });

async function req(base, method, url, body) {
  const r = await fetch(base + url, {
    method,
    headers: body !== undefined ? { "content-type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, ok: r.ok, data };
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log("PASS docs: " + name);
}

// --- API tests ---
let prdDocId = "";
let singularDocId = "";

await test("create doc + add version + version switching + duplicate 409", async () => {
  const c1 = await req(A, "POST", "/api/projects/sample-project/documents", {
    title: "Product Requirements Document (PRD)",
    slug: "prd",
    kind: "prd",
    version_label: "v0.2",
    body_md: "# Sample PRD v0.2\n\nOld version content for testing.",
  });
  assert.equal(c1.status, 201, JSON.stringify(c1));
  prdDocId = c1.data.document.id;

  const prdV3 = "# Sample PRD v0.3\n\n## Overview\n\nGeneric requirements for testing.\n\n## Requirements\n\n| ID | Desc |\n|---|---|\n| ITEM-01 | Member creates an item |\n\n## Notes\n\nAdditional test content.\n";
  const v3 = await req(A, "POST", "/api/projects/sample-project/documents/" + prdDocId + "/versions", {
    version_label: "v0.3",
    body_md: prdV3,
  });
  assert.equal(v3.status, 201, JSON.stringify(v3));

  const dup = await req(A, "POST", "/api/projects/sample-project/documents/" + prdDocId + "/versions", {
    version_label: "v0.3",
    body_md: "# dup",
  });
  assert.equal(dup.status, 409);

  const list = await req(A, "GET", "/api/projects/sample-project/documents");
  assert.equal(list.status, 200);
  const found = list.data.documents.find(d => d.id === prdDocId);
  assert.equal(found.latest_version_label, "v0.3");
  assert.equal(found.version_count, 2);

  const latest = await req(A, "GET", "/api/projects/sample-project/documents/" + prdDocId);
  assert.equal(latest.data.current_version.version_label, "v0.3");
  assert.equal(latest.data.versions.length, 2);

  const older = await req(A, "GET", "/api/projects/sample-project/documents/" + prdDocId + "?version=v0.2");
  assert.equal(older.data.current_version.version_label, "v0.2");
  assert(older.data.current_version.body_md.includes("Old version content"));
});

await test("permissions: restricted user blocked on sample-project, read-only on singular; member can write, only admin deletes", async () => {
  const sDoc = await req(M, "POST", "/api/projects/singular/documents", {
    title: "Singular Spec",
    kind: "prd",
    version_label: "v1.0",
    body_md: "# Singular Spec\n\nReadable by Dung.",
  });
  assert.equal(sDoc.status, 201);
  singularDocId = sDoc.data.document.id;

  // Dung blocked on sample-project
  assert.equal((await req(D, "GET", "/api/projects/sample-project/documents")).status, 403);
  assert.equal((await req(D, "GET", "/api/projects/sample-project/documents/" + prdDocId)).status, 403);
  // Dung can read singular docs
  assert.equal((await req(D, "GET", "/api/projects/singular/documents")).status, 200);
  assert.equal((await req(D, "GET", "/api/projects/singular/documents/" + singularDocId)).status, 200);
  // Dung cannot write to singular docs
  assert.equal((await req(D, "POST", "/api/projects/singular/documents", { title: "X", body_md: "hi" })).status, 403);
  assert.equal((await req(D, "POST", "/api/projects/singular/documents/" + singularDocId + "/versions", { version_label: "v2", body_md: "hi" })).status, 403);
  // Member cannot delete doc
  assert.equal((await req(M, "DELETE", "/api/projects/singular/documents/" + singularDocId)).status, 403);
  // Admin can delete doc
  assert.equal((await req(A, "DELETE", "/api/projects/singular/documents/" + singularDocId)).status, 200);
});

await test("project deletion counts and cascades project_documents + document_versions", async () => {
  const p = await req(A, "POST", "/api/projects", { name: "Temp Doc Cascade Project" });
  assert.equal(p.status, 201);
  const pid = p.data.project.id;
  const d1 = await req(A, "POST", "/api/projects/" + pid + "/documents", {
    title: "Temp PRD",
    kind: "prd",
    version_label: "v1.0",
    body_md: "# Temp PRD",
  });
  assert.equal(d1.status, 201);
  const v2 = await req(A, "POST", "/api/projects/" + pid + "/documents/" + d1.data.document.id + "/versions", {
    version_label: "v2.0",
    body_md: "# Temp PRD v2",
  });
  assert.equal(v2.status, 201);

  const delInfo = await req(A, "GET", "/api/projects/" + pid + "/deletion");
  assert.equal(delInfo.status, 200);
  assert.equal(delInfo.data.counts.documents, 1);
  assert.equal(delInfo.data.counts.tables.document_versions, 2);

  const del = await req(A, "DELETE", "/api/projects/" + pid, {
    confirm_name: "Temp Doc Cascade Project",
    counts: { designs: 0, stories: 0, links: 0 },
  });
  assert.equal(del.status, 200, JSON.stringify(del));
});

// --- Browser tests ---
// Seed generic data for UI verification
await req(A, "PATCH", "/api/projects/sample-project", {
  "description": "A sample task management application used for local testing.",
  "goals": "Let members create tasks\nLet teams organize work\nTrack task progress",
  "scope_in": "Web task management\nTeam collaboration\nTask history",
  "scope_out": "Native mobile apps\nReporting dashboards\nOffline editing"
});
await req(A, "POST", "/api/projects/sample-project/stories", {
  "title": "ITEM-01 Create a task",
  "as_role": "user",
  "want": "create a task",
  "benefit": "track my work",
  "priority": "medium",
  "acceptance": [
    {
      "text": "A saved task appears in the list",
      "done": false
    }
  ]
});
await req(A, "POST", "/api/projects/sample-project/documents", {
  "title": "Decision Register & Open Questions",
  "slug": "questions",
  "kind": "questions",
  "version_label": "v0.3",
  "body_md": "# Sample decision register\n\n| ID | Topic |\n|---|---|\n| Q-01 | Sample question |\n\nSafe test: <script>window.__xss=1</script>"
});
await req(A, "POST", "/api/projects/sample-project/documents", {
  "title": "1 · Task management",
  "slug": "01-tasks",
  "kind": "fdd",
  "version_label": "v0.3",
  "body_md": "# 1 · Task management\n\nRelates to ITEM-01 and [questions](questions.md)."
});

const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const pageErrors = [];
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 960 });
  page.on("pageerror", e => pageErrors.push(e.message));

  await test("browser: overview tab shows goals/scope and 'Xem tất cả' navigates to stories", async () => {
    await page.goto(A + "/projects/sample-project", { waitUntil: "networkidle0" });
    await page.waitForFunction(() => document.body.innerText.includes("Xem tất cả"));
    await page.screenshot({ path: path.join(screensDir, "docs-overview.png"), fullPage: false });
    const text = await page.evaluate(() => document.body.innerText);
    assert(text.includes("Tài liệu (3)"), "Expected Tài liệu (3) tab");
    assert(text.includes("Web task management"));
  });

  await test("browser: docs tab renders PRD, TOC, version switch, XSS escape, and bidirectional PRD <-> Story links", async () => {
    await page.click('[data-pa="tab"][data-arg="docs"]');
    await page.waitForSelector(".pm-md");
    await page.waitForFunction(() => document.querySelector(".pm-md") && document.querySelector(".pm-md").innerText.includes("Sample"));
    await page.screenshot({ path: path.join(screensDir, "docs-prd-view.png"), fullPage: false });

    // Check TOC exists
    const tocCount = await page.$$eval(".pm-doc-toc button", els => els.length);
    assert(tocCount > 2, "Expected TOC entries, got " + tocCount);

    // Check version switch to v0.2
    await page.select("#pm-doc-ver-select", "v0.2");
    await page.waitForFunction(() => document.querySelector(".pm-md").innerText.includes("Old version content"));
    await page.select("#pm-doc-ver-select", "v0.3");
    await page.waitForFunction(() => document.querySelector(".pm-md").innerText.includes("ITEM-01"));

    // Check auto-linked ITEM-01 navigates to story detail and shows Nguồn PRD
    await page.waitForSelector("#ref-ITEM-01");
    await page.$eval("#ref-ITEM-01", el => el.click());
    await page.waitForFunction(() => document.body.innerText.includes("Nguồn PRD"));
    await page.screenshot({ path: path.join(screensDir, "docs-story-backlink.png"), fullPage: false });

    // Click Nguồn PRD backlink -> returns to PRD doc
    await page.$eval('[data-pa="open-doc-ref"]', el => el.click());
    await page.waitForSelector("#ref-ITEM-01");

    // Check XSS was escaped in questions doc
    await page.waitForFunction(() => {
      const md = document.querySelector(".pm-md");
      if (md && md.innerText.includes("<script>window.__xss=1</script>")) return true;
      const opened = document.querySelector(".pm-doc-item.on");
      if (md && opened && !opened.textContent.includes("Decision Register")) {
        const b = Array.from(document.querySelectorAll(".pm-doc-item")).find(x => x.textContent.includes("Decision Register"));
        if (b) b.click();
      }
      return false;
    }, { polling: 500 });
    const xss = await page.evaluate(() => window.__xss || 0);
    assert.equal(xss, 0, "XSS script must not execute");
  });

  assert.equal(pageErrors.length, 0, "Page errors: " + pageErrors.join("; "));
} finally {
  await browser.close();
}

console.log("ALL DOCS TESTS PASSED: " + passed);
