const ones: Record<string, number> = {
  zero: 0,
  oh: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};

export function parseHeatCommand(text: string): number | null {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .trim()
    .split(/\s+/);
  if (words[0] !== "heat") return null;
  const rest = words.slice(1);
  if (rest.length === 0) return null;
  if (rest.length === 1 && /^\d+$/.test(rest[0])) {
    const number = Number(rest[0]);
    return Number.isSafeInteger(number) ? number : null;
  }
  if (rest.includes("twenty") && rest.filter((w) => w === "twenty").length > 1)
    return null;
  const tens: Record<string, number> = {
    twenty: 20,
    thirty: 30,
    forty: 40,
    fifty: 50,
    sixty: 60,
    seventy: 70,
    eighty: 80,
    ninety: 90,
  };
  if (rest.includes("hundred")) {
    const hundredIndex = rest.indexOf("hundred");
    const prefix = rest.slice(0, hundredIndex);
    if (prefix.length !== 1 || ones[prefix[0]] === undefined) return null;
    const suffix = rest.slice(hundredIndex + 1);
    if (suffix.length === 0) return ones[prefix[0]] * 100;
    if (suffix.length === 1 && ones[suffix[0]] !== undefined)
      return ones[prefix[0]] * 100 + ones[suffix[0]];
    if (
      suffix.length === 2 &&
      tens[suffix[0]] !== undefined &&
      ones[suffix[1]] !== undefined
    ) {
      return ones[prefix[0]] * 100 + tens[suffix[0]] + ones[suffix[1]];
    }
    return null;
  }
  if (rest.length === 1) return ones[rest[0]] ?? tens[rest[0]] ?? null;
  if (rest.length === 2) {
    if (tens[rest[0]] !== undefined && ones[rest[1]] !== undefined)
      return tens[rest[0]] + ones[rest[1]];
    if (ones[rest[0]] !== undefined && ones[rest[1]] !== undefined) {
      return ones[rest[0]] * 10 + ones[rest[1]];
    }
  }
  if (
    rest.length === 3 &&
    rest[1] in { oh: 0, zero: 0 } &&
    ones[rest[0]] !== undefined &&
    ones[rest[2]] !== undefined
  ) {
    return ones[rest[0]] * 100 + ones[rest[2]];
  }
  return null;
}
