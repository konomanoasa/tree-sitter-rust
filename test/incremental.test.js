import assert from "node:assert/strict";
import { test } from "node:test";
import { createParser, replace, snapshot } from "./support/parser.js";

const cases = [
  {
    name: "Editing numeric parts revalidates the radix, exponent and type suffix",
    initial: "fn f(){0xff_u8}",
    edits: [
      ["0xff_u8", "0b_11_u8", false],
      ["11", "12", true],
      ["12", "10", false],
      ["0b_10_u8", "1.5E-2f64", false],
      ["-2", "-", true],
      ["E-", "E+_2", false],
      ["f64", "i64", true],
      ["i64", "f32", false],
      ["1.5E+_2f32", "1..2", false],
      ["..2", ".field", false],
      [".field", ".", false],
    ],
  },
  {
    name: "Removing a macro invocation rechecks the suffix of its numeric token",
    initial: "fn f(){m!{0b1f32}}",
    edits: [
      ["m!{", "{", true],
      ["f32", "u32", false],
      ["{{", "{m!{", false],
      ["u32", "名前", false],
      ["m!{", "{", true],
      ["0b1名前", "1f32", false],
    ],
  },
  {
    name: "Changing the string prefix revalidates escapes and content across edits",
    initial: 'fn f(){"a\\u{41}z"}',
    edits: [
      ['"a', 'b"a', true],
      ["\\u{41}", "\\xFF", false],
      ['b"a', '"a', true],
      ['"a', 'c"a', false],
      ["\\xFF", "\\x00", true],
      ['c"a', 'r"a', false],
      ['r"a', '"a', false],
      ["\\x00", "字", false],
      ['"a', 'b"a', true],
      ["字", "\\\r\n ", false],
      ['z"}', "\\", true],
      [" \\", ' \\n"}', false],
    ],
  },
  {
    name: "String recovery keeps forbidden whitespace inside the literal",
    initial: 'fn f(){"\r\n/*text*/"}',
    edits: [
      ["\r\n", "\r", true],
      ["/*text*/", "", true],
      ["\r", "\\\n\r", false],
      ["\\\n\r", "\u2028", false],
      ['{"', '{b"', true],
      ["\u2028", "\t", false],
    ],
  },
  {
    name: "Changing escape digits and braces respects scalar and ASCII boundaries",
    initial: String.raw`fn f(){let c='\u{D7FF}';}`,
    edits: [
      ["D7FF", "D800", true],
      ["D800", "E_000", false],
      ["E_000}", "E_000", true],
      ["u{E_000", "x7F", false],
      ["7F", "80", true],
      ["='", "=b'", false],
      ["x80", "u{41}", true],
      ["=b'", "='", false],
    ],
  },
  {
    name: "Editing a range endpoint can turn a borrow into the next condition",
    initial: "fn f(){if .. &&x {}}",
    edits: [
      ["&&x", "&& let _ = x", false],
      ["&& let _ = x", "/* gap */", false],
      ["/* gap */", "&&x", false],
    ],
  },
  {
    name: "A shebang containing NUL ends at LF or EOF across edits",
    initial: "#!tool\0flag",
    edits: [
      ["flag", "flag\r\nm!{}", false],
      ["tool\0flag", " /* c */ [a]", false],
      [" /* c */ [a]", "\0", false],
    ],
  },
  {
    name: "Raw string repair restores the following Unicode identifier",
    initial: 'm!{r##"字"#字"## 名前}',
    edits: [
      ['字"##', '字"#', true],
      ['字"# 名前', '字"## 名前', false],
      ["名前", "次", false],
      ['r##"', 'br##"', true],
      ['br##"', 'cr##"', false],
      ['cr##"', 'cr###"', true],
      ['字"## 次', '字"### 次', false],
    ],
  },
  {
    name: "Editing raw hash runs keeps a hash in the body and repairs either quote",
    initial: 'const S:T=r"#";',
    edits: [
      ['r"', 'r#"', true],
      ['";', '"#;', false],
      ['r#"', 'br##"', true],
      ['"#;', '"##;', false],
      ['"#"', '""', false],
      ['br##""##', 'r""', false],
    ],
  },
  {
    name: "Nested macro delimiter repair restores the enclosing item",
    initial: "mod m { call!([n]); }",
    edits: [
      ["[n]", "[n", true],
      ["[n)", "[n])", false],
      ["n]", "name]", false],
    ],
  },
  {
    name: "Edit before let-else invalidates the saved brace boundary",
    initial: "fn f(){let v = (S{}) /* x */ else {return};}",
    edits: [
      ["(S{})", "S{}", true],
      ["S{}", "(S{})", false],
      ["/* x */", "\n/* 改 */", false],
    ],
  },
  {
    name: "Editing after break changes the operand without consuming the loop body",
    initial: "fn f(){'a: while break 'a /*gap*/ {}}",
    edits: [
      ["/*gap*/ {}", "/*gap*/ -1 {}", false],
      ["/*gap*/ -1", "/*gap*/", false],
      ["break 'a", "break", false],
      ["break", "breakfast()", false],
    ],
  },
  {
    name: "Editing a nested comment updates the following expression",
    initial: "fn f(){ /* a /* b */ c */ 1 + 2 }",
    edits: [
      ["/* b */", "界", false],
      ["1 + 2", "m!(x)", false],
    ],
  },
  {
    name: "Editing after a brace macro changes its statement and expression ownership",
    initial: "fn f(){m!{} /*gap*/ -1}",
    edits: [
      ["-1", ".run()", false],
      [".run()", "..2", false],
      ["..2", "?", false],
      ["?", "+1", true],
      ["+1", "(1)", false],
      ["(1)", "", false],
      ["/*gap*/", "/*gap*/;", false],
      ["/*gap*/;", "// gap\nlet _ = 1;", false],
      ["let _ = 1;", "", false],
    ],
  },
  {
    name: "Adding and removing an arrow after a block-like arm value splits and rejoins the arms",
    initial: "fn f(){match x {0 => {} - 1 }}",
    edits: [
      ["}}", "=> 1 }}", false],
      ["=> 1 }}", "}}", false],
      ["{} - 1", "if a {} else {} -1..=2", false],
      ["}}", "if |a, b| x => 1 }}", false],
      ["if |a, b| x => 1 }}", "}}", false],
      ["if a {} else {} -1..=2", "match y {} | &a", false],
      ["}}", "=> 1 }}", false],
    ],
  },
  {
    name: "Editing the end of a cast type distinguishes generic arguments from shifts",
    initial: "fn f(){x as T<U> << 1}",
    edits: [
      ["<U>", "", true],
      ["T << 1", "T <<= 1", false],
      ["T <<= 1", "T::<U> < -1", false],
    ],
  },
  {
    name: "Editing a const argument changes which following types can be accepted",
    initial: "type A = F<N, (), Item = U>;",
    edits: [
      ["N", "{1}", true],
      ["()", "N", false],
      ["N", "N::T", true],
      ["N::T", "((_))", false],
    ],
  },
  {
    name: "Changing the array separator updates attribute ownership",
    initial: "fn f(){[#[a] 1, 2]}",
    edits: [
      [",", ";", true],
      ["#[a] ", "", false],
      ["2", "#[b] 2", true],
      [";", ",", false],
    ],
  },
  {
    name: "An attributed argument block becomes invalid as a method receiver",
    initial: "fn f(){g({#![a] 1u8})}",
    edits: [
      ["1u8}", "1u8}.count_ones()", true],
      ["#![a] ", "", false],
      [".count_ones()", "", false],
    ],
  },
  {
    name: "Editing an extern function into a block preserves valid declarations after repair",
    initial: 'extern "C" fn f(){}\nfn after(){}',
    edits: [
      ["fn f(){}", '{fn f /*gap*/ ""() {} }', true],
      ['{fn f /*gap*/ ""() {} }', "{ fn f(); }", false],
      ['extern "C" {', 'unsafe extern "C" {', false],
      ["unsafe extern", "extern", false],
      ["{ fn f(); }", "fn f(){}", false],
    ],
  },
  {
    name: "Adding and removing trait bounds preserves the function body",
    initial: "fn f() -> impl {}",
    edits: [
      ["impl", "impl Send + Sync", false],
      ["impl Send + Sync", "dyn 'a", false],
      ["dyn 'a", "&dyn", false],
      ["&dyn", "impl", false],
    ],
  },
  {
    name: "Editing a range operand before an angle revalidates its qualified path or comparison end",
    initial: "fn f(){if x + .. {} let _ = -..;}",
    edits: [
      ["..;", "..<T>::C;", false],
      [".. {", ".. /* c */ <<T>::A>::C {", false],
      ["<T>::C;", "a < b > c;", true],
      ["a < b > c;", "a < b;", false],
      ["<<T>::A>::C {", "<T> {", true],
      ["<T> {", "<T>::C {", false],
    ],
  },
];
for (const entry of cases) {
  test(entry.name, () => {
    const parser = createParser();
    const reference = createParser();
    let source = entry.initial;
    let tree = parser.parse(source);
    assert.equal(tree.rootNode.hasError, false);
    for (const [before, after, error] of entry.edits) {
      source = replace(tree, source, before, after);
      tree = parser.parse(source, tree);
      const fresh = reference.parse(source);
      assert.equal(fresh.rootNode.hasError, error, source);
      assert.equal(tree.rootNode.hasError, error, source);
      if (error) {
        assert.deepEqual(
          snapshot(fresh.rootNode),
          snapshot(reference.parse(source).rootNode),
        );
      } else {
        assert.deepEqual(
          snapshot(tree.rootNode),
          snapshot(fresh.rootNode),
          source,
        );
      }
    }
  });
}

test("Editing the middle function reuses the preceding function subtree", () => {
  const parser = createParser();
  const source = "fn first(){1}\nfn middle(){2}\nfn last(){3}";
  const tree = parser.parse(source);
  const first = tree.rootNode.namedChildren[0].namedChildren[0];
  const next = replace(tree, source, "2", "42");
  const edited = parser.parse(next, tree);
  assert.equal(edited.rootNode.namedChildren[0].namedChildren[0].id, first.id);
  assert.deepEqual(
    snapshot(edited.rootNode),
    snapshot(createParser().parse(next).rootNode),
  );
});

test("A local type, delimiter or literal error leaves the next function outside the error", () => {
  for (const [start, complete, incomplete] of [
    ["struct S{x:u8}\nfn after(){}", ":u8}", ":}"],
    ["m!{()}\nfn after(){}", "()}", "(}"],
    ["m!([x]);\nfn after(){}", "])", ")]"],
    ["m!([(x)y]);\nfn after(){}", "y])", "y)]"],
    ["m!(([x]));\nfn after(){}", "x])", "x)]"],
    ["m!{(([x]))}\nfn after(){}", "x])", "x)]"],
    ["m!{{((x))}}\nfn after(){}", "x))}", "x)})"],
    ["m!([{z};]);\nfn after(){}", ";])", ";)])"],
    ['m!([br##")"#]"## \']\' /* ] */ x]);\nfn after(){}', "x])", "x)]"],
    ['const X:&str="a\\n";\nfn after(){}', '\\n";', "\\n;"],
    ['const X:T="\\u{41}";\nfn after(){}', "\\u{41}", "\\x{41}"],
    ['const X:T="\\u{41}";\nfn after(){}', "41}", "41"],
    ['const X:T=r##"a"##;\nfn after(){}', 'a"##', 'a"#'],
    ['const X:T=b"a";\nfn after(){}', 'b"a"', 'b"字"'],
    ["const X:T='A';\nfn after(){}", "'A'", "'A'r#x"],
    ["const X:T='a';\nfn after(){}", "'a';", "'a'r#x;;"],
    ["const X:T=b'A';\nfn after(){}", "b'A'", "b'é'"],
    ['extern "C" fn f(){}\nfn after(){}', "fn f(){}", '{fn f /*gap*/ ""(); }'],
  ]) {
    const parser = createParser();
    let tree = parser.parse(start);
    assert.equal(tree.rootNode.hasError, false, start);
    const broken = replace(tree, start, complete, incomplete);
    tree = parser.parse(broken, tree);
    for (const result of [tree, createParser().parse(broken)]) {
      assert.equal(result.rootNode.hasError, true);
      const last = result.rootNode.namedChildren.at(-1);
      assert.ok(last);
      assert.equal(last.type, "item");
      assert.equal(last.namedChildren[0].type, "function");
      assert.equal(last.text, "fn after(){}");
    }
    const repaired = replace(tree, broken, incomplete, complete);
    assert.deepEqual(
      snapshot(parser.parse(repaired, tree).rootNode),
      snapshot(createParser().parse(start).rootNode),
    );
  }
});
