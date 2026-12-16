import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isValidSemver } from "./release-version.mjs";

export function getVersionState(packageJson, packageLock) {
  const versions = {
    "package.json": packageJson.version,
    "package-lock.json": packageLock.version,
    'package-lock.json packages[""]': packageLock.packages?.[""]?.version,
  };

  return {
    current: packageJson.version,
    versions,
    isConsistent: Object.values(versions).every(
      (version) => version === packageJson.version,
    ),
  };
}

async function main() {
  const packageJson = JSON.parse(readFileSync("package.json", "utf8"));
  const packageLock = JSON.parse(readFileSync("package-lock.json", "utf8"));
  const state = getVersionState(packageJson, packageLock);

  console.log(`Current app version: ${state.current}`);
  if (!state.isConsistent) {
    console.warn("Version mismatch detected, possibly from manual editing:");
    for (const [file, version] of Object.entries(state.versions)) {
      console.warn(`  ${file}: ${version ?? "(missing)"}`);
    }
    console.warn("The version you enter will synchronize these values.");
  }

  const prompt = createInterface({ input: stdin, output: stdout });
  let version;
  try {
    version = (await prompt.question("What version would you like to set? ")).trim();
  } finally {
    prompt.close();
  }

  if (!isValidSemver(version)) {
    throw new Error(`"${version}" is not a valid SemVer version.`);
  }

  const npmCli = process.env.npm_execpath;
  if (!npmCli) {
    throw new Error("Run this tool using `npm run version:bump`.");
  }

  const result = spawnSync(
    process.execPath,
    [npmCli, "version", version, "--no-git-tag-version", "--ignore-scripts"],
    { stdio: "inherit" },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`npm version failed with exit code ${result.status}.`);
  }

  const updatedPackage = JSON.parse(readFileSync("package.json", "utf8"));
  const updatedLock = JSON.parse(readFileSync("package-lock.json", "utf8"));
  const updatedState = getVersionState(updatedPackage, updatedLock);
  if (
    updatedState.versions["package.json"] !== version ||
    updatedState.versions["package-lock.json"] !== version ||
    updatedState.versions['package-lock.json packages[""]'] !== version
  ) {
    throw new Error("The package version files were not synchronized correctly.");
  }

  console.log(`Updated package.json and package-lock.json to ${version}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
