import assert from "node:assert/strict";
import { test } from "node:test";
import { snapshot } from "./support/cst.js";
import { createParser, replace } from "./support/parser.js";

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

test("Balanced macro inputs remain token trees when an apparent Rust pattern or block is incomplete", () => {
  for (const input of [
    "let ([x::(0)] >>)",
    "@ let ([x::(0)] >>)",
    "{|| {} != x::} <-",
  ]) {
    for (const [start, end, groupType] of [
      ["m!{", "}", "delim_token_tree"],
      ["macro_rules! m { () => {", "} }", "macro_transcriber"],
    ]) {
      const source = `${start}${input}${end} fn after(){}`;
      const root = createParser().parse(source).rootNode;
      assert.equal(root.hasError, false, source);
      const group = root.descendantsOfType(groupType)[0];
      assert.equal(group.text, `{${input}}`);
      const after = root.lastNamedChild?.firstNamedChild;
      assert.equal(after?.text, "fn after(){}");
      assert.deepEqual(
        after?.childForFieldName("body")?.children.map((node) => node.type),
        ["{", "}"],
      );
    }
  }
});

test("Only the transcriber recognizes metavariables and repetitions in Rust-like input", () => {
  const parser = createParser();
  for (const [source, ...expected] of [
    ["$v fn f($arg) $b", "$v", "$arg", "$b"],
    ["type R = &$l T;", "$l"],
    ["struct S { $($n: T),* }", "$($n: T),*", "$n"],
    ["match x { $arm }", "$arm"],
    ["match x { $($p => $e),* }", "$($p => $e),*", "$p", "$e"],
  ]) {
    assert.equal(parser.parse(source).rootNode.hasError, true, source);
    const invocation = parser.parse(`m!{ ${source} }`).rootNode;
    const definition = parser.parse(
      `macro_rules! m { () => { ${source} } }`,
    ).rootNode;
    const types = ["transcriber_repetition", "macro_metavariable"];
    assert.equal(invocation.hasError, false, source);
    assert.deepEqual(invocation.descendantsOfType(types), [], source);
    assert.equal(definition.hasError, false, source);
    for (const root of [invocation, definition]) {
      assert.deepEqual(
        root.descendantsOfType([
          "function",
          "struct_item",
          "type_alias",
          "reference_type",
          "match_expression",
          "match_arm",
        ]),
        [],
        source,
      );
    }
    assert.deepEqual(
      definition.descendantsOfType(types).map((node) => node.text),
      expected,
      source,
    );
  }
});

test("Transcribed metavariables preserve their spelling independently of the matcher", () => {
  const parser = createParser();
  for (const matcher of ["", "$x:tt", "$y:ident $é:tt"]) {
    const source = `macro_rules! m { (${matcher}) => { $x $y ($ /*gap*/ r#fn $e\u0301 $if $_ $crate) } }`;
    const root = parser.parse(source).rootNode;
    assert.equal(root.hasError, false, source);
    assert.deepEqual(
      root
        .descendantsOfType("macro_metavariable")
        .map((node) => [node.text, node.childForFieldName("name")?.text]),
      [
        ["$x", "x"],
        ["$y", "y"],
        ["$ /*gap*/ r#fn", "r#fn"],
        ["$e\u0301", "e\u0301"],
        ["$if", "if"],
        ["$_", "_"],
        ["$crate", "crate"],
      ],
      source,
    );
  }
});

test("A repetition keeps the same tokens across surrounding syntax and matcher fragments", () => {
  const parser = createParser();
  for (const fragment of ["ident", "tt"]) {
    for (const body of [
      "$($n: $t),*",
      "struct S { $($n: $t),* }",
      "S { $($n: $t),* }",
      "let S { $($n: $t),* } = x;",
      "fn f($($n: $t),*) {}",
      "|$($n: $t),*| $b",
      "fn f<$($n: $t),*>() {}",
      "fn f() where $($n: $t),* {}",
    ]) {
      const source = `macro_rules! m { ($($n:${fragment}: $t:ty),*) => { ${body} } }`;
      const root = parser.parse(source).rootNode;
      assert.equal(root.hasError, false, source);
      const [run] = root.descendantsOfType("transcriber_repetition");
      assert.equal(run.parent?.type, "macro_transcriber", source);
      assert.deepEqual(
        run.children.map((node) => node.type),
        [
          "$",
          "(",
          "macro_metavariable",
          ":",
          "macro_metavariable",
          ")",
          ",",
          "*",
        ],
        source,
      );
      assert.equal(run.childForFieldName("separator")?.text, ",", source);
      assert.equal(run.childForFieldName("operator")?.text, "*", source);
      assert.deepEqual(
        run.descendantsOfType("macro_metavariable").map((node) => node.text),
        ["$n", "$t"],
        source,
      );
    }
  }
});

test("Commas inside a repetition stay in its body and each outside separator has its own range", () => {
  const parser = createParser();
  for (const [fields, ...repeated] of [
    ["$($n: T,)* tail: U", "$($n: T,)*"],
    ["head: U $(, $n: T)*", "$(, $n: T)*"],
    ["$($n: T),+ $(,)?", "$($n: T),+", "$(,)?"],
    [
      "$($($n: T /* gap */),*),*",
      "$($($n: T /* gap */),*),*",
      "$($n: T /* gap */),*",
    ],
  ]) {
    const source = `macro_rules! m { ($($n:ident),*) => { struct S { ${fields} } } }`;
    const root = parser.parse(source).rootNode;
    assert.equal(root.hasError, false, source);
    const runs = root.descendantsOfType("transcriber_repetition");
    assert.deepEqual(
      runs.map((node) => node.text),
      repeated,
      fields,
    );
    const [metavariable] = root.descendantsOfType("macro_metavariable");
    assert.equal(metavariable.text, "$n", fields);
    assert.equal(metavariable.parent?.type, "transcriber_repetition", fields);
    for (const run of runs) {
      const separator = run.childForFieldName("separator");
      const operator = run.childForFieldName("operator");
      const end = source.indexOf(run.text) + run.text.length;
      assert.equal(operator?.startIndex, end - 1, fields);
      assert.equal(operator?.endIndex, end, fields);
      assert.equal(
        separator?.startIndex,
        run.text.at(-2) === "," ? end - 2 : undefined,
        fields,
      );
    }
  }
});

test("Rust syntax and inner macro names do not change the kind of nested groups", () => {
  const parser = createParser();
  for (const body of [
    "let first = a + !b; {|| {} != x::} <-; let last = c;",
    "crate::first!(r#second![inner!{ let x = a; @ /// docs\nfn inside(){} }])",
    "macro_rules! inner { () => { /** docs */ fn f() {} } }",
    "impl T { #[inline] fn f(x: &U) { if x { g() } else { h() } } }",
    "match x { p => a, q => b }",
  ]) {
    for (const [source, type] of [
      [`m!{${body}}`, "delim_token_tree"],
      [`macro_rules! m { () => {${body}} }`, "macro_transcriber"],
      [`macro_rules! m { (${body}) => {} }`, "macro_matcher"],
    ]) {
      const root = parser.parse(source).rootNode;
      assert.equal(root.hasError, false, source);
      const groups = root.descendantsOfType(type);
      assert.equal(groups[0].text.slice(1, -1), body);
      const leaves = [
        "identifier",
        "raw_identifier",
        "outer_line_doc",
        "outer_block_doc",
      ];
      for (const nested of groups) {
        for (const node of nested.namedChildren) {
          assert.ok(
            node.type === type || leaves.includes(node.type),
            `${source}: ${node.type}`,
          );
        }
      }
    }
  }
});

test("Only block macro statements own their attributes and optional brace semicolon", () => {
  const parser = createParser();
  for (const call of ["m!();", "m![];", "m!{}", "m!{} /*gap*/ ;"]) {
    const root = parser.parse(
      `fn f(){ #[cfg(a)] ${call} } mod g { m!{} }`,
    ).rootNode;
    assert.equal(root.hasError, false, call);
    const [statement, item] = root.descendantsOfType("macro_invocation_semi");
    assert.equal(statement.parent?.type, "block_expression");
    assert.equal(statement.parent?.childForFieldName("value"), null);
    assert.equal(statement.firstNamedChild?.type, "outer_attribute");
    assert.equal(statement.text, `#[cfg(a)] ${call}`);
    assert.equal(item.parent?.type, "item");
    assert.equal(item.text, "m!{}");
  }
  for (const [expression, type] of [
    ["m!()", "macro_invocation"],
    ["m![]", "macro_invocation"],
    ["m!{} /*gap*/ .f()", "method_call_expression"],
    ["m!{}?", "try_propagation_expression"],
    ["m!{} ..2", "range_expression"],
  ]) {
    const root = parser.parse(`fn f(){${expression}}`).rootNode;
    assert.equal(root.hasError, false, expression);
    assert.equal(
      root.descendantsOfType("block_expression")[0].childForFieldName("value")
        ?.type,
      type,
      expression,
    );
  }
});

test("A macro input keeps the same tokens in item, expression, type and pattern positions", () => {
  for (const source of [
    "m!(api::f(a + b * c));",
    "fn demo(){let _ = m!(api::f(a + b * c));}",
    "type Alias = m!(api::f(a + b * c));",
    "fn demo(){let m!(api::f(a + b * c)) = value;}",
  ]) {
    const root = createParser().parse(source).rootNode;
    assert.equal(root.hasError, false, source);
    const macro = root.descendantsOfType([
      "macro_invocation",
      "macro_invocation_semi",
    ])[0];
    const tree = macro.childForFieldName("tree");
    assert.ok(tree);
    assert.deepEqual(
      tree.children.map((node) => node.type),
      ["(", "identifier", "::", "identifier", "delim_token_tree", ")"],
      source,
    );
    const group = tree.lastNamedChild;
    assert.equal(group?.text, "(a + b * c)");
    assert.deepEqual(
      group.children.map((node) => node.type),
      ["(", "identifier", "+", "identifier", "*", "identifier", ")"],
      source,
    );
  }
});

test("Macro punctuation retains its whole source range in calls, matchers and transcribers", () => {
  for (const [input, punctuation] of [
    ["S<-1>", "<-"],
    ["A<<B as T>::C>", "<<"],
    ["Vec<Vec<T>>", ">>"],
    ["type A = &&T;", "&&"],
    ["|x||y| x + y", "||"],
    ["struct S<T: A+=B>(T);", "+="],
  ]) {
    for (const source of [
      `m!{ ${input} } fn after(){}`,
      `macro_rules! m { (${input}) => {} } fn after(){}`,
      `macro_rules! m { () => { ${input} } } fn after(){}`,
    ]) {
      const root = createParser().parse(source).rootNode;
      assert.equal(root.hasError, false, source);
      const position = source.indexOf(punctuation);
      const token = root.descendantForIndex(
        position,
        position + punctuation.length,
      );
      assert.deepEqual(
        [token.type, token.text, token.childCount],
        [punctuation, punctuation, 0],
        source,
      );
      assert.equal(root.lastNamedChild?.text, "fn after(){}");
    }
  }
});

test("An unfinished path and its neighbors keep all punctuation in the outer token tree", () => {
  const root = createParser().parse(
    "m!{ f(module::g(x), h(y)); path:: @ ; g(y); } fn after(){}",
  ).rootNode;
  assert.equal(root.hasError, false);
  assert.equal(root.lastNamedChild?.text, "fn after(){}");
  const group = root
    .descendantsOfType("macro_invocation_semi")[0]
    .childForFieldName("tree");
  assert.deepEqual(
    group?.children.map((node) => [node.type, node.text]),
    [
      ["{", "{"],
      ["identifier", "f"],
      ["delim_token_tree", "(module::g(x), h(y))"],
      [";", ";"],
      ["identifier", "path"],
      ["::", "::"],
      ["@", "@"],
      [";", ";"],
      ["identifier", "g"],
      ["delim_token_tree", "(y)"],
      [";", ";"],
      ["}", "}"],
    ],
  );
});

test("Numeric suffix restrictions apply when the number starts a pattern", () => {
  const parser = createParser();
  for (const [literal, suffix, canStart] of [
    ["1u128", "u128", true],
    ["1u256", "u256", false],
    ["0b1usize", "usize", true],
    ["0b1f32", "f32", false],
    ["0invalidSuffix", "invalidSuffix", false],
    ["1f16", "f16", true],
    ["2.0f128", "f128", true],
    ["2.0f80", "f80", false],
    ["1e2i32", "i32", false],
  ]) {
    for (const [statement, valid] of [
      [`let _ = ${literal};`, true],
      [`let ${literal} = x;`, canStart],
      [`let -${literal} = x;`, true],
      [`let ..=${literal} = x;`, true],
    ]) {
      const source = `fn f(){${statement}}`;
      const root = parser.parse(source).rootNode;
      assert.equal(root.hasError, !valid, source);
      if (!valid) continue;
      const parts = root.descendantsOfType("literal_suffix");
      assert.deepEqual(
        parts.map((p) => [p.parent?.text, p.text]),
        [[literal, suffix]],
        source,
      );
    }
  }
});

test("Restoring a missing closing brace reparses the Unicode escape in its literal", () => {
  for (const [source, literal, digits] of [
    [String.raw`const X:T="\u{41";`, "string_literal", "41"],
    [String.raw`const X:T=c"\u{4_1";`, "c_string_literal", "4_1"],
    [String.raw`fn f(){let a=['\u{41','b'];}`, "char_literal", "41"],
    [String.raw`m!{'\u{10FFFF'x}`, "char_literal", "10FFFF"],
  ]) {
    const parser = createParser();
    const tree = parser.parse(source);
    assert.equal(tree.rootNode.hasError, true, source);
    const repaired = replace(tree, source, digits, `${digits}}`);
    const result = parser.parse(repaired, tree);
    assert.equal(result.rootNode.hasError, false, repaired);
    const sequence = result.rootNode.descendantsOfType("escape_sequence")[0];
    assert.equal(sequence?.parent?.type, literal, repaired);
    assert.equal(sequence?.text, `\\u{${digits}}`, repaired);
    assert.deepEqual(
      snapshot(result.rootNode),
      snapshot(createParser().parse(repaired).rootNode),
    );
  }
});

test("A range ending an operand closure or return takes the following operand as its end across edits", () => {
  for (const [initial, before, after, range] of [
    ["fn f(){let _ = a + || x..;}", "..;", ".. - 1;", "x.. - 1"],
    ["fn f(){let _ = a + return x..;}", "..;", ".. - 1;", "x.. - 1"],
    ["fn f(){if a & || x.. {}}", ".. {", ".. & y {", "x.. & y"],
    [
      "fn f(){match v { _ if a + || x.. => () }}",
      ".. =>",
      ".. - 1 =>",
      "x.. - 1",
    ],
    [
      'fn f(){let _ = || &&b == *|| x *= "s" ..;}',
      "..;",
      ".. ();",
      '"s" .. ()',
    ],
  ]) {
    const parser = createParser();
    const tree = parser.parse(initial);
    assert.equal(tree.rootNode.hasError, false, initial);
    const source = replace(tree, initial, before, after);
    const result = parser.parse(source, tree);
    assert.equal(result.rootNode.hasError, false, source);
    assert.deepEqual(
      snapshot(result.rootNode),
      snapshot(createParser().parse(source).rootNode),
      source,
    );
    const node = result.rootNode
      .descendantsOfType("range_expression")
      .find((candidate) => candidate.text === range);
    assert.ok(node, source);
    assert.ok(node.childForFieldName("end"), source);
  }
});

test("Line comment edits keep the whole CRLF outside the comment and preserve a bare CR", () => {
  const parser = createParser();
  let source = "//x\nfn f(){}";
  let tree = parser.parse(source);
  for (const [before, after, comment] of [
    ["x\n", "x\r\n", "//x"],
    ["x\r\n", "x\r\r\n", "//x\r"],
    ["\r\nfn f(){}", "", "//x\r"],
  ]) {
    source = replace(tree, source, before, after);
    tree = parser.parse(source, tree);
    assert.equal(tree.rootNode.hasError, false);
    assert.equal(tree.rootNode.namedChildren[0].text, comment);
    assert.deepEqual(
      snapshot(tree.rootNode),
      snapshot(createParser().parse(source).rootNode),
    );
  }
});

test("Numeric field names preserve their spelling across edits in struct expressions and patterns", () => {
  const parser = createParser();
  for (const [initial, fieldType] of [
    ["fn f(){S { 0: v }}", "struct_expr_field"],
    ["fn f(S { 0: v }: S){}", "struct_pattern_field"],
  ]) {
    let source = initial;
    let tree = parser.parse(source);
    let previous = "0";
    for (const name of [
      "00",
      "0b0",
      "0b2",
      "0o_7",
      "0x",
      "0xF_F",
      "1u8",
      "1_0",
      "1.0",
      "0",
    ]) {
      const valid = !["0b2", "0x", "1u8", "1.0"].includes(name);
      source = replace(tree, source, `${previous}:`, `${name}:`);
      tree = parser.parse(source, tree);
      assert.equal(tree.rootNode.hasError, !valid, source);
      if (valid) {
        assert.deepEqual(
          snapshot(tree.rootNode),
          snapshot(parser.parse(source).rootNode),
        );
        const field = tree.rootNode.descendantsOfType(fieldType)[0];
        const node = field.childForFieldName("name");
        assert.ok(node);
        assert.equal(node.type, "tuple_index");
        assert.equal(node.text, name);
      }
      previous = name;
    }
  }
  for (const index of ["00", "0b0", "1_0", "1u8"]) {
    assert.equal(
      parser.parse(`fn f(){s.${index}}`).rootNode.hasError,
      true,
      index,
    );
  }
});

test("Editing attribute arguments exposes one input and leaves the equals sign unfielded", () => {
  const parser = createParser();
  let source = "#[a] fn f(){}";
  let tree = parser.parse(source);
  let previous = "a";
  for (const [body, input] of [
    ["a = b", "b"],
    ["a = /*gap*/ b + c", "b + c"],
    ["a(b)", "(b)"],
    ["unsafe(a = b)", "b"],
    ["a", ""],
  ]) {
    source = replace(tree, source, previous, body);
    tree = parser.parse(source, tree);
    assert.equal(tree.rootNode.hasError, false);
    assert.deepEqual(
      snapshot(tree.rootNode),
      snapshot(parser.parse(source).rootNode),
    );
    const attr = tree.rootNode.descendantsOfType("attr")[0];
    assert.equal(attr.childForFieldName("input")?.text ?? "", input);
    assert.deepEqual(
      attr.childrenForFieldName("input").map((node) => node.text),
      input ? [input] : [],
    );
    if (body.includes("=")) {
      const index = attr.children.findIndex((node) => node.type === "=");
      assert.ok(index >= 0);
      assert.equal(attr.children[index].isNamed, false);
      assert.equal(attr.fieldNameForChild(index), undefined);
    }
    previous = body;
  }
});

test("Completing and truncating a qualified path repairs and breaks a jump value", () => {
  for (const jump of ["return", "break", "break /*gap*/ 'l"]) {
    for (const [start, tail] of [
      ["<T", " as U>::f"],
      ["<<T", ">::U>::f"],
    ]) {
      const parser = createParser();
      let source = `fn f(){'l: loop { ${jump} ${start}; }}`;
      let tree = parser.parse(source);
      for (const suffix of [tail, ""]) {
        const before = suffix ? ";" : `${tail};`;
        source = replace(tree, source, before, `${suffix};`);
        tree = parser.parse(source, tree);
        assert.equal(tree.rootNode.hasError, !suffix, source);
        if (!suffix) continue;
        assert.deepEqual(
          snapshot(tree.rootNode),
          snapshot(createParser().parse(source).rootNode),
          source,
        );
        const [node] = tree.rootNode.descendantsOfType(
          jump === "return" ? "return_expression" : "break_expression",
        );
        const value = node.childForFieldName("value");
        assert.ok(value);
        assert.equal(value.type, "path_expression");
        assert.equal(value.namedChild(0)?.type, "qualified_path_in_expression");
        assert.equal(value.text, start + tail);
      }
    }
  }
});

test("Completing the qualified pattern after a block arm restores the next arm", () => {
  const parser = createParser();
  let source = "fn f(){match x { _ => {} <T }}";
  let tree = parser.parse(source);
  for (const [before, after, pattern] of [
    ["<T", "<T as U>::A if ok => 1", "<T as U>::A"],
    ["<T as U>", "<F<{match x { _ => 0 }}>>", "<F<{match x { _ => 0 }}>>::A"],
    ["<F<{match x { _ => 0 }}>>::A if ok => 1", "<T", null],
  ]) {
    source = replace(tree, source, before, after);
    tree = parser.parse(source, tree);
    assert.equal(tree.rootNode.hasError, !pattern, source);
    if (!pattern) continue;
    assert.deepEqual(
      snapshot(tree.rootNode),
      snapshot(createParser().parse(source).rootNode),
    );
    const [match] = tree.rootNode.descendantsOfType("match_expression");
    const arms = match.namedChildren.filter((n) => n.type === "match_arm");
    assert.equal(arms.length, 2);
    const value = arms[0].childForFieldName("value");
    assert.equal(value?.type, "block_expression");
    assert.equal(arms[1].childForFieldName("pattern")?.text, pattern);
  }
});

test("Closures and valued jumps keep comparisons inside their operands across edits", () => {
  for (const [head, type, field] of [
    ["||", "closure_expression", "body"],
    ["return", "return_expression", "value"],
    ["break 'outer", "break_expression", "value"],
  ]) {
    const parser = createParser();
    const initial = `fn f(){'outer: loop { let _ = x == ${head} a == b; }}`;
    const tree = parser.parse(initial);
    assert.equal(tree.rootNode.hasError, false);
    const operand = tree.rootNode.descendantsOfType(type)[0];
    assert.equal(operand.childForFieldName(field)?.text, "a == b");
    assert.equal(
      operand.parent?.childForFieldName("right")?.text,
      operand.text,
    );

    const broken = replace(tree, initial, "a == b", "a == b == c");
    const edited = parser.parse(broken, tree);
    assert.equal(edited.rootNode.hasError, true);
    assert.equal(createParser().parse(broken).rootNode.hasError, true);
    const repaired = replace(edited, broken, "a == b", "(a == b)");
    const fixed = parser.parse(repaired, edited);
    assert.equal(fixed.rootNode.hasError, false);
    assert.deepEqual(
      snapshot(fixed.rootNode),
      snapshot(createParser().parse(repaired).rootNode),
    );
  }
});

test("A second range wraps a closure or valued jump while a comparison chain requires grouping", () => {
  const parser = createParser();
  for (const head of ["||", "return", "break"]) {
    const tree = parser.parse(`fn f(){loop {let _ = ${head} a..b..c;}}`);
    assert.equal(tree.rootNode.hasError, false);
    const range = tree.rootNode.descendantsOfType("range_expression")[0];
    assert.equal(range.childForFieldName("start")?.text, `${head} a..b`);
    assert.equal(range.childForFieldName("end")?.text, "c");
    assert.equal(
      parser.parse(`fn f(){loop {let _ = ${head} a == b == c;}}`).rootNode
        .hasError,
      true,
    );
  }
});

test("A statement starting with a macro keeps tighter operators inside the range endpoint", () => {
  const parser = createParser();
  for (const start of ["m!()", "m![]", "ns::m!().f()", "m!() + a", "m!{}?"]) {
    for (const [tail, parent, field, end] of [
      [".. + b", "arithmetic_or_logical_expression", "left", undefined],
      ["..=b + c += d", "compound_assignment_expression", "left", "b + c"],
      ["..b..c", "range_expression", "start", "b"],
      ["..{}[0]", "range_expression", "", "{}[0]"],
    ]) {
      const source = `fn f(){${start}${tail}}`;
      const root = parser.parse(source).rootNode;
      assert.equal(root.hasError, false, source);
      const value = root
        .descendantsOfType("block_expression")[0]
        .childForFieldName("value");
      assert.equal(value?.type, parent, source);
      const range = field ? value?.childForFieldName(field) : value;
      assert.equal(range?.type, "range_expression", source);
      assert.equal(range?.childForFieldName("start")?.text, start, source);
      assert.equal(range?.childForFieldName("end")?.text, end, source);
    }
  }
});

test("Parenthesizing a range result preserves the grouping of its following operator", () => {
  for (const [expression, left, field, parent] of [
    ["x = a..b..c", "x = a..b", "start", "range_expression"],
    ["x = ..y = z", "x = ..y", "left", "assignment_expression"],
    ["|| a..b = c", "|| a..b", "left", "assignment_expression"],
    ["break .. + b", "break ..", "left", "arithmetic_or_logical_expression"],
    ["|| .. as u8", "|| ..", "value", "type_cast_expression"],
    ["_ = .. as u8", "_ = ..", "value", "type_cast_expression"],
    ["a && .. == b", "a && ..", "left", "comparison_expression"],
    ["a || .. as u8", "a || ..", "value", "type_cast_expression"],
    ["a && .. + b", "a && ..", "left", "arithmetic_or_logical_expression"],
    ["{} == .. + m", "{} == ..", "left", "arithmetic_or_logical_expression"],
    ["return x + .. .field", "return x + ..", "value", "field_expression"],
    ["|| x = y + ..?", "|| x = y + ..", "value", "try_propagation_expression"],
    ["|| a..b + .. .m()", "|| a..b + ..", "receiver", "method_call_expression"],
  ]) {
    for (const grouped of [false, true]) {
      const operand = grouped ? `(${left})` : left;
      const source = `fn f(){let _ = ${expression.replace(left, operand)};}`;
      const root = createParser().parse(source).rootNode;
      assert.equal(root.hasError, false, source);
      const value = root
        .descendantsOfType("let_statement")[0]
        .childForFieldName("value");
      assert.equal(value?.type, parent, source);
      assert.equal(value?.childForFieldName(field)?.text, operand, source);
    }
  }
});

test("Adding an if body leaves the first block in the jump value", () => {
  for (const jump of ["return", "break"]) {
    const parser = createParser();
    const source = `fn f(){if ${jump} .. {}}`;
    const tree = parser.parse(source);
    assert.equal(tree.rootNode.hasError, true, source);
    const repaired = replace(tree, source, "{}}", "{} {42}}");
    const edited = parser.parse(repaired, tree);
    assert.equal(edited.rootNode.hasError, false, repaired);
    assert.deepEqual(
      snapshot(edited.rootNode),
      snapshot(createParser().parse(repaired).rootNode),
      repaired,
    );
    const branch = edited.rootNode.descendantsOfType("if_expression")[0];
    assert.equal(branch.childForFieldName("consequence")?.text, "{42}");
    const value = branch
      .descendantsOfType(`${jump}_expression`)[0]
      .childForFieldName("value");
    assert.equal(value?.type, "range_expression");
    assert.equal(value.text, ".. {}");
  }
});

test("An initializer ending in a brace needs grouping before a let alternative", () => {
  const parser = createParser();
  for (const value of [
    "S { a }",
    "a + { b }",
    "unsafe { a }",
    "match a { _ => b }",
    "loop { #![x] a }",
    "if a {} else {}",
    "|| {}",
    "m!{}",
    "a as m!{}",
  ]) {
    for (const [initializer, hasError] of [
      [value, true],
      [`(${value})`, false],
    ]) {
      const source = `fn f() { let x = ${initializer} /* gap */ else { return }; }`;
      const root = parser.parse(source).rootNode;
      assert.equal(root.hasError, hasError, source);
      if (hasError) continue;
      const statement = root.descendantsOfType("let_statement")[0];
      assert.equal(statement.childForFieldName("value")?.text, initializer);
      assert.equal(
        statement.childForFieldName("alternative")?.text,
        "{ return }",
      );
    }
  }
});

test("An empty dyn or impl type leaves the following operator to its enclosing expression or path", () => {
  const parser = createParser();
  for (const [word, kind] of [
    ["dyn", "trait_object_type"],
    ["impl", "impl_trait_type"],
  ]) {
    for (const [suffix, parent, field] of [
      ["< y", "comparison_expression", "left"],
      ["& y", "arithmetic_or_logical_expression", "left"],
      ["&& y", "lazy_boolean_expression", "left"],
      ["* y", "arithmetic_or_logical_expression", "left"],
      ["as T", "type_cast_expression", "value"],
    ]) {
      for (const [prefix, target, targetKind] of [
        ["", word, kind],
        ["dyn Fn() -> ", `dyn Fn() -> ${word}`, "trait_object_type"],
      ]) {
        const source = `fn f(){let _ = x as ${prefix}${word} ${suffix};}`;
        const root = parser.parse(source).rootNode;
        assert.equal(root.hasError, false, source);
        const value = root
          .descendantsOfType("let_statement")[0]
          .childForFieldName("value");
        assert.equal(value?.type, parent, source);
        const cast = value.childForFieldName(field);
        assert.equal(cast?.type, "type_cast_expression", source);
        const type = cast.childForFieldName("type");
        assert.equal(type?.type, targetKind, source);
        assert.equal(type.text, target, source);
      }
    }

    const index = parser.parse(`fn f(){g::() -> ${word}[0];}`).rootNode;
    assert.equal(index.hasError, false, word);
    assert.equal(
      index.descendantsOfType("index_expression")[0].childForFieldName("value")
        ?.text,
      `g::() -> ${word}`,
    );

    const path = parser.parse(`type U = <${word} as T>::U;`).rootNode;
    assert.equal(path.hasError, false, word);
    const target = path
      .descendantsOfType("qualified_path_type")[0]
      .childForFieldName("type");
    assert.equal(target?.type, kind, word);
    assert.equal(target.text, word, word);
    assert.equal(
      parser.parse(`fn f(){x as ${word}?;}`).rootNode.hasError,
      true,
      word,
    );
    assert.equal(
      parser.parse(`fn f(){x as ${word} ?Sized;}`).rootNode.hasError,
      false,
      word,
    );
  }
});

test("Grouping a dyn type distinguishes a return bound and a cast operand from their outer operators", () => {
  for (const { source, type, outerType, field, text } of [
    {
      source: "type F = dyn Fn(u8) -> (dyn X + Send);",
      type: "dyn X",
      outerType: "trait_object_type",
      field: null,
      text: "Fn(u8) -> (dyn X) + Send",
    },
    {
      source: "fn f(){let _ = x as (dyn T + Send);}",
      type: "dyn T",
      outerType: "arithmetic_or_logical_expression",
      field: "right",
      text: "Send",
    },
  ]) {
    const parser = createParser();
    let current = source;
    let tree = parser.parse(current);
    assert.equal(tree.rootNode.hasError, false);
    const bounds = tree.rootNode.descendantsOfType("parenthesized_type")[0];
    assert.equal(
      bounds.descendantsOfType("bounds")[0].text,
      `${type.slice(4)} + Send`,
    );
    const ungrouped = `${type} + Send`;
    const outside = field ? `(x as ${type}) + Send` : `(${type}) + Send`;
    for (const [before, after, error] of [
      [`(${ungrouped})`, ungrouped, true],
      [field ? `x as ${ungrouped}` : ungrouped, outside, false],
    ]) {
      current = replace(tree, current, before, after);
      tree = parser.parse(current, tree);
      assert.equal(tree.rootNode.hasError, error, current);
      assert.deepEqual(
        snapshot(tree.rootNode),
        snapshot(createParser().parse(current).rootNode),
      );
    }
    const owner = tree.rootNode.descendantsOfType(outerType)[0];
    const child = field
      ? owner.childForFieldName(field)
      : owner.descendantsOfType("bounds")[0];
    assert.equal(child?.text, text);
  }
});

test("Join controls extend ordinary and raw identifier names only after their first character", () => {
  for (const joiner of ["\u200c", "\u200d"]) {
    for (const prefix of ["", "r#"]) {
      for (const name of [`a${joiner}b`, `a${joiner}`, `${joiner}ab`]) {
        const spelling = prefix + name;
        const root = createParser().parse(`fn ${spelling}() {}`).rootNode;
        assert.equal(root.hasError, name.startsWith(joiner), spelling);
        if (!root.hasError) {
          const node = root
            .descendantsOfType("function")[0]
            .childForFieldName("name");
          assert.equal(node?.type, prefix ? "raw_identifier" : "identifier");
          assert.equal(node?.text, spelling);
        }
      }
    }
  }
});

test("Grouping and an explicit closure return type delimit the left side of a comparison", () => {
  for (const left of [
    "(|| a == b)",
    "(return a == b)",
    "(break a == b)",
    "|| -> T {}",
  ]) {
    const root = createParser().parse(
      `fn f(){loop {let _ = ${left} == c;}}`,
    ).rootNode;
    assert.equal(root.hasError, false, left);
    const value = root
      .descendantsOfType("let_statement")[0]
      .childForFieldName("value");
    assert.equal(value?.type, "comparison_expression");
    assert.equal(value.childForFieldName("left")?.text, left);
  }
});

test("Adding or removing dyn preserves every bound and plus in one bounds node", () => {
  for (const [list, children] of [
    ["T + Send", ["trait_bound", "+", "trait_bound"]],
    ["T +", ["trait_bound", "+"]],
    [
      "'a + for<'b> T + Send +",
      ["lifetime_token", "+", "trait_bound", "+", "trait_bound", "+"],
    ],
    ["use<T> + 'a", ["use_bound", "+", "lifetime_token"]],
  ]) {
    const parser = createParser();
    let source = `type A = ${list};`;
    let tree = parser.parse(source);
    for (const prefix of ["", "dyn ", ""]) {
      if (prefix || source.includes("dyn ")) {
        source = replace(tree, source, prefix ? "= " : "= dyn ", `= ${prefix}`);
        tree = parser.parse(source, tree);
      }
      const root = tree.rootNode;
      assert.equal(root.hasError, false, source);
      const object = root
        .descendantsOfType("type_alias")[0]
        .childForFieldName("type");
      assert.equal(object?.type, "trait_object_type");
      assert.deepEqual(
        object.children.map((child) => child.type),
        prefix ? ["dyn", "bounds"] : ["bounds"],
      );
      const bounds = object.lastNamedChild;
      assert.equal(bounds?.text, list);
      assert.deepEqual(
        bounds.children.map((child) => child.type),
        children,
      );
      assert.deepEqual(
        snapshot(root),
        snapshot(createParser().parse(source).rootNode),
      );
    }
  }
});

test("An underscore can discard a value only at an assignee position", () => {
  const parser = createParser();
  for (const expr of [
    ".._",
    "return _",
    "{} <= break _",
    "_ + 1",
    "_ += 1",
    "x = _",
    "a[_] = b",
    "(&_) = b",
    "[_; 2] = b",
    "f(_)",
    "a.f(_) = b",
    "S { f: _ }",
    "let_value + (x, _)",
    "(_, a[_]) = b",
    "[0; {_}]",
    "[0; _ + 1]",
  ]) {
    const src = `fn f(){loop {let v = ${expr};}}\nfn after(){}`;
    assert.equal(parser.parse(src).rootNode.hasError, true, expr);
  }
  for (const [target, parents] of [
    ["_", ["assignment_expression"]],
    [
      "((_, x), [a, _, ..], Foo::Pair(x, _))",
      ["tuple_expression", "array_expression", "call_arguments"],
    ],
    [
      "S { head, tail: S { 0: (_), }, last: _, }",
      ["grouped_expression", "struct_expr_field"],
    ],
  ]) {
    const src = `fn f(){${target} = source;}`;
    const root = parser.parse(src).rootNode;
    assert.equal(root.hasError, false, src);
    const assignment = root.descendantsOfType("assignment_expression")[0];
    assert.equal(assignment.childForFieldName("left")?.text, target);
    assert.deepEqual(
      root
        .descendantsOfType("underscore_expression")
        .map((n) => n.parent?.type),
      parents,
    );
  }
});

test("A destructuring assignment needs grouping inside a range endpoint or let condition", () => {
  for (const [body, assignment, owner, field] of [
    ["if let a = (_ = b..) {}", "_ = b..", "let_condition", "value"],
    [
      "while let a = ([_, x] = c..d) {}",
      "[_, x] = c..d",
      "let_condition",
      "value",
    ],
    [
      "match x { _ if let a = (S { x: _ } = c..) => () }",
      "S { x: _ } = c..",
      "match_guard_condition",
      "value",
    ],
    ["a..((_, b) = c..)", "(_, b) = c..", "range_expression", "end"],
    [
      "let _ = ..=(T(_, x) = c..d);",
      "T(_, x) = c..d",
      "range_expression",
      "end",
    ],
  ]) {
    const parser = createParser();
    const source = `fn f(){${body}}`;
    const tree = parser.parse(source);
    const grouped = `(${assignment})`;
    assert.equal(tree.rootNode.hasError, false, source);
    const operand = tree.rootNode
      .descendantsOfType(owner)[0]
      .childForFieldName(field);
    assert.equal(operand?.type, "grouped_expression", source);
    assert.equal(operand.text, grouped, source);
    assert.equal(
      operand.firstNamedChild?.type,
      "assignment_expression",
      source,
    );
    const broken = replace(tree, source, grouped, assignment);
    const edited = parser.parse(broken, tree);
    assert.equal(edited.rootNode.hasError, true, broken);
    const repaired = replace(edited, broken, assignment, grouped);
    assert.deepEqual(
      snapshot(parser.parse(repaired, edited).rootNode),
      snapshot(createParser().parse(source).rootNode),
      source,
    );
  }
});

test("Removing a struct base value keeps the assignment target and its trailing dots", () => {
  for (const target of [
    "S { ..base }",
    "S { a, ..base }",
    "S { a: _, ..base }",
    "Outer { s: S { a, ..base } }",
  ]) {
    const parser = createParser();
    const src = `fn f(){${target} = s;}`;
    const tree = parser.parse(src);
    assert.equal(tree.rootNode.hasError, false, target);
    const base = tree.rootNode.descendantsOfType("struct_base")[0];
    assert.equal(base.text, "..base");
    const shortened = replace(tree, src, "..base", "..");
    const edited = parser.parse(shortened, tree);
    assert.equal(edited.rootNode.hasError, false, shortened);
    assert.equal(
      edited.rootNode.descendantsOfType("struct_base")[0].text,
      "..",
    );
    assert.deepEqual(
      snapshot(edited.rootNode),
      snapshot(createParser().parse(shortened).rootNode),
    );
    const repaired = replace(edited, shortened, "..", "..base");
    assert.deepEqual(
      snapshot(parser.parse(repaired, edited).rootNode),
      snapshot(createParser().parse(src).rootNode),
    );
  }
});

test("An edit changes a nested discard target into an invalid value and back", () => {
  const parser = createParser();
  const initial = "fn f(){Pair([a, _], b) = src;}\nfn after(){}";
  const tree = parser.parse(initial);
  assert.equal(tree.rootNode.hasError, false);
  const broken = replace(tree, initial, " = src", "");
  const edited = parser.parse(broken, tree);
  for (const result of [edited, createParser().parse(broken)]) {
    assert.equal(result.rootNode.hasError, true);
  }
  const repaired = replace(edited, broken, "b);", "b) = src;");
  assert.deepEqual(
    snapshot(parser.parse(repaired, edited).rootNode),
    snapshot(createParser().parse(initial).rootNode),
  );
});

test("Patterns, inferred types, macro tokens and inferred array lengths keep their underscore roles", () => {
  const source = "fn f(){let _: [_; ((_))] = [0; _]; g::<_>(); m!(_);}";
  const root = createParser().parse(source).rootNode;
  assert.equal(root.hasError, false);
  assert.equal(root.descendantsOfType("wildcard_pattern").length, 1);
  assert.equal(root.descendantsOfType("inferred_type").length, 2);
  assert.equal(root.descendantsOfType("underscore_expression").length, 2);
  for (const [kind, text] of [
    ["array_type", "((_))"],
    ["array_expression", "_"],
  ]) {
    const length = root.descendantsOfType(kind)[0].childForFieldName("length");
    assert.equal(length?.text, text);
  }
});

test("Adjacent dots keep their punctuation boundaries across range edits", () => {
  const parser = createParser();
  const initial = "fn f(){let _ = a.. ..b;}";
  const tree = parser.parse(initial);
  const outer = tree.rootNode.descendantsOfType("range_expression")[0];
  assert.equal(outer.childForFieldName("end")?.text, "..b");
  const joined = replace(tree, initial, ".. ..", "....");
  const edited = parser.parse(joined, tree);
  assert.equal(edited.rootNode.hasError, true);
  assert.equal(createParser().parse(joined).rootNode.hasError, true);
  const repaired = replace(edited, joined, "....", "../*gap*/..");
  const fresh = createParser().parse(repaired);
  assert.equal(fresh.rootNode.hasError, false);
  assert.deepEqual(
    snapshot(parser.parse(repaired, edited).rootNode),
    snapshot(fresh.rootNode),
  );
  const tokens = parser.parse("m!(.... ..= ..);").rootNode;
  assert.equal(tokens.hasError, false);
  assert.deepEqual(
    tokens.descendantsOfType("delim_token_tree")[0].children.map((n) => n.type),
    ["(", "...", ".", "..=", "..", ")"],
  );
});

test("Adjacent punctuation after names, patterns and types splits like the Rust lexer across edits", () => {
  const parser = createParser();
  for (const [source, spaced, joined] of [
    ["struct S { x: ::B }", ": ::", ":::"],
    ["const X: ::B = 1;", ": ::", ":::"],
    ["fn f<T: ::B, const N: ::B>() {}", ": ::", ":::"],
    ["trait T { type A: ::B; }", ": ::", ":::"],
    ['extern "C" { fn f(x: ::B); }', ": ::", ":::"],
    ["type F = fn(_: ::B);", ": ::", ":::"],
    ["fn f() where (T): ::B {}", ": ::", ":::"],
    ["fn f() { let _: ::B = 1; }", ": ::", ":::"],
    ["fn f() { S { a: ::B }; }", ": ::", ":::"],
    ["fn f() { let S { 0: ::B } = s; }", ": ::", ":::"],
    ["fn f() { let x: ! = y; }", "! =", "!="],
    ["static X: fn() -> ! = f;", "! =", "!="],
  ]) {
    const tree = parser.parse(source);
    assert.equal(tree.rootNode.hasError, false, source);
    const merged = replace(tree, source, spaced, joined);
    const edited = parser.parse(merged, tree);
    assert.equal(edited.rootNode.hasError, true, merged);
    assert.equal(createParser().parse(merged).rootNode.hasError, true, merged);
    const repaired = replace(edited, merged, joined, spaced);
    assert.deepEqual(
      snapshot(parser.parse(repaired, edited).rootNode),
      snapshot(createParser().parse(source).rootNode),
    );
  }
  const tokens = parser.parse("m!(::: : :: != !);").rootNode;
  assert.equal(tokens.hasError, false);
  assert.deepEqual(
    tokens.descendantsOfType("delim_token_tree")[0].children.map((n) => n.type),
    ["(", "::", ":", ":", "::", "!=", "!", ")"],
  );
  const items = parser.parse("impl !Send for S {} fn f() -> ! {}").rootNode;
  assert.equal(items.hasError, false);
  assert.deepEqual(
    ["trait_impl", "never_type"].map((type) =>
      items.descendantsOfType(type)[0].children.map((n) => n.type),
    ),
    [["impl", "!", "type_path", "for", "type_path", "{", "}"], ["!"]],
  );
});

test("A generic closing angle preserves the boundary of the split punctuation across edits", () => {
  for (const [source, operator] of [
    ["fn f(){ S::<u8> == x; }", "=="],
    ["fn f(){ x as Vec<u8> == y; }", "=="],
    ["fn f(){ S::<u8> >> x; }", ">>"],
    ["fn f(){ a = b::<C> >>= d; }", ">>="],
    ["fn f(){ match x { None::<u8> => 1 } }", "=>"],
    ["fn f(){ S::<Vec<u8>> == x; }", "=="],
  ]) {
    const parser = createParser();
    let tree = parser.parse(source);
    assert.equal(tree.rootNode.hasError, false, source);
    const offset = source.indexOf(`> ${operator}`) + 1;
    assert.ok(offset > 0);
    const joint = source.slice(0, offset) + source.slice(offset + 1);
    for (const next of [joint, source]) {
      const oldWidth = next === joint ? 1 : 0;
      const newWidth = 1 - oldWidth;
      tree.edit({
        startIndex: offset,
        oldEndIndex: offset + oldWidth,
        newEndIndex: offset + newWidth,
        startPosition: { row: 0, column: offset },
        oldEndPosition: { row: 0, column: offset + oldWidth },
        newEndPosition: { row: 0, column: offset + newWidth },
      });
      tree = parser.parse(next, tree);
      const fresh = createParser().parse(next);
      assert.equal(tree.rootNode.hasError, next === joint, next);
      assert.equal(fresh.rootNode.hasError, next === joint, next);
      if (next === source)
        assert.deepEqual(snapshot(tree.rootNode), snapshot(fresh.rootNode));
    }
  }
});

test("Generic closers split only the original punctuation token", () => {
  for (const [source, parent, operator] of [
    ["fn f(){ S::<u8>>x; }", "comparison_expression", ">"],
    ["fn f(){ S::<u8>>=x; }", "comparison_expression", ">="],
    ["fn f(){ S::<Vec<u8>>>>x; }", "arithmetic_or_logical_expression", ">>"],
    ["fn f(){ S::<Vec<u8>>>>=x; }", "compound_assignment_expression", ">>="],
    ["fn f(){ let x:Vec<Vec<u8>>=y; }", "let_statement", "="],
    ["fn f(){ match x { None::<u8>/*gap*/=>1 } }", "match_arm", "=>"],
  ]) {
    const root = createParser().parse(source).rootNode;
    assert.equal(root.hasError, false, source);
    const nodes = root.descendantsOfType(parent);
    assert.ok(
      nodes.some((n) => n.children.some((c) => c.type === operator)),
      source,
    );
  }
  const root = createParser().parse("m!(>== >>> >>>= >=>);").rootNode;
  assert.equal(root.hasError, false);
  assert.deepEqual(
    root.descendantsOfType("delim_token_tree")[0].children.map((n) => n.type),
    ["(", ">=", "=", ">>", ">", ">>", ">=", ">=", ">", ")"],
  );
});
