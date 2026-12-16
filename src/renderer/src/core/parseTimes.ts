export type Entry = { place: number; team: string; cs: number };
export type Heat = { number: number; entries: Entry[] };
export type ParseWarning = { heat: number; message: string };

export function parseTimes(text: string): {
  heats: Heat[];
  warnings: ParseWarning[];
} {
  const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const heats: Heat[] = [];
  const warnings: ParseWarning[] = [];
  let current: Heat | null = null;
  const entryRe =
    /^\s*(\d+)\s*[.)]\s*(.+)\s+[-–—]\s+(\d{1,2}):(\d{2})\.(\d{2})\s*$/;
  const heatRe = /^\s*heat\s+(\d+)\s*$/i;

  for (const line of normalized.split("\n")) {
    const heatMatch = heatRe.exec(line);
    if (heatMatch) {
      const number = Number(heatMatch[1]);
      const existing = heats.findIndex((heat) => heat.number === number);
      if (existing >= 0) {
        warnings.push({
          heat: number,
          message: `Repeated heat ${number}; the earlier block was replaced.`,
        });
        heats.splice(existing, 1);
      }
      current = { number, entries: [] };
      heats.push(current);
      continue;
    }
    const match = entryRe.exec(line);
    if (match && current) {
      const min = Number(match[3]);
      const sec = Number(match[4]);
      const hundredths = Number(match[5]);
      current.entries.push({
        place: Number(match[1]),
        team: match[2].trim(),
        cs: (min * 60 + sec) * 100 + hundredths,
      });
    }
  }

  for (const heat of heats) {
    for (let i = 1; i < heat.entries.length; i++) {
      if (heat.entries[i].cs < heat.entries[i - 1].cs) {
        warnings.push({
          heat: heat.number,
          message: `Heat ${heat.number}: finish times decrease at entry ${i + 1}.`,
        });
        break;
      }
    }
  }
  return { heats, warnings };
}
