import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile, rm, mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import os from "node:os";

import {
  applyPresetToSettings,
  applyPresetToText,
  applyPresetToFile,
  revertFromBackup,
  validatePreset,
  printRecommendedJson,
  RECOMMENDED_PRESET,
  RECOMMENDED_UI_CONFIG
} from "../scripts/apply-gemini-statusline.mjs";

test("applyPresetToSettings creates ui.footer on empty object", () => {
  const result = applyPresetToSettings({});
  assert.equal(result.ui.hideFooter, false);
  assert.deepEqual(result.ui.footer.items, RECOMMENDED_PRESET);
  assert.equal(result.ui.footer.showLabels, true);
  assert.equal(result.ui.footer.hideCWD, false);
  assert.equal(result.ui.footer.hideSandboxStatus, false);
  assert.equal(result.ui.footer.hideModelInfo, false);
  assert.equal(result.ui.footer.hideContextPercentage, false);
});

test("applyPresetToSettings preserves unrelated config and ui properties", () => {
  const original = {
    mcpServers: { myServer: { command: "node" } },
    model: { name: "gemini-3.6-flash" },
    ui: {
      theme: "Dark",
      footer: {
        existingCustomProp: true
      }
    }
  };

  const result = applyPresetToSettings(original);
  assert.equal(result.mcpServers.myServer.command, "node");
  assert.equal(result.model.name, "gemini-3.6-flash");
  assert.equal(result.ui.theme, "Dark");
  assert.equal(result.ui.footer.existingCustomProp, true);
  assert.deepEqual(result.ui.footer.items, RECOMMENDED_PRESET);
});

test("idempotence: re-applying preset yields same text", () => {
  const initialText = JSON.stringify({ model: { name: "test" } });
  const firstPass = applyPresetToText(initialText);
  const secondPass = applyPresetToText(firstPass);
  assert.equal(firstPass, secondPass);
});

test("validatePreset throws error on invalid item IDs", () => {
  assert.throws(
    () => validatePreset(["model", "invalid-id"]),
    /Unknown Gemini status-line item IDs: invalid-id/
  );
});

test("printRecommendedJson outputs valid JSON with ui key", () => {
  const jsonStr = printRecommendedJson();
  const parsed = JSON.parse(jsonStr);
  assert.deepEqual(parsed.ui, RECOMMENDED_UI_CONFIG);
});

test("applyPresetToFile with dryRun, backup, and revert", async () => {
  const tempDir = join(os.tmpdir(), `gemini-statusline-test-${Date.now()}`);
  await mkdir(tempDir, { recursive: true });
  const configFile = join(tempDir, "settings.json");

  try {
    const initialConfig = JSON.stringify({ ui: { theme: "Default" } }, null, 2) + "\n";
    await writeFile(configFile, initialConfig, "utf8");

    // 1. Dry run test
    const dryRunRes = await applyPresetToFile(configFile, { dryRun: true });
    assert.equal(dryRunRes.changed, true);
    assert.equal(dryRunRes.dryRun, true);
    assert.equal(dryRunRes.backupPath, null);
    assert.equal(await readFile(configFile, "utf8"), initialConfig);

    // 2. Real apply test
    const applyRes = await applyPresetToFile(configFile);
    assert.equal(applyRes.changed, true);
    assert.ok(applyRes.backupPath && existsSync(applyRes.backupPath));
    const backupPath = applyRes.backupPath;

    const updatedText = await readFile(configFile, "utf8");
    const updatedJson = JSON.parse(updatedText);
    assert.equal(updatedJson.ui.theme, "Default");
    assert.deepEqual(updatedJson.ui.footer.items, RECOMMENDED_PRESET);

    // 3. Re-apply (no changes needed)
    const reapplyRes = await applyPresetToFile(configFile);
    assert.equal(reapplyRes.changed, false);

    // 4. Revert test
    const revertRes = await revertFromBackup(backupPath, configFile);
    assert.equal(revertRes.configPath, configFile);
    assert.equal(await readFile(configFile, "utf8"), initialConfig);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});
