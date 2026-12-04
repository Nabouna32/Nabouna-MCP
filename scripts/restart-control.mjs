import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

export const RUNTIME_DIRECTORY = path.join(process.env.APPDATA ?? homedir(), "Nabouna-MCP", "runtime");
export const RESTART_REQUEST_PATH = path.join(RUNTIME_DIRECTORY, "restart-request.json");
export const STOP_REQUEST_PATH = path.join(RUNTIME_DIRECTORY, "stop-request.json");
export const SUPERVISOR_STATUS_PATH = path.join(RUNTIME_DIRECTORY, "supervisor-status.json");
export const SUPERVISOR_LOG_PATH = path.join(RUNTIME_DIRECTORY, "supervisor.log");

export async function requestRestart(reason = "Redémarrage demandé par ChatGPT") {
  if (process.env.NABOUNA_MCP_SUPERVISED !== "1") {
    throw new Error("Le serveur n'est pas lancé par le superviseur Nabouna-MCP. Aucun redémarrage automatique n'est disponible dans ce mode.");
  }
  await mkdir(RUNTIME_DIRECTORY, { recursive: true });
  const request = {
    version: 1,
    reason,
    requestedAt: new Date().toISOString(),
    notBefore: Date.now() + 3000,
    requestedByPid: process.pid,
  };
  const temporaryPath = `${RESTART_REQUEST_PATH}.${randomUUID()}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(request, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
  await rename(temporaryPath, RESTART_REQUEST_PATH);
  return { accepted: true, reason, requestedAt: request.requestedAt, restartAfter: new Date(request.notBefore).toISOString() };
}

export async function readSupervisorStatus() {
  try {
    return JSON.parse(await readFile(SUPERVISOR_STATUS_PATH, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw new Error(`État du superviseur illisible : ${error.message}`);
  }
}