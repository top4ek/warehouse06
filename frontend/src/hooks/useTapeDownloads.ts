import { useEffect, useRef, useState } from "react";
import { makeTapeWav, type TapeMode } from "../lib/tapeAudio";

type Tape = { url: string; filename: string; mode: TapeMode };
type DownloadStatus = { phase: "preparing" } | { phase: "error"; message: string };

export type TapeDownloads = {
  status: (url: string, mode: TapeMode) => DownloadStatus | undefined;
  start: (tape: Tape) => Promise<void>;
};

function downloadKey(url: string, mode: TapeMode) {
  return `${mode}:${url}`;
}

function saveWav(wav: Blob, filename: string, mode: TapeMode) {
  const stem = filename.slice(0, filename.lastIndexOf("."));
  const link = document.createElement("a");
  const objectUrl = URL.createObjectURL(wav);
  try {
    link.href = objectUrl;
    link.download = `${stem}${mode === "turbo" ? "-turbo" : ""}.wav`;
    link.hidden = true;
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    // Give the browser time to consume the URL after the click.
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
}

/** Download state lives with the file list, not with the open panel or player. */
export function useTapeDownloads(): TapeDownloads {
  const requests = useRef(new Map<string, AbortController>());
  const [statuses, setStatuses] = useState(new Map<string, DownloadStatus>());

  useEffect(() => {
    const pending = requests.current;
    return () => {
      for (const controller of pending.values()) controller.abort();
      pending.clear();
    };
  }, []);

  function update(key: string, status?: DownloadStatus) {
    setStatuses((current) => {
      const next = new Map(current);
      if (status) next.set(key, status);
      else next.delete(key);
      return next;
    });
  }

  async function start({ url, filename, mode }: Tape) {
    const key = downloadKey(url, mode);
    if (requests.current.has(key)) return;

    const controller = new AbortController();
    requests.current.set(key, controller);
    update(key, { phase: "preparing" });
    let failure = "Could not fetch the source file.";
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error(`Tape fetch failed: ${response.status}`);
      const data = new Uint8Array(await response.arrayBuffer());
      if (controller.signal.aborted) return;

      failure = "Could not prepare tape audio.";
      const wav = makeTapeWav(data, filename, mode);
      failure = "Could not hand the WAV to the browser.";
      saveWav(wav, filename, mode);
      update(key);
    } catch (error) {
      if (!controller.signal.aborted) {
        update(key, { phase: "error", message: error instanceof RangeError ? error.message : failure });
      }
    } finally {
      if (!controller.signal.aborted) requests.current.delete(key);
    }
  }

  return { status: (url, mode) => statuses.get(downloadKey(url, mode)), start };
}
