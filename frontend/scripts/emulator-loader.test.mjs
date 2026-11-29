import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { test } from "node:test";

const sourceRoot = new URL("../emulator-src/", import.meta.url);
const sources = ["zip.js/zip.js", "src/fddimage.js", "src/rom.js"].map((file) =>
  fs.readFileSync(new URL(file, sourceRoot), "utf8"),
);
const disk = new Blob([fs.readFileSync(new URL("fdd/ryba.fdd", sourceRoot))]);

for (const filename of ["PUTUP.COM", "PUT@S.COM"]) {
  test(`network COM loading preserves ${filename} and creates its startup command`, async () => {
    const contents = new Uint8Array([0xc3, 0x00, 0x01]);
    const blob = new Blob([contents]);
    const image = await new Promise((resolve, reject) => {
      class FileReader {
        addEventListener(_event, callback) {
          this.onloadend = callback;
        }
        readAsArrayBuffer(value) {
          value.arrayBuffer().then((buffer) => {
            this.result = buffer;
            this.onloadend();
          }).catch(reject);
        }
      }
      class XMLHttpRequest {
        open(_method, url) {
          this.url = url;
        }
        send() {
          this.response = this.url.endsWith(".fdd") ? disk : blob;
          queueMicrotask(() => {
            try {
              this.onload();
            } catch (error) {
              reject(error);
            }
          });
        }
      }
      const context = vm.createContext({
        Blob, Response, URL, TextEncoder, TextDecoder, TransformStream,
        ReadableStream, WritableStream, CompressionStream, DecompressionStream,
        crypto, btoa, setTimeout, clearTimeout, structuredClone, Uint8Array,
        ArrayBuffer, FileReader, XMLHttpRequest, console: { log() {} },
      });
      for (const source of sources) vm.runInContext(source, context);
      new context.Loader(
        `https://example.test/games/${encodeURIComponent(filename)}`,
        () => reject(new Error("COM was loaded as a ROM instead of a disk")),
        () => reject(new Error("COM loading failed")),
        (bytes) => resolve(new context.Filesystem(0).FromArray(bytes)),
      );
    });
    assert.deepEqual(image.readFile(filename).slice(0, contents.length), contents);
    const startup = new TextDecoder().decode(image.readFile("initial.sub"));
    assert.equal(startup.slice(0, startup.indexOf("\x1a") + 1), `${filename.slice(0, -4)}\n\x1a`);
  });
}
