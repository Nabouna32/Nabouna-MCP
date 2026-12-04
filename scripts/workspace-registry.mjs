import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, realpath, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

const CONFIG_DIRECTORY = path.join(process.env.APPDATA ?? homedir(), "Nabouna-MCP");
const CONFIG_PATH = path.join(CONFIG_DIRECTORY, "workspaces.json");

function isWithin(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative));
}

function validateName(name) {
  if (typeof name !== "string" || !/^[a-z][a-z0-9-]{1,31}$/.test(name)) {
    throw new Error("Le nom d'espace de travail doit contenir 2 à 32 caractères minuscules, chiffres ou tirets, et commencer par une lettre.");
  }
}

export async function createWorkspaceRegistry(defaultRoot) {
  const canonicalDefaultRoot = await realpath(defaultRoot);
  const initialRoots = [{ name: "nabouna-mcp", path: canonicalDefaultRoot }];
  const systemDrive = process.env.SystemDrive ?? path.parse(process.execPath).root;
  const systemDriveRoot = await realpath(path.resolve(`${systemDrive}${path.sep}`));
  if (!initialRoots.some((root) => root.path.toLowerCase() === systemDriveRoot.toLowerCase())) {
    initialRoots.push({ name: "system", path: systemDriveRoot });
  }

  await mkdir(CONFIG_DIRECTORY, { recursive: true });
  let configuration;
  try {
    configuration = JSON.parse(await readFile(CONFIG_PATH, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw new Error(`Configuration des espaces de travail illisible : ${error.message}`);
    configuration = { version: 1, default: "nabouna-mcp", roots: initialRoots };
    await writeConfiguration(configuration);
  }

  if (configuration.version !== 1 || !Array.isArray(configuration.roots) || typeof configuration.default !== "string") {
    throw new Error("Format de configuration des espaces de travail non pris en charge.");
  }

  const roots = new Map();
  for (const entry of configuration.roots) {
    validateName(entry.name);
    if (typeof entry.path !== "string" || !path.isAbsolute(entry.path)) throw new Error(`Chemin invalide pour l'espace ${entry.name}.`);
    let canonicalPath;
    try {
      canonicalPath = await realpath(entry.path);
    } catch (error) {
      if (error.code !== "ENOENT" && error.code !== "ENODEV" && error.code !== "EACCES") throw error;
      canonicalPath = path.resolve(entry.path);
    }
    const rootInfo = await stat(canonicalPath).catch((error) => {
      if (error.code === "ENOENT" || error.code === "ENODEV" || error.code === "EACCES") return null;
      throw error;
    });
    if (rootInfo !== null && !rootInfo.isDirectory()) throw new Error(`L'espace ${entry.name} n'est pas un dossier.`);
    if (roots.has(entry.name)) throw new Error(`Nom d'espace dupliqué : ${entry.name}.`);
    roots.set(entry.name, { name: entry.name, path: canonicalPath });
  }
  if (!roots.has(configuration.default)) throw new Error("L'espace de travail par défaut n'existe pas dans la configuration.");
  async function writeConfiguration(nextConfiguration) {
    const temporaryPath = `${CONFIG_PATH}.${randomUUID()}.tmp`;
    await writeFile(temporaryPath, `${JSON.stringify(nextConfiguration, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
    await rename(temporaryPath, CONFIG_PATH);
  }

  async function persist() {
    await writeConfiguration({ version: 1, default: defaultName, roots: [...roots.values()].map(({ name, path: rootPath }) => ({ name, path: rootPath })) });
  }

  let defaultName = configuration.default;

  function rootFor(candidate) {
    const absolute = path.resolve(candidate);
    const matches = [...roots.values()].filter((root) => isWithin(root.path, absolute));
    matches.sort((left, right) => right.path.length - left.path.length);
    if (matches.length === 0) throw new Error(`Le chemin n'appartient à aucun espace de travail autorisé : ${absolute}`);
    return matches[0];
  }

  function resolve(value) {
    if (typeof value !== "string" || value.length === 0 || value.includes("\0")) throw new Error("Chemin vide ou invalide.");
    const absolute = path.isAbsolute(value) || /^[a-zA-Z]:[\\/]/.test(value) || value.startsWith("\\\\");
    if (!absolute && value.includes(":")) throw new Error("Les deux-points sont interdits dans un chemin relatif Windows.");
    if (absolute) {
      const pathWithoutDrive = /^[a-zA-Z]:/.test(value) ? value.slice(2) : value;
      if (pathWithoutDrive.includes(":")) throw new Error("Les flux de données alternatifs Windows ne sont pas pris en charge.");
      const candidate = path.resolve(value);
      rootFor(candidate);
      return candidate;
    }
    const segments = value.split(/[\\/]/);
    if (segments.some((segment) => segment === "..")) throw new Error("Les chemins relatifs contenant '..' sont interdits.");
    const root = roots.get(defaultName);
    const candidate = path.resolve(root.path, value);
    if (!isWithin(root.path, candidate)) throw new Error("Le chemin sort de l'espace de travail par défaut.");
    return candidate;
  }

  function format(candidate) {
    const absolute = path.resolve(candidate);
    const root = rootFor(absolute);
    if (root.name === defaultName) return path.relative(root.path, absolute).replaceAll(path.sep, "/") || ".";
    return absolute;
  }

  async function add(name, requestedPath) {
    validateName(name);
    if (roots.has(name)) throw new Error(`L'espace ${name} existe déjà.`);
    if (typeof requestedPath !== "string" || !path.isAbsolute(requestedPath)) throw new Error("Le chemin d'un nouvel espace doit être absolu.");
    const canonicalPath = await realpath(requestedPath);
    if (!(await stat(canonicalPath)).isDirectory()) throw new Error("Le chemin demandé n'est pas un dossier.");
    roots.set(name, { name, path: canonicalPath });
    await persist();
    return { name, path: canonicalPath };
  }

  async function remove(name) {
    if (!roots.has(name)) throw new Error(`Espace inconnu : ${name}.`);
    if (name === defaultName) throw new Error("L'espace par défaut ne peut pas être supprimé avant d'en avoir choisi un autre.");
    if (name === "nabouna-mcp") throw new Error("L'espace du dépôt Nabouna-MCP ne peut pas être supprimé.");
    if (roots.size === 1) throw new Error("Le dernier espace de travail ne peut pas être supprimé.");
    roots.delete(name);
    await persist();
    return { name, removed: true };
  }

  async function setDefault(name) {
    if (!roots.has(name)) throw new Error(`Espace inconnu : ${name}.`);
    defaultName = name;
    await persist();
    return { default: name, path: roots.get(name).path };
  }

  return {
    add,
    contains(candidate) {
      try { rootFor(candidate); return true; } catch { return false; }
    },
    defaultRoot: () => roots.get(defaultName),
    format,
    list: () => ({ default: defaultName, roots: [...roots.values()].map((root) => ({ ...root, available: existsSync(root.path), isDefault: root.name === defaultName })) }),
    remove,
    resolve,
    rootFor,
    setDefault,
  };
}