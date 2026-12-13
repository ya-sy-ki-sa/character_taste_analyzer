import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

if (process.env.GITHUB_ACTIONS === "true") {
  console.log("Skipping local SonarQube on GitHub Actions");
  process.exit(0);
}

const key = "character_taste_analyzer";
const url = "http://127.0.0.1:19000";
const dir = join(homedir(), ".config", key);
const file = join(dir, "sonar.json");
mkdirSync(dir, { recursive: true, mode: 0o700 });
if (!existsSync(file)) {
  const password = () => `${randomBytes(24).toString("hex")}Aa1!`;
  writeFileSync(file, JSON.stringify({ db: password(), admin: password() }), { flag: "wx", mode: 0o600 });
}
const { db, admin } = JSON.parse(readFileSync(file, "utf8"));

const docker = ["/usr/bin/docker", "/usr/local/bin/docker", "/opt/homebrew/bin/docker"].find((path) =>
  existsSync(path),
);
if (!docker) throw new Error("Docker CLI not found in /usr/bin, /usr/local/bin or /opt/homebrew/bin");

function compose(args, token) {
  execFileSync(docker, ["compose", "-f", "compose.sonar.yaml", ...args], {
    stdio: "inherit",
    env: { ...process.env, CTA_SONAR_DB_PASSWORD: db, SONAR_TOKEN: token },
  });
}

async function api(path, params, password = admin) {
  const response = await fetch(`${url}/api/${path}`, {
    method: params ? "POST" : "GET",
    body: params && new URLSearchParams(params),
    headers: { Connection: "close", Authorization: `Basic ${Buffer.from(`admin:${password}`).toString("base64")}` },
    signal: AbortSignal.timeout(15000),
    redirect: "error",
  });
  if (!response.ok) throw new Error(`SonarQube ${path}: HTTP ${response.status} ${await response.text()}`);
  if (response.status !== 204) return response.json();
}

async function waitForServer() {
  for (let i = 0; i < 100; i++) {
    const status = await fetch(`${url}/api/system/status`, { signal: AbortSignal.timeout(3000) })
      .then((response) => response.json())
      .catch(() => null);
    if (status?.status === "UP") return;
    await sleep(3000);
  }
  throw new Error("SonarQube startup timed out. Check docker logs character-taste-sonar-sonar-1");
}

if (process.argv.includes("--stop")) {
  compose(["stop"]);
  process.exit(0);
}

async function startServer() {
  compose(["up", "-d", "sonar"]);
  await waitForServer();
  if (!(await api("authentication/validate")).valid) {
    await api("users/change_password", { login: "admin", previousPassword: "admin", password: admin }, "admin");
  }
  if (!(await api(`projects/search?projects=${key}`)).components.length) {
    await api("projects/create", { project: key, name: key });
  }
  console.log(`SonarQube: ${url}/dashboard?id=${key}`);
}

async function analyze() {
  const name = `local-verify-${randomBytes(8).toString("hex")}`;
  const expirationDate = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  const { token } = await api("user_tokens/generate", {
    name,
    expirationDate,
    type: "PROJECT_ANALYSIS_TOKEN",
    projectKey: key,
  });
  try {
    compose(["run", "--rm", "--no-deps", "scanner"], token);
  } finally {
    await api("user_tokens/revoke", { name });
  }
}

const dashboardOnly = process.argv.includes("--start");
let keepRunning = false;
try {
  await startServer();
  if (dashboardOnly) keepRunning = true;
  else await analyze();
} finally {
  if (!keepRunning) compose(["stop", "sonar", "db"]);
}
