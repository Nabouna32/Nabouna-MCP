import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  getProcessStoreDirectory,
  persistProcessSession,
  removePersistedProcessSession,
  restoreProcessSessions,
} from "../scripts/nabouna-mcp-internal/process-store.mjs";

test("le stockage des sessions conserve les résultats et marque les suivis interrompus", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "nabouna-mcp-process-store-"));
  const directory = path.join(root, "processes");
  const runningId = randomUUID();
  const completedId = randomUUID();

  function session(id, state) {
    return {
      id,
      executable: process.execPath,
      arguments: ["-e", "secret-argument-must-not-be-persisted"],
      cwd: root,
      workspaceRoot: root,
      pid: 1234,
      logPath: path.join(directory, `${id}.log`),
      stdoutLogPath: path.join(directory, `${id}.stdout.log`),
      stderrLogPath: path.join(directory, `${id}.stderr.log`),
      startedAt: "2026-12-05T07:00:00.000Z",
      spawnedAt: "2026-12-05T07:00:01.000Z",
      finishedAt: state === "succeeded" ? "2026-12-05T07:00:02.000Z" : null,
      state,
      exitCode: state === "succeeded" ? 0 : null,
      signal: null,
      error: null,
    };
  }

  try {
    assert.equal(
      getProcessStoreDirectory({
        platform: "win32",
        env: { LOCALAPPDATA: "C:\\Users\\Test\\AppData\\Local" },
        homeDirectory: "C:\\Users\\Test",
      }),
      path.join("C:\\Users\\Test\\AppData\\Local", "Nabouna-MCP", "processes"),
    );

    await persistProcessSession(directory, session(runningId, "running"));
    await persistProcessSession(directory, session(completedId, "succeeded"));

    const persisted = await readFile(path.join(directory, `${runningId}.json`), "utf8");
    assert.doesNotMatch(persisted, /secret-argument-must-not-be-persisted/);

    const restored = await restoreProcessSessions(directory);
    const interrupted = restored.find((item) => item.id === runningId);
    const completed = restored.find((item) => item.id === completedId);

    assert.equal(interrupted.state, "interrupted");
    assert.match(interrupted.error, /redémarré/);
    assert.deepEqual(interrupted.arguments, []);
    assert.equal(completed.state, "succeeded");
    assert.equal(completed.exitCode, 0);

    const updated = JSON.parse(await readFile(path.join(directory, `${runningId}.json`), "utf8"));
    assert.equal(updated.state, "interrupted");

    await removePersistedProcessSession(directory, completedId);
    await assert.rejects(readFile(path.join(directory, `${completedId}.json`), "utf8"), { code: "ENOENT" });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
