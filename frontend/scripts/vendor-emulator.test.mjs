import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { applyPatch, archiveRoot, archiveUrl, copyGlob, replaceTree, treeDifferences } from "./vendor-emulator.mjs";

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vendor-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, "source");
  const destination = path.join(root, "destination");
  fs.mkdirSync(source);
  fs.mkdirSync(destination);
  return { source, destination };
}

test("vendor archives resolve GitHub repos to pinned commit URLs and roots", () => {
  const ref = "0aa16c6caa8073b8a2aa590555b0582329a9b583";
  assert.equal(
    archiveUrl("https://github.com/svofski/bin2wav.git", ref),
    `https://codeload.github.com/svofski/bin2wav/tar.gz/${ref}`,
  );
  assert.equal(
    archiveUrl("https://github.com/gildas-lormeau/zip.js", ref),
    `https://codeload.github.com/gildas-lormeau/zip.js/tar.gz/${ref}`,
  );
  assert.throws(() => archiveUrl("https://gitlab.com/owner/repo.git", ref), /GitHub HTTPS URL/);
  assert.throws(() => archiveUrl("https://github.com/svofski/bin2wav.git", "master"), /full .*commit SHA/);
  assert.throws(() => archiveUrl("https://github.com/svofski/bin2wav.git", ref.slice(0, 7)), /full .*commit SHA/);
  assert.equal(archiveRoot("https://github.com/svofski/bin2wav.git", ref), `bin2wav-${ref}/`);
  assert.equal(archiveRoot("https://github.com/gildas-lormeau/zip.js", ref), `zip.js-${ref}/`);
});

test("vendor rejects upstream drift in patch context", (t) => {
  const { source, destination } = fixture(t);
  const target = path.join(source, "example.js");
  const patch = path.join(destination, "emulator.patch");
  fs.writeFileSync(patch, "--- a/example.js\n+++ b/example.js\n@@ -1,3 +1,3 @@\n before\n-old\n+new\n after\n");
  fs.writeFileSync(target, "different\nold\nafter\n");
  assert.throws(() => applyPatch(source, patch));
  assert.equal(fs.readFileSync(target, "utf8"), "different\nold\nafter\n");
  fs.writeFileSync(target, "before\nold\nafter\n");
  applyPatch(source, patch);
  assert.equal(fs.readFileSync(target, "utf8"), "before\nnew\nafter\n");
});

test("vendor copies JavaScript wildcards and exact filenames only", (t) => {
  const { source, destination } = fixture(t);
  fs.mkdirSync(path.join(source, "src"));
  for (const name of ["main.js", "rom.js", "notes.txt", "mainXjs"]) {
    fs.writeFileSync(path.join(source, "src", name), name);
  }
  fs.mkdirSync(path.join(source, "src", "directory.js"));
  copyGlob(source, "src/*.js", destination);
  assert.deepEqual(fs.readdirSync(path.join(destination, "src")), ["main.js", "rom.js"]);
  fs.writeFileSync(path.join(source, "logo.png"), "image");
  fs.writeFileSync(path.join(source, "logoXpng"), "other");
  copyGlob(source, "logo.png", destination);
  assert.equal(fs.readFileSync(path.join(destination, "logo.png"), "utf8"), "image");
  assert.equal(fs.existsSync(path.join(destination, "logoXpng")), false);
});

test("vendor check detects edits, missing files and stale files", (t) => {
  const { source, destination } = fixture(t);
  fs.writeFileSync(path.join(source, "edited.js"), "expected");
  fs.writeFileSync(path.join(destination, "edited.js"), "changed");
  fs.writeFileSync(path.join(source, "missing.js"), "missing");
  fs.writeFileSync(path.join(destination, "stale.js"), "stale");
  assert.deepEqual(treeDifferences(source, destination), ["edited.js", "missing.js", "stale.js"]);
});

test("vendor replacement removes stale files and is repeatable", (t) => {
  const { source, destination } = fixture(t);
  fs.writeFileSync(path.join(source, "main.js"), "expected");
  fs.writeFileSync(path.join(destination, "stale.js"), "stale");
  replaceTree(source, destination);
  assert.deepEqual(treeDifferences(source, destination), []);
  replaceTree(source, destination);
  assert.deepEqual(treeDifferences(source, destination), []);
});

test("vendor preserves upstream symlinks and detects changes to them", (t) => {
  const { source, destination } = fixture(t);
  fs.writeFileSync(path.join(source, "disk.fdd"), "disk image");
  fs.symlinkSync("disk.fdd", path.join(source, "ryba.fdd"));
  replaceTree(source, destination);
  assert.equal(fs.readlinkSync(path.join(destination, "ryba.fdd")), "disk.fdd");
  assert.deepEqual(treeDifferences(source, destination), []);
  fs.unlinkSync(path.join(destination, "ryba.fdd"));
  fs.writeFileSync(path.join(destination, "ryba.fdd"), "disk image");
  assert.deepEqual(treeDifferences(source, destination), ["ryba.fdd"]);
});
