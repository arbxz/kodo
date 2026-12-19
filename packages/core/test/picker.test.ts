import assert from "node:assert/strict";
import { it } from "node:test";
import { pickFile, pickFolder, pickerCommand } from "../src/picker.js";

it("uses each platform's own chooser, with nothing from the request in the command", () => {
  assert.equal(pickerCommand("darwin")?.cmd, "osascript");
  assert.equal(pickerCommand("win32")?.cmd, "powershell.exe");
  assert.equal(pickerCommand("linux")?.cmd, "zenity");
});

it("returns the chosen folder without a trailing slash, and null on cancel", async () => {
  assert.equal(await pickFolder("darwin", async () => ({ code: 0, stdout: "/Users/me/code/\n" })), "/Users/me/code");
  assert.equal(await pickFolder("darwin", async () => ({ code: 1, stdout: "" })), null);
  assert.equal(await pickFolder("darwin", async () => ({ code: 0, stdout: "/\n" })), "/");
});

it("opens one chooser at a time", async () => {
  let release!: () => void;
  const first = pickFolder("darwin", () => new Promise((r) => (release = () => r({ code: 0, stdout: "/a" }))));
  await assert.rejects(pickFolder("darwin", async () => ({ code: 0, stdout: "/b" })), /already open/);
  release();
  assert.equal(await first, "/a");
});

it("has a file chooser for JSON exports too", async () => {
  assert.match(pickerCommand("darwin", "file")!.args.join(" "), /choose file .*json/);
  assert.match(pickerCommand("win32", "file")!.args.join(" "), /OpenFileDialog/);
  assert.ok(pickerCommand("linux", "file")!.args.includes("--file-filter=*.json"));
  assert.equal(await pickFile("darwin", async () => ({ code: 0, stdout: "/Users/me/kodo.json\n" })), "/Users/me/kodo.json");
});
