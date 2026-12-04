delete process.env.CONTROL_PLANE_API_KEY;
delete process.env.OPENAI_API_KEY;

await import("./nabouna-mcp.mjs");
