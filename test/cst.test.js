import assert from "node:assert/strict";
import { test } from "node:test";
import { createParser } from "./support/parser.js";

test("Configuration predicates do not change the written function, literal or parameter pattern", () => {
  const parser = createParser();
  for (const [item, kind, text] of [
    ["fn f();", "function", "fn f();"],
    ["fn f(){let _ = 2.0f80;}", "float_literal", "2.0f80"],
    ['unsafe extern "C" { fn f((x, y): T); }', "tuple_pattern", "(x, y)"],
    ['unsafe extern "C" { async fn f(); }', "function", "async fn f();"],
    ["trait T { fn f((x, y): T); }", "tuple_pattern", "(x, y)"],
  ]) {
    for (const attr of [
      "",
      "#[cfg(false)] ",
      "#[cfg(true)] ",
      '#[cfg(feature = "x")] ',
    ]) {
      const source = attr + item;
      const root = parser.parse(source).rootNode;
      assert.equal(root.hasError, false, source);
      assert.deepEqual(
        root.descendantsOfType(kind).map((n) => n.text),
        [text],
        source,
      );
      assert.equal(root.firstNamedChild?.lastNamedChild?.text, item, source);
    }
  }
});

test("An external function keeps its qualifiers when only the declaration is disabled", () => {
  const parser = createParser();
  for (const qualifiers of [
    "const",
    "async",
    'extern "Rust"',
    'const async unsafe extern "C"',
    "const safe",
    "async safe",
  ]) {
    const declaration = `${qualifiers} fn f();`;
    for (const attr of ["", "#[cfg(false)] "]) {
      const source = `unsafe extern "C" { ${attr}pub ${declaration} }`;
      const root = parser.parse(source).rootNode;
      assert.equal(root.hasError, false, source);
      const fn = root.descendantsOfType("external_item")[0].lastNamedChild;
      assert.equal(fn?.type, "function", source);
      assert.equal(fn.text, declaration, source);
    }
  }
});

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

test("digit separators split consecutive runs without inheriting a numeric field", () => {
  const root = createParser().parse(
    String.raw`m!{0x12_34u32 1__23.45_6e-_78_9_ "\u{4__1_}"}`,
  ).rootNode;
  assert.equal(root.hasError, false);
  const parts = root.descendantsOfType([
    "integer_literal",
    "float_literal",
    "escape_sequence",
  ]);
  assert.deepEqual(
    parts.map((node) => node.children.map((child) => child.text)),
    [
      ["0x", "12", "_", "34", "u32"],
      [
        "1",
        "_",
        "_",
        "23",
        ".",
        "45",
        "_",
        "6",
        "e",
        "-",
        "_",
        "78",
        "_",
        "9",
        "_",
      ],
      ["\\u", "{", "4", "_", "_", "1", "_", "}"],
    ],
  );
  assert.deepEqual(
    parts[1].children.map((_, i) => parts[1].fieldNameForChild(i)),
    [
      "integer",
      undefined,
      undefined,
      "integer",
      undefined,
      "fraction",
      undefined,
      "fraction",
      undefined,
      undefined,
      undefined,
      "exponent_digits",
      undefined,
      "exponent_digits",
      undefined,
    ],
  );
});

test("line markers, original newlines and nested block boundaries retain their source ranges", () => {
  const source =
    "#!tool\r\n//! note\n//// plain\rtext\r\n/** doc /* nested */ tail */\nm!{} /**/ //";
  const root = createParser().parse(source).rootNode;
  assert.equal(root.hasError, false);
  const comments = root.descendantsOfType([
    "shebang",
    "inner_line_doc",
    "line_comment",
    "outer_block_doc",
    "nested_block_doc",
    "block_comment",
  ]);
  assert.deepEqual(
    comments.map((node) => node.children.map((child) => child.text)),
    [
      ["#!", "tool", "\r\n"],
      ["//!", " note", "\n"],
      ["//", "// plain\rtext"],
      ["/**", " doc ", "/* nested */", " tail ", "*/"],
      ["/*", " nested ", "*/"],
      ["/*", "*/"],
      ["//"],
    ],
  );
});

test("UTF-16 buffer boundaries preserve the source text of each leaf", () => {
  const parser = createParser();
  for (const [source, expected] of [
    ["fn a𝒜b(){}", "a𝒜b"],
    ["fn r#𝒜b(){}", "𝒜b"],
    ["fn f<'a𝒜b>() {}", "a𝒜b"],
    ["fn f<'r#𝒜b>() {}", "𝒜b"],
    ["/*a😀b*/", "a😀b"],
    ["//a😀b\n", "a😀b"],
  ]) {
    const index = source.search(/[\ud800-\udbff]/);
    for (let bufferSize = 2; bufferSize <= index + 2; bufferSize++) {
      const root = parser.parse(source, null, { bufferSize }).rootNode;
      assert.equal(root.hasError, false, source);
      assert.equal(root.descendantForIndex(index).text, expected, source);
    }
  }
});

test("raw names, lifetime parameters and labels expose each written prefix", () => {
  const root = createParser().parse(
    "struct r#type;\nfn f<'r#type>(x: &'a str, y: &'_ str, z: &'static str) { 'r#type: loop { break 'r#type; }}",
  ).rootNode;
  assert.equal(root.hasError, false);
  assert.deepEqual(
    root
      .descendantsOfType(["raw_identifier", "lifetime_token"])
      .map((node) => node.children.map((child) => child.text)),
    [
      ["r#", "type"],
      ["'", "r#", "type"],
      ["'", "a"],
      ["'", "_"],
      ["'", "static"],
      ["'", "r#", "type"],
      ["'", "r#", "type"],
    ],
  );
});
