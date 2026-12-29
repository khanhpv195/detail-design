// Chạy kiểm thử local trong thư mục tạm, không dùng dữ liệu hay secret thật.
// node tests/projects-local.mjs [--keep]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
function findWrangler() {
  if (process.env.WRANGLER) return path.resolve(process.env.WRANGLER);
  const candidates = [
    path.join(root, "node_modules/wrangler/bin/wrangler.js"),
    path.join(root, "tools/node_modules/wrangler/bin/wrangler.js"),
    ...(process.env.PATH || "").split(path.delimiter).filter(Boolean).map(d => path.join(d, "wrangler")),
  ];
  for (const c of candidates) {
    try {
      const real = fs.realpathSync(c);
      // A global npm install exposes a .js entry point through a symlink.
      if (fs.statSync(real).isFile() && real.endsWith(".js")) return real;
    } catch {}
  }
  throw new Error("Wrangler not found. Install wrangler or set WRANGLER to the path of wrangler/bin/wrangler.js.");
}
const wrangler = findWrangler();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dd-projects-test-"));
const children = [];
const ports = { admin: 19121, member: 19122, dung: 19123, fallback: 19124, mock: 19125 };
const notifications = [];
const mock = http.createServer((req, res) => {
  let body = "";
  req.on("data", c => body += c);
  req.on("end", () => {
    let data = {}; try { data = JSON.parse(body); } catch {}
    notifications.push({ path: req.url, data });
    res.writeHead(200, { "content-type": "application/json" });
    res.end('{"code":0}');
  });
});
function cleanup() {
  for (const c of children) { try { process.kill(-c.pid, "SIGTERM"); } catch {} }
  mock.close();
  if (!process.argv.includes("--keep")) fs.rmSync(tmp, { recursive: true, force: true });
  else console.log("Giữ lại:", tmp);
}
function run(args) {
  const r = spawnSync(process.execPath, [wrangler, ...args], { cwd: tmp, encoding: "utf8", env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" } });
  if (r.status !== 0) throw new Error("Wrangler failed: " + args.join(" ") + "\n" + r.stdout + "\n" + r.stderr);
  return r.stdout;
}
async function waitReady(port, child, log) {
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw new Error("Worker stopped:\n" + fs.readFileSync(log, "utf8"));
    try { const r = await fetch("http://127.0.0.1:" + port + "/api/projects"); if (r.status) return; } catch {}
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error("Worker timeout:\n" + fs.readFileSync(log, "utf8"));
}
function start(name, email, extra = []) {
  const log = path.join(tmp, name + ".log");
  const fd = fs.openSync(log, "w");
  const args = [wrangler, "dev", "--local", "--ip", "127.0.0.1", "--port", String(ports[name]), "--inspector-port", String(ports[name] + 1000),
    "--persist-to", path.join(tmp, "state"), "--var", "LOCAL_DEV_EMAIL:" + email, ...extra];
  const c = spawn(process.execPath, [wrangler, ...args.slice(1)], { cwd: tmp, detached: true, stdio: ["ignore", fd, fd], env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });
  children.push(c);
  return waitReady(ports[name], c, log);
}
function runNode(script, env) {
  return new Promise(resolve => {
    const c = spawn(process.execPath, [path.join(root, "tests", script)], { cwd: root, stdio: "inherit", env: { ...process.env, ...env } });
    c.on("exit", code => resolve(code ?? 1));
  });
}

let code = 1;
try {
  for (const dir of ["src", "public", "migrations"]) fs.cpSync(path.join(root, dir), path.join(tmp, dir), { recursive: true });
  fs.copyFileSync(path.join(root, "wrangler.toml"), path.join(tmp, "wrangler.toml"));
  const m = "http://127.0.0.1:" + ports.mock;
  fs.writeFileSync(path.join(tmp, ".dev.vars"), [
    "LARK_WEBHOOK_URL=" + m + "/default",
    "LARK_WEBHOOK_URL_SINGULAR=" + m + "/singular",
    "REVIEW_WEBHOOK_URL=" + m + "/review",
    "REVIEW_WEBHOOK_SECRET=local-test",
    "JIRA_COMMENTS_ENABLED=false",
  ].join("\n") + "\n");
  await new Promise(r => mock.listen(ports.mock, "127.0.0.1", r));

  const all = path.join(tmp, "migrations");
  const heldFiles = fs.readdirSync(all).filter(f => f >= "0005_").sort();
  const saved = heldFiles.map(f => [f, fs.readFileSync(path.join(all, f))]);
  for (const f of heldFiles) fs.unlinkSync(path.join(all, f));
  const persist = path.join(tmp, "state");
  run(["d1", "migrations", "apply", "DB", "--local", "--persist-to", persist]);
  const seed = path.join(tmp, "seed.sql");
  const legacy = [
    ["legacyjuuse", "Juuse"],
    ["legacysingular", "Singular Vaults & Options Trading Development"],
    ["legacyunknown", "Legacy project"],
    ["legacyempty", ""],
  ];
  fs.writeFileSync(seed, legacy.map(([id, p]) => "INSERT INTO designs (id,title,project,author,status,created_at,updated_at) VALUES ('" + id + "','Design cũ " + id + "','" + p + "','Phạm Văn Khánh','draft','2026-01-01','2026-01-01');").join("\n"));
  run(["d1", "execute", "DB", "--local", "--persist-to", persist, "--file", seed]);
  for (const [f, buf] of saved) fs.writeFileSync(path.join(all, f), buf);
  run(["d1", "migrations", "apply", "DB", "--local", "--persist-to", persist]);
  const check = run(["d1", "execute", "DB", "--local", "--persist-to", persist, "--json", "--command", "SELECT id,project,project_id FROM designs ORDER BY id"]);
  const rows = JSON.parse(check)[0].results;
  const by = Object.fromEntries(rows.map(r => [r.id, r.project_id]));
  if (rows.length !== 4 || by.legacyjuuse !== "juuse" || by.legacysingular !== "singular" || !by.legacyunknown || by.legacyempty !== null) throw new Error("Migration check failed: " + JSON.stringify(rows));
  console.log("PASS migration: 4 design cũ được giữ lại; 3 design có dự án được ánh xạ; 1 design chưa có dự án vẫn giữ nguyên");

  await start("admin", "khanhpv@holatech.tech");
  await start("member", "member@holatech.tech");
  await start("dung", "dungnv@hola.tech");
  await start("fallback", "khanhpv@holatech.tech", ["--var", "LARK_WEBHOOK_URL_SINGULAR:"]);

  const control = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(notifications));
  });
  await new Promise(r => control.listen(19126, "127.0.0.1", r));
  try {
    const env = {
      DD_ADMIN: "http://127.0.0.1:" + ports.admin,
      DD_MEMBER: "http://127.0.0.1:" + ports.member,
      DD_DUNG: "http://127.0.0.1:" + ports.dung,
      DD_FALLBACK: "http://127.0.0.1:" + ports.fallback,
      DD_MOCK: m,
      DD_NOTIFICATIONS: "http://127.0.0.1:19126",
      DD_TEST_TMP: tmp,
    };
    code = await runNode("projects-api.mjs", env);
    if (code === 0 || process.argv.includes("--continue")) {
      const browser = await runNode("projects-browser.mjs", env);
      code = code || browser;
    }
    if (code === 0 || process.argv.includes("--continue")) {
      const docs = await runNode("docs-test.mjs", env);
      code = code || docs;
    }
    if (code === 0 || process.argv.includes("--continue")) {
      const mcp = await runNode("mcp-test.mjs", env);
      code = code || mcp;
    }
    if (code === 0 || process.argv.includes("--continue")) {
      const full = await runNode("mcp-full-test.mjs", env);
      code = code || full;
    }
    if (code === 0 || process.argv.includes("--continue")) {
      const extra = await runNode("root-delete.mjs", env);
      code = code || extra;
    }
  } finally { control.close(); }
} catch (e) {
  console.error(e);
  code = 1;
} finally {
  if (code !== 0) {
    for (const name of ["admin", "member", "dung", "fallback"]) {
      const f = path.join(tmp, name + ".log");
      if (fs.existsSync(f)) console.error("--- " + name + " ---\n" + fs.readFileSync(f, "utf8").split("\n").slice(-35).join("\n"));
    }
  }
  cleanup();
}
process.exit(code);
