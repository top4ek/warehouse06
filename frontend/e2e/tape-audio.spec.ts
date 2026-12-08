import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { makeTapeWav } from "../src/lib/tapeAudio";

const path = "vector06c/tape-test";
const files = [
  { filename: "demo.rom", size: 3 },
  { filename: "zero.R0M", size: 3 },
  { filename: "GAME.ROM", size: 3 },
  { filename: "Моя игра.v2.BIN", size: 3 },
  { filename: "SIDE A\\GAME.ROM", size: 3 },
  { filename: "empty.bin", size: 0, sha256: "known-empty" },
  { filename: "unknown.bin", size: 0 },
  { filename: "large.bin", size: 64_257 },
  { filename: "limit.bin", size: 64_256 },
  { filename: "disk.fdd" },
  { filename: "archive.zip" },
].map((file, index) => ({
  ...file,
  id: index + 1,
  filepath: `${path}/${file.filename}`,
  is_image: false,
}));
const entry = { id: 1, path, name: "Tape test", description: "", content_html: "", files };
const program = Buffer.from([0xc3, 0x00, 0x01]);

function cassette(page: Page, filename: string, activity?: string) {
  return page.getByRole("button", {
    name: `Cassette: ${filename}${activity ? ` (${activity})` : ""}`,
    exact: true,
  });
}
type TestOutput = Window & {
  cassetteOutput: { playing: Set<HTMLMediaElement>; reject: boolean; lateBodyRead: boolean };
};

async function controlMediaOutput(page: Page) {
  await page.addInitScript(() => {
    const output = { playing: new Set<HTMLMediaElement>(), reject: false, lateBodyRead: false };
    (window as TestOutput).cassetteOutput = output;
    HTMLMediaElement.prototype.play = function () {
      if (output.reject) return Promise.reject(new Error("Audio output unavailable"));
      output.playing.add(this);
      return Promise.resolve();
    };
    HTMLMediaElement.prototype.pause = function () {
      output.playing.delete(this);
    };
  });
}

test.beforeEach(async ({ page }) => {
  await page.route("**/api/status", (route) => route.fulfill({ json: { syncing: false } }));
  await page.route(/\/api\/(tags|authors|platforms)$/, (route) => route.fulfill({ json: [] }));
  await page.route("**/api/entries/**", (route) => route.fulfill({ json: entry }));
});

test("opens one cassette panel without playing or downloading", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (/\/tape-test\/(?:demo\.rom|zero\.R0M)$/.test(request.url())) requests.push(request.url());
  });
  await page.goto(`/${path}`);
  const demo = cassette(page, "demo.rom");
  const zero = cassette(page, "zero.R0M");
  await demo.click();
  await expect(demo).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("button", { name: "Play Regular tape audio: demo.rom" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Cassette audio: demo.rom" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Download Turbo WAV: demo.rom" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Play Regular tape audio: demo.rom" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Download Regular WAV: demo.rom" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(demo).toBeFocused();
  await expect(demo).toHaveAttribute("aria-expanded", "false");
  await demo.press("Enter");
  await zero.press("Enter");
  await expect(demo).toHaveAttribute("aria-expanded", "false");
  await expect(zero).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("button", { name: "Download Regular WAV: zero.R0M" })).toBeVisible();
  await expect(cassette(page, "disk.fdd")).toHaveCount(0);
  await expect(cassette(page, "archive.zip")).toHaveCount(0);
  expect(requests).toEqual([]);
});

test.describe("cassette panel on a scrolled page", () => {
  test.use({ viewport: { width: 390, height: 640 } });

  test("opens beside the file without moving the page", async ({ page }) => {
    await page.route("**/api/entries/**", (route) => route.fulfill({ json: {
      ...entry, content_html: "<p>About this game</p>".repeat(60),
    } }));
    await page.goto(`/${path}`);
    const trigger = cassette(page, "demo.rom");
    await expect(trigger).toBeVisible();
    const scrollBefore = await page.evaluate(() => {
      document.querySelector('[aria-label="Cassette: demo.rom"]')?.scrollIntoView({ block: "center" });
      return window.scrollY;
    });
    expect(scrollBefore).toBeGreaterThan(0);

    await trigger.click();
    await expect(page.getByRole("dialog", { name: "Cassette audio: demo.rom" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Play Regular tape audio: demo.rom" })).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);
  });
});

test("clears a playback fetch error and lets the keyboard cancel a pending retry", async ({ page }) => {
  const { promise: retry, resolve: releaseRetry } = Promise.withResolvers<void>();
  const { promise: started, resolve: retryStarted } = Promise.withResolvers<void>();
  let requests = 0;
  await page.route(`**/${path}/demo.rom`, async (route) => {
    if (++requests > 1) {
      retryStarted();
      await retry;
    }
    await route.fulfill({ status: 503 });
  });
  await page.goto(`/${path}`);
  await cassette(page, "demo.rom").press("Enter");
  const play = page.getByRole("button", { name: "Play Turbo tape audio: demo.rom" });
  try {
    await play.press("Enter");
    await expect(page.getByRole("alert")).toHaveText("Turbo playback: Could not download the tape file.");
    await play.press("Enter");
    await started;
    const aborted = page.waitForEvent("requestfailed", {
      predicate: (request) => request.url().endsWith("/demo.rom"),
    });
    await expect(cassette(page, "demo.rom", "preparing Turbo")).toHaveAttribute("aria-expanded", "true");
    const cancel = page.getByRole("button", { name: "Cancel preparing Turbo tape audio: demo.rom" });
    await cancel.press("Space");
    await aborted;
    releaseRetry();
    await expect(play).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  } finally {
    releaseRetry();
  }
});

test("switches modes while fetching and stops only the selected recording", async ({ page }) => {
  await controlMediaOutput(page);
  await page.addInitScript(() => {
    const fetch = window.fetch.bind(window);
    let first = true;
    window.fetch = async (input, init) => {
      if (typeof input !== "string" || !input.endsWith("/demo.rom") || !first) return fetch(input, init);
      first = false;
      // Simulate bytes arriving even though the previous recording was cancelled.
      const response = await fetch(input, { ...init, signal: undefined });
      const readBody = response.arrayBuffer.bind(response);
      response.arrayBuffer = async () => {
        const bytes = await readBody();
        (window as TestOutput).cassetteOutput.lateBodyRead = true;
        return bytes;
      };
      return response;
    };
  });
  let requests = 0;
  const { promise: first, resolve: releaseFirst } = Promise.withResolvers<void>();
  await page.route(`**/${path}/demo.rom`, async (route) => {
    if (++requests === 1) await first;
    await route.fulfill({ body: program });
  });
  await page.goto(`/${path}`);
  await cassette(page, "demo.rom").press("Enter");
  const normal = page.getByRole("button", { name: "Play Regular tape audio: demo.rom", exact: true });
  const turbo = page.getByRole("button", { name: "Play Turbo tape audio: demo.rom", exact: true });
  try {
    await normal.press("Enter");
    await expect.poll(() => requests).toBe(1);
    await expect(page.getByRole("button", { name: "Cancel preparing Regular tape audio: demo.rom" })).toBeVisible();
    await turbo.press("Enter");
    const stopTurbo = page.getByRole("button", { name: "Stop Turbo tape audio: demo.rom" });
    await expect(stopTurbo).toBeVisible();
    releaseFirst();
    await page.waitForFunction(() => (window as TestOutput).cassetteOutput.lateBodyRead);
    expect(await page.evaluate(() => (window as TestOutput).cassetteOutput.playing.size)).toBe(1);
    await expect(stopTurbo).toBeVisible();
    await expect(normal).toBeVisible();
    await normal.press("Enter");
    const stopNormal = page.getByRole("button", { name: "Stop Regular tape audio: demo.rom", exact: true });
    await expect(stopNormal).toBeVisible();
    await expect(turbo).toBeVisible();
    await stopNormal.press("Enter");
    await expect(normal).toBeVisible();
  } finally {
    releaseFirst();
  }
});

test("explains known Turbo limitations and keeps exact sizes in File info", async ({ page }) => {
  await page.goto(`/${path}`);
  for (const [filename, reason] of [
    ["zero.R0M", "LOADFM does not support load address $0000."],
    ["empty.bin", "LOADFM cannot load an empty file."],
    ["large.bin", "Turbo supports files up to 64,256 bytes."],
  ]) {
    await cassette(page, filename).click();
    await expect(page.getByRole("button", { name: `Play Turbo tape audio: ${filename}` })).toBeDisabled();
    await expect(page.getByRole("button", { name: `Download Turbo WAV: ${filename}` })).toBeDisabled();
    await expect(page.getByText(reason, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: `Play Regular tape audio: ${filename}` })).toBeEnabled();
    await expect(page.getByRole("button", { name: `Download Regular WAV: ${filename}` })).toBeEnabled();
  }
  await cassette(page, "limit.bin").click();
  await expect(page.getByRole("button", { name: "Download Turbo WAV: limit.bin" })).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("link", { name: "zero.R0M" })).toHaveAttribute("download", "zero.R0M");
  await page.getByRole("link", { name: "large.bin" }).locator("..").getByRole("button", { name: "File info" }).click();
  await expect(page.getByText("Size: 64257 B", { exact: true })).toBeVisible();
});

test("downloads the complete Regular and Turbo WAVs under their suggested names", async ({ page }) => {
  await page.route(/\/tape-test\/(?:[^/]*GAME\.ROM|[^/]*v2\.BIN)$/, (route) => route.fulfill({ body: program }));
  await page.goto(`/${path}`);
  for (const [filename, stem] of [["GAME.ROM", "GAME"], ["Моя игра.v2.BIN", "Моя игра.v2"]]) {
    await cassette(page, filename).click();
    for (const [mode, label, suffix] of [["normal", "Regular", ""], ["turbo", "Turbo", "-turbo"]] as const) {
      const received = page.waitForEvent("download");
      await page.getByRole("button", { name: `Download ${label} WAV: ${filename}` }).click();
      const download = await received;
      expect(download.suggestedFilename()).toBe(`${stem}${suffix}.wav`);
      const bytes = await readFile(await download.path());
      expect(bytes.toString("ascii", 0, 4)).toBe("RIFF");
      expect(bytes.toString("ascii", 8, 12)).toBe("WAVE");
      expect(bytes.readUInt32LE(4) + 8).toBe(bytes.length);
      const expected = makeTapeWav(program, filename, mode);
      expect(bytes.equals(Buffer.from(await expected.arrayBuffer()))).toBe(true);
      await expect(cassette(page, filename)).toHaveAttribute("aria-expanded", "true");
    }
  }

  // The browser may sanitize a backslash for the local filesystem, but the
  // application must not discard the part of the basename before it.
  const filename = "SIDE A\\GAME.ROM";
  await cassette(page, filename).press("Enter");
  const received = page.waitForEvent("download");
  await page.getByRole("button", { name: `Download Regular WAV: ${filename}` }).click();
  expect((await received).suggestedFilename()).toMatch(/^SIDE A.GAME\.wav$/);
});

test("keeps a pending WAV download independent of sound, other modes and pagination", async ({ page }) => {
  await controlMediaOutput(page);
  const { promise: pending, resolve: release } = Promise.withResolvers<void>();
  const extraFiles = Array.from({ length: 41 }, (_, index) => ({
    id: 100 + index, filename: `extra-${index}.rom`, filepath: `${path}/extra-${index}.rom`, is_image: false,
  }));
  await page.route("**/api/entries/**", (route) => route.fulfill({ json: {
    id: 1, path, name: "Tape test", description: "", files: [...files, ...extraFiles],
  } }));
  let requests = 0;
  await page.route(`**/${path}/demo.rom`, async (route) => {
    if (++requests === 2) await pending;
    await route.fulfill({ body: program });
  });
  await page.goto(`/${path}`);
  const regular = page.getByRole("button", { name: "Download Regular WAV: demo.rom" });
  const turbo = page.getByRole("button", { name: "Download Turbo WAV: demo.rom" });
  const stop = page.getByRole("button", { name: "Stop Regular tape audio: demo.rom" });
  try {
    await cassette(page, "demo.rom").click();
    await page.getByRole("button", { name: "Play Regular tape audio: demo.rom" }).click();
    await expect(stop).toBeVisible();
    await regular.click();
    await expect(regular).toBeDisabled();
    await expect(regular).toHaveAttribute("aria-busy", "true");
    await expect(regular).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await expect(cassette(page, "demo.rom", "playing Regular")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(regular).toBeDisabled();
    await expect(turbo).toBeEnabled();
    await expect(cassette(page, "demo.rom", "playing Regular")).toHaveAttribute("aria-expanded", "true");

    const turboDownload = page.waitForEvent("download");
    await turbo.click();
    expect((await turboDownload).suggestedFilename()).toBe("demo-turbo.wav");
    await expect(regular).toBeDisabled();
    await expect(stop).toBeVisible();
    await stop.click();
    await expect(cassette(page, "demo.rom")).toHaveAttribute("aria-expanded", "true");

    await cassette(page, "zero.R0M").press("Enter");
    await expect(page.getByRole("button", { name: "Download Regular WAV: zero.R0M" })).toBeEnabled();
    await cassette(page, "demo.rom").press("Enter");
    await expect(regular).toBeDisabled();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(regular).toBeHidden();
    await page.getByRole("button", { name: "Prev", exact: true }).click();
    await expect(cassette(page, "demo.rom")).toHaveAttribute("aria-expanded", "false");

    const regularDownload = page.waitForEvent("download");
    release();
    expect((await regularDownload).suggestedFilename()).toBe("demo.wav");
    expect(requests).toBe(3);
    await cassette(page, "demo.rom").click();
    await expect(regular).toBeEnabled();
  } finally {
    release();
  }
});

test("retains a failed download only on its file and mode and allows retry", async ({ page }) => {
  await controlMediaOutput(page);
  await page.route(`**/${path}/demo.rom`, (route) => route.fulfill({ body: program }));
  let requests = 0;
  await page.route(`**/${path}/unknown.bin`, (route) => {
    switch (++requests) {
      case 1: return route.fulfill({ body: Buffer.alloc(0) });
      case 2: return route.fulfill({ status: 503 });
      default: return route.fulfill({ body: program });
    }
  });
  const filenames: string[] = [];
  page.on("download", (download) => filenames.push(download.suggestedFilename()));
  await page.goto(`/${path}`);
  await cassette(page, "demo.rom").click();
  await page.getByRole("button", { name: "Play Regular tape audio: demo.rom" }).click();
  const playing = cassette(page, "demo.rom", "playing Regular");
  await expect(playing).toBeVisible();
  const unknown = cassette(page, "unknown.bin");
  await unknown.click();
  const turbo = page.getByRole("button", { name: "Download Turbo WAV: unknown.bin" });
  await turbo.click();
  const alert = page.getByRole("alert");
  await expect(alert).toHaveText("Turbo WAV download: LOADFM cannot load an empty file.");
  expect(filenames).toEqual([]);
  await expect(playing).toHaveAttribute("aria-expanded", "false");
  await playing.press("Enter");
  await expect(page.getByRole("button", { name: "Stop Regular tape audio: demo.rom" })).toBeVisible();
  await expect(alert).toBeHidden();
  await unknown.click();
  await expect(alert).toContainText("LOADFM cannot load an empty file.");
  await expect(page.getByRole("button", { name: "Download Regular WAV: unknown.bin" })).toBeEnabled();
  await turbo.click();
  await expect(alert).toHaveText("Turbo WAV download: Could not fetch the source file.");
  expect(filenames).toEqual([]);

  const received = page.waitForEvent("download");
  await turbo.click();
  expect((await received).suggestedFilename()).toBe("unknown-turbo.wav");
  await expect(alert).toBeHidden();
  await expect(unknown).toHaveAttribute("aria-expanded", "true");
});

test("releases the previous file, handles output failure and completion, and stops on navigation", async ({ page }) => {
  await controlMediaOutput(page);
  await page.route(/\/tape-test\/(?:demo\.rom|zero\.R0M)$/, (route) =>
    route.fulfill({ body: program }),
  );
  await page.goto(`/${path}`);
  await page.evaluate(() => { (window as TestOutput).cassetteOutput.reject = true; });
  const active = () => page.evaluate(() => (window as TestOutput).cassetteOutput.playing.size);
  const turbo = page.getByRole("button", { name: "Play Turbo tape audio: demo.rom" });
  const normal = page.getByRole("button", { name: "Play Regular tape audio: zero.R0M" });
  await cassette(page, "demo.rom").click();
  await turbo.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("Turbo playback: Could not play tape audio.");
  await page.evaluate(() => { (window as TestOutput).cassetteOutput.reject = false; });
  await turbo.press("Enter");
  await expect(cassette(page, "demo.rom", "playing Turbo")).toHaveAttribute("aria-expanded", "true");
  await cassette(page, "zero.R0M").click();
  await expect(cassette(page, "demo.rom", "playing Turbo")).toHaveAttribute("aria-expanded", "false");
  expect(await active()).toBe(1);
  await normal.press("Enter");
  await expect(page.getByRole("button", { name: "Stop Regular tape audio: zero.R0M" })).toBeVisible();
  await expect(cassette(page, "demo.rom")).toBeVisible();
  expect(await active()).toBe(1);

  await page.evaluate(() => {
    for (const audio of (window as TestOutput).cassetteOutput.playing) {
      audio.dispatchEvent(new Event("ended"));
    }
  });
  await expect(normal).toBeVisible();
  expect(await active()).toBe(0);

  await cassette(page, "demo.rom").press("Enter");
  await turbo.press("Enter");
  await expect(page.getByRole("button", { name: "Stop Turbo tape audio: demo.rom" })).toBeVisible();
  await page.getByRole("link", { name: "..", exact: true }).click();
  await expect(page).toHaveURL(/\/vector06c$/);
  await expect.poll(active).toBe(0);
});
