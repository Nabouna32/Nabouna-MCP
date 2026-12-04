import assert from "node:assert/strict";
import { registerTools } from "./nabouna-mcp-tools/windows-software.mjs";

const tools = new Map();
const server = {
  registerTool(name, config, handler) {
    assert.equal(tools.has(name), false, `Outil dupliqué : ${name}`);
    tools.set(name, { config, handler });
  },
};
const calls = [];
let wingetAvailable = true;

async function runExecutable(executable, args) {
  calls.push({ executable, args });
  if (executable === "pwsh.exe" && args.at(-1).includes("Get-Command -Name 'winget.exe'")) {
    return {
      exitCode: 0,
      stdout: JSON.stringify(wingetAvailable
        ? { available: true, path: "C:\\Program Files\\WindowsApps\\Microsoft.DesktopAppInstaller\\winget.exe", version: "v1.11.430" }
        : { available: false, path: null, version: null }),
      stderr: "",
    };
  }
  if (executable === "pwsh.exe" && args.at(-1).includes("RegistryView")) {
    return {
      exitCode: 0,
      stdout: JSON.stringify([
        { registryId: "App.Product", name: "Application Exemple", version: "2.0", publisher: "Éditeur", installDate: "20261204", estimatedSizeKb: 2048, scope: "machine", registryView: "64-bit" },
        { registryId: "App.Product", name: "Application Exemple", version: "2.0", publisher: "Éditeur", installDate: "20261204", estimatedSizeKb: 2048, scope: "machine", registryView: "32-bit" },
        { registryId: "App.Product.Copy", name: "Application Exemple", version: "2.0", publisher: "Éditeur", installDate: "20261204", estimatedSizeKb: 2048, scope: "machine", registryView: "64-bit" },
        { registryId: "User.Product", name: "Application Utilisateur", version: "", publisher: "", installDate: "", estimatedSizeKb: null, scope: "user", registryView: "64-bit" },
      ]),
      stderr: "",
    };
  }
  if (executable.endsWith("winget.exe")) {
    return { exitCode: 0, stdout: "Nom  ID  Version\nExemple  Editeur.Exemple  2.0", stderr: "" };
  }
  throw new Error(`Commande inattendue : ${executable} ${args.join(" ")}`);
}

function structuredTextResult(value) {
  return { structuredContent: value, content: [{ type: "text", text: JSON.stringify(value) }] };
}

await registerTools(server, { runExecutable, structuredTextResult });
assert.deepEqual([...tools.keys()], [
  "windows_list_installed_software",
  "windows_package_manager_status",
  "windows_list_winget_packages",
  "windows_search_software",
  "windows_show_software",
]);

const inventory = (await tools.get("windows_list_installed_software").handler({})).structuredContent;
assert.equal(inventory.count, 3);
assert.equal(inventory.software.filter((item) => item.name === "Application Exemple").length, 2);
assert.deepEqual(inventory.software[0].registryViews, ["64-bit", "32-bit"]);
assert.equal(inventory.software[0].estimatedSizeMB, 2);
assert.equal(inventory.software[0].source, "windows-uninstall-registry");
assert.equal("uninstallString" in inventory.software[0], false);

const status = (await tools.get("windows_package_manager_status").handler({})).structuredContent;
assert.equal(status.available, true);
assert.equal(status.version, "v1.11.430");

const listed = (await tools.get("windows_list_winget_packages").handler({})).structuredContent;
assert.equal(listed.exitCode, 0);
assert.ok(calls.some((call) => call.executable.endsWith("winget.exe") && call.args[0] === "list"));

const searched = (await tools.get("windows_search_software").handler({ query: "Firefox", source: "winget", exact: true, count: 5 })).structuredContent;
assert.equal(searched.query, "Firefox");
assert.ok(calls.some((call) => call.executable.endsWith("winget.exe") && call.args.includes("--exact") && call.args.includes("5")));

const shown = (await tools.get("windows_show_software").handler({ id: "Mozilla.Firefox", source: "winget" })).structuredContent;
assert.equal(shown.id, "Mozilla.Firefox");
assert.ok(calls.some((call) => call.executable.endsWith("winget.exe") && call.args.includes("Mozilla.Firefox")));

wingetAvailable = false;
const missing = (await tools.get("windows_package_manager_status").handler({})).structuredContent;
assert.equal(missing.available, false);
await assert.rejects(tools.get("windows_search_software").handler({ query: "Firefox", source: "winget", exact: false }), /winget.*n'est pas disponible/);

console.log("OK Windows software : inventaire registre, dédoublonnage, statut winget, liste, recherche, métadonnées et absence de winget");
