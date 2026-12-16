import { describe, expect, it } from "vitest";
import { relativeVideoPath } from "../../src/renderer/src/core/format";

describe("relativeVideoPath", () => {
  it("uses the times file directory when no video folder is configured", () => {
    expect(
      relativeVideoPath("/event/times.txt", null, "/event/videos/heat-21.mp4"),
    ).toBe("videos/heat-21.mp4");
  });

  it("uses the configured video folder as its base", () => {
    expect(
      relativeVideoPath(
        "/event/times.txt",
        "/event/videos",
        "/event/videos/heat-21.mp4",
      ),
    ).toBe("heat-21.mp4");
  });

  it("handles Windows paths and falls back to the file name without a base", () => {
    expect(
      relativeVideoPath(
        "C:\\Event\\times.txt",
        null,
        "C:\\Event\\Videos\\heat-21.mp4",
      ),
    ).toBe("Videos/heat-21.mp4");
    expect(relativeVideoPath(null, null, "/event/videos/heat-21.mp4")).toBe(
      "heat-21.mp4",
    );
  });
});
