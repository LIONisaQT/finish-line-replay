import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const semverPattern =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

export function isValidSemver(version) {
  return semverPattern.test(version);
}

export function parseReleaseVersion(description) {
  const matches = [
    ...String(description ?? "").matchAll(
      /^\s*Release-Version:\s*(\S+)\s*$/gim,
    ),
  ];

  if (matches.length !== 1) {
    throw new Error(
      "PR description must contain exactly one `Release-Version: x.y.z` line.",
    );
  }

  const version = matches[0][1];
  if (!isValidSemver(version)) {
    throw new Error(`Release version "${version}" is not valid SemVer.`);
  }

  return version;
}

export function validatePackageVersions(version, packageJson, packageLock) {
  const lockRoot = packageLock.packages?.[""];
  const actualVersions = [
    packageJson.version,
    packageLock.version,
    lockRoot?.version,
  ];

  if (actualVersions.some((actual) => actual !== version)) {
    throw new Error(
      `Release-Version ${version} must match package.json and both package-lock.json version fields.`,
    );
  }
}

async function findMergedPullRequest() {
  const repository = process.env.GITHUB_REPOSITORY;
  const commit = process.env.GITHUB_SHA;
  const token = process.env.GITHUB_TOKEN;

  if (!repository || !commit || !token) {
    throw new Error(
      "GITHUB_REPOSITORY, GITHUB_SHA, and GITHUB_TOKEN are required to find the merged PR.",
    );
  }

  const response = await fetch(
    `https://api.github.com/repos/${repository}/commits/${commit}/pulls`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
    },
  );

  if (!response.ok) {
    throw new Error(
      `Could not find PRs associated with ${commit}: ${response.status} ${response.statusText}`,
    );
  }

  const pullRequests = await response.json();
  return pullRequests.find(
    (pullRequest) =>
      pullRequest.merged_at && pullRequest.base?.ref === "main",
  );
}

function writeOutput(name, value) {
  const line = `${name}=${value}\n`;
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, line);
  } else {
    process.stdout.write(line);
  }
}

async function main() {
  const eventName = process.env.GITHUB_EVENT_NAME;
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  let description;

  if (eventName === "pull_request") {
    description = event.pull_request?.body;
  } else if (eventName === "push") {
    const pullRequest = await findMergedPullRequest();
    if (!pullRequest) {
      console.log("No merged PR to main is associated with this push; skipping release.");
      writeOutput("release", "false");
      writeOutput("version", "");
      return;
    }
    description = pullRequest.body;
  } else {
    throw new Error(`Unsupported event: ${eventName}`);
  }

  const version = parseReleaseVersion(description);
  const packageJson = JSON.parse(readFileSync("package.json", "utf8"));
  const packageLock = JSON.parse(readFileSync("package-lock.json", "utf8"));
  validatePackageVersions(version, packageJson, packageLock);

  writeOutput("release", "true");
  writeOutput("version", version);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
