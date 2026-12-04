import { appendFileSync, mkdirSync, watch } from "node:fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RUNTIME_DIRECTORY, RESTART_REQUEST_PATH, STOP_REQUEST_PATH, SUPERVISOR_LOG_PATH, SUPERVISOR_STATUS_PATH } from "./restart-control.mjs";

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(SCRIPT_DIRECTORY, "..");
const PROFILE = process.argv[2] ?? process.env.NABOUNA_MCP_PROFILE ?? "nabouna-mcp";
const TUNNEL_CLIENT_PATH = process.env.NABOUNA_MCP_TUNNEL_CLIENT ?? path.join(homedir(), "Downloads", "tunnel-client-v0.0.22-windows-amd64", "tunnel-client.exe");
const WATCHED_FILES = new Set([
  "package.json",
  "scripts/nabouna-mcp.mjs",
  "scripts/run-nabouna-mcp.mjs",
  "scripts/run-nabouna-mcp.ps1",
  "scripts/workspace-registry.mjs",
  "scripts/restart-control.mjs",
  "scripts/nabouna-mcp-tools/file-editing.mjs",
  "scripts/nabouna-mcp-tools/tool-manager.mjs",
  "scripts/nabouna-mcp-tools/browser.mjs",
  "scripts/nabouna-mcp-tools/diagnostics.mjs",
]);

let stopping = false;
let restartCount = 0;
let currentChild = null;
let pendingWatchRestart;

function redactText(value) {
  return String(value)
    .replace(/\b(?:gho_|ghp_|ghu_|ghs_|ghr_|github_pat_)[A-Za-z0-9_]+/g, "[masqué]")
    .replace(/(Bearer\s+)[A-Za-z0-9._~+\/-]+=*/gi, "$1[masqué]")
    .replace(/((?:api[_-]?key|token|secret|password|authorization)(?:\s*[:=]\s*))["']?[^\s,"']+/gi, "$1[masqué]");
}
function log(level, component, message, details = {}) {
  const safeDetails = Object.fromEntries(Object.entries(details).filter(([key]) => !/(token|secret|password|credential|authorization|api.?key)/i.test(key)).map(([key, value]) => [key, typeof value === "string" ? redactText(value) : value]));
  const line = `${JSON.stringify({ timestamp: new Date().toISOString(), level, component, message: redactText(message), ...safeDetails })}\n`;
  process.stdout.write(line);
  mkdirSync(RUNTIME_DIRECTORY, { recursive: true });
  appendFileSync(SUPERVISOR_LOG_PATH, line, "utf8");
}
async function writeAtomic(filePath, value) {
  await mkdir(RUNTIME_DIRECTORY, { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", flag: "w" });
  await rename(temporaryPath, filePath);
}

async function scheduleRestart(reason, delayMs = 2500) {
  const request = {
    version: 1,
    reason,
    requestedAt: new Date().toISOString(),
    notBefore: Date.now() + delayMs,
    requestedByPid: process.pid,
  };
  await writeAtomic(RESTART_REQUEST_PATH, request);
  return request;
}

async function readRestartRequest() {
  try {
    return JSON.parse(await readFile(RESTART_REQUEST_PATH, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function readStopRequest() {
  try {
    return JSON.parse(await readFile(STOP_REQUEST_PATH, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function emitChildLine(line, component) {
  if (!line) return;
  try {
    const event = JSON.parse(line);
    const message = event.msg ?? event.message ?? event.event ?? "Événement du tunnel";
    const details = {};
    for (const key of ["tunnel_id", "client_instance_id", "request_id", "channel", "method", "status", "duration", "operation"]) {
      if (event[key] !== undefined) details[key] = event[key];
    }
    log(String(event.level ?? "INFO").toUpperCase(), String(event.component ?? event.logger ?? component), String(message), details);
  } catch {
    const level = /\b(ERROR|FATAL)\b/i.test(line) ? "ERROR" : (/\b(WARN|WARNING)\b/i.test(line) ? "WARN" : "INFO");
    log(level, component, redactText(line));
  }
}

function attachLogStream(stream, component) {
  let pending = "";
  stream.on("data", (chunk) => {
    pending += chunk.toString("utf8");
    const lines = pending.split(/\r?\n/);
    pending = lines.pop() ?? "";
    for (const line of lines) emitChildLine(line, component);
  });
  stream.on("end", () => {
    if (pending) emitChildLine(pending, component);
  });
}

async function terminateChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === "win32" && child.pid) {
    await new Promise((resolve) => {
      const killer = spawn("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
      killer.once("error", () => resolve());
      killer.once("close", () => resolve());
    });
  } else {
    child.kill("SIGTERM");
  }
}

async function waitForExitOrRestart(child) {
  return await new Promise((resolve) => {
    let settled = false;
    let polling = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearInterval(interval);
      resolve(result);
    };
    child.once("close", (code, signal) => finish({ type: "exit", code, signal }));
    child.once("error", (error) => finish({ type: "error", error: error.message }));
    const interval = setInterval(async () => {
      if (polling || settled || stopping) return;
      polling = true;
      try {
        const stopRequest = await readStopRequest();
        if (stopRequest !== null && stopRequest.version === 1 && Date.now() >= stopRequest.notBefore) {
          finish({ type: "stop", request: stopRequest });
          return;
        }
        const request = await readRestartRequest();
        if (request !== null && request.version === 1 && Date.now() >= request.notBefore) {
          finish({ type: "restart", request });
        }
      } catch (error) {
        log("ERROR", "SUPERVISEUR", "Lecture de la demande de redémarrage impossible", { error: error.message });
      } finally {
        polling = false;
      }
    }, 250);
    if (stopping) finish({ type: "stop" });
  });
}

async function startTunnel() {
  if (stopping) return null;
  await stat(TUNNEL_CLIENT_PATH);
  const tunnelArguments = process.env.NABOUNA_MCP_TUNNEL_ARGUMENTS === undefined
    ? ["run", "--profile", PROFILE, "--log.format", "json"]
    : JSON.parse(process.env.NABOUNA_MCP_TUNNEL_ARGUMENTS);
  const child = spawn(TUNNEL_CLIENT_PATH, tunnelArguments, {
    cwd: WORKSPACE_ROOT,
    env: { ...process.env, NABOUNA_MCP_SUPERVISED: "1", NABOUNA_MCP_PROFILE: PROFILE },
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  currentChild = child;
  attachLogStream(child.stdout, "TUNNEL");
  attachLogStream(child.stderr, "TUNNEL");
  await writeAtomic(SUPERVISOR_STATUS_PATH, {
    name: "nabouna-mcp-supervisor",
    profile: PROFILE,
    pid: process.pid,
    tunnelPid: child.pid ?? null,
    startedAt: new Date().toISOString(),
    restartCount,
    running: true,
  });
  log("INFO", "SUPERVISEUR", "Tunnel démarré", { profile: PROFILE, tunnelPid: child.pid ?? null, restartCount });
  return child;
}

function watchRuntimeFiles() {
  const watcher = watch(WORKSPACE_ROOT, { recursive: true }, (_eventType, filename) => {
    if (filename === null) return;
    const relative = String(filename).replaceAll("\\", "/");
    if (!WATCHED_FILES.has(relative)) return;
    clearTimeout(pendingWatchRestart);
    pendingWatchRestart = setTimeout(() => {
      void scheduleRestart(`Modification du code : ${relative}`).then((request) => {
        log("INFO", "SUPERVISEUR", "Redémarrage automatique planifié après modification du code", { file: relative, notBefore: new Date(request.notBefore).toISOString() });
      }).catch((error) => log("ERROR", "SUPERVISEUR", "Impossible de planifier le redémarrage automatique", { error: error.message }));
    }, 1200);
  });
  watcher.on("error", (error) => log("ERROR", "SUPERVISEUR", "Surveillance des fichiers interrompue", { error: error.message }));
  return watcher;
}

async function run() {
  await mkdir(RUNTIME_DIRECTORY, { recursive: true });
  const watcher = watchRuntimeFiles();
  log("INFO", "SUPERVISEUR", "Démarrage du superviseur Nabouna-MCP", { profile: PROFILE, workspace: WORKSPACE_ROOT });
  while (!stopping) {
    const child = await startTunnel();
    if (!child) break;
    const outcome = await waitForExitOrRestart(child);
    if (outcome.type === "restart") {
      log("INFO", "SUPERVISEUR", "Redémarrage demandé", { reason: outcome.request.reason });
      await terminateChild(child);
      await rm(RESTART_REQUEST_PATH, { force: true });
      restartCount += 1;
    } else if (outcome.type === "stop" || stopping) {
      await terminateChild(child);
      break;
    } else {
      log("WARN", "SUPERVISEUR", "Le tunnel s'est arrêté ; nouvelle tentative", { exitCode: outcome.code ?? null, signal: outcome.signal ?? null, error: outcome.error ?? null });
      restartCount += 1;
    }
    currentChild = null;
    if (!stopping) await new Promise((resolve) => setTimeout(resolve, Math.min(30000, 1000 * (2 ** Math.min(restartCount, 5)))));
  }
  watcher.close();
  clearTimeout(pendingWatchRestart);
  await writeAtomic(SUPERVISOR_STATUS_PATH, {
    name: "nabouna-mcp-supervisor",
    profile: PROFILE,
    pid: process.pid,
    tunnelPid: null,
    stoppedAt: new Date().toISOString(),
    restartCount,
    running: false,
  });
  log("INFO", "SUPERVISEUR", "Superviseur arrêté", { restartCount });
}

process.on("SIGINT", () => { stopping = true; void terminateChild(currentChild); });
process.on("SIGTERM", () => { stopping = true; void terminateChild(currentChild); });

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run().catch((error) => {
    log("FATAL", "SUPERVISEUR", error.message);
    process.exitCode = 1;
  });
}