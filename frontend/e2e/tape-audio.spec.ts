import { expect, test } from "@playwright/test";

const path = "vector06c/tape-test";
const files = ["demo.rom", "zero.r0m"].map((filename, index) => ({
  id: index + 1,
  filename,
  filepath: `${path}/${filename}`,
  is_image: false,
  size: 3,
}));
type TestOutput = Window & {
  cassetteOutput: { playing: Set<HTMLMediaElement>; reject: boolean };
};

test.beforeEach(async ({ page }) => {
  await page.route("**/api/status", (route) => route.fulfill({ json: { syncing: false } }));
  await page.route(/\/api\/(tags|authors|platforms)$/, (route) => route.fulfill({ json: [] }));
  await page.route("**/api/entries/**", (route) => route.fulfill({ json: {
    id: 1, path, name: "Tape test", description: "", content_html: "", files,
  } }));
});

test("clears a failed download and lets the keyboard cancel a pending retry", async ({ page }) => {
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
  const play = page.getByRole("button", { name: "Play turbo tape audio: demo.rom" });
  try {
    await play.press("Enter");
    await expect(page.getByRole("alert")).toHaveText("Could not download the tape file.");
    await play.press("Enter");
    await started;
    const aborted = page.waitForEvent("requestfailed", {
      predicate: (request) => request.url().endsWith("/demo.rom"),
    });
    const cancel = page.getByRole("button", { name: "Cancel preparing turbo tape audio: demo.rom" });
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
  let requests = 0;
  const { promise: first, resolve: releaseFirst } = Promise.withResolvers<void>();
  await page.route(`**/${path}/demo.rom`, async (route) => {
    if (++requests === 1) await first;
    await route.fulfill({ body: Buffer.from([0xc3, 0x00, 0x01]) });
  });
  await page.goto(`/${path}`);
  const normal = page.getByRole("button", { name: "Play tape audio: demo.rom", exact: true });
  const turbo = page.getByRole("button", { name: "Play turbo tape audio: demo.rom", exact: true });
  try {
    await normal.press("Enter");
    await expect.poll(() => requests).toBe(1);
    await expect(page.getByRole("button", { name: "Cancel preparing tape audio: demo.rom" })).toBeVisible();
    const aborted = page.waitForEvent("requestfailed", {
      predicate: (request) => request.url().endsWith("/demo.rom"),
    });
    await turbo.press("Enter");
    const stopTurbo = page.getByRole("button", { name: "Stop turbo tape audio: demo.rom" });
    await expect(stopTurbo).toBeVisible();
    await aborted;
    releaseFirst();
    await expect(stopTurbo).toBeVisible();
    await expect(normal).toBeVisible();
    await normal.press("Enter");
    const stopNormal = page.getByRole("button", { name: "Stop tape audio: demo.rom", exact: true });
    await expect(stopNormal).toBeVisible();
    await expect(turbo).toBeVisible();
    await stopNormal.press("Enter");
    await expect(normal).toBeVisible();
  } finally {
    releaseFirst();
  }
});

test("explains why address zero cannot use Turbo without disabling normal tape audio", async ({ page }) => {
  await page.goto(`/${path}`);
  await expect(page.getByRole("button", { name: "Play turbo tape audio: zero.r0m", exact: true })).toBeDisabled();
  await expect(page.getByText(/LOADFM does not support load address/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Play tape audio: zero.r0m", exact: true })).toBeEnabled();
  await expect(page.getByRole("link", { name: "zero.r0m" })).toHaveAttribute("download", "zero.r0m");
});

test("releases the previous file, handles output failure and completion, and stops on navigation", async ({ page }) => {
  await page.addInitScript(() => {
    const output = { playing: new Set<HTMLMediaElement>(), reject: true };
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
  await page.route(/\/tape-test\/(?:demo\.rom|zero\.r0m)$/, (route) =>
    route.fulfill({ body: Buffer.from([0xc3, 0x00, 0x01]) }),
  );
  await page.goto(`/${path}`);
  const active = () => page.evaluate(() => (window as TestOutput).cassetteOutput.playing.size);
  const turbo = page.getByRole("button", { name: "Play turbo tape audio: demo.rom" });
  const normal = page.getByRole("button", { name: "Play tape audio: zero.r0m" });
  await turbo.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("Could not play tape audio.");
  await page.evaluate(() => { (window as TestOutput).cassetteOutput.reject = false; });
  await turbo.press("Enter");
  await expect(page.getByRole("button", { name: "Stop turbo tape audio: demo.rom" })).toBeVisible();
  await normal.press("Enter");
  await expect(page.getByRole("button", { name: "Stop tape audio: zero.r0m" })).toBeVisible();
  await expect(turbo).toBeVisible();
  expect(await active()).toBe(1);

  await page.evaluate(() => {
    for (const audio of (window as TestOutput).cassetteOutput.playing) {
      audio.dispatchEvent(new Event("ended"));
    }
  });
  await expect(normal).toBeVisible();
  expect(await active()).toBe(0);

  await turbo.press("Enter");
  await expect(page.getByRole("button", { name: "Stop turbo tape audio: demo.rom" })).toBeVisible();
  await page.getByRole("link", { name: "..", exact: true }).click();
  await expect(page).toHaveURL(/\/vector06c$/);
  await expect.poll(active).toBe(0);
});
