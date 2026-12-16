import { describe, expect, it } from "vitest";
import { parseByteRange } from "../../src/main/range";

describe("parseByteRange", () => {
  it("parses bounded and open-ended ranges", () => {
    expect(parseByteRange("bytes=10-19", 100)).toEqual({ start: 10, end: 19 });
    expect(parseByteRange("bytes=90-", 100)).toEqual({ start: 90, end: 99 });
  });

  it("parses suffix ranges and clips an end past the file size", () => {
    expect(parseByteRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
    expect(parseByteRange("bytes=95-120", 100)).toEqual({ start: 95, end: 99 });
  });

  it("rejects unsatisfiable and unsupported ranges", () => {
    expect(parseByteRange("bytes=100-", 100)).toBeNull();
    expect(parseByteRange("bytes=10-5", 100)).toBeNull();
    expect(parseByteRange("bytes=1-2,4-5", 100)).toBeNull();
  });
});
