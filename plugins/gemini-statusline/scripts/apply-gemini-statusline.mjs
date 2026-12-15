#!/usr/bin/env node
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import os from "node:os";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pluginRoot = dirname(__dirname);
const itemsPath = join(pluginRoot, "statusline-items.json");

const items = JSON.parse(await readFile(itemsPath, "utf8"));

export const SUPPORTED_STATUS_LINE_IDS = Object.freeze([...items.supportedIds]);
export const RECOMMENDED_PRESET = Object.freeze([...items.recommendedPreset]);
export const RECOMMENDED_UI_CONFIG = Object.freeze(JSON.parse(JSON.stringify(items.recommendedUiConfig)));

export function defaultConfigPath(env = process.env) {
  const geminiHome = env.GEMINI_HOME || join(os.homedir(), ".gemini");
  return join(geminiHome, "settings.json");
}

export function printRecommendedJson(recommendedUi = RECOMMENDED_UI_CONFIG) {
  return JSON.stringify({ ui: recommendedUi }, null, 2);
}

export function validatePreset(
  preset = RECOMMENDED_PRESET,
  supportedIds = SUPPORTED_STATUS_LINE_IDS
) {
  const supported = new Set(supportedIds);
  const unknown = preset.filter((id) => !supported.has(id));
  if (unknown.length > 0) {
    throw new Error(`Unknown Gemini status-line item IDs: ${unknown.join(", ")}`);
  }
}

export function applyPresetToSettings(settings = {}, options = {}) {
  const preset = options.preset || RECOMMENDED_PRESET;
  validatePreset(preset, options.supportedIds || SUPPORTED_STATUS_LINE_IDS);

  const existingUi = settings.ui || {};
  const existingFooter = existingUi.footer || {};

  const nextUi = {
    ...existingUi,
    hideFooter: false,
    footer: {
      ...existingFooter,
      items: [...preset],
      showLabels: true,
      hideCWD: false,
      hideSandboxStatus: false,
      hideModelInfo: false,
      hideContextPercentage: false
    }
  };

  return {
    ...settings,
    ui: nextUi
  };
}

export function applyPresetToText(text, options = {}) {
  let settings = {};
  if (text.trim().length > 0) {
    try {
      settings = JSON.parse(text);
    } catch (err) {
      throw new Error(`Failed to parse existing JSON config: ${err.message}`);
    }
  }

  const nextSettings = applyPresetToSettings(settings, options);
  return `${JSON.stringify(nextSettings, null, 2)}\n`;
}

export async function applyPresetToFile(configPath, options = {}) {
  const dryRun = Boolean(options.dryRun);
  const existed = existsSync(configPath);
  const original = existed ? await readFile(configPath, "utf8") : "";
  const next = applyPresetToText(original, options);
  const changed = original !== next;

  if (dryRun || !changed) {
    return { changed, dryRun, configPath, backupPath: null, content: next };
  }

  await mkdir(dirname(configPath), { recursive: true });
  let backupPath = null;
  if (existed) {
    backupPath = await createBackup(configPath);
  }
  await writeFile(configPath, next, "utf8");
  return { changed, dryRun, configPath, backupPath, content: next };
}

export async function revertFromBackup(backupPath, configPath) {
  const targetPath = configPath || configPathFromBackup(backupPath);
  await mkdir(dirname(targetPath), { recursive: true });
  await copyFile(backupPath, targetPath);
  return { backupPath, configPath: targetPath };
}

async function createBackup(configPath) {
  let backupPath = `${configPath}.bak-${timestamp()}`;
  let suffix = 1;
  while (existsSync(backupPath)) {
    backupPath = `${configPath}.bak-${timestamp()}-${suffix}`;
    suffix += 1;
  }
  await copyFile(configPath, backupPath);
  return backupPath;
}

function timestamp(date = new Date()) {
  const parts = [
    date.getFullYear(),
    date.getMonth() + 1,
    date.getDate(),
    date.getHours(),
    date.getMinutes(),
    date.getSeconds()
  ].map((part) => String(part).padStart(2, "0"));
  return `${parts[0]}${parts[1]}${parts[2]}-${parts[3]}${parts[4]}${parts[5]}`;
}

function configPathFromBackup(backupPath) {
  const match = backupPath.match(/^(.*)\.bak-\d{8}-\d{6}(?:-\d+)?$/);
  if (!match) {
    throw new Error(
      "Could not derive config path from backup name; pass --config <path> with --revert."
    );
  }
  return match[1];
}

function parseArgs(argv) {
  const args = {
    configPath: null,
    configPathExplicit: false,
    dryRun: false,
    print: false,
    revert: null
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--config") {
      args.configPath = requiredValue(argv, ++index, "--config");
      args.configPathExplicit = true;
    } else if (arg === "--dry-run") {
      args.dryRun = true;
    } else if (arg === "--print") {
      args.print = true;
    } else if (arg === "--revert") {
      args.revert = requiredValue(argv, ++index, "--revert");
    } else if (arg === "--help" || arg === "-h") {
      args.help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return args;
}

function requiredValue(argv, index, flag) {
  const value = argv[index];
  if (!value || value.startsWith("--")) {
    throw new Error(`${flag} requires a value.`);
  }
  return value;
}

function usage() {
  return `Usage: apply-gemini-statusline.mjs [--config <path>] [--dry-run] [--print] [--revert <backup-path>]

Options:
  --config <path>       Config file to edit. Defaults to $GEMINI_HOME/settings.json or ~/.gemini/settings.json.
  --dry-run             Validate and compute the change without writing files.
  --print               Print the recommended JSON block and exit.
  --revert <backup>     Restore a timestamped backup. Use --config to choose the restore target.
  --help                Show this help.`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(usage());
    return;
  }
  if (args.print) {
    console.log(printRecommendedJson());
    return;
  }
  if (args.revert) {
    const result = await revertFromBackup(
      args.revert,
      args.configPathExplicit ? args.configPath : undefined
    );
    console.log(`Restored ${result.configPath} from ${result.backupPath}`);
    return;
  }

  const configPath = args.configPath || defaultConfigPath();
  const result = await applyPresetToFile(configPath, { dryRun: args.dryRun });
  if (args.dryRun) {
    console.log(result.changed ? `Would update ${result.configPath}` : `No changes needed for ${result.configPath}`);
    return;
  }
  if (!result.changed) {
    console.log(`No changes needed for ${result.configPath}`);
    return;
  }
  if (result.backupPath) {
    console.log(`Backup written to ${result.backupPath}`);
  }
  console.log(`Updated ${result.configPath}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
