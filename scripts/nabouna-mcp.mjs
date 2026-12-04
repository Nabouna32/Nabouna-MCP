import { McpServer } from "@modelcontextprotocol/server";
import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { finished } from "node:stream/promises";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as z from "zod/v4";
import { registerTools as registerFileEditingTools } from "./nabouna-mcp-tools/file-editing.mjs";
import { registerTools as registerToolManagerTools } from "./nabouna-mcp-tools/tool-manager.mjs";
import { registerTools as registerWindowsSoftwareTools } from "./nabouna-mcp-tools/windows-software.mjs";
import { createWorkspaceRegistry } from "./workspace-registry.mjs";
import { readSupervisorStatus, requestRestart } from "./restart-control.mjs";

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = await realpath(path.resolve(SCRIPT_DIRECTORY, ".."));
const workspaceRegistry = await createWorkspaceRegistry(WORKSPACE_ROOT);

const EXCLUDED_DIRECTORIES = new Set([
  ".git",
  "node_modules",
  ".next",
  ".vercel",
  ".wrangler",
  ".ssh",
  ".gnupg",
  ".aws",
  ".azure",
  ".kube",
  ".docker",
  "github cli",
  "coverage",
  "playwright-report",
]);

const PROCESS_LOG_DIRECTORY = path.join(tmpdir(), "nabouna-mcp-processes");
const GITHUB_CLI_EXECUTABLE = path.join(process.env.ProgramFiles ?? "C:\\Program Files", "GitHub CLI", "gh.exe");
const DENO_EXECUTABLE = "deno";
const NPM_CLI_PATH = path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
const processSessions = new Map();

function processSessionSnapshot(session) {
  const running = session.state === "starting" || session.state === "running";
  return {
    id: session.id,
    executable: session.executable,
    arguments: session.arguments,
    workingDirectory: formatWorkspacePath(session.cwd),
    pid: session.pid,
    logAvailable: true,
    state: session.state,
    running,
    exitCode: session.exitCode,
    signal: session.signal,
    error: session.error,
    startedAt: session.startedAt,
    spawnedAt: session.spawnedAt,
    finishedAt: session.finishedAt,
  };
}

function isProcessActive(session) {
  return session.state === "starting" || session.state === "running";
}

function isProcessComplete(session) {
  return session.state === "succeeded" || session.state === "failed" || session.state === "cancelled";
}

function releaseProcessStopRequest(session) {
  session.stopRequested = false;
  if (session.state === "starting" && session.spawnedAt !== null) session.state = "running";
}
const BUILTIN_TOOL_NAMES = ["server_info", "server_status", "server_restart", "server_refresh_tools", "server_autostart_status", "server_install_autostart", "server_remove_autostart", "workspace_list_roots", "workspace_add_root", "workspace_remove_root", "workspace_discover_drives", "list_files", "read_file", "write_file", "delete_file", "delete_path", "move_path", "create_directory", "search_files", "run_powershell", "git_status", "git_diff", "git_log", "git_branch", "git_remote", "git_show", "git_command", "github_command", "run_command", "start_process", "list_processes", "read_process_output", "wait_process", "stop_process", "forget_process", "npm_command", "wrangler_command", "deno_command", "supabase_command", "playwright_run", "read_image", "read_file_range", "replace_in_file", "apply_patch", "checkpoint_create", "checkpoint_seal", "checkpoint_restore", "checkpoint_redo", "checkpoint_list", "tool_create", "tool_update", "tool_reload", "tool_remove", "tool_list", "windows_list_installed_software", "windows_package_manager_status", "windows_list_winget_packages", "windows_search_software", "windows_show_software"];
const EXTENSION_TOOL_NAMES = ["run_diagnostic", "browser_list_devices", "browser_open", "browser_navigate", "browser_new_tab", "browser_list_tabs", "browser_select_tab", "browser_click", "browser_fill", "browser_select", "browser_press", "browser_hover", "browser_wait", "browser_evaluate", "browser_snapshot", "browser_screenshot", "browser_console", "browser_network", "browser_reload", "browser_back", "browser_forward", "browser_set_viewport", "browser_upload", "browser_downloads", "browser_accessibility_audit", "browser_performance", "browser_close"];

await mkdir(PROCESS_LOG_DIRECTORY, { recursive: true });

function isInsideWorkspace(candidate) {
  return workspaceRegistry.contains(candidate);
}

function getWorkspaceRoot(candidate) {
  return workspaceRegistry.rootFor(candidate).path;
}

function formatWorkspacePath(candidate) {
  return workspaceRegistry.format(candidate);
}
function isSensitivePath(relativePath) {
  const segments = relativePath.split(/[\\/]/);
  const lastSegment = segments.at(-1);
  const filename = lastSegment === undefined ? "" : lastSegment.toLowerCase();

  if (segments.some((segment) => EXCLUDED_DIRECTORIES.has(segment.toLowerCase()))) {
    return true;
  }

  const normalizedPath = segments.join("/").toLowerCase();
  const protectedPathFragments = [
    "/appdata/roaming/microsoft/credentials/",
    "/appdata/roaming/microsoft/protect/",
    "/appdata/local/microsoft/credentials/",
    "/appdata/local/google/chrome/user data/",
    "/appdata/local/microsoft/edge/user data/",
    "/appdata/roaming/github cli/",
    "/appdata/roaming/gcloud/",
    "/programdata/microsoft/crypto/rsa/machinekeys/",
    "/programdata/microsoft/crypto/keys/",
    "/programdata/microsoft/vault/",
    "/windows/system32/config/",
    "/.config/gh/",
    "/.config/gcloud/",
  ];
  if (protectedPathFragments.some((fragment) => normalizedPath.includes(fragment))) return true;
  if (segments.some((segment) => /^\.env(?:\.|$)/i.test(segment))) {
    return true;
  }

  if (
    filename === ".npmrc" ||
    filename === ".git-credentials" ||
    filename === "hosts.yml" ||
    filename === "hosts.yaml" ||
    filename.endsWith(".kdbx") ||
    filename === "id_rsa" ||
    filename === "id_ed25519" ||
    /^credentials(?:\.|$)/i.test(filename) ||
    /^secrets(?:\.|$)/i.test(filename) ||
    /\.(?:pem|key|p12|pfx)$/i.test(filename)
  ) {
    return true;
  }

  return false;
}

function resolveWorkspacePath(relativePath) {
  const candidate = workspaceRegistry.resolve(relativePath);
  const root = getWorkspaceRoot(candidate);
  if (isSensitivePath(path.relative(root, candidate))) {
    throw new Error("Ce chemin est protégé et ne peut pas être consulté.");
  }
  return candidate;
}

async function resolveExistingPath(relativePath) {
  const candidate = resolveWorkspacePath(relativePath);
  const canonicalPath = await realpath(candidate);
  const root = getWorkspaceRoot(canonicalPath);
  if (isSensitivePath(path.relative(root, canonicalPath))) {
    throw new Error("La cible réelle est protégée.");
  }
  return canonicalPath;
}

async function resolveNodePackageEntry(workingDirectory, packageName, entrySegments, bundledEntry) {
  let current = workingDirectory;
  while (true) {
    const candidate = path.join(current, "node_modules", ...packageName.split("/"), ...entrySegments);
    try {
      const info = await stat(candidate);
      if (info.isFile()) return { path: candidate, source: "project" };
    } catch (error) {
      if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  const bundledInfo = await stat(bundledEntry);
  if (!bundledInfo.isFile()) throw new Error("Entrée du paquet " + packageName + " introuvable dans le projet et dans Nabouna-MCP.");
  return { path: bundledEntry, source: "nabouna-mcp" };
}

function textResult(value) {
  return {
    content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
  };
}

function structuredTextResult(value) {
  return {
    content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
    structuredContent: value,
  };
}

async function runExecutable(executable, args, { timeoutMs = 0, cwd = WORKSPACE_ROOT, env = process.env, shell = false } = {}) {
  return await new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      cwd,
      env,
      shell,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const stdoutChunks = [];
    const stderrChunks = [];
    let timedOut = false;
    let settled = false;
    let timeout;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timeout) clearTimeout(timeout);
      resolve({
        ...result,
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: Buffer.concat(stderrChunks).toString("utf8"),
        timedOut,
      });
    };

    child.stdout.on("data", (chunk) => stdoutChunks.push(chunk));
    child.stderr.on("data", (chunk) => stderrChunks.push(chunk));

    if (timeoutMs > 0) {
      timeout = setTimeout(() => {
        timedOut = true;
        child.kill();
      }, timeoutMs);
    }

    child.once("error", (error) => {
      if (settled) return;
      settled = true;
      if (timeout) clearTimeout(timeout);
      reject(error);
    });

    child.once("close", (code, signal) => {
      finish({ exitCode: code, signal });
    });
  });
}

const server = new McpServer({
  name: "nabouna-mcp",
  version: "0.12.0",
});

const registerTool = server.registerTool.bind(server);
server.registerTool = (name, config, handler) => registerTool(name, config, async (args, extra) => {
  const startedAt = Date.now();
  process.stderr.write("MCP START tool=" + name + "\n");
  try {
    const result = await handler(args, extra);
    process.stderr.write("MCP DONE tool=" + name + " duration=" + (Date.now() - startedAt) + "ms\n");
    return result;
  } catch (error) {
    process.stderr.write("MCP ERROR tool=" + name + " duration=" + (Date.now() - startedAt) + "ms\n");
    throw error;
  }
});

server.registerTool(
  "server_info",
  {
    description: "Informations sur le serveur MCP local, ses espaces de travail et son superviseur.",
    inputSchema: z.object({}),
  },
  async () => textResult({
    name: "nabouna-mcp",
    version: "0.12.0",
    workspace: WORKSPACE_ROOT,
    workspaces: workspaceRegistry.list(),
    capabilities: [...BUILTIN_TOOL_NAMES, ...EXTENSION_TOOL_NAMES],
    access: "full-local-command-execution",
  }),
);

server.registerTool("server_status", {
  description: "État du processus MCP, du superviseur de tunnel, des espaces de travail et de la disponibilité du redémarrage automatique.",
  inputSchema: z.object({}),
}, async () => {
  const supervisor = await readSupervisorStatus();
  let supervisorRunning = false;
  if (supervisor?.running === true) {
    try {
      process.kill(supervisor.pid, 0);
      supervisorRunning = true;
    } catch (error) {
      if (error.code === "EPERM" || error.code === "EACCES") supervisorRunning = true;
    }
  }
  return structuredTextResult({
    pid: process.pid,
    parentPid: process.ppid,
    supervised: process.env.NABOUNA_MCP_SUPERVISED === "1",
    supervisor: supervisor === null ? null : { ...supervisor, running: supervisorRunning, stale: !supervisorRunning },
    workspaces: workspaceRegistry.list(),
  });
});

server.registerTool("server_restart", {
  description: "Demande au superviseur Windows de redémarrer le tunnel et le serveur MCP après avoir renvoyé la réponse. Le superviseur relance automatiquement le tunnel et reconnecte le serveur.",
  inputSchema: z.object({ reason: z.string().default("Redémarrage demandé par ChatGPT") }),
}, async ({ reason }) => structuredTextResult(await requestRestart(reason)));

server.registerTool("server_autostart_status", {
  description: "Vérifie si le superviseur Nabouna-MCP est configuré pour démarrer à l'ouverture de session Windows.",
  inputSchema: z.object({}),
}, async () => {
  const result = await runExecutable("schtasks.exe", ["/Query", "/TN", "Nabouna-MCP", "/FO", "LIST"], { cwd: WORKSPACE_ROOT });
  return structuredTextResult({ installed: result.exitCode === 0, details: result.exitCode === 0 ? result.stdout : result.stderr });
});

server.registerTool("server_install_autostart", {
  description: "Installe une tâche Windows à l'ouverture de session pour démarrer le tunnel Nabouna-MCP et son superviseur en arrière-plan.",
  inputSchema: z.object({ profile: z.string().default("nabouna-mcp") }),
}, async ({ profile }) => {
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/i.test(profile)) throw new Error("Nom de profil tunnel invalide.");
  const profilePath = path.join(process.env.APPDATA ?? "", "tunnel-client", `${profile}.yaml`);
  await stat(profilePath);
  const scriptPath = path.join(SCRIPT_DIRECTORY, "start-nabouna-tunnel.ps1");
  const action = `pwsh.exe -NoLogo -NoProfile -WindowStyle Hidden -File "${scriptPath}" -Profile "${profile}"`;
  const result = await runExecutable("schtasks.exe", ["/Create", "/SC", "ONLOGON", "/TN", "Nabouna-MCP", "/TR", action, "/F", "/RL", "LIMITED"], { cwd: WORKSPACE_ROOT });
  if (result.exitCode !== 0) throw new Error(`Installation du démarrage automatique impossible : ${result.stderr}`);
  return structuredTextResult({ installed: true, task: "Nabouna-MCP", trigger: "ONLOGON", action, output: result.stdout });
});

server.registerTool("server_remove_autostart", {
  description: "Supprime la tâche de démarrage automatique Nabouna-MCP sans désinstaller le serveur ni supprimer ses fichiers.",
  inputSchema: z.object({}),
}, async () => {
  const result = await runExecutable("schtasks.exe", ["/Delete", "/TN", "Nabouna-MCP", "/F"], { cwd: WORKSPACE_ROOT });
  if (result.exitCode !== 0) throw new Error(`Suppression de la tâche automatique impossible : ${result.stderr}`);
  return structuredTextResult({ removed: true, output: result.stdout });
});
server.registerTool("server_refresh_tools", {
  description: "Envoie au client MCP la notification officielle tools/list_changed afin qu'il actualise son inventaire d'outils sans redémarrage du serveur.",
  inputSchema: z.object({}),
}, async () => {
  await server.sendToolListChanged();
  return structuredTextResult({ notified: true, mechanism: "notifications/tools/list_changed" });
});
server.registerTool("workspace_list_roots", {
  description: "Liste les espaces de travail autorisés, leurs chemins et l'espace utilisé par défaut pour les chemins relatifs.",
  inputSchema: z.object({}),
}, async () => structuredTextResult(workspaceRegistry.list()));

server.registerTool("workspace_add_root", {
  description: "Autorise un dossier absolu supplémentaire comme espace de travail. Permet de gérer plusieurs projets, disques et dossiers Windows avec les permissions du compte courant.",
  inputSchema: z.object({ name: z.string().min(2), path: z.string().min(3) }),
}, async ({ name, path: requestedPath }) => {
  const canonicalPath = await realpath(requestedPath);
  if (isSensitivePath(path.relative(path.parse(canonicalPath).root, canonicalPath))) {
    throw new Error("Un dossier contenant des identifiants ou des données sensibles ne peut pas être enregistré comme racine.");
  }
  return structuredTextResult(await workspaceRegistry.add(name, canonicalPath));
});

server.registerTool("workspace_discover_drives", {
  description: "Découvre les volumes Windows fixes disponibles et les enregistre comme espaces de travail. Les volumes amovibles et réseau restent à ajouter explicitement.",
  inputSchema: z.object({}),
}, async () => {
  const result = await runExecutable("powershell.exe", ["-NoLogo", "-NoProfile", "-Command", "$drives = @(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object { $_.DeviceID }); ConvertTo-Json -InputObject $drives -Compress"], { cwd: WORKSPACE_ROOT });
  if (result.exitCode !== 0) throw new Error(`Découverte des disques Windows impossible : ${result.stderr}`);
  const drives = JSON.parse(result.stdout.trim());
  if (!Array.isArray(drives)) throw new Error("La découverte des disques Windows a renvoyé un format inattendu.");
  const added = [];
  for (const drive of drives) {
    if (typeof drive !== "string" || !/^[A-Z]:$/i.test(drive)) continue;
    const drivePath = `${drive}\\`;
    const current = workspaceRegistry.list();
    if (current.roots.some((root) => root.path.toLowerCase() === path.resolve(drivePath).toLowerCase())) continue;
    const name = `drive-${drive[0].toLowerCase()}`;
    if (current.roots.some((root) => root.name === name)) continue;
    added.push(await workspaceRegistry.add(name, drivePath));
  }
  return structuredTextResult({ discovered: drives, added, workspaces: workspaceRegistry.list() });
});
server.registerTool("workspace_remove_root", {
  description: "Retire un espace de travail de la configuration MCP sans supprimer ses fichiers.",
  inputSchema: z.object({ name: z.string().min(2) }),
}, async ({ name }) => structuredTextResult(await workspaceRegistry.remove(name)));

server.registerTool(
  "list_files",
  {
    description: "Liste récursivement les fichiers du dépôt par défaut, sans parcourir les dossiers protégés.",
    inputSchema: z.object({
      path: z.string().default("."),
      maxDepth: z.number().int().min(0).default(Number.MAX_SAFE_INTEGER),
    }),
  },
  async ({ path: relativePath, maxDepth }) => {
    const directory = await resolveExistingPath(relativePath);
    const directoryInfo = await stat(directory);

    if (!directoryInfo.isDirectory()) {
      throw new Error("Le chemin demandé n'est pas un dossier.");
    }

    const files = [];
    async function walk(currentDirectory, depth) {

      const entries = await readdir(currentDirectory, { withFileTypes: true });

      for (const entry of entries) {
        const absolutePath = path.join(currentDirectory, entry.name);
        const relative = path.relative(getWorkspaceRoot(directory), absolutePath);

        if (isSensitivePath(relative) || entry.isSymbolicLink()) {
          continue;
        }

        if (entry.isDirectory()) {
          if (depth < maxDepth) {
            await walk(absolutePath, depth + 1);
          }
          continue;
        }

        if (entry.isFile()) {
          files.push(formatWorkspacePath(absolutePath));
        }
      }
    }

    await walk(directory, 0);

    return textResult({
      directory: formatWorkspacePath(directory),
      count: files.length,
      files,
    });
  },
);

server.registerTool(
  "read_file",
  {
    description: "Lit un fichier texte non sensible dans un espace de travail autorisé.",
    inputSchema: z.object({
      path: z.string().min(1),
    }),
    outputSchema: z.object({
      path: z.string(),
      size: z.number(),
      content: z.string(),
    }),
  },
  async ({ path: relativePath }) => {
    const filePath = await resolveExistingPath(relativePath);
    const info = await stat(filePath);

    if (!info.isFile()) {
      throw new Error("Le chemin demandé n'est pas un fichier.");
    }

    const content = await readFile(filePath, "utf8");

    if (content.includes("\0")) {
      throw new Error("Le fichier semble être binaire.");
    }

    return structuredTextResult({
      path: formatWorkspacePath(filePath),
      size: info.size,
      content,
    });
  },
);

server.registerTool(
  "write_file",
  {
    description: "Crée ou modifie un fichier texte non sensible dans un espace de travail autorisé.",
    inputSchema: z.object({
      path: z.string().min(1),
      content: z.string(),
    }),
    outputSchema: z.object({
      path: z.string(),
      size: z.number(),
      created: z.boolean(),
    }),
  },
  async ({ path: relativePath, content }) => {
    const filePath = resolveWorkspacePath(relativePath);
    const root = getWorkspaceRoot(filePath);
    const relative = path.relative(root, filePath);
    const segments = relative.split(path.sep);
    let current = root;

    for (const segment of segments.slice(0, -1)) {
      current = path.join(current, segment);
      const info = await lstat(current);

      if (info.isSymbolicLink() || !info.isDirectory()) {
        throw new Error("Le dossier parent est invalide ou symbolique.");
      }
    }

    let created = false;

    try {
      const existing = await lstat(filePath);

      if (existing.isSymbolicLink() || !existing.isFile()) {
        throw new Error("La cible doit être un fichier ordinaire, sans lien symbolique.");
      }
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      created = true;
    }

    await writeFile(filePath, content, {
      encoding: "utf8",
      flag: "w",
    });

    const info = await stat(filePath);

    return structuredTextResult({
      path: relative.replaceAll(path.sep, "/"),
      size: info.size,
      created,
    });
  },
);
server.registerTool(
  "delete_file",
  {
    description: "Supprime un fichier ordinaire non sensible dans un espace de travail autorisé.",
    inputSchema: z.object({
      path: z.string().min(1),
    }),
    outputSchema: z.object({
      path: z.string(),
      size: z.number(),
      deleted: z.boolean(),
    }),
  },
  async ({ path: relativePath }) => {
    const filePath = resolveWorkspacePath(relativePath);
    const root = getWorkspaceRoot(filePath);
    const relative = path.relative(root, filePath);
    const segments = relative.split(path.sep);
    let current = root;

    for (const segment of segments.slice(0, -1)) {
      current = path.join(current, segment);
      const parentInfo = await lstat(current);

      if (parentInfo.isSymbolicLink() || !parentInfo.isDirectory()) {
        throw new Error("Le dossier parent est invalide ou symbolique.");
      }
    }

    const info = await lstat(filePath);

    if (info.isSymbolicLink() || !info.isFile()) {
      throw new Error("La cible doit être un fichier ordinaire, sans lien symbolique.");
    }

    await unlink(filePath);

    return structuredTextResult({
      path: formatWorkspacePath(filePath),
      size: info.size,
      deleted: true,
    });
  },
);

server.registerTool(
  "delete_path",
  {
    description: "Supprime un fichier ou un dossier ordinaire d'un espace de travail autorisé, avec son contenu.",
    inputSchema: z.object({
      path: z.string().min(1),
    }),
    outputSchema: z.object({
      path: z.string(),
      type: z.enum(["file", "directory"]),
      deleted: z.boolean(),
    }),
  },
  async ({ path: relativePath }) => {
    const targetPath = resolveWorkspacePath(relativePath);
    const root = getWorkspaceRoot(targetPath);
    const relative = path.relative(root, targetPath);

    if (relative === "") {
      throw new Error("La racine d’un espace de travail ne peut pas être supprimée.");
    }

    async function validateTree(candidate) {
      const info = await lstat(candidate);

      if (info.isSymbolicLink()) {
        throw new Error("La suppression d'un arbre contenant un lien symbolique est interdite.");
      }

      if (info.isDirectory()) {
        const entries = await readdir(candidate, { withFileTypes: true });

        for (const entry of entries) {
          const childPath = path.join(candidate, entry.name);
          const childRelative = path.relative(root, childPath);

          if (isSensitivePath(childRelative)) {
            throw new Error("Le dossier contient un chemin protégé ; aucune suppression effectuée.");
          }

          await validateTree(childPath);
        }

        return "directory";
      }

      if (info.isFile()) return "file";

      throw new Error("Type de fichier non pris en charge ; aucune suppression effectuée.");
    }

    const type = await validateTree(targetPath);

    await rm(targetPath, {
      recursive: true,
      force: false,
      maxRetries: 0,
    });

    return structuredTextResult({
      path: formatWorkspacePath(targetPath),
      type,
      deleted: true,
    });
  },
);

server.registerTool(
  "move_path",
  {
    description: "Déplace ou renomme un fichier ou un dossier dans un même espace de travail autorisé.",
    inputSchema: z.object({
      source: z.string().min(1),
      destination: z.string().min(1),
    }),
    outputSchema: z.object({
      source: z.string(),
      destination: z.string(),
      type: z.enum(["file", "directory"]),
      moved: z.boolean(),
    }),
  },
  async ({ source: sourceRelative, destination: destinationRelative }) => {
    const sourcePath = resolveWorkspacePath(sourceRelative);
    const destinationPath = resolveWorkspacePath(destinationRelative);
    const sourceRoot = getWorkspaceRoot(sourcePath);
    const destinationRoot = getWorkspaceRoot(destinationPath);
    if (sourceRoot !== destinationRoot) throw new Error("Un déplacement entre deux espaces distincts est refusé ; utilise une copie explicite.");
    const sourceName = path.relative(sourceRoot, sourcePath);
    const destinationName = path.relative(sourceRoot, destinationPath);

    if (sourceName === "" || destinationName === "") {
      throw new Error("La racine d'un espace de travail ne peut pas être déplacée ni remplacée.");
    }

    async function validateParents(candidate) {
      const segments = path.relative(sourceRoot, path.dirname(candidate)).split(path.sep);
      let current = sourceRoot;

      for (const segment of segments) {
        if (!segment || segment === ".") continue;
        current = path.join(current, segment);
        const info = await lstat(current);

        if (info.isSymbolicLink() || !info.isDirectory()) {
          throw new Error("Un dossier parent est invalide ou symbolique.");
        }
      }
    }

    await validateParents(sourcePath);
    await validateParents(destinationPath);

    async function validateTree(candidate) {
      const relative = path.relative(sourceRoot, candidate);

      if (isSensitivePath(relative)) {
        throw new Error("L'arbre contient un chemin protégé.");
      }

      const info = await lstat(candidate);

      if (info.isSymbolicLink()) {
        throw new Error("Les arbres contenant des liens symboliques ne peuvent pas être déplacés.");
      }

      if (info.isDirectory()) {
        const entries = await readdir(candidate, { withFileTypes: true });

        for (const entry of entries) {
          await validateTree(path.join(candidate, entry.name));
        }

        return "directory";
      }

      if (info.isFile()) return "file";

      throw new Error("Type de fichier non pris en charge.");
    }

    const type = await validateTree(sourcePath);
    const destinationParent = path.dirname(destinationPath);
    const destinationBase = path.basename(destinationPath);
    const destinationEntries = await readdir(destinationParent);
    const destinationExists = destinationEntries.some((entry) =>
      process.platform === "win32"
        ? entry.toLowerCase() === destinationBase.toLowerCase()
        : entry === destinationBase
    );

    if (destinationExists) {
      throw new Error("La destination existe déjà ; aucun remplacement automatique.");
    }

    const relativeSourceToDestination = path.relative(sourcePath, destinationPath);

    if (type === "directory" &&
      relativeSourceToDestination !== "" &&
      !relativeSourceToDestination.startsWith(`..${path.sep}`) &&
      relativeSourceToDestination !== ".." &&
      !path.isAbsolute(relativeSourceToDestination)) {
      throw new Error("Un dossier ne peut pas être déplacé à l'intérieur de lui-même.");
    }

    await rename(sourcePath, destinationPath);

    return structuredTextResult({
      source: formatWorkspacePath(sourcePath),
      destination: formatWorkspacePath(destinationPath),
      type,
      moved: true,
    });
  },
);

server.registerTool(
  "create_directory",
  {
    description: "Crée un dossier et ses parents manquants dans un espace de travail autorisé.",
    inputSchema: z.object({
      path: z.string().min(1),
    }),
    outputSchema: z.object({
      path: z.string(),
      created: z.boolean(),
    }),
  },
  async ({ path: relativePath }) => {
    const targetPath = resolveWorkspacePath(relativePath);
    const root = getWorkspaceRoot(targetPath);
    const relative = path.relative(root, targetPath);

    if (relative === "") {
      throw new Error("La racine de l’espace de travail existe déjà.");
    }

    let current = root;
    let created = false;

    for (const segment of relative.split(path.sep)) {
      current = path.join(current, segment);

      try {
        const info = await lstat(current);

        if (info.isSymbolicLink() || !info.isDirectory()) {
          throw new Error("Un élément du chemin existe mais n'est pas un dossier ordinaire.");
        }
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        await mkdir(current);
        created = true;
      }
    }

    return structuredTextResult({
      path: formatWorkspacePath(targetPath),
      created,
    });
  },
);

server.registerTool(
  "run_powershell",
  {
    description: "Exécute librement une commande PowerShell 7 sur cette machine depuis le dossier de travail sélectionné. Aucun délai ni plafond de sortie par défaut. Les commandes peuvent accéder à l'ensemble de la machine.",
    inputSchema: z.object({
      command: z.string().min(1),
      workingDirectory: z.string().default("."),
      timeoutMs: z.number().int().positive().optional(),
    }),
  },
  async ({ command, workingDirectory, timeoutMs }) => {
    const cwd = await resolveExistingPath(workingDirectory);
    const args = ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", command];
    const options = { cwd, ...(timeoutMs === undefined ? {} : { timeoutMs }) };
    const result = await runExecutable("pwsh.exe", args, options);
    return structuredTextResult(result);
  },
);

server.registerTool("git_status", {
  description: "Affiche l\'état du dépôt Git sélectionné via workingDirectory.",
  inputSchema: z.object({ workingDirectory: z.string().default(".") }),
}, async ({ workingDirectory }) => {
  const cwd = await resolveExistingPath(workingDirectory);
  return structuredTextResult(await runExecutable("git.exe", ["status", "--short", "--branch", "--untracked-files=all"], { cwd }));
});

server.registerTool("git_diff", {
  description: "Affiche les différences Git indexées ou non dans le dépôt sélectionné.",
  inputSchema: z.object({ staged: z.boolean().default(false), path: z.string().optional(), workingDirectory: z.string().default(".") }),
}, async ({ staged, path: requestedPath, workingDirectory }) => {
  const cwd = await resolveExistingPath(workingDirectory);
  const args = ["diff", "--no-ext-diff", "--no-textconv", "--no-color"];
  if (staged) args.push("--cached");
  args.push("--");
  if (requestedPath !== undefined) {
    const targetPath = resolveWorkspacePath(path.isAbsolute(requestedPath) ? requestedPath : path.resolve(cwd, requestedPath));
    if (getWorkspaceRoot(targetPath) !== getWorkspaceRoot(cwd)) throw new Error("Le fichier doit appartenir au même espace autorisé que le dépôt sélectionné.");
    args.push(path.relative(cwd, targetPath) || ".");
  }
  return structuredTextResult(await runExecutable("git.exe", args, { cwd }));
});

server.registerTool("git_log", {
  description: "Consulte l'historique Git avec les options natives de Git.",
  inputSchema: z.object({ arguments: z.array(z.string()).default(["-20", "--oneline", "--decorate"]), workingDirectory: z.string().default(".") }),
}, async ({ arguments: gitArguments, workingDirectory }) => {
  const cwd = await resolveExistingPath(workingDirectory);
  return structuredTextResult(await runExecutable("git.exe", ["log", ...gitArguments], { cwd }));
});

server.registerTool("git_branch", {
  description: "Liste les branches Git locales et distantes.",
  inputSchema: z.object({ workingDirectory: z.string().default(".") }),
}, async ({ workingDirectory }) => {
  const cwd = await resolveExistingPath(workingDirectory);
  return structuredTextResult(await runExecutable("git.exe", ["branch", "--all", "--verbose", "--no-abbrev"], { cwd }));
});

server.registerTool("git_remote", {
  description: "Affiche les dépôts distants Git configurés.",
  inputSchema: z.object({ workingDirectory: z.string().default(".") }),
}, async ({ workingDirectory }) => {
  const cwd = await resolveExistingPath(workingDirectory);
  return structuredTextResult(await runExecutable("git.exe", ["remote", "--verbose"], { cwd }));
});

server.registerTool("git_show", {
  description: "Affiche un commit, un objet ou un contenu Git via git show dans le dépôt sélectionné.",
  inputSchema: z.object({ reference: z.string().min(1), path: z.string().optional(), workingDirectory: z.string().default(".") }),
}, async ({ reference, path: requestedPath, workingDirectory }) => {
  const cwd = await resolveExistingPath(workingDirectory);
  const args = ["show", "--no-ext-diff", "--no-color", reference];
  if (requestedPath !== undefined) {
    const targetPath = resolveWorkspacePath(path.isAbsolute(requestedPath) ? requestedPath : path.resolve(cwd, requestedPath));
    if (getWorkspaceRoot(targetPath) !== getWorkspaceRoot(cwd)) throw new Error("Le fichier doit appartenir au même espace autorisé que le dépôt sélectionné.");
    args.push("--", path.relative(cwd, targetPath) || ".");
  }
  return structuredTextResult(await runExecutable("git.exe", args, { cwd }));
});

server.registerTool(
  "run_command",
  {
    description: "Exécute un programme local avec ses arguments, sans shell intermédiaire ni limite de durée ou de sortie par défaut.",
    inputSchema: z.object({
      executable: z.string().min(1),
      arguments: z.array(z.string()).default([]),
      workingDirectory: z.string().default("."),
      environment: z.record(z.string(), z.string()).optional(),
      timeoutMs: z.number().int().positive().optional(),
    }),
  },
  async ({ executable, arguments: commandArguments, workingDirectory, environment, timeoutMs }) => {
    const cwd = await resolveExistingPath(workingDirectory);
    const info = await stat(cwd);
    if (!info.isDirectory()) throw new Error("Le répertoire de travail doit être un dossier.");
    return structuredTextResult(await runExecutable(executable, commandArguments, {
      cwd,
      env: environment === undefined ? process.env : { ...process.env, ...environment },
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
    }));
  },
);

server.registerTool(
  "git_command",
  {
    description: "Exécute toute commande Git dans le dépôt sélectionné via workingDirectory. Couvre branches, tags, refs, commits, stash, rebase, cherry-pick, push, pull, fetch et opérations avancées.",
    inputSchema: z.object({
      arguments: z.array(z.string()).min(1),
      workingDirectory: z.string().default("."),
    }),
  },
  async ({ arguments: gitArguments, workingDirectory }) => {
    const cwd = await resolveExistingPath(workingDirectory);
    return structuredTextResult(await runExecutable("git.exe", gitArguments, { cwd }));
  },
);

server.registerTool(
  "github_command",
  {
    description: "Exécute GitHub CLI authentifié. Donne accès aux PR, issues, branches distantes, releases, Actions, secrets/variables autorisés, paramètres du dépôt et à l'API via gh api, selon les permissions du compte.",
    inputSchema: z.object({
      arguments: z.array(z.string()).min(1),
      workingDirectory: z.string().default("."),
    }),
  },
  async ({ arguments: ghArguments, workingDirectory }) => {
    const cwd = await resolveExistingPath(workingDirectory);
    return structuredTextResult(await runExecutable(GITHUB_CLI_EXECUTABLE, ghArguments, { cwd }));
  },
);

server.registerTool(
  "start_process",
  {
    description: "Démarre un processus local persistant avec un identifiant, un état suivi et des journaux stdout/stderr consultables séparément.",
    inputSchema: z.object({
      executable: z.string().min(1),
      arguments: z.array(z.string()).default([]),
      workingDirectory: z.string().default("."),
      environment: z.record(z.string(), z.string()).optional(),
    }),
  },
  async ({ executable, arguments: commandArguments, workingDirectory, environment }) => {
    const cwd = await resolveExistingPath(workingDirectory);
    const info = await stat(cwd);
    if (!info.isDirectory()) throw new Error("Le répertoire de travail doit être un dossier.");
    const id = randomUUID();
    const logPath = path.join(PROCESS_LOG_DIRECTORY, `${id}.log`);
    const stdoutLogPath = path.join(PROCESS_LOG_DIRECTORY, `${id}.stdout.log`);
    const stderrLogPath = path.join(PROCESS_LOG_DIRECTORY, `${id}.stderr.log`);
    await Promise.all([
      writeFile(logPath, ""),
      writeFile(stdoutLogPath, ""),
      writeFile(stderrLogPath, ""),
    ]);
    const child = spawn(executable, commandArguments, {
      cwd,
      env: environment === undefined ? process.env : { ...process.env, ...environment },
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const logStream = createWriteStream(logPath, { flags: "a" });
    const stdoutLogStream = createWriteStream(stdoutLogPath, { flags: "a" });
    const stderrLogStream = createWriteStream(stderrLogPath, { flags: "a" });
    child.stdout.pipe(stdoutLogStream);
    child.stdout.pipe(logStream, { end: false });
    child.stderr.pipe(stderrLogStream);
    child.stderr.pipe(logStream, { end: false });

    let resolveCompletion;
    const completion = new Promise((resolve) => {
      resolveCompletion = resolve;
    });
    const session = {
      id,
      executable,
      arguments: commandArguments,
      cwd,
      pid: child.pid ?? null,
      child,
      logPath,
      stdoutLogPath,
      stderrLogPath,
      completion,
      startedAt: new Date().toISOString(),
      spawnedAt: null,
      finishedAt: null,
      state: "starting",
      exitCode: null,
      signal: null,
      error: null,
      stopRequested: false,
      stopConfirmed: false,
    };
    processSessions.set(id, session);

    for (const stream of [logStream, stdoutLogStream, stderrLogStream]) {
      stream.on("error", (error) => {
        session.error = error.message;
      });
    }
    child.once("spawn", () => {
      session.spawnedAt = new Date().toISOString();
      if (!session.stopRequested) session.state = "running";
    });
    child.once("error", (error) => {
      session.error = error.message;
    });
    child.once("close", (code, signal) => {
      session.exitCode = code;
      session.signal = signal;
      session.finishedAt = new Date().toISOString();
      session.state = "finalizing";
      logStream.end();
      void Promise.allSettled([
        finished(logStream),
        finished(stdoutLogStream),
        finished(stderrLogStream),
      ]).then((results) => {
        const failedStream = results.find((result) => result.status === "rejected");
        if (failedStream !== undefined) {
          session.error = failedStream.reason instanceof Error ? failedStream.reason.message : String(failedStream.reason);
        }
        if (session.stopConfirmed) session.state = "cancelled";
        else if (session.error !== null || signal !== null || code !== 0) session.state = "failed";
        else session.state = "succeeded";
        resolveCompletion(processSessionSnapshot(session));
      });
    });

    return structuredTextResult(processSessionSnapshot(session));
  },
);

server.registerTool(
  "list_processes",
  {
    description: "Liste les processus démarrés par le MCP avec leur état, leur PID et leurs horodatages.",
    inputSchema: z.object({}),
  },
  async () => structuredTextResult([...processSessions.values()].map(processSessionSnapshot)),
);

server.registerTool(
  "read_process_output",
  {
    description: "Lit les journaux complets d'un processus : sortie combinée et flux stdout/stderr séparés. Peut vider les trois journaux après lecture.",
    inputSchema: z.object({
      id: z.string().uuid(),
      clear: z.boolean().default(false),
    }),
  },
  async ({ id, clear }) => {
    const session = processSessions.get(id);
    if (!session) throw new Error("Session de processus inconnue.");
    if (session.state === "finalizing") await session.completion;
    const [output, stdout, stderr] = await Promise.all([
      readFile(session.logPath, "utf8"),
      readFile(session.stdoutLogPath, "utf8"),
      readFile(session.stderrLogPath, "utf8"),
    ]);
    if (clear) {
      await Promise.all([
        writeFile(session.logPath, ""),
        writeFile(session.stdoutLogPath, ""),
        writeFile(session.stderrLogPath, ""),
      ]);
    }
    return structuredTextResult({
      ...processSessionSnapshot(session),
      output,
      stdout,
      stderr,
      cleared: clear,
    });
  },
);

server.registerTool(
  "wait_process",
  {
    description: "Attend la fin d'un processus et retourne son état final. Sans timeoutMs, le serveur attend sans limite ; le client MCP peut imposer son propre délai. Avec timeoutMs, retourne l'état courant si ce délai expire.",
    inputSchema: z.object({
      id: z.string().uuid(),
      timeoutMs: z.number().int().positive().optional(),
    }),
  },
  async ({ id, timeoutMs }) => {
    const session = processSessions.get(id);
    if (!session) throw new Error("Session de processus inconnue.");
    if (isProcessComplete(session)) return structuredTextResult(processSessionSnapshot(session));
    if (timeoutMs === undefined) {
      return structuredTextResult(await session.completion);
    }
    let timeout;
    const result = await Promise.race([
      session.completion,
      new Promise((resolve) => {
        timeout = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
    if (timeout !== undefined) clearTimeout(timeout);
    return structuredTextResult(result ?? { ...processSessionSnapshot(session), timedOut: true });
  },
);

server.registerTool(
  "stop_process",
  {
    description: "Arrête un processus MCP et son arbre de processus, puis attend la confirmation de son état final.",
    inputSchema: z.object({
      id: z.string().uuid(),
    }),
  },
  async ({ id }) => {
    const session = processSessions.get(id);
    if (!session) throw new Error("Session de processus inconnue.");
    if (session.state === "finalizing") {
      const finalState = await session.completion;
      if (session.stopConfirmed && finalState.state !== "cancelled") session.state = "cancelled";
      const currentState = processSessionSnapshot(session);
      return structuredTextResult({ ...currentState, stopped: session.stopConfirmed && currentState.state === "cancelled" });
    }
    if (!isProcessActive(session)) {
      return structuredTextResult({ ...processSessionSnapshot(session), stopped: false });
    }
    session.stopRequested = true;
    if (process.platform === "win32" && session.pid !== null) {
      const result = await runExecutable("taskkill.exe", ["/PID", String(session.pid), "/T", "/F"]);
      if (result.exitCode !== 0) {
        releaseProcessStopRequest(session);
        if (session.state === "finalizing" || isProcessComplete(session)) {
          const finalState = await session.completion;
          return structuredTextResult({ ...finalState, stopped: false });
        }
        throw new Error(result.stderr || result.stdout || "Échec de l'arrêt de l'arbre de processus.");
      }
      session.stopConfirmed = true;
    } else {
      const killed = session.child.kill("SIGTERM");
      if (!killed && isProcessActive(session)) {
        releaseProcessStopRequest(session);
        throw new Error("Le processus n'a pas accepté la demande d'arrêt.");
      }
      session.stopConfirmed = killed;
    }
    const finalState = await session.completion;
    if (session.stopConfirmed && finalState.state !== "cancelled") session.state = "cancelled";
    const currentState = processSessionSnapshot(session);
    return structuredTextResult({ ...currentState, stopped: session.stopConfirmed && currentState.state === "cancelled" });
  },
);

server.registerTool(
  "forget_process",
  {
    description: "Supprime une session de processus terminée et ses journaux temporaires.",
    inputSchema: z.object({
      id: z.string().uuid(),
    }),
  },
  async ({ id }) => {
    const session = processSessions.get(id);
    if (!session) throw new Error("Session de processus inconnue.");
    if (isProcessActive(session)) {
      throw new Error("Le processus tourne encore ; arrête-le avant de supprimer sa session.");
    }
    if (session.state === "finalizing") await session.completion;
    await Promise.all([
      rm(session.logPath, { force: false }),
      rm(session.stdoutLogPath, { force: false }),
      rm(session.stderrLogPath, { force: false }),
    ]);
    processSessions.delete(id);
    return structuredTextResult({ id, forgotten: true });
  },
);

server.registerTool(
  "npm_command",
  {
    description: "Exécute npm dans le projet sélectionné via workingDirectory : scripts, dépendances, audit, mises à jour et commandes npm avancées.",
    inputSchema: z.object({
      arguments: z.array(z.string()).min(1),
      workingDirectory: z.string().default("."),
      environment: z.record(z.string(), z.string()).optional(),
    }),
  },
  async ({ arguments: npmArguments, workingDirectory, environment }) => {
    const cwd = await resolveExistingPath(workingDirectory);
    return structuredTextResult(await runExecutable(process.execPath, [NPM_CLI_PATH, ...npmArguments], {
      cwd,
      env: environment === undefined ? process.env : { ...process.env, ...environment },
    }));
  },
);

server.registerTool(
  "wrangler_command",
  {
    description: "Exécute Wrangler local du projet sélectionné ; à défaut, la version embarquée par Nabouna-MCP.",
    inputSchema: z.object({
      arguments: z.array(z.string()).min(1),
      workingDirectory: z.string().default("."),
      environment: z.record(z.string(), z.string()).optional(),
    }),
  },
  async ({ arguments: wranglerArguments, workingDirectory, environment }) => {
    const cwd = await resolveExistingPath(workingDirectory);
    const cli = await resolveNodePackageEntry(cwd, "wrangler", ["bin", "wrangler.js"], path.join(WORKSPACE_ROOT, "node_modules", "wrangler", "bin", "wrangler.js"));
    const result = await runExecutable(process.execPath, [cli.path, ...wranglerArguments], {
      cwd,
      env: environment === undefined ? process.env : { ...process.env, ...environment },
    });
    return structuredTextResult({ cliSource: cli.source, ...result });
  },
);

server.registerTool(
  "deno_command",
  {
    description: "Exécute Deno pour vérifier, formater et tester les Edge Functions et scripts Deno du projet.",
    inputSchema: z.object({
      arguments: z.array(z.string()).min(1),
      workingDirectory: z.string().default("."),
      environment: z.record(z.string(), z.string()).optional(),
    }),
  },
  async ({ arguments: denoArguments, workingDirectory, environment }) => {
    const cwd = await resolveExistingPath(workingDirectory);
    return structuredTextResult(await runExecutable(DENO_EXECUTABLE, denoArguments, {
      cwd,
      env: environment === undefined ? process.env : { ...process.env, ...environment },
    }));
  },
);


server.registerTool(
  "supabase_command",
  {
    description: "Exécute Supabase CLI local du projet sélectionné ; à défaut, la version embarquée par Nabouna-MCP.",
    inputSchema: z.object({
      arguments: z.array(z.string()).min(1),
      workingDirectory: z.string().default("."),
      environment: z.record(z.string(), z.string()).optional(),
    }),
  },
  async ({ arguments: supabaseArguments, workingDirectory, environment }) => {
    const cwd = await resolveExistingPath(workingDirectory);
    const cli = await resolveNodePackageEntry(cwd, "supabase", ["dist", "supabase.js"], path.join(WORKSPACE_ROOT, "node_modules", "supabase", "dist", "supabase.js"));
    const result = await runExecutable(process.execPath, [cli.path, ...supabaseArguments], {
      cwd,
      env: environment === undefined ? process.env : { ...process.env, ...environment },
    });
    return structuredTextResult({ cliSource: cli.source, ...result });
  },
);

server.registerTool(
  "playwright_run",
  {
    description: "Exécute Playwright local du projet sélectionné ; à défaut, la version embarquée par Nabouna-MCP.",
    inputSchema: z.object({
      arguments: z.array(z.string()).default(["--version"]),
      workingDirectory: z.string().default("."),
      environment: z.record(z.string(), z.string()).optional(),
    }),
  },
  async ({ arguments: playwrightArguments, workingDirectory, environment }) => {
    const cwd = await resolveExistingPath(workingDirectory);
    const cli = await resolveNodePackageEntry(cwd, "@playwright/test", ["cli.js"], path.join(WORKSPACE_ROOT, "node_modules", "@playwright", "test", "cli.js"));
    const result = await runExecutable(process.execPath, [cli.path, ...playwrightArguments], {
      cwd,
      env: environment === undefined ? process.env : { ...process.env, ...environment },
    });
    return structuredTextResult({ cliSource: cli.source, ...result });
  },
);

server.registerTool(
  "read_image",
  {
    description: "Retourne une image située dans un espace de travail autorisé sous forme affichable dans ChatGPT.",
    inputSchema: z.object({
      path: z.string().min(1),
    }),
  },
  async ({ path: relativePath }) => {
    const targetPath = resolveWorkspacePath(relativePath);
    if (!isInsideWorkspace(targetPath)) throw new Error("L'image doit se trouver dans un espace de travail autorisé.");
    const targetInfo = await lstat(targetPath);
    if (targetInfo.isSymbolicLink() || !targetInfo.isFile()) throw new Error("La cible doit être un fichier image ordinaire, sans lien symbolique.");
    const canonicalPath = await realpath(targetPath);
    if (!isInsideWorkspace(canonicalPath)) throw new Error("Le chemin réel de l'image sort des espaces de travail autorisés.");
    const extension = path.extname(canonicalPath).toLowerCase();
    const mimeType = ({ ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" })[extension];
    if (!mimeType) throw new Error("Format d'image non pris en charge.");
    const data = (await readFile(canonicalPath)).toString("base64");
    return { content: [{ type: "image", data, mimeType }] };
  },
);

server.registerTool(
  "search_files",
  {
    description: "Recherche un texte littéral dans les fichiers du dépôt.",
    inputSchema: z.object({
      query: z.string().min(1),
      path: z.string().default("."),
    }),
  },
  async ({ query, path: relativePath }) => {
    const directory = await resolveExistingPath(relativePath);
    const directoryInfo = await stat(directory);

    if (!directoryInfo.isDirectory()) {
      throw new Error("Le chemin de recherche n'est pas un dossier.");
    }

    const matches = [];
    let scannedFiles = 0;
    const needle = query.toLocaleLowerCase();

    async function walk(currentDirectory) {
      const entries = await readdir(currentDirectory, { withFileTypes: true });

      for (const entry of entries) {
        const absolutePath = path.join(currentDirectory, entry.name);
        const relative = path.relative(getWorkspaceRoot(directory), absolutePath);

        if (isSensitivePath(relative) || entry.isSymbolicLink()) {
          continue;
        }

        if (entry.isDirectory()) {
          await walk(absolutePath);
          continue;
        }

        if (!entry.isFile()) continue;

        scannedFiles += 1;

        const content = await readFile(absolutePath, "utf8");

        if (content.includes("\0")) continue;

        const lines = content.split(/\r?\n/);

        for (let index = 0; index < lines.length; index += 1) {
          if (lines[index].toLocaleLowerCase().includes(needle)) {
            matches.push({
              path: relative.replaceAll(path.sep, "/"),
              line: index + 1,
              text: lines[index],
            });
          }
        }
      }
    }

    await walk(directory);

    return textResult({
      query,
      scannedFiles,
      count: matches.length,
      matches,
    });
  },
);

await registerFileEditingTools(server, {
  resolveWorkspacePath,
  resolveExistingPath,
  structuredTextResult,
  runExecutable,
  workspaceRoot: WORKSPACE_ROOT,
  getWorkspaceRoot,
  formatWorkspacePath,
});
await registerWindowsSoftwareTools(server, { runExecutable, structuredTextResult });
await registerToolManagerTools(server, {
  resolveWorkspacePath,
  resolveExistingPath,
  structuredTextResult,
  runExecutable,
  workspaceRoot: WORKSPACE_ROOT,
  toolsDirectory: path.join(SCRIPT_DIRECTORY, "nabouna-mcp-tools"),
  getWorkspaceRoot,
  formatWorkspacePath,
  reservedToolNames: [...BUILTIN_TOOL_NAMES],
});

const transport = new StdioServerTransport();
await server.connect(transport);
