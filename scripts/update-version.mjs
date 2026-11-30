import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

export function versionBadge(version) {
  const escaped = version.replaceAll("-", "--").replaceAll("_", "__");
  return `[![Source version](https://img.shields.io/badge/source_version-${escaped}-blue)](./CHANGELOG.md)`;
}

export function updateVersion(root = new URL("../", import.meta.url)) {
  const { version } = JSON.parse(readFileSync(new URL("src/afc-web-next/package.json", root), "utf8"));
  const readme = new URL("README.md", root);
  const content = readFileSync(readme, "utf8");
  const pattern = /^\[!\[Source version\].*$/gm;
  if ([...content.matchAll(pattern)].length !== 1) throw new Error("README must contain exactly one source-version badge.");
  if (!readFileSync(new URL("CHANGELOG.md", root), "utf8").includes(`## [${version}]`)) {
    throw new Error(`Document ${version} in CHANGELOG.md before updating its badge.`);
  }
  writeFileSync(fileURLToPath(readme), content.replace(pattern, versionBadge(version)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) updateVersion();
