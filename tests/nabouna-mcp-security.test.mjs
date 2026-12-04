import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import path from "node:path";

test("le lanceur PowerShell retire les clés du tunnel avant d'exposer les outils", async () => {
  const configRoot = await mkdtemp(path.join(tmpdir(), "nabouna-mcp-security-test-"));
  const client = new Client({ name: "nabouna-mcp-security-test", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: "pwsh.exe",
    args: ["-NoLogo", "-NoProfile", "-File", path.resolve("scripts/run-nabouna-mcp.ps1")],
    cwd: process.cwd(),
    env: {
      ...process.env,
      LOCALAPPDATA: configRoot,
      HOME: configRoot,
      CONTROL_PLANE_API_KEY: "test-control-plane-secret",
      OPENAI_API_KEY: "test-openai-secret",
    },
  });

  try {
    await client.connect(transport);
    const result = await client.callTool({
      name: "run_command",
      arguments: {
        executable: process.execPath,
        arguments: [
          "-e",
          "process.stdout.write(JSON.stringify({ controlPlane: Boolean(process.env.CONTROL_PLANE_API_KEY), openai: Boolean(process.env.OPENAI_API_KEY) }))",
        ],
      },
    });
    assert.ok(!result.isError);
    assert.equal(result.structuredContent.exitCode, 0);
    assert.equal(result.structuredContent.stdout, "{\"controlPlane\":false,\"openai\":false}");
  } finally {
    await client.close();
    await rm(configRoot, { recursive: true, force: true });
  }
});
