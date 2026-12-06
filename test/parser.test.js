import assert from "node:assert/strict";
import { test } from "node:test";
import { createParser, replace, snapshot } from "./support/parser.js";

test("Crossed delimiters inside nested braces preserve the macro and the following function across edits", () => {
  for (const [open, close] of [
    ["(", ")"],
    ["[", "]"],
  ]) {
    for (const gap of ["", " /* } */ "]) {
      const ordered = `${close}${gap}}${gap}}`;
      const crossed = `}${gap}${close}${gap}}`;
      const extra = `${crossed}${gap}}`;
      const opening = `{{${open}x`;
      const parser = createParser();
      let source = `m!${opening}${ordered}\nfn after(){}`;
      let tree = parser.parse(source);
      assert.equal(tree.rootNode.hasError, false);
      for (const [from, to, hasError] of [
        [ordered, crossed, true],
        [crossed, extra, true],
        [extra, ordered, false],
      ]) {
        source = replace(tree, source, from, to);
        tree = parser.parse(source, tree);
        const fresh = createParser().parse(source);
        for (const result of [tree, fresh]) {
          const root = result.rootNode;
          assert.equal(root.hasError, hasError, source);
          assert.equal(root.namedChildCount, 2, source);
          const [first, next] = root.namedChildren;
          const macro = first.namedChildren[0];
          assert.equal(macro.type, "macro_invocation_semi");
          const outer = macro.childForFieldName("tree");
          assert.ok(outer);
          assert.equal(outer.text, `${opening}${to}`);
          const inner = outer.namedChildren[0];
          assert.equal(inner.type, "delim_token_tree");
          assert.equal(inner.startIndex, outer.startIndex + 1);
          assert.equal(next.namedChildren[0].type, "function");
          assert.equal(next.text, "fn after(){}");
        }
        if (!hasError) {
          assert.deepEqual(snapshot(tree.rootNode), snapshot(fresh.rootNode));
        }
      }
    }
  }
});

test("A crossed delimiter in a macro expression keeps later functions in their enclosing scopes", () => {
  const parser = createParser();
  const source = "fn outer(){let x=m!{{(x)}};\nfn nested(){}\n}\nfn after(){}";
  const tree = parser.parse(source);
  assert.equal(tree.rootNode.hasError, false);
  const broken = replace(tree, source, "x)}", "x})");
  for (const result of [
    parser.parse(broken, tree),
    createParser().parse(broken),
  ]) {
    const root = result.rootNode;
    assert.equal(root.hasError, true);
    assert.equal(root.namedChildCount, 2);
    const [outer, after] = root.namedChildren;
    const body = outer.namedChildren[0].childForFieldName("body");
    assert.ok(body);
    const nested = body.namedChildren.at(-1);
    assert.ok(nested);
    assert.equal(nested.type, "item");
    assert.equal(nested.namedChildren[0].type, "function");
    assert.equal(nested.text, "fn nested(){}");
    assert.equal(after.text, "fn after(){}");
  }
});

test("A function inside a deeply nested macro stays within the token tree after an edit", () => {
  const depth = 1024;
  const source = `m!${"([".repeat(depth)}fn inside(){}${"])".repeat(depth)};\nfn after(){}`;
  const parser = createParser();
  const tree = parser.parse(source);
  const next = replace(tree, source, "inside", "edited");
  for (const result of [parser.parse(next, tree), createParser().parse(next)]) {
    const root = result.rootNode;
    assert.equal(root.hasError, false);
    assert.equal(root.namedChildCount, 2);
    assert.equal(root.namedChildren[1].text, "fn after(){}");
    let group =
      root.namedChildren[0].namedChildren[0].childForFieldName("tree");
    assert.ok(group);
    for (let i = 1; i < depth * 2; i++) {
      group = group.namedChildren[0];
      assert.equal(group.type, "delim_token_tree");
    }
    assert.equal(group.text, "[fn edited(){}]");
  }
});

test("A missing function name preserves the float and its parts in an unfinished body", () => {
  const parser = createParser();
  const source = "fn f() { 1.5E-2f64 +";
  let tree = parser.parse(source);
  const broken = replace(tree, source, "f()", "()");
  tree = parser.parse(broken, tree);
  for (const result of [tree, createParser().parse(broken)]) {
    assert.equal(result.rootNode.hasError, true);
    const literal = result.rootNode.descendantsOfType("float_literal")[0];
    assert.ok(literal);
    assert.deepEqual(
      literal.children.map((child) => [child.type, child.text]),
      [
        ["number_digits", "1"],
        ["decimal_point", "."],
        ["number_digits", "5"],
        ["exponent_marker", "E"],
        ["exponent_sign", "-"],
        ["number_digits", "2"],
        ["literal_suffix", "f64"],
      ],
    );
  }
  const repaired = replace(
    tree,
    broken,
    "() { 1.5E-2f64 +",
    "f() { 1.5E-2f64 + 1.0 }",
  );
  tree = parser.parse(repaired, tree);
  assert.equal(tree.rootNode.hasError, false);
  assert.deepEqual(
    snapshot(tree.rootNode),
    snapshot(createParser().parse(repaired).rootNode),
  );
});

test("A Unicode escape missing only its closing brace keeps its digits before the closing quote", () => {
  for (const [source, literal, digits] of [
    [String.raw`const X:T="\u{41";`, "string_literal", "41"],
    [String.raw`const X:T=c"\u{4_1";`, "c_string_literal", "4_1"],
    [String.raw`fn f(){let a=['\u{41','b'];}`, "char_literal", "41"],
    [String.raw`m!{'\u{10FFFF'x}`, "char_literal", "10FFFF"],
  ]) {
    const parser = createParser();
    const tree = parser.parse(source);
    assert.equal(tree.rootNode.hasError, true, source);
    const sequence = tree.rootNode.descendantsOfType("escape_sequence")[0];
    assert.ok(sequence, source);
    assert.equal(sequence.parent?.type, literal, source);
    assert.deepEqual(
      sequence.children.map((child) => [
        child.type,
        child.text,
        child.isMissing,
      ]),
      [
        ["escape_prefix", "\\u", false],
        ["{", "{", false],
        ["escape_digits", digits, false],
        ["}", "", true],
      ],
      source,
    );
    const repaired = replace(tree, source, digits, `${digits}}`);
    const result = parser.parse(repaired, tree);
    assert.equal(result.rootNode.hasError, false, repaired);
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
      assert.deepEqual(
        snapshot(tree.rootNode),
        snapshot(parser.parse(source).rootNode),
      );
      if (valid) {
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

test("A jump followed by an angle switches between an operator and a qualified path after an edit", () => {
  for (const jump of ["return", "break", "break /*gap*/ 'l"]) {
    for (const [start, tail, binary] of [
      ["<T", " as U>::f", "comparison_expression"],
      ["<<T", ">::U>::f", "arithmetic_or_logical_expression"],
    ]) {
      const parser = createParser();
      let source = `fn f(){'l: loop { ${jump} ${start}; }}`;
      let tree = parser.parse(source);
      for (const suffix of [tail, ""]) {
        const before = suffix ? ";" : `${tail};`;
        source = replace(tree, source, before, `${suffix};`);
        tree = parser.parse(source, tree);
        const fresh = createParser().parse(source);
        assert.equal(tree.rootNode.hasError, false, source);
        assert.deepEqual(
          snapshot(tree.rootNode),
          snapshot(fresh.rootNode),
          source,
        );
        const [node] = tree.rootNode.descendantsOfType(
          jump === "return" ? "return_expression" : "break_expression",
        );
        const value = node.childForFieldName("value");
        if (suffix) {
          assert.ok(value);
          assert.equal(value.type, "path_expression");
          assert.equal(
            value.namedChild(0)?.type,
            "qualified_path_in_expression",
          );
          assert.equal(value.text, start + tail);
        } else {
          assert.equal(value, null);
          assert.equal(node.parent?.type, binary);
          assert.equal(node.parent?.childForFieldName("left")?.text, jump);
        }
      }
    }
  }
});

test("An angle after a block arm starts either a comparison or the next path pattern", () => {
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
    assert.equal(tree.rootNode.hasError, false, source);
    assert.deepEqual(
      snapshot(tree.rootNode),
      snapshot(createParser().parse(source).rootNode),
    );
    const [match] = tree.rootNode.descendantsOfType("match_expression");
    const arms = match.namedChildren.filter((n) => n.type === "match_arm");
    assert.equal(arms.length, pattern ? 2 : 1);
    const value = arms[0].childForFieldName("value");
    assert.equal(
      value?.type,
      pattern ? "block_expression" : "comparison_expression",
    );
    if (pattern)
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

test("Ungrouped comparison and range chains remain errors inside closures and valued jumps", () => {
  const parser = createParser();
  for (const head of ["||", "return", "break"]) {
    for (const operand of ["a == b == c", "a..b..c"]) {
      const source = `fn f(){loop {let _ = ${head} ${operand};}}`;
      assert.equal(parser.parse(source).rootNode.hasError, true, source);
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

test("An unexpected token before else preserves the alternative of if and let across edits", () => {
  for (const [statement, owner, alternative] of [
    ["if x {} else { two(); }", "if_expression", "{ two(); }"],
    ["let x = v else { return; };", "let_statement", "{ return; }"],
  ]) {
    const parser = createParser();
    const initial = `fn f(){${statement}}\nfn after(){}`;
    const tree = parser.parse(initial);
    assert.equal(tree.rootNode.hasError, false);
    const broken = replace(tree, initial, " else", " @ else");
    const edited = parser.parse(broken, tree);
    for (const result of [edited, createParser().parse(broken)]) {
      const root = result.rootNode;
      assert.equal(root.hasError, true);
      const node = root.descendantsOfType(owner)[0];
      assert.equal(node?.childForFieldName("alternative")?.text, alternative);
      assert.equal(root.lastNamedChild?.text, "fn after(){}");
    }
    const repaired = replace(edited, broken, " @ else", " else");
    assert.deepEqual(
      snapshot(parser.parse(repaired, edited).rootNode),
      snapshot(createParser().parse(initial).rootNode),
    );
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

test("Removing a struct base expression from an assignment makes the target incomplete", () => {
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
    const broken = replace(tree, src, "..base", "..");
    const edited = parser.parse(broken, tree);
    assert.equal(edited.rootNode.hasError, true, broken);
    assert.equal(createParser().parse(broken).rootNode.hasError, true, broken);
    const repaired = replace(edited, broken, "..", "..base");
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
    assert.equal(result.rootNode.lastNamedChild?.text, "fn after(){}");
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
      assert.equal(fresh.rootNode.hasError, next === joint, next);
      assert.deepEqual(snapshot(tree.rootNode), snapshot(fresh.rootNode), next);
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
