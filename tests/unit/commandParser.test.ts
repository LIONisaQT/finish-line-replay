import { describe, expect, it } from "vitest";
import { parseHeatCommand } from "../../src/renderer/src/core/commandParser";

describe("parseHeatCommand", () => {
  it.each([
    ["heat twenty one", 21],
    ["heat two one", 21],
    ["heat five", 5],
    ["heat zero five", 5],
    ["heat one oh five", 105],
    ["heat one hundred five", 105],
  ])("%s -> %i", (text, expected) =>
    expect(parseHeatCommand(text)).toBe(expected),
  );
  it.each(["heat", "hello", "heat twenty twenty"])("rejects %s", (text) =>
    expect(parseHeatCommand(text)).toBeNull(),
  );
});
