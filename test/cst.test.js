import assert from "node:assert/strict";
import { test } from "node:test";
import nodeTypes from "../src/node-types.json" with { type: "json" };
import { snapshot } from "./support/cst.js";
import { createParser } from "./support/parser.js";

test("Node type metadata requires always present children and allows only one constant name", () => {
  for (const { type, field, multiple } of [
    { type: "attr", field: "path", multiple: false },
    { type: "constant_item", field: "name", multiple: false },
    { type: "range_pattern", field: "", multiple: true },
    { type: "trait_bound", field: "", multiple: true },
  ]) {
    const definition = nodeTypes.find(
      (entry) => entry.type === type && entry.named,
    );
    const fields = new Map(Object.entries(definition?.fields ?? {}));
    const owned = field ? fields.get(field) : definition?.children;
    assert.deepEqual(
      [owned?.required, owned?.multiple],
      [true, multiple],
      type,
    );
  }
});

test("Only adjacent ampersands share a borrow or reference pattern", () => {
  const parser = createParser();
  for (const [prefix, counts] of [
    ["&&", [2]],
    ["& &", [1, 1]],
    ["&/*gap*/&", [1, 1]],
    ["&&&", [2, 1]],
    ["&&&&", [2, 2]],
  ]) {
    const source = `fn f(){let ${prefix}mut x = ${prefix}mut y;}`;
    const root = parser.parse(source).rootNode;
    assert.equal(root.hasError, false, source);
    for (const kind of ["reference_pattern", "borrow_expression"]) {
      const nodes = root.descendantsOfType(kind);
      assert.deepEqual(
        nodes.map(
          (node) => node.children.filter((child) => child.type === "&").length,
        ),
        counts,
        source,
      );
    }
  }
});

test("Looking up a field finds only a direct child when an operand is a range without a start", () => {
  const parser = createParser();
  const names = new Set(
    nodeTypes.flatMap(({ fields }) => Object.keys(fields ?? {})),
  );
  for (const [expression, owner] of [
    ["x == ..y", "comparison_expression"],
    ["x && ..y", "lazy_boolean_expression"],
    ["x = ..=y", "assignment_expression"],
    ["x += ..y", "compound_assignment_expression"],
    ["|| ..y", "closure_expression"],
    ["return ..=y", "return_expression"],
    ["break ..y", "break_expression"],
    ["x == .. ..|| y", "comparison_expression"],
  ]) {
    const source = `fn f(){loop {let _ = ${expression};}}`;
    const root = parser.parse(source).rootNode;
    assert.equal(root.hasError, false, source);
    const [node] = root.descendantsOfType(owner);
    assert.equal(node.text, expression, source);
    assert.equal(node.childForFieldName("end"), null, source);
    const nodes = [root];
    for (const parent of nodes) {
      nodes.push(...parent.children);
      for (const name of names) {
        const child = parent.children.find(
          (_, index) => parent.fieldNameForChild(index) === name,
        );
        assert.equal(
          parent.childForFieldName(name)?.id,
          child?.id,
          `${source}: ${parent.type}.${name}`,
        );
      }
    }
  }
});

test("Configuration predicates preserve the syntax of the annotated item", () => {
  const parser = createParser();
  for (const [item, kind, text] of [
    ["fn f();", "function", "fn f();"],
    ["const X: u8;", "constant_item", "const X: u8;"],
    ["static X: u8;", "static_item", "static X: u8;"],
    [
      'unsafe extern "C" { static X: u8 = 1; }',
      "static_item",
      "static X: u8 = 1;",
    ],
    ["impl T for S { const X: u8; }", "constant_item", "const X: u8;"],
    ["fn f(){let _ = 2.0f80;}", "float_literal", "2.0f80"],
    ['unsafe extern "C" { fn f((x, y): T); }', "tuple_pattern", "(x, y)"],
    ['unsafe extern "C" { async fn f(); }', "function", "async fn f();"],
    ["trait T { fn f((x, y): T); }", "tuple_pattern", "(x, y)"],
    ["fn f(){a && .. == b}", "lazy_boolean_expression", "a && .."],
    ["fn f(){a || .. as u8}", "type_cast_expression", "a || .. as u8"],
    ["fn f(){a || ..x as u8}", "range_expression", "..x as u8"],
    ["type T = &dyn 'a;", "trait_object_type", "dyn 'a"],
    ["fn f(){|| -> 'a + A {}}", "bounds", "'a + A"],
    ["fn f(){|| -> A + B {}}", "bounds", "A + B"],
    ["fn f(){let _ = S { a, .. };}", "struct_base", ".."],
    ["impl <'a + A>::B {}", "qualified_type_path", "<'a + A>::B"],
    ["fn f(){Self!()}", "macro_invocation", "Self!()"],
    ["fn f(){a::Self::b()}", "call_expression", "a::Self::b()"],
    ["use Self;", "use_tree", "Self"],
    ["type A: Copy = u8;", "bounds", "Copy"],
    ["type A<T> where T: Copy;", "where_clause", "where T: Copy"],
    ["impl S { type A = (); }", "type_alias", "type A = ();"],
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

test("Anonymous constants keep the underscore as their name across declaration contexts", () => {
  const parser = createParser();
  for (const attr of ["", "#[cfg(false)] "]) {
    for (const source of [
      `${attr}const _: u8 = 1;`,
      `trait T { ${attr}const _: u8; }`,
      `impl S { ${attr}const _: u8 = 1; }`,
      `impl T for S { ${attr}const _: u8; }`,
    ]) {
      const root = parser.parse(source).rootNode;
      assert.equal(root.hasError, false, source);
      const [constant] = root.descendantsOfType("constant_item");
      assert.equal(constant.childForFieldName("name")?.type, "_", source);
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

test("UTF-16 buffer boundaries do not change the tree around a supplementary character", () => {
  const parser = createParser();
  for (const source of [
    "fn f() { 1𝒜; 1a𝒜; \"x\"_𝒜; 'a'𝒜; 1.𝒜; m!(a ::𝒜m!()); }",
    "impl <𝒜T>::U {}\nunsafe impl<𝒜T> S for T {}",
    "fn f() { x else𝒜; for _ in𝒜 ..x {} x.0𝒜; S { 0𝒜: 1 }; }",
    "fn f() { 'a: while break 'a😀 /* c */ {} }",
    "type A = dyn Fn() -> impl w𝒜😀;",
  ]) {
    const expected = snapshot(parser.parse(source).rootNode);
    for (let bufferSize = 2; bufferSize <= source.length + 1; bufferSize++) {
      const actual = parser.parse(source, null, { bufferSize }).rootNode;
      assert.deepEqual(snapshot(actual), expected, `${source} ${bufferSize}`);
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
