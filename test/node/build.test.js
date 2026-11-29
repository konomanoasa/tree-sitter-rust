import {
  copyFileSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { npmArchive, npmCommand, root, run } from "../support/build.js";

test("Installing the npm tarball builds the native addon and exposes its query and metadata", () => {
  const directory = mkdtempSync(join(tmpdir(), "rust-node-"));
  try {
    const archive = realpathSync(npmArchive(directory));
    writeFileSync(
      join(directory, "package.json"),
      JSON.stringify({
        private: true,
        type: "module",
        allowScripts: {
          [`file:${archive.replaceAll("\\", "/")}`]: true,
          "tree-sitter": true,
        },
      }),
    );
    npmCommand(
      ["install", "--prefer-offline", "--no-audit", archive],
      directory,
    );
    copyFileSync(
      join(root, "test/bindings.test.js"),
      join(directory, "bindings.test.js"),
    );
    run(process.execPath, ["bindings.test.js"], directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
