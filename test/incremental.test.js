import assert from "node:assert/strict";
import { test } from "node:test";
import { snapshot } from "./support/cst.js";
import { createParser, replace } from "./support/parser.js";

const cases = [
  {
    name: "Editing ampersand adjacency and closure bars preserves their owners",
    initial: "fn f(){let &&x=&&v;||x && y || z}",
    edits: [
      ["&&x", "& &x", false],
      ["&&v", "&/*gap*/&v", false],
      ["||x", "return||x", false],
      ["return||x", "a||x", false],
      ["a||x", "| |x", false],
      ["| |x", "|a||b|x", false],
      ["|a||b|", "|a||b", true],
      ["|a||b", "||", false],
      ["& &x", "&&x", false],
      ["&/*gap*/&v", "&&v", false],
    ],
  },
  {
    name: "Separators and nested block delimiters change only the affected literal or comment",
    initial: "m!{0x1234u32 /* a b */}",
    edits: [
      ["1234", "12__34", false],
      ["a b", "a /*b*/", false],
      ["b*/", "b", true],
      ["a /*b", "a b", false],
      ["12__34", "1234", false],
    ],
  },
  {
    name: "Editing nested macro input preserves operators and delimiter groups",
    initial: "m!{inner!(let ([x::(0)] >>))} fn after(){}",
    edits: [
      ["let ([x::(0)] >>)", "let x = 1;", false],
      ["let x = 1;", "x + !y", false],
      ["!y", "", false],
      ["x + ", "other!(x + !y)", false],
      ["inner!", "inner !=", false],
      ["inner !=", "inner!", false],
    ],
  },
  {
    name: "Tokens can be inserted beside a chain of nested groups",
    initial: "m!((((a + b)))); fn after(){}",
    edits: [
      ["((a + b))", "((a + b)) * c", false],
      [" * c", "", false],
      ["a + b", "r#path::", false],
      ["r#path::", "&mut 名前", false],
    ],
  },
  {
    name: "Incomplete arithmetic in macro input stays valid until a delimiter is lost",
    initial: "fn f(){let _ = m!(f(a + b));}",
    edits: [
      ["a + b", "a +", false],
      ["a +", "a + b", false],
      ["f(a + b)", "f(a + b", true],
      ["b);", "b));", false],
    ],
  },
  {
    name: "A bang behind a path turns a call, a pattern or a type into a macro invocation",
    initial: "fn f(a::b(c): d){std::println(x); let a::b(c) = x as a::b(c);}",
    edits: [
      ["println(x)", "println!(x)", false],
      ["f(a::b(c)", "f(a::b!(c)", false],
      ["let a::b(c)", "let a::b!(c)", false],
      ["as a::b(c)", "as a::b!(c)", false],
      ["println!(x)", "println(x)", false],
      ["std::println(x)", "a::Self::b(x)", false],
      ["b(x)", "b!(x)", false],
      ["a::Self::b!", "Self!", false],
      ["Self!", "Self", false],
    ],
  },
  {
    name: "A dollar changes role when an invocation becomes a rule and back",
    initial: "m!{ () => { inner!($x + 1) } }",
    edits: [
      ["m!", "macro_rules! m", false],
      ["$x + 1", "$($x),*", false],
      ["macro_rules! m", "m!", false],
      ["$($x),*", "$+", false],
      ["m!", "macro_rules! m", true],
      ["$+", "$x", false],
    ],
  },
  {
    name: "Renaming and repairing a matcher preserves metavariables in both transcribers",
    initial: "macro_rules! m { ($x:tt) => { ($x $y) $($x),* }; () => { $x } }",
    edits: [
      ["$x:tt", "$y:tt", false],
      ["$y:tt", "", false],
      ["()", "($r#x:ident)", false],
      ["$r#x:ident", "$x:", true],
      ["$x:", "$x:expr", false],
      ["$x:expr", "$é:tt", false],
      ["($x $y)", "($e\u0301 $y)", false],
      ["$é:tt", "$z:tt", false],
    ],
  },
  {
    name: "A repetition survives edits to surrounding tokens and repairs to its separator",
    initial:
      "macro_rules! m { () => { struct S { $($n:$t),* } } } fn after(){}",
    edits: [
      ["struct S", "S", false],
      ["S {", "let S {", false],
      [",* }", ",* } = value;", false],
      ["let S {", "struct S {", false],
      [" = value;", "", false],
      ["$n:$t", "$n:", false],
      ["$n:", "$n: &$l T", false],
      ["),*", ",)*", false],
      [",)*", "),?", true],
      ["),?", "),+", false],
      ["),+", ",+", true],
      [",+", "),+", false],
      ["$($n: &$l T),+", "$n: &$l T", false],
    ],
  },
  {
    name: "A rule arrow and a repetition separator remain distinct across edits",
    initial: "macro_rules! m { ($($i:ident) => +) => { $($i)=>* } }",
    edits: [
      [") => +)", ") /* gap */ => +)", false],
      [") /* gap */ => +)", " /* gap */ => +)", true],
      [" /* gap */ => +)", ") => +)", false],
      [")=>*", ")=> /* gap */ *", false],
    ],
  },
  {
    name: "Adjacent metavariables and nested groups preserve transcriber boundaries across edits",
    initial: "macro_rules! m { () => { fn f(x: &$t) { if $c $b } } }",
    edits: [
      ["&$t", "&$l $t", false],
      ["$l $t", "$l mut T", false],
      ["$b", "$b /* gap */ else $alt", false],
      [" /* gap */ else $alt", "; g();", false],
      ["{ if $c $b; g(); }", "$body", false],
      ["$body", "{ $($p;)* $value }", false],
      ["$($p;)*", "$p;", false],
    ],
  },
  {
    name: "Editing numeric parts checks the radix and exponent while retaining the suffix",
    initial: "fn f(){0xff_u8}",
    edits: [
      ["0xff_u8", "0b_11_u8", false],
      ["11", "12", true],
      ["12", "10", false],
      ["0b_10_u8", "1.5E-2f64", false],
      ["-2", "-", true],
      ["E-", "E+_2", false],
      ["f64", "i64", false],
      ["i64", "f32", false],
      ["1.5E+_2f32", "1..2", false],
      ["..2", ".field", false],
      [".field", ".", false],
    ],
  },
  {
    name: "A suffix stays with its number across macro and expression edits",
    initial: "fn f(){m!{0b1f32}}",
    edits: [
      ["m!{", "{", false],
      ["f32", "u32", false],
      ["{{", "{m!{", false],
      ["u32", "名前", false],
      ["m!{", "{", false],
      ["0b1名前", "1f32", false],
    ],
  },
  {
    name: "Moving a suffixed float between an expression and a pattern rechecks the pattern start",
    initial: "#[cfg(false)] fn f(){let _ = 2.0f80;}",
    edits: [
      ["_ = 2.0f80", "2.0f80 = x", true],
      ["f80", "f64", false],
      ["2.0f64", "-2.0f80", false],
      ["-2.0", "..=2.0", false],
      ["false", "true", false],
      ["..=", "", true],
      ["2.0f80 = x", "_ = 2.0f80", false],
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
    name: "Restoring the closing brace of a Unicode escape repairs the string before the next function",
    initial: 'const X:T="\\u{41}";\nfn after(){}',
    edits: [
      ["41}", "41", true],
      ["41", "41}", false],
    ],
  },
  {
    name: "Moving a macro range into and out of statement position revalidates its continuation",
    initial: "fn f(){m!().. + b;}",
    edits: [
      ["m!()", "a", true],
      ["a..", "m![]..", false],
      ["m![]", "m!{}", true],
      ["m!{}", "m!{}?", false],
      [".. + b", "..b = c", false],
      ["m!{}?", "let _ = m!()", true],
      ["let _ = ", "", false],
      ["..b = c", "..b + c", false],
    ],
  },
  {
    name: "Adding a range endpoint moves a postfix operator inside the closure or jump",
    initial: "fn f(){|| x == .. .m();}",
    edits: [
      [".. .m()", "..y.m()", false],
      ["..y.m()", ".. /*gap*/ .m()", false],
      ["|| x == ", "", true],
      [".. /*gap*/ .m()", "break * ..?", false],
      ["..?", "..y?", false],
      ["..y?", "..?", false],
      ["break ", "", true],
      ["* ..?", "return * ..?", false],
    ],
  },
  {
    name: "Editing a range endpoint can turn a borrow into an invalid let operand",
    initial: "fn f(){if .. &&x {}}",
    edits: [
      ["&&x", "&& let _ = x", true],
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
    name: "Reordering crossed delimiters repairs a macro expression inside a function",
    initial: "fn f(){let x=m!{{(x)}};\nfn inside(){}\n}\nfn after(){}",
    edits: [
      ["x)}}", "x})}", true],
      ["x})}", "x})}}", true],
      ["x})}}", "x)}}", false],
    ],
  },
  {
    name: "Restoring a missing function name repairs the float in an unfinished body",
    initial: "fn f() { 1.5E-2f64 + 1.0 }",
    edits: [
      [" 1.0 }", "", true],
      ["f()", "()", true],
      ["() { 1.5E-2f64 +", "f() { 1.5E-2f64 + 1.0 }", false],
    ],
  },
  {
    name: "Removing an unexpected token before else repairs the alternatives of if and let",
    initial: "fn f(){if x {} else { two(); } let x = v else { return; };}",
    edits: [
      ["{} else", "{} @ else", true],
      ["{} @ else", "{} else", false],
      ["v else", "v @ else", true],
      ["v @ else", "v else", false],
    ],
  },
  {
    name: "Grouping an initializer ending in a brace repairs its let alternative",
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
    name: "Removing and restoring the arrow after a block arm breaks and repairs the next arm",
    initial: "fn f(){match x {0 => {} -1 => 1 }}",
    edits: [
      ["-1 => 1", "-1", true],
      ["-1", "-1..=2 if ok => 1", false],
      ["-1..=2 if ok => 1", "[x] => x", false],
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
    name: "A cast to a generic trait object ends before a comparison or shift",
    initial: "fn f(){let _ = x as dyn Trait /* gap */ <T> < y;}",
    edits: [
      ["<T> < y", "<T> << y", false],
      ["<T> << y", "<< y", true],
      ["<< y", "<= y", false],
      ["<= y", "<T> < y", false],
    ],
  },
  {
    name: "Editing mixed const and type arguments preserves source order",
    initial: "type A = F<N, (), Item = U>;",
    edits: [
      ["N", "{1}", false],
      ["()", "N", false],
      ["N", "N::T", false],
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
    name: "An attributed argument block can become a method receiver",
    initial: "fn f(){g({#![a] 1u8})}",
    edits: [
      ["1u8}", "1u8}.count_ones()", false],
      ["#![a] ", "", false],
      [".count_ones()", "", false],
    ],
  },
  {
    name: "Moving the closing brace changes a free function into a local item",
    initial: "fn f() { run(); }\nfn after() {}",
    edits: [
      ["; }", ";", true],
      ["after() {}", "after() {} }", false],
    ],
  },
  {
    name: "Moving the closing brace changes a free function into an associated item",
    initial: "impl S { fn f() {} }\nfn after() {}",
    edits: [
      ["f() {} }", "f() {}", true],
      ["after() {}", "after() {} }", false],
    ],
  },
  {
    name: "Function pointers and names keep their boundaries after edits beyond the keyword",
    initial: "type A = Vec<fn /* gap */ (u8) -> fn()>; fn 𝒜() {}",
    edits: [
      ["(u8)", "call(u8)", true],
      ["call(u8)", "(u8)", false],
      ["fn()>", "fn /* result */ ()>", false],
      ["/* result */ ()", "f()", true],
      ["fn f()", "fnName", false],
      ["fnName", "fn𝒜", false],
      ["fn𝒜", "fn()", false],
      ["fn 𝒜", "fn r#fn", false],
    ],
  },
  {
    name: "Editing a path separator distinguishes a receiver from a type after an ellipsis",
    initial: "type F = fn(&self /*gap*/ ::Item, ap: ..., &self::Item);",
    edits: [
      [" /*gap*/ ::Item", "", false],
      ["&self::Item", "&self", true],
      ["..., &self", "..., &self /*gap*/ ::Item", false],
      ["&self,", "self: Box<Self>,", false],
      ["self: Box<Self>", "self::Item", false],
    ],
  },
  {
    name: "A colon moves a label between the break target and its loop value",
    initial: "fn f(){loop {break 'a loop {};}}",
    edits: [
      ["'a", "'a /* gap */ :", false],
      [": loop {}", "::v", false],
      ["::v", "<T>::v", false],
      ["<T>::v", "<", true],
      ["<", ": loop {}", false],
    ],
  },
  {
    name: "Continue can lose its label before a cast or a let alternative",
    initial: "fn f(){loop {let x = continue 'a as T;}}",
    edits: [
      ["'a ", "", false],
      ["as T", "else {break}", false],
      ["continue", "continue 'a", false],
      ["'a ", "/* gap */ ", false],
    ],
  },
  {
    name: "Editing an await call preserves empty arguments across a missing delimiter",
    initial: "fn f(){a.await(1);}",
    edits: [
      ["1", "", false],
      ["();", "(;", true],
      ["(;", "(x);", false],
      ["(x)", " /* gap */ ()", false],
    ],
  },
  {
    name: "A qualified path keeps a trailing plus when its trait is inserted or removed",
    initial: "type A = <X +>::A;",
    edits: [
      ["+>", "+ as T>", false],
      ["+ as", "+ Y as", false],
      ["Y as", "/* gap */ as", false],
      ["as T", "as", true],
      ["as", "", false],
    ],
  },
  {
    name: "A where predicate keeps its colon as a nested function result is edited",
    initial: "fn f() where &fn(): X {}",
    edits: [
      ["fn()", "fn() -> fn()", false],
      ["&", "*const ", false],
      ["-> fn()", "->", true],
      ["->", "-> T", false],
      ["*const fn() -> T", "<T>::U", false],
    ],
  },
  {
    name: "Editing a free type alias preserves its bounds and distinguishes an empty first where clause",
    initial: "type A<T>: Copy where T: Copy;",
    edits: [
      ["where T", "where where T", false],
      ["where where T: Copy", "where T: Copy where", true],
      ["Copy where;", "Copy = ;", true],
      ["= ;", "= T;", false],
      [" = T", "", false],
    ],
  },
  {
    name: "Editing an associated constant distinguishes a missing expression from an omitted initializer",
    initial: "trait T { const X: u8; }",
    edits: [
      ["trait T", "impl S", false],
      ["X", "_", false],
      ["u8;", "u8 = ;", true],
      ["= ;", "= 1;", false],
      [" = 1", "", false],
      ["impl S", "trait T", false],
    ],
  },
  {
    name: "Editing foreign function qualifiers preserves the independent external parameter list",
    initial: 'unsafe extern "C" { fn f(...); }',
    edits: [
      ["fn f", "async fn f", false],
      ["async", "async const", true],
      ["async const", "const async safe", false],
      ["async safe", 'safe extern "Rust"', false],
      ["const safe", "unsafe", false],
    ],
  },
  {
    name: "Editing an extern function into a block preserves valid declarations after repair",
    initial: 'extern "C" fn f(){}\nfn after(){}',
    edits: [
      ["fn f(){}", '{fn f /*gap*/ ""(); }', true],
      ['{fn f /*gap*/ ""(); }', "fn f(){}", false],
      ["fn f(){}", '{fn f /*gap*/ ""() {} }', true],
      ['{fn f /*gap*/ ""() {} }', "{ fn f(); }", false],
      ['extern "C" {', 'unsafe extern "C" {', false],
      ["unsafe extern", "extern", false],
      ["{ fn f(); }", "fn f();", false],
      ["fn f();", "fn f(){}", false],
    ],
  },
  {
    name: "Removing a stray string after an extern function name repairs the block",
    initial: 'extern "C" { fn f() {} }\nfn after(){}',
    edits: [
      ["f()", 'f ""()', true],
      ['f ""()', "f()", false],
    ],
  },
  {
    name: "A plus after an impl lifetime changes generic parameters into a qualified path",
    initial: "impl <'a /* gap */>::B {}",
    edits: [
      [">::B", "+ A>::B", false],
      ["'a", "'r#type", false],
      ["+ A", ": 'b", false],
      [": 'b", "+ A", false],
    ],
  },
  {
    name: "Adding and removing trait bounds preserves the function body",
    initial: "fn f() -> impl {}",
    edits: [
      ["impl", "impl Send + Sync", false],
      ["impl Send + Sync", "dyn 'a", false],
      ["dyn 'a", "&dyn 'a", false],
      ["&dyn 'a", "&dyn 'a + A", true],
      ["&dyn 'a + A", "&dyn", false],
      ["&dyn", "impl", false],
    ],
  },
  {
    name: "Adding a range endpoint moves the comparison inside the right operand of a condition",
    initial: "fn f(){if a && .. == b {}}",
    edits: [
      ["..", "..x", false],
      ["..x", "..", false],
      ["== b", "== b == c", true],
      ["== b == c", "as u8", false],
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

test("Repairing a local type, delimiter or literal error restores the tree", () => {
  for (const [start, complete, incomplete] of [
    ["struct S{x:u8}\nfn after(){}", ":u8}", ":}"],
    [
      "macro_rules! m { () => { fn f($($x:$t),*) {} } } fn after(){}",
      ",*)",
      ",*",
    ],
    [
      "macro_rules! m { () => { struct S { $($n:$t),* } } } fn after(){}",
      "),*",
      ",*",
    ],
    [
      "macro_rules! m { () => { struct S { $($n:$t),* } } } fn after(){}",
      "),*",
      "),",
    ],
    ["m!{()}\nfn after(){}", "()}", "(}"],
    ['m!([br##")"#]"## \']\' /* ] */ x]);\nfn after(){}', "x])", "x)]"],
    ['const X:&str="a\\n";\nfn after(){}', '\\n";', "\\n;"],
    ['const X:T="\\u{41}";\nfn after(){}', "\\u{41}", "\\x{41}"],
    ['const X:T=r##"a"##;\nfn after(){}', 'a"##', 'a"#'],
    ['const X:T=b"a";\nfn after(){}', 'b"a"', 'b"字"'],
    ["const X:T='A';\nfn after(){}", "'A'", "'A'r#x"],
    ["const X:T='a';\nfn after(){}", "'a';", "'a'r#x;;"],
    ["const X:T=b'A';\nfn after(){}", "b'A'", "b'é'"],
  ]) {
    const parser = createParser();
    let tree = parser.parse(start);
    assert.equal(tree.rootNode.hasError, false, start);
    const broken = replace(tree, start, complete, incomplete);
    tree = parser.parse(broken, tree);
    const fresh = createParser().parse(broken);
    assert.equal(tree.rootNode.hasError, true, broken);
    assert.equal(fresh.rootNode.hasError, true, broken);
    assert.deepEqual(
      snapshot(fresh.rootNode),
      snapshot(createParser().parse(broken).rootNode),
    );
    const repaired = replace(tree, broken, incomplete, complete);
    assert.deepEqual(
      snapshot(parser.parse(repaired, tree).rootNode),
      snapshot(createParser().parse(start).rootNode),
    );
  }
});
