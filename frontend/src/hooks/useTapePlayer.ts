import { useCallback, useEffect, useRef, useState } from "react";
import { makeTapeWav, type TapeMode } from "../lib/tapeAudio";

type Tape = { url: string; filename: string; mode: TapeMode };
export type Playback = Tape & (
  | { phase: "preparing" | "playing" }
  | { phase: "error"; message: string }
);
type Recording = {
  tape: Tape;
  controller: AbortController;
  audio?: HTMLAudioElement;
  objectUrl?: string;
};

/** One recording, including preparation, across all files and modes. */
export function useTapePlayer() {
  const active = useRef<Recording | null>(null);
  const [playback, setPlayback] = useState<Playback | null>(null);

  const release = useCallback(() => {
    const recording = active.current;
    if (!recording) return;
    active.current = null;
    recording.controller.abort();
    const { audio, objectUrl } = recording;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }, []);

  const toggle = useCallback(async (tape: Tape) => {
    const previous = active.current?.tape;
    release();
    if (previous?.url === tape.url && previous.mode === tape.mode) {
      setPlayback(null);
      return;
    }

    const recording: Recording = { tape, controller: new AbortController() };
    active.current = recording;
    setPlayback({ ...tape, phase: "preparing" });
    const finish = (message?: string) => {
      if (active.current !== recording) return;
      release();
      setPlayback(message ? { ...tape, phase: "error", message } : null);
    };

    let failure = "Could not download the tape file.";
    try {
      const response = await fetch(tape.url, { signal: recording.controller.signal });
      if (!response.ok) throw new Error(`Tape fetch failed: ${response.status}`);
      const data = new Uint8Array(await response.arrayBuffer());
      if (active.current !== recording) return;

      failure = "Could not prepare tape audio.";
      const wav = makeTapeWav(data, tape.filename, tape.mode);
      failure = "Could not play tape audio.";
      recording.objectUrl = URL.createObjectURL(wav);
      const audio = new Audio(recording.objectUrl);
      recording.audio = audio;
      audio.volume = 0.25;
      audio.onended = () => finish();
      audio.onerror = () => finish(failure);
      await audio.play();
      if (active.current === recording) setPlayback({ ...tape, phase: "playing" });
    } catch (error) {
      finish(error instanceof RangeError ? error.message : failure);
    }
  }, [release]);

  useEffect(() => release, [release]);

  return { playback, toggle };
}
