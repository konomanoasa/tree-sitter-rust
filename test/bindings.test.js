import assert from "node:assert/strict";
import { test } from "node:test";
import language from "@konomanoasa/tree-sitter-rust";
import Parser from "tree-sitter";

test("Node.js parses a raw string and exposes the function capture and crate metadata", () => {
  const parser = new Parser();
  parser.setLanguage(language);
  assert.equal(parser.getLanguage(), language);
  const source = 'fn sample(){r#"ready"#}';
  const root = parser.parse(source).rootNode;
  assert.equal(root.type, "crate");
  assert.equal(root.hasError, false);
  assert.equal(root.text, source);
  assert.equal(
    root.descendantsOfType("raw_string_literal")[0].text,
    'r#"ready"#',
  );
  assert.ok(
    language.nodeTypeInfo.some((node) => node.named && node.type === "crate"),
  );
  const query = new Parser.Query(language, language.HIGHLIGHTS_QUERY);
  assert.deepEqual(
    query
      .captures(root)
      .filter((capture) => capture.name === "function")
      .map((capture) => capture.node.text),
    ["sample"],
  );
});
