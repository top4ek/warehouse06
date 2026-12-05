import { TapeFormat } from "../vendor/bin2wav/tape.js";

export type TapeMode = "normal" | "turbo";

// LOADFM bigturbo loads at $0100 in whole 256-byte pages. The loader
// relocates to $FC00 and sets SP to $FE00, so the last free page is $FB.
const MAX_TURBO_BYTES = 64_256;

// Formats that can be encoded as Vector-06C tape audio. Kept separate from the
// emulator's playable list (Entry.tsx): .fdd/.zip are emulator-only, and the
// tape encoder targets raw ROM-style binaries.
const WAV_EXT = [".rom", ".com", ".bin", ".r0m"];

export function canPlayWav(filename: string): boolean {
  const lc = filename.toLowerCase();
  return WAV_EXT.some((ext) => lc.endsWith(ext));
}

export function turboTapeUnavailableReason(filename: string, size?: number): string | undefined {
  if (!canPlayWav(filename)) return "This file format does not support tape audio.";
  if (filename.toLowerCase().endsWith(".r0m")) return "LOADFM does not support load address $0000.";
  if (size === 0) return "LOADFM cannot load an empty file.";
  if (size !== undefined && size > MAX_TURBO_BYTES) return "Turbo supports files up to 64,256 bytes.";
}

/** Encode the entire binary, without removing a header. */
export function makeTapeWav(data: Uint8Array, filename: string, mode: TapeMode = "normal"): Blob {
  const org = filename.toLowerCase().endsWith("r0m") ? 0 : 256;
  if (mode === "turbo") {
    const reason = turboTapeUnavailableReason(filename, data.length);
    if (reason) throw new RangeError(reason);
  }
  // LOADFM's encoder reserves bit 8 to select the fast pulse widths.
  const name = mode === "turbo" ? filename.replace(/[^\x20-\x7e]/g, "_") : filename;
  const stream = TapeFormat(mode === "turbo" ? "v06c-bigturbo" : "v06c-rom")
    .format(data, org, name).makewav();
  return new Blob([stream], { type: "audio/wav" });
}
