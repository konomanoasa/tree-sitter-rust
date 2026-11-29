import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { root, run } from "./support/build.js";

const singlePlatform = {
  skip: Boolean(process.env.CI) && process.platform !== "darwin",
};
test(
  "npm metadata and binding declarations agree with the Rust grammar",
  singlePlatform,
  () => {
    const manifest = JSON.parse(
      readFileSync(join(root, "package.json"), "utf8"),
    );
    const { grammars, metadata, bindings } = JSON.parse(
      readFileSync(join(root, "tree-sitter.json"), "utf8"),
    );
    assert.equal(grammars.length, 1);
    assert.equal(manifest.name, "@konomanoasa/tree-sitter-rust");
    for (const key of ["version", "description", "license"])
      assert.equal(manifest[key], metadata[key], key);
    assert.equal(manifest.repository, `git+${metadata.links.repository}.git`);
    const [grammar] = grammars;
    assert.equal(grammar.name, "rust");
    assert.equal(grammar.scope, "source.rust");
    assert.deepEqual(grammar["file-types"], ["rs"]);
    assert.deepEqual(
      Object.keys(bindings)
        .filter((key) => bindings[key])
        .sort(),
      ["node", "python", "rust"],
    );
    assert.ok(
      readFileSync(join(root, grammar.highlights), "utf8").includes(
        "@function",
      ),
    );
  },
);

test(
  "Generating from the grammar and Unicode data reproduces all checked-in parser files",
  singlePlatform,
  () => {
    run(process.execPath, ["scripts/check-generated.js"]);
  },
);
