import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import path from "node:path";

test("le MCP suit les processus, attend leur fin et conserve des journaux séparés", async () => {
  const configRoot = await mkdtemp(path.join(tmpdir(), "nabouna-mcp-process-test-"));
  const client = new Client({ name: "nabouna-mcp-process-test", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.resolve("scripts/nabouna-mcp.mjs")],
    cwd: process.cwd(),
    env: { ...process.env, LOCALAPPDATA: configRoot, HOME: configRoot },
  });

  async function startProcess(argumentsList) {
    const result = await client.callTool({
      name: "start_process",
      arguments: {
        executable: process.execPath,
        arguments: argumentsList,
        workingDirectory: ".",
      },
    });
    assert.ok(!result.isError);
    assert.ok(result.structuredContent.id);
    return result.structuredContent.id;
  }

  async function forgetProcess(id) {
    const result = await client.callTool({ name: "forget_process", arguments: { id } });
    assert.ok(!result.isError);
    assert.equal(result.structuredContent.forgotten, true);
  }

  try {
    await client.connect(transport);

    const shortId = await startProcess([
      "-e",
      "process.stdout.write('process-test-stdout'); process.stderr.write('process-test-stderr')",
    ]);
    const completed = await client.callTool({
      name: "wait_process",
      arguments: { id: shortId },
    });
    assert.ok(!completed.isError);
    assert.equal(completed.structuredContent.state, "succeeded");
    assert.equal(completed.structuredContent.running, false);
    assert.equal(completed.structuredContent.exitCode, 0);
    assert.ok(completed.structuredContent.startedAt);
    assert.ok(completed.structuredContent.spawnedAt);
    assert.ok(completed.structuredContent.finishedAt);

    const output = await client.callTool({
      name: "read_process_output",
      arguments: { id: shortId },
    });
    assert.ok(!output.isError);
    assert.match(output.structuredContent.output, /process-test-stdout/);
    assert.match(output.structuredContent.output, /process-test-stderr/);
    assert.match(output.structuredContent.stdout, /process-test-stdout/);
    assert.doesNotMatch(output.structuredContent.stdout, /process-test-stderr/);
    assert.match(output.structuredContent.stderr, /process-test-stderr/);
    assert.doesNotMatch(output.structuredContent.stderr, /process-test-stdout/);
    const cleared = await client.callTool({ name: "read_process_output", arguments: { id: shortId, clear: true } });
    assert.ok(!cleared.isError);
    assert.match(cleared.structuredContent.stdout, /process-test-stdout/);
    assert.match(cleared.structuredContent.stderr, /process-test-stderr/);
    const emptyOutput = await client.callTool({ name: "read_process_output", arguments: { id: shortId } });
    assert.ok(!emptyOutput.isError);
    assert.equal(emptyOutput.structuredContent.output, "");
    assert.equal(emptyOutput.structuredContent.stdout, "");
    assert.equal(emptyOutput.structuredContent.stderr, "");
    await forgetProcess(shortId);

    const failedId = await startProcess([
      "-e",
      "process.stderr.write('process-test-failure'); process.exit(7)",
    ]);
    const failed = await client.callTool({
      name: "wait_process",
      arguments: { id: failedId, timeoutMs: 10000 },
    });
    assert.ok(!failed.isError);
    assert.equal(failed.structuredContent.state, "failed");
    assert.equal(failed.structuredContent.exitCode, 7);
    const failedOutput = await client.callTool({
      name: "read_process_output",
      arguments: { id: failedId },
    });
    assert.ok(!failedOutput.isError);
    assert.match(failedOutput.structuredContent.stderr, /process-test-failure/);
    await forgetProcess(failedId);

    const longId = await startProcess(["-e", "setInterval(() => {}, 1000)"]);
    const timedOut = await client.callTool({
      name: "wait_process",
      arguments: { id: longId, timeoutMs: 1000 },
    });
    assert.ok(!timedOut.isError);
    assert.equal(timedOut.structuredContent.timedOut, true);
    assert.equal(timedOut.structuredContent.state, "running");
    assert.equal(timedOut.structuredContent.running, true);

    const addedWorkspace = await client.callTool({ name: "workspace_add", arguments: { name: "process-workspace-test", path: configRoot } });
    assert.ok(!addedWorkspace.isError);
    const selectedWorkspace = await client.callTool({ name: "workspace_select", arguments: { name: "process-workspace-test" } });
    assert.ok(!selectedWorkspace.isError);
    const processList = await client.callTool({ name: "list_processes", arguments: {} });
    const processSessions = JSON.parse(processList.content[0].text);
    const longSession = processSessions.find((session) => session.id === longId);
    assert.equal(longSession.workingDirectory, ".");
    const restoredWorkspace = await client.callTool({ name: "workspace_select", arguments: { name: "nabouna-mcp" } });
    assert.ok(!restoredWorkspace.isError);
    const removedWorkspace = await client.callTool({ name: "workspace_remove", arguments: { name: "process-workspace-test" } });
    assert.ok(!removedWorkspace.isError);

    const stopped = await client.callTool({ name: "stop_process", arguments: { id: longId } });
    assert.ok(!stopped.isError);
    assert.equal(stopped.structuredContent.stopped, true);
    assert.equal(stopped.structuredContent.state, "cancelled");
    assert.equal(stopped.structuredContent.running, false);
    assert.ok(stopped.structuredContent.finishedAt);
    await forgetProcess(longId);
  } finally {
    await client.close();
    await rm(configRoot, { recursive: true, force: true });
  }
});

test("le MCP restaure une session terminée et ses journaux après redémarrage", async () => {
  const configRoot = await mkdtemp(path.join(tmpdir(), "nabouna-mcp-process-restart-test-"));
  let client;

  async function connect() {
    const nextClient = new Client({ name: "nabouna-mcp-process-restart-test", version: "1.0.0" });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [path.resolve("scripts/nabouna-mcp.mjs")],
      cwd: process.cwd(),
      env: { ...process.env, LOCALAPPDATA: configRoot, HOME: configRoot },
    });
    await nextClient.connect(transport);
    return nextClient;
  }

  try {
    client = await connect();
    const started = await client.callTool({
      name: "start_process",
      arguments: {
        executable: process.execPath,
        arguments: ["-e", "process.stdout.write('restart-persisted-output')"],
        workingDirectory: ".",
      },
    });
    assert.ok(!started.isError);
    const id = started.structuredContent.id;
    const completed = await client.callTool({ name: "wait_process", arguments: { id } });
    assert.ok(!completed.isError);
    assert.equal(completed.structuredContent.state, "succeeded");

    await client.close();
    client = await connect();

    const listed = await client.callTool({ name: "list_processes", arguments: {} });
    assert.ok(!listed.isError);
    const sessions = JSON.parse(listed.content[0].text);
    assert.equal(sessions.find((session) => session.id === id).state, "succeeded");

    const output = await client.callTool({ name: "read_process_output", arguments: { id } });
    assert.ok(!output.isError);
    assert.match(output.structuredContent.stdout, /restart-persisted-output/);

    const forgotten = await client.callTool({ name: "forget_process", arguments: { id } });
    assert.ok(!forgotten.isError);
    assert.equal(forgotten.structuredContent.forgotten, true);
  } finally {
    if (client) await client.close();
    await rm(configRoot, { recursive: true, force: true });
  }
});
