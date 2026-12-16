import { describe, expect, it } from "vitest";
import { parseTimes } from "../../src/renderer/src/core/parseTimes";

describe("parseTimes", () => {
  it("parses the sample", () => {
    const parsed = parseTimes(
      "heat 21\n1. Team Name - 02:14.37\n2. Another Team - 02:15.01",
    );
    expect(parsed.heats[0].number).toBe(21);
    expect(parsed.heats[0].entries).toEqual([
      { place: 1, team: "Team Name", cs: 13437 },
      { place: 2, team: "Another Team", cs: 13501 },
    ]);
  });

  it("handles hyphen names, ties, BOM, CRLF and repeated heats", () => {
    const parsed = parseTimes(
      "\uFEFFheat 21\r\n1. Some-Hyphenated-Team - 02:15.01\r\ngarbage\r\n2) Tie - 02:15.01\r\nheat 21\r\n1. Replacement - 01:00.00",
    );
    expect(parsed.heats).toHaveLength(1);
    expect(parsed.heats[0].entries).toHaveLength(1);
    expect(parsed.heats[0].entries[0].team).toBe("Replacement");
    expect(parsed.warnings.length).toBeGreaterThan(0);
  });
});
