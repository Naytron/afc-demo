import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";

test("Key Vault names fit Azure limits without renaming the existing dev vault", () => {
  const source = readFileSync(new URL("../../infra/accounts.bicep", import.meta.url), "utf8");
  const match = source.match(/resource vault 'Microsoft\.KeyVault\/vaults@[^']+' = \{\s*name: ([^\n]+)/);
  assert.ok(match, "Key Vault naming expression not found");
  const expression = match[1].replace("uniqueString(resourceGroup().id)", "'xxxxxxxxxxxxx'");
  assert.notEqual(expression, match[1], "Expected the resource-group-specific suffix");

  for (const [environment, expected] of [
    ["dev", "afc-kv-dev-xxxxxxxxxxxxx"],
    ["prod", "afc-kv-prd-xxxxxxxxxxxxx"],
  ]) {
    const result = spawnSync("az", ["bicep", "run", "--command", "console"], {
      input: `var environment = '${environment}'\n${expression}\n`,
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    const name = result.stdout.trim().replace(/^'|'$/g, "");
    assert.equal(name, expected);
    assert.match(name, /^[a-z][a-z0-9-]{1,22}[a-z0-9]$/);
    assert.ok(!name.includes("--"));
  }
});
