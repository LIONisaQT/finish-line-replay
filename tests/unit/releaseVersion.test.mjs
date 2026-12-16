import { describe, expect, it } from "vitest";
import {
  isValidSemver,
  parseReleaseVersion,
  validatePackageVersions,
} from "../../scripts/release-version.mjs";
import { getVersionState } from "../../scripts/bump-version.mjs";

describe("release version", () => {
  it("extracts a single SemVer version from the PR description", () => {
    expect(
      parseReleaseVersion("Release notes\nRelease-Version: 1.2.3\n"),
    ).toBe("1.2.3");
  });

  it("accepts valid prerelease versions", () => {
    expect(parseReleaseVersion("Release-Version: 2.0.0-rc.1")).toBe(
      "2.0.0-rc.1",
    );
  });

  it("validates SemVer input", () => {
    expect(isValidSemver("1.2.3")).toBe(true);
    expect(isValidSemver("01.2.3")).toBe(false);
  });

  it.each([
    "",
    "Release-Version: 01.2.3",
    "Release-Version: 1.2",
    "Release-Version: 1.2.3\nRelease-Version: 1.2.4",
  ])("rejects missing, invalid, or duplicate versions: %s", (description) => {
    expect(() => parseReleaseVersion(description)).toThrow();
  });

  it("requires the PR version to match the package and lockfile", () => {
    const packageJson = { version: "1.2.3" };
    const packageLock = {
      version: "1.2.3",
      packages: { "": { version: "1.2.3" } },
    };

    expect(() =>
      validatePackageVersions("1.2.3", packageJson, packageLock),
    ).not.toThrow();
    expect(() =>
      validatePackageVersions("1.2.4", packageJson, packageLock),
    ).toThrow();
  });

  it("detects manual mismatches across package version fields", () => {
    expect(
      getVersionState(
        { version: "1.2.3" },
        { version: "1.2.2", packages: { "": { version: "1.2.3" } } },
      ).isConsistent,
    ).toBe(false);
  });
});
