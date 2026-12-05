import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

export function getProcessStoreDirectory({
  platform = process.platform,
  env = process.env,
  homeDirectory = homedir(),
} = {}) {
  if (platform === "win32") {
    const localAppData = env.LOCALAPPDATA ?? path.join(homeDirectory, "AppData", "Local");
    return path.join(localAppData, "Nabouna-MCP", "processes");
  }

  const stateHome = env.XDG_STATE_HOME ?? path.join(homeDirectory, ".local", "state");
  return path.join(stateHome, "Nabouna-MCP", "processes");
}

export function serializeProcessSession(session) {
  return {
    id: session.id,
    executable: session.executable,
    cwd: session.cwd,
    workspaceRoot: session.workspaceRoot,
    pid: session.pid ?? null,
    logPath: session.logPath,
    stdoutLogPath: session.stdoutLogPath,
    stderrLogPath: session.stderrLogPath,
    startedAt: session.startedAt,
    spawnedAt: session.spawnedAt ?? null,
    finishedAt: session.finishedAt ?? null,
    state: session.state,
    exitCode: session.exitCode ?? null,
    signal: session.signal ?? null,
    error: session.error ?? null,
  };
}

export async function persistProcessSession(directory, session) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(session.id)) {
    throw new Error("Identifiant de session invalide.");
  }
  await mkdir(directory, { recursive: true });
  const targetPath = path.join(directory, `${session.id}.json`);
  const temporaryPath = path.join(directory, `.${session.id}.${randomUUID()}.tmp`);
  await writeFile(temporaryPath, JSON.stringify(serializeProcessSession(session), null, 2), {
    encoding: "utf8",
    flag: "wx",
  });
  try {
    await rename(temporaryPath, targetPath);
  } catch (error) {
    await rm(temporaryPath, { force: true });
    throw error;
  }
}

export async function restoreProcessSessions(directory) {
  await mkdir(directory, { recursive: true });
  const entries = await readdir(directory, { withFileTypes: true });
  const sessions = [];

  for (const entry of entries) {
    if (!entry.isFile() || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.json$/i.test(entry.name)) {
      continue;
    }

    const metadataPath = path.join(directory, entry.name);
    const metadata = JSON.parse(await readFile(metadataPath, "utf8"));
    if (metadata.id !== entry.name.slice(0, -5)) {
      throw new Error(`Identifiant de session invalide dans ${metadataPath}.`);
    }

    const requiredStrings = ["executable", "cwd", "workspaceRoot", "logPath", "stdoutLogPath", "stderrLogPath", "startedAt", "state"];
    for (const field of requiredStrings) {
      if (typeof metadata[field] !== "string") {
        throw new Error(`Métadonnée de session invalide : ${field} (${metadata.id}).`);
      }
    }
    const expectedLogPaths = {
      logPath: path.join(directory, `${metadata.id}.log`),
      stdoutLogPath: path.join(directory, `${metadata.id}.stdout.log`),
      stderrLogPath: path.join(directory, `${metadata.id}.stderr.log`),
    };
    for (const [field, expectedPath] of Object.entries(expectedLogPaths)) {
      if (path.resolve(metadata[field]) !== path.resolve(expectedPath)) {
        throw new Error(`Chemin de journal invalide : ${field} (${metadata.id}).`);
      }
    }
    if (metadata.pid !== null && (!Number.isInteger(metadata.pid) || metadata.pid <= 0)) {
      throw new Error(`PID de session invalide (${metadata.id}).`);
    }
    if (!["starting", "running", "finalizing", "succeeded", "failed", "cancelled", "interrupted"].includes(metadata.state)) {
      throw new Error(`État de session inconnu (${metadata.id}).`);
    }
    if (metadata.exitCode !== null && !Number.isInteger(metadata.exitCode)) {
      throw new Error(`Code de sortie invalide (${metadata.id}).`);
    }
    if (metadata.signal !== null && typeof metadata.signal !== "string") {
      throw new Error(`Signal de session invalide (${metadata.id}).`);
    }
    if (metadata.error !== null && typeof metadata.error !== "string") {
      throw new Error(`Erreur de session invalide (${metadata.id}).`);
    }

    const interrupted = metadata.state === "starting" || metadata.state === "running" || metadata.state === "finalizing";
    sessions.push({
      ...metadata,
      arguments: [],
      child: null,
      completion: Promise.resolve(null),
      persistence: Promise.resolve(),
      stopRequested: false,
      stopConfirmed: false,
      state: interrupted ? "interrupted" : metadata.state,
      error: interrupted
        ? "Le serveur MCP a redémarré ; le suivi du processus a été interrompu et son état réel doit être vérifié."
        : metadata.error,
    });

    if (interrupted) {
      await persistProcessSession(directory, sessions.at(-1));
    }
  }

  return sessions;
}

export async function removePersistedProcessSession(directory, id) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error("Identifiant de session invalide.");
  }
  await rm(path.join(directory, `${id}.json`), { force: false });
}
