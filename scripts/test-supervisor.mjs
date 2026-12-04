import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const temporaryRoot = await mkdtemp(path.join(tmpdir(), "nabouna-supervisor-test-"));
const runtimeDirectory = path.join(temporaryRoot, "Nabouna-MCP", "runtime");
const fakeTunnel = path.join(temporaryRoot, "fake-tunnel.mjs");
const supervisorPath = path.join(workspace, "scripts", "supervisor.mjs");
const statusPath = path.join(runtimeDirectory, "supervisor-status.json");
const restartPath = path.join(runtimeDirectory, "restart-request.json");

await writeFile(fakeTunnel, 'process.stdout.write(JSON.stringify({ level: "INFO", component: "FAUX-TUNNEL", msg: "Démarré" }) + "\\n"); setInterval(() => {}, 1000);', "utf8");
const supervisor = spawn(process.execPath, [supervisorPath, "test"], {
  cwd: workspace,
  env: {
    ...process.env,
    APPDATA: temporaryRoot,
    NABOUNA_MCP_TUNNEL_CLIENT: process.execPath,
    NABOUNA_MCP_TUNNEL_ARGUMENTS: JSON.stringify([fakeTunnel]),
  },
  stdio: "ignore",
  windowsHide: true,
});

async function waitForStatus(predicate, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const status = JSON.parse(await readFile(statusPath, "utf8"));
      if (predicate(status)) return status;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Délai dépassé en attendant l'état du superviseur.");
}

try {
  const first = await waitForStatus((status) => status.running && status.tunnelPid !== null);
  assert.equal(first.profile, "test");
  const watchedMainFile = path.join(workspace, "scripts", "nabouna-mcp.mjs");
  const unchangedSource = await readFile(watchedMainFile, "utf8");
  await writeFile(watchedMainFile, unchangedSource, "utf8");
  const afterCodeChange = await waitForStatus((status) => status.running && status.restartCount >= 1 && status.tunnelPid !== first.tunnelPid);
  await mkdir(runtimeDirectory, { recursive: true });
  await writeFile(restartPath, JSON.stringify({ version: 1, reason: "Test d'intégration", requestedAt: new Date().toISOString(), notBefore: Date.now() + 100, requestedByPid: process.pid }), "utf8");
  const restarted = await waitForStatus((status) => status.running && status.restartCount >= 2 && status.tunnelPid !== afterCodeChange.tunnelPid);
  assert.ok(restarted.restartCount >= 2);
  await writeFile(path.join(runtimeDirectory, "stop-request.json"), JSON.stringify({ version: 1, reason: "Fin du test", notBefore: Date.now() + 100 }), "utf8");
  await new Promise((resolve, reject) => {
    supervisor.once("close", resolve);
    supervisor.once("error", reject);
    setTimeout(() => reject(new Error("Le superviseur ne s'est pas arrêté après SIGINT.")), 10000).unref();
  });
  const stopped = JSON.parse(await readFile(statusPath, "utf8"));
  assert.equal(stopped.running, false);
  process.env.APPDATA = temporaryRoot;
  process.env.NABOUNA_MCP_SUPERVISED = "1";
  const { requestRestart, RESTART_REQUEST_PATH } = await import("./restart-control.mjs");
  const scheduled = await requestRestart("Test du contrôle MCP");
  assert.equal(scheduled.accepted, true);
  const controlRequest = JSON.parse(await readFile(RESTART_REQUEST_PATH, "utf8"));
  assert.equal(controlRequest.reason, "Test du contrôle MCP");
  await rm(RESTART_REQUEST_PATH, { force: true });
  const { createWorkspaceRegistry } = await import("./workspace-registry.mjs");
  const registry = await createWorkspaceRegistry(workspace);
  assert.ok(registry.list().roots.some((root) => root.name === "system"));
  await registry.remove("system");
  const restoredRegistry = await createWorkspaceRegistry(workspace);
  assert.ok(!restoredRegistry.list().roots.some((root) => root.name === "system"));
  const workspaceConfigPath = path.join(temporaryRoot, "Nabouna-MCP", "workspaces.json");
  const workspaceConfig = JSON.parse(await readFile(workspaceConfigPath, "utf8"));
  workspaceConfig.roots.push({ name: "offline-drive", path: path.join(temporaryRoot, "offline-drive") });
  await writeFile(workspaceConfigPath, JSON.stringify(workspaceConfig, null, 2), "utf8");
  const offlineRegistry = await createWorkspaceRegistry(workspace);
  assert.equal(offlineRegistry.list().roots.find((root) => root.name === "offline-drive").available, false);
  await offlineRegistry.remove("offline-drive");

  delete process.env.NABOUNA_MCP_SUPERVISED;
  console.log("OK superviseur : surveillance du code, redémarrage demandé, arrêt propre, contrôle MCP et persistance des racines");
} finally {
  if (supervisor.exitCode === null) {
    if (process.platform === "win32") {
      await new Promise((resolve) => {
        const killer = spawn("taskkill.exe", ["/PID", String(supervisor.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
        killer.once("close", resolve);
        killer.once("error", resolve);
      });
    } else supervisor.kill("SIGKILL");
  }
  await rm(temporaryRoot, { recursive: true, force: true });
}