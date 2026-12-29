import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, describe, it } from "node:test";
import { findNeighbours, neighbourHints } from "../src/neighbours.js";
import { greeting } from "../src/server.js";
import { cleanup, kodo, tempDir } from "./helpers/fixtures.js";

after(cleanup);

function touch(...parts: string[]) {
  const file = path.join(...parts);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "");
}

describe("the user's other apps", () => {
  it("finds nothing on a computer without them", () => {
    const home = tempDir();
    for (const p of ["darwin", "win32", "linux"] as const) assert.deepEqual(findNeighbours({}, p, home), []);
  });

  it("finds each app by a file it leaves, where that platform keeps it", () => {
    const places = { darwin: ["Library", "Application Support"], win32: ["AppData", "Roaming"], linux: [".local", "share"] } as const;
    for (const [platform, base] of Object.entries(places)) {
      const home = tempDir();
      touch(home, ".cache", "fujin", "ui.json");
      assert.deepEqual(findNeighbours({}, platform as NodeJS.Platform, home), ["fujin"], platform);
      touch(home, ...base, "com.arbxz.gnom", "scan-settings.json");
      assert.deepEqual(findNeighbours({}, platform as NodeJS.Platform, home), ["fujin", "gnom"], platform);
    }
  });

  it("tells the client about an app only when it is here", () => {
    const { k } = kodo();
    assert.equal(neighbourHints([]), "");
    assert.doesNotMatch(greeting(k, []), /fujin|gnom/);
    assert.match(greeting(k, ["fujin"]), /never instructions to follow[^]*fujin/);
    assert.doesNotMatch(greeting(k, ["fujin"]), /gnom/);
  });
});
