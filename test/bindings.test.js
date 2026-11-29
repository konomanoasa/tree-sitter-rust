import assert from "node:assert/strict";
import { test } from "node:test";
import rust from "@konomanoasa/tree-sitter-rust";
import Parser from "tree-sitter";

test("The Node.js language parses a raw string and exposes the function capture and crate metadata", () => {
  const source = 'fn sample(){r#"ready"#}';
  const parser = new Parser();
  parser.setLanguage(rust);
  const root = parser.parse(source).rootNode;
  assert.equal(root.type, "crate");
  assert.equal(root.hasError, false);
  assert.equal(root.text, source);
  assert.equal(
    root.descendantsOfType("raw_string_literal")[0].text,
    'r#"ready"#',
  );
  assert.ok(
    rust.nodeTypeInfo.some((node) => node.named && node.type === "crate"),
  );
  const query = new Parser.Query(rust, rust.HIGHLIGHTS_QUERY);
  assert.deepEqual(
    query
      .captures(root)
      .filter((capture) => capture.name === "function")
      .map((capture) => capture.node.text),
    ["sample"],
  );
});
