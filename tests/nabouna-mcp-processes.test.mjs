import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import path from "node:path";

test("le MCP suit les processus courts et persistants", async () => {
  const configRoot = await mkdtemp(path.join(tmpdir(), "nabouna-mcp-process-test-"));
  const client = new Client({ name: "nabouna-mcp-process-test", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.resolve("scripts/nabouna-mcp.mjs")],
    cwd: process.cwd(),
    env: { ...process.env, LOCALAPPDATA: configRoot, HOME: configRoot },
  });

  async function findProcess(id) {
    const result = await client.callTool({ name: "list_processes", arguments: {} });
    assert.ok(!result.isError);
    const sessions = JSON.parse(result.content.map((item) => item.text ?? "").join("\n"));
    return sessions.find((session) => session.id === id);
  }

  async function waitForExit(id) {
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const session = await findProcess(id);
      if (session && (session.exitCode !== null || session.error !== null)) return session;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error("Le processus n'a pas terminé dans le délai du test.");
  }

  try {
    await client.connect(transport);

    const short = await client.callTool({
      name: "start_process",
      arguments: {
        executable: process.execPath,
        arguments: ["-e", "process.stdout.write('process-test-complete')"],
        workingDirectory: ".",
      },
    });
    assert.ok(!short.isError);
    const shortId = short.structuredContent.id;
    const completed = await waitForExit(shortId);
    assert.equal(completed.exitCode, 0);
    const output = await client.callTool({ name: "read_process_output", arguments: { id: shortId } });
    assert.ok(!output.isError);
    assert.match(output.structuredContent.output, /process-test-complete/);
    const forgotten = await client.callTool({ name: "forget_process", arguments: { id: shortId } });
    assert.ok(!forgotten.isError);

    const long = await client.callTool({
      name: "start_process",
      arguments: {
        executable: process.execPath,
        arguments: ["-e", "setInterval(() => {}, 1000)"],
        workingDirectory: ".",
      },
    });
    assert.ok(!long.isError);
    const longId = long.structuredContent.id;
    const running = await findProcess(longId);
    assert.equal(running.running, true);

    const stopped = await client.callTool({ name: "stop_process", arguments: { id: longId } });
    assert.ok(!stopped.isError);
    assert.equal(stopped.structuredContent.stopped, true);
    const stoppedSession = await waitForExit(longId);
    assert.notEqual(stoppedSession.exitCode, null);
    const cleanup = await client.callTool({ name: "forget_process", arguments: { id: longId } });
    assert.ok(!cleanup.isError);
  } finally {
    await client.close();
    await rm(configRoot, { recursive: true, force: true });
  }
});
