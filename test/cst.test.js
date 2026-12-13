import assert from "node:assert/strict";
import { test } from "node:test";
import { createParser } from "./support/parser.js";

test("Shebang lookahead and token separation use the same Rust whitespace", () => {
  const parser = createParser();
  for (const space of "\t\n\v\f\r \u0085\u200e\u200f\u2028\u2029") {
    const source = `#!${space}[allow(unused)]\nfn${space}f() {}`;
    const root = parser.parse(source).rootNode;
    assert.equal(root.hasError, false, source);
    assert.equal(root.firstNamedChild?.type, "inner_attribute", source);
  }
  for (const other of "\u00a0\u200b\ufeff") {
    const source = `#!${other}[allow(unused)]\nfn f() {}`;
    const root = parser.parse(source).rootNode;
    assert.equal(root.hasError, false, source);
    assert.equal(root.firstNamedChild?.type, "shebang", source);
    assert.equal(
      parser.parse(`fn${other}f() {}`).rootNode.hasError,
      true,
      source,
    );
  }
});
