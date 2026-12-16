import { readFile } from "node:fs/promises";

const wavPath = process.argv[2];
if (!wavPath) {
  console.error("Usage: tsx scripts/transcribe-wav.ts <recording.wav>");
  process.exit(1);
}

const data = await readFile(wavPath);
void data;
console.error(
  "Vosk WAV transcription requires the bundled model and recognizer worker; command parser is available.",
);
