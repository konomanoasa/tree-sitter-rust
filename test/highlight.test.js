import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import rust from "@konomanoasa/tree-sitter-rust";
import Parser from "tree-sitter";
import { createParser } from "./support/parser.js";

const root = resolve(import.meta.dirname, "..");
const directory = mkdtempSync(join(tmpdir(), "rust-highlight-"));
const config = join(directory, "config.json");
const captures = join(directory, "captures.txt");
const bracket = "punctuation.bracket";
const delimiter = "punctuation.delimiter";
const special = "punctuation.special";

before(() => {
  const parsers = join(directory, "parsers");
  mkdirSync(parsers);
  symlinkSync(root, join(parsers, "tree-sitter-rust"), "junction");
  const names = Object.keys(
    JSON.parse(readFileSync(join(root, ".tsqueryrc.json"), "utf8"))
      .valid_captures.highlights,
  );
  const firstThemeColor = 17;
  writeFileSync(
    config,
    JSON.stringify({
      "parser-directories": [parsers],
      theme: Object.fromEntries(
        names.map((name, index) => [name, firstThemeColor + index]),
      ),
    }),
  );
  writeFileSync(captures, `${names.join("\n")}\n`);
});
after(() => rmSync(directory, { recursive: true, force: true }));

function renderedBytes(source) {
  const path = join(directory, "sample.rs");
  writeFileSync(path, source);
  const result = spawnSync(
    process.execPath,
    [
      join(root, "scripts/tree-sitter.js"),
      "highlight",
      "--check",
      "--captures-path",
      captures,
      "--config-path",
      config,
      "--scope",
      "source.rust",
      "--html",
      "--layout",
      "fragment",
      "--style",
      "classes",
      path,
    ],
    {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, TREE_SITTER_LIBDIR: join(directory, "lib") },
    },
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stderr, /Non-standard highlight captures/);
  const body = result.stdout.split("<pre><code>")[1]?.split("</code></pre>")[0];
  assert.ok(body, result.stdout);
  const bytes = [];
  const stack = [];
  let rendered = "";
  for (const match of body.matchAll(
    /<span class='([^']*)'>|<[/]span>|([^<]+)/g,
  )) {
    if (match[1] !== undefined) stack.push(match[1].replaceAll(" ", "."));
    else if (match[2] !== undefined) {
      const value = match[2]
        .replaceAll("&lt;", "<")
        .replaceAll("&gt;", ">")
        .replaceAll("&quot;", '"')
        .replaceAll("&#39;", "'")
        .replaceAll("&amp;", "&");
      rendered += value;
      bytes.push(...Array(Buffer.byteLength(value)).fill(stack.at(-1) ?? ""));
    } else assert.notEqual(stack.pop(), undefined);
  }
  assert.equal(stack.length, 0);
  assert.equal(rendered, source);
  return bytes;
}

const cases = [
  {
    name: "A call or arrow in macro input gives no role to its names or operators",
    parts: [
      ["m", "function.macro"],
      ["!", special],
      ["(", bracket],
      ["compute"],
      ["(", bracket],
      ["a"],
      ["+"],
      ["b"],
      ["))", bracket],
      [";", delimiter],
      [" "],
      ["m", "function.macro"],
      ["!", special],
      ["(", bracket],
      ["compute"],
      [" "],
      ["=>"],
      [" "],
      ["x"],
      [")", bracket],
      [";", delimiter],
    ],
  },
  {
    name: "lifetime bounds and loop labels use their owning context",
    parts: [
      ["fn", "keyword.function"],
      [" "],
      ["f", "function"],
      ["<", bracket],
      ["'a", "attribute"],
      [">(", bracket],
      ["x", "variable.parameter"],
      [":", delimiter],
      ["&", "operator"],
      ["'a", "attribute"],
      [" "],
      ["T", "type"],
      ["){", bracket],
      ["'outer", "label"],
      [":", delimiter],
      [" "],
      ["loop", "keyword.repeat"],
      ["{", bracket],
      ["for", "keyword.repeat"],
      [" "],
      ["i", "variable"],
      [" "],
      ["in", "keyword.repeat"],
      [" "],
      ["x", "variable"],
      ["{", bracket],
      ["continue", "keyword"],
      [";", delimiter],
      ["}", bracket],
      ["break", "keyword"],
      [" "],
      ["'outer", "label"],
      [";", delimiter],
      ["}}", bracket],
    ],
  },
  {
    name: "A constant parameter captures its own name and a name used as its default",
    parts: [
      ["struct", "keyword.type"],
      [" "],
      ["S", "type.definition"],
      ["<", bracket],
      ["const", "keyword.modifier"],
      [" "],
      ["N", "constant"],
      [":", delimiter],
      ["u8", "type"],
      ["=", "operator"],
      ["M", "variable"],
      [",", delimiter],
      ["const", "keyword.modifier"],
      [" "],
      ["r#O", "constant"],
      [":", delimiter],
      ["u8", "type"],
      ["=", "operator"],
      ["r#P", "variable"],
      [">", bracket],
      [";", delimiter],
    ],
  },
  {
    name: "Macro numbers retain their lexical colors without assigning nearby operators",
    parts: [
      ["m", "function.macro"],
      ["!", special],
      ["{", bracket],
      ["-"],
      ["0xff_u8", "number"],
      [".."],
      ["1.5E-2f64", "number.float"],
      [" "],
      ["1.", "number.float"],
      ["/*c*/", "comment"],
      ["2名前", "number"],
      ["}", bracket],
    ],
  },
  {
    name: "String escapes, continuations, delimiters and suffixes have distinct UTF-8 captures",
    parts: [
      ["m", "function.macro"],
      ["!", special],
      ["{", bracket],
      ['"', "punctuation.delimiter"],
      ["字/*x*/ ", "string"],
      ["\\n", "string.escape"],
      ["\\\\", "string.escape"],
      ["n", "string"],
      ['\\"', "string.escape"],
      ["\\", "string.escape"],
      ["\n"],
      [" \t", "string.escape"],
      ["z", "string"],
      ['"', "punctuation.delimiter"],
      ["名前", "string"],
      [" "],
      ["b", "string"],
      ['"', "punctuation.delimiter"],
      ["\\xFF", "string.escape"],
      ['"', "punctuation.delimiter"],
      [" "],
      ["c", "string"],
      ['"', "punctuation.delimiter"],
      ["\\u{1F600}", "string.escape"],
      ['"', "punctuation.delimiter"],
      [" "],
      ["r", "string"],
      ['#"', "punctuation.delimiter"],
      ["\\n", "string"],
      ['"#', "punctuation.delimiter"],
      [" "],
      ["b", "character"],
      ["'", delimiter],
      ["\\n", "string.escape"],
      ["'", delimiter],
      ["suffix", "character"],
      [" "],
      ["'", delimiter],
      ["\\u{E9}", "string.escape"],
      ["'", delimiter],
      ["}", bracket],
    ],
  },
  {
    name: "An extern crate declaration and a restricted visibility name modules",
    parts: [
      ["extern", "keyword.import"],
      [" "],
      ["crate", "keyword.import"],
      [" "],
      ["alloc", "module"],
      [" "],
      ["as", "keyword.import"],
      [" "],
      ["r#a", "module"],
      [";", delimiter],
      ["pub", "keyword.modifier"],
      ["(", bracket],
      ["in", "keyword"],
      [" "],
      ["super", "module.builtin"],
      ["::", delimiter],
      ["b", "module"],
      ["::", delimiter],
      ["super", "module.builtin"],
      [")", bracket],
      ["mod", "keyword.import"],
      [" "],
      ["c", "module"],
      [";", delimiter],
      ["unsafe", "keyword.modifier"],
      [" "],
      ["extern", "keyword.modifier"],
      [" "],
      ["{", bracket],
      ["}", bracket],
    ],
  },
  {
    name: "Import, declaration and capture keywords follow their role instead of their spelling",
    parts: [
      ["use", "keyword.import"],
      [" "],
      ["a", "variable"],
      ["::", delimiter],
      ["{", bracket],
      ["b", "variable"],
      [" "],
      ["as", "keyword.import"],
      [" "],
      ["c", "variable"],
      [",", delimiter],
      ["*", "character.special"],
      ["}", bracket],
      [";", delimiter],
      ["const", "keyword"],
      [" "],
      ["D", "constant"],
      [":", delimiter],
      ["E", "type"],
      ["=", "operator"],
      ["1", "number"],
      [";", delimiter],
      ["static", "keyword"],
      [" "],
      ["mut", "keyword.modifier"],
      [" "],
      ["F", "constant"],
      [":", delimiter],
      ["E", "type"],
      ["=", "operator"],
      ["1", "number"],
      [";", delimiter],
      ["const", "keyword.modifier"],
      [" "],
      ["fn", "keyword.function"],
      [" "],
      ["f", "function"],
      ["<", bracket],
      ["T", "type.definition"],
      [">()", bracket],
      ["->", "operator"],
      ["impl", "keyword"],
      [" "],
      ["G", "type"],
      ["+", "operator"],
      ["use", "keyword"],
      ["<", bracket],
      ["T", "variable"],
      [">{}", bracket],
    ],
  },
  {
    name: "The word self names a module in a path and a value on its own",
    parts: [
      ["use", "keyword.import"],
      [" "],
      ["self", "module.builtin"],
      ["::", delimiter],
      ["a", "variable"],
      [";", delimiter],
      ["pub", "keyword.modifier"],
      ["(", bracket],
      ["self", "module.builtin"],
      [")", bracket],
      [" "],
      ["fn", "keyword.function"],
      [" "],
      ["f", "function"],
      ["(", bracket],
      ["self", "variable.parameter.builtin"],
      ["){", bracket],
      ["self", "variable.builtin"],
      [".", delimiter],
      ["b", "function.method.call"],
      ["(", bracket],
      ["self", "module.builtin"],
      ["::", delimiter],
      ["c", "variable"],
      [",", delimiter],
      ["::", delimiter],
      ["self", "module.builtin"],
      [",", delimiter],
      ["self", "variable.builtin"],
      [")}", bracket],
    ],
  },
  {
    name: "A builtin macro path keeps its marker and its prefix has no macro-name capture",
    parts: [
      ["crate", "module.builtin"],
      ["!", special],
      ["{", bracket],
      ["}", bracket],
      [" "],
      ["fn", "keyword.function"],
      [" "],
      ["f", "function"],
      ["(", bracket],
      [")", bracket],
      ["{", bracket],
      ["prefix", "variable"],
      ["::", delimiter],
      ["Self", "type.builtin"],
      ["::", delimiter],
      ["super", "module.builtin"],
      ["!", special],
      ["[", bracket],
      ["]", bracket],
      ["}", bracket],
    ],
  },
  {
    name: "Definition, parameter, call, method and macro use their own UTF-8 leaf ranges",
    parts: [
      ["fn", "keyword.function"],
      [" "],
      ["café", "function"],
      ["(", bracket],
      ["x", "variable.parameter"],
      [":", delimiter],
      [" "],
      ["T", "type"],
      [")", bracket],
      [" "],
      ["{", bracket],
      [" "],
      ["ns", "variable"],
      ["::", delimiter],
      ["f", "function.call"],
      ["(", bracket],
      ["x", "variable"],
      [")", bracket],
      [";", delimiter],
      [" "],
      ["x", "variable"],
      [".", delimiter],
      ["m", "function.method.call"],
      ["(", bracket],
      [")", bracket],
      [";", delimiter],
      [" "],
      ["q", "function.macro"],
      ["!", special],
      ["(", bracket],
      ["r", "string"],
      ['#"', "punctuation.delimiter"],
      ["字", "string"],
      ['"#', "punctuation.delimiter"],
      [")", bracket],
      [";", delimiter],
      [" "],
      ["}", bracket],
    ],
  },
  {
    name: "A parameter pattern that is one identifier pattern names the parameter with or without a subpattern",
    parts: [
      ["fn", "keyword.function"],
      [" "],
      ["f", "function"],
      ["(", bracket],
      ["mut", "keyword.modifier"],
      [" "],
      ["a", "variable.parameter"],
      [":", delimiter],
      ["T", "type"],
      [",", delimiter],
      ["b", "variable.parameter"],
      ["@", "operator"],
      ["[", bracket],
      ["c", "variable"],
      ["]", bracket],
      [":", delimiter],
      ["T", "type"],
      ["){", bracket],
      ["|", bracket],
      ["r#d", "variable.parameter"],
      ["@", "operator"],
      ["_", "character.special"],
      [",", delimiter],
      ["[", bracket],
      ["e", "variable"],
      ["]", bracket],
      ["|", bracket],
      ["a", "variable"],
      ["}", bracket],
    ],
  },
  {
    name: "A self parameter marks a method only outside macro input",
    parts: [
      ["impl", "keyword"],
      [" "],
      ["S", "type"],
      ["{", bracket],
      ["fn", "keyword.function"],
      [" "],
      ["m", "function.method"],
      ["(", bracket],
      ["&", "operator"],
      ["self", "variable.parameter.builtin"],
      ["){}", bracket],
      [" "],
      ["fn", "keyword.function"],
      [" "],
      ["f", "function"],
      ["(){}}", bracket],
      [" "],
      ["x", "function.macro"],
      ["!", special],
      ["{", bracket],
      ["impl"],
      [" "],
      ["S"],
      ["{", bracket],
      ["fn"],
      [" "],
      ["m"],
      ["(", bracket],
      ["&"],
      ["self"],
      ["){}", bracket],
      [" "],
      ["fn"],
      [" "],
      ["f"],
      ["(){}}", bracket],
      ["}", bracket],
    ],
  },
  {
    name: "An unsafe attribute keeps its name capture only outside macro input",
    parts: [
      ["#", special],
      ["[", bracket],
      ["unsafe", "keyword.modifier"],
      ["(", bracket],
      ["no_mangle", "attribute"],
      [")]", bracket],
      [" "],
      ["fn", "keyword.function"],
      [" "],
      ["f", "function"],
      ["(){}", bracket],
      [" "],
      ["x", "function.macro"],
      ["!", special],
      ["{", bracket],
      ["#"],
      ["[", bracket],
      ["unsafe"],
      ["(", bracket],
      ["no_mangle"],
      [")]", bracket],
      [" "],
      ["fn"],
      [" "],
      ["f"],
      ["(){}}", bracket],
    ],
  },
  {
    name: "Attributes, raw field names, generic brackets and comments keep distinct ranges",
    parts: [
      ["#", special],
      ["[", bracket],
      ["cfg", "attribute"],
      ["(", bracket],
      ["test"],
      [")", bracket],
      ["]", bracket],
      [" "],
      ["struct", "keyword.type"],
      [" "],
      ["S", "type.definition"],
      ["<", bracket],
      ["T", "type.definition"],
      [">", bracket],
      [" "],
      ["{", bracket],
      ["r#type", "variable.member"],
      [":", delimiter],
      [" "],
      ["T", "type"],
      ["}", bracket],
      [" "],
      ["/* ok */", "comment"],
    ],
  },
  {
    name: "A keyword separator and its repetition operator retain only their macro roles",
    parts: [
      ["macro_rules", "keyword.directive.define"],
      ["!", special],
      [" "],
      ["m", "function.macro"],
      ["{(", bracket],
      ["$", special],
      ["(", bracket],
      ["$", special],
      ["i", "variable.parameter"],
      [":", delimiter],
      ["ident", "type"],
      [")", bracket],
      ["if", delimiter],
      ["+", "operator"],
      [")", bracket],
      ["=>", "operator"],
      ["{", bracket],
      ["$", special],
      ["/*gap*/", "comment"],
      ["(", bracket],
      ["$", special],
      ["i", "variable.parameter"],
      [" "],
      ["$", special],
      ["x", "variable.parameter"],
      [" true self + 'a "],
      [")", bracket],
      ["crate", delimiter],
      ["+", "operator"],
      ["}}", bracket],
    ],
  },
  {
    name: "Macro parameters retain their capture in the transcriber except for the built-in crate path",
    parts: [
      ["/** Doc */", "comment.documentation"],
      [" "],
      ["macro_rules", "keyword.directive.define"],
      ["!", special],
      [" "],
      ["m", "function.macro"],
      [" "],
      ["{", bracket],
      ["(", bracket],
      ["$", special],
      ["x", "variable.parameter"],
      [":", delimiter],
      ["expr", "type"],
      [")", bracket],
      ["=>", "operator"],
      ["{", bracket],
      ["$", special],
      ["x", "variable.parameter"],
      [" "],
      ["$", special],
      ["crate", "module.builtin"],
      ["}", bracket],
      ["}", bracket],
    ],
  },
  {
    name: "An associated type keeps the type capture in a binding and in a bound",
    parts: [
      ["type", "keyword.type"],
      [" "],
      ["A", "type.definition"],
      [" "],
      ["=", "operator"],
      [" "],
      ["I", "type"],
      ["<", bracket],
      ["B", "type"],
      [" "],
      ["=", "operator"],
      [" "],
      ["Fn", "type"],
      ["()", bracket],
      [" "],
      ["->", "operator"],
      [" "],
      ["C", "type"],
      [",", delimiter],
      [" "],
      ["r#", "type"],
      ["D", "type"],
      [":", delimiter],
      [" "],
      ["E", "type"],
      [">", bracket],
      [";", delimiter],
    ],
  },
  {
    name: "A raw fragment specifier gives its prefix and name the type capture",
    parts: [
      ["macro_rules", "keyword.directive.define"],
      ["!", special],
      [" "],
      ["m", "function.macro"],
      [" "],
      ["{(", bracket],
      ["$", special],
      ["x", "variable.parameter"],
      [":", delimiter],
      ["r#", "type"],
      ["tt", "type"],
      [")", bracket],
      [" "],
      ["=>", "operator"],
      [" "],
      ["{}}", bracket],
    ],
  },
];
for (const { name, parts } of cases) {
  test(name, () => {
    const source = parts.map(([part]) => part).join("");
    const expected = parts.flatMap(([part, capture = ""]) =>
      Array(Buffer.byteLength(part)).fill(capture),
    );
    assert.deepEqual(renderedBytes(source), expected, source);
  });
}

test("An incomplete function keeps the captures that need no owner", () => {
  const source = "fn () { 1 +";
  const captured = renderedBytes(source);
  assert.deepEqual(
    [..."(){1"].map((leaf) => captured[source.indexOf(leaf)]),
    [bracket, bracket, bracket, "number"],
  );
});

test("Lifetimes and labels need a Rust context outside macro input", () => {
  const tree = createParser().parse(
    "m!(&'a T); macro_rules! m { ('x) => { fn f(x: &'a T) { 'l: loop { break 'l } } } }",
  );
  const root = tree.rootNode;
  assert.equal(root.hasError, false);
  assert.deepEqual(
    root.descendantsOfType("lifetime_token").map((node) => node.text),
    ["'a", "'x", "'a", "'l", "'l"],
  );
  const query = new Parser.Query(rust, rust.HIGHLIGHTS_QUERY);
  assert.deepEqual(
    query.captures(root).filter(({ node }) => node.type === "lifetime_token"),
    [],
  );
});

test("Transcribed metavariables have the same capture with or without a matching binding", () => {
  const parser = createParser();
  const tree = parser.parse(
    "macro_rules! m { ($l:tt $b:tt $($t:tt)*) => { impl T { fn f(&$l self) $b fn g($arg) $b } struct S { $(x: $t, $n: T),* } } }",
  );
  assert.equal(tree.rootNode.hasError, false);
  const query = new Parser.Query(rust, rust.HIGHLIGHTS_QUERY);
  assert.deepEqual(
    query
      .captures(tree.rootNode.descendantsOfType("macro_transcriber")[0])
      .filter(({ name }) =>
        [
          "type",
          "function.method",
          "function",
          "variable.member",
          "variable",
          "variable.parameter",
        ].includes(name),
      )
      .map(({ name, node }) => [node.text, name]),
    [
      ["l", "variable.parameter"],
      ["b", "variable.parameter"],
      ["arg", "variable.parameter"],
      ["b", "variable.parameter"],
      ["t", "variable.parameter"],
      ["n", "variable.parameter"],
    ],
  );
});

test("Raw identifiers, placeholders and keyword metavariables keep parameter captures behind comments", () => {
  const tree = createParser().parse(
    "macro_rules! m { ($/*c*/r#type:ident $if:tt $ // d\n a:tt $_:tt) => { $r#type $/*c*//*d*/if $ a $/*c*/_ $crate } }",
  );
  assert.equal(tree.rootNode.hasError, false);
  const query = new Parser.Query(rust, rust.HIGHLIGHTS_QUERY);
  assert.deepEqual(
    query
      .captures(tree.rootNode)
      .filter(({ name }) => name === "variable.parameter")
      .map(({ node }) => [node.text, node.childCount]),
    [
      ["r#", 0],
      ["type", 0],
      ["if", 0],
      ["a", 0],
      ["_", 0],
      ["r#", 0],
      ["type", 0],
      ["if", 0],
      ["a", 0],
      ["_", 0],
    ],
  );
});

test("A metavariable that survives damage keeps the parameter capture of its name", () => {
  const parser = createParser();
  const query = new Parser.Query(rust, rust.HIGHLIGHTS_QUERY);
  for (const source of [
    "macro_rules! m { ($] x:tt) => {} }",
    "macro_rules! m { () => { $) x } }",
    "macro_rules! m { () => { $) r#x } }",
  ]) {
    const { rootNode } = parser.parse(source);
    assert.equal(rootNode.hasError, true, source);
    const captured = query
      .captures(rootNode)
      .filter(({ name }) => name === "variable.parameter")
      .map(({ node }) => node.startIndex);
    const names = rootNode
      .descendantsOfType(["macro_binding", "macro_metavariable"])
      .flatMap((node) => node.childForFieldName("name") ?? [])
      .filter((name) => name.text);
    assert.ok(
      names.every((name) => captured.includes(name.startIndex)),
      source,
    );
  }
});

test("Ordinary macro tokens cannot acquire Rust roles in a nested group or repetition", () => {
  const body =
    "do { if (self) break; } while (false) fn f(x) r#gen union Self crate super + & | ! _";
  const source = `m!(${body}); #[a(${body})] fn f(){} macro_rules! m { ($(${body})*) => { $(${body})* } }`;
  const root = createParser().parse(source).rootNode;
  assert.equal(root.hasError, false);
  const query = new Parser.Query(rust, rust.HIGHLIGHTS_QUERY);
  const spans = [...source.matchAll(/do \{/g)].map((m) => m.index);
  assert.equal(spans.length, 4);
  for (const { node, name } of query.captures(root)) {
    if (
      spans.some(
        (i) => i <= node.startIndex && node.startIndex < i + body.length,
      )
    )
      assert.ok(
        ["punctuation.bracket", "punctuation.delimiter"].includes(name),
        `${node.text} @${name}`,
      );
  }
});

test("Repetition separators color token leaves and preserve each literal component", () => {
  const query = new Parser.Query(rust, rust.HIGHLIGHTS_QUERY);
  const parser = createParser();
  for (const separator of ["r#name", "'a", "=>", "=", "if", "$", "_", "~"]) {
    const root = parser.parse(
      `macro_rules! m { ($($x:tt)${separator}*) => { $($x)${separator}* } }`,
    ).rootNode;
    assert.equal(root.hasError, false, separator);
    const nodes = root
      .descendantsOfType(["matcher_repetition", "transcriber_repetition"])
      .map((n) => n.childForFieldName("separator")?.startIndex);
    assert.deepEqual(
      query
        .captures(root)
        .filter((c) => nodes.includes(c.node.startIndex))
        .map((c) => c.name),
      [delimiter, delimiter],
      separator,
    );
  }
  const r = parser.parse(
    'macro_rules! m { ($($x:tt)0.1*) => { $($x)"sep"* } }',
  ).rootNode;
  assert.equal(r.hasError, false);
  const captures = query.captures(r);
  assert.ok(captures.every((c) => c.node.childCount === 0));
  assert.deepEqual(
    captures
      .filter((c) => ["number.float", "string"].includes(c.name))
      .map((c) => c.node.text),
    ["0", ".", "1", "sep"],
  );
});

test("A literal_prefix query selects only the prefix in each prefixed character or string", () => {
  const parser = createParser();
  const source =
    'm!{b"A" c"" b\'A\' r"\\n" r"#" br##"a"#b"## cr#"字"# r#name \'r#life}';
  const tree = parser.parse(source);
  assert.equal(tree.rootNode.hasError, false);
  const query = new Parser.Query(rust, "(literal_prefix) @prefix");
  assert.deepEqual(
    query
      .captures(tree.rootNode)
      .map(({ node }) => [
        node.parent?.type,
        node.text,
        node.parent?.children.map((child) => child.text),
      ]),
    [
      ["byte_string_literal", "b", ["b", '"', "A", '"']],
      ["c_string_literal", "c", ["c", '"', '"']],
      ["byte_literal", "b", ["b", "'", "A", "'"]],
      ["raw_string_literal", "r", ["r", '"', "\\n", '"']],
      ["raw_string_literal", "r", ["r", '"', "#", '"']],
      ["raw_byte_string_literal", "br", ["br", "##", '"', 'a"#b', '"', "##"]],
      ["raw_c_string_literal", "cr", ["cr", "#", '"', "字", '"', "#"]],
    ],
  );
  const hashes = new Parser.Query(rust, "(raw_string_hashes) @hashes");
  assert.deepEqual(
    hashes.captures(tree.rootNode).map(({ node }) => node.text),
    ["##", "##", "#", "#"],
  );
});

test("An escape_digits query selects only the digits of hex and Unicode escapes", () => {
  const parser = createParser();
  const source = String.raw`m!{"\u{4_1}\x4142\n" '\u{41}' b'\xFF' b"\x80" c"\u{10_FFFF}" r#"\u{41}\x41"#}`;
  const tree = parser.parse(source);
  assert.equal(tree.rootNode.hasError, false);
  const query = new Parser.Query(
    rust,
    "(escape_sequence (escape_digits) @digits)",
  );
  assert.deepEqual(
    query
      .captures(tree.rootNode)
      .map(({ node }) => [
        node.parent?.parent?.type,
        node.text,
        node.parent?.children.map((part) => part.text),
      ]),
    [
      ["string_literal", "4", ["\\u", "{", "4", "_", "1", "}"]],
      ["string_literal", "1", ["\\u", "{", "4", "_", "1", "}"]],
      ["string_literal", "41", ["\\x", "41"]],
      ["char_literal", "41", ["\\u", "{", "41", "}"]],
      ["byte_literal", "FF", ["\\x", "FF"]],
      ["byte_string_literal", "80", ["\\x", "80"]],
      ["c_string_literal", "10", ["\\u", "{", "10", "_", "FFFF", "}"]],
      ["c_string_literal", "FFFF", ["\\u", "{", "10", "_", "FFFF", "}"]],
    ],
  );
});

test("Expression suffixes inherit their literal captures even when the item is inactive", () => {
  const source = `#[cfg(false)] fn f(){(2.0f80, 0invalidSuffix, "x"tag, 'a'名前)}`;
  const root = createParser().parse(source).rootNode;
  assert.equal(root.hasError, false);
  const query = new Parser.Query(rust, rust.HIGHLIGHTS_QUERY);
  assert.deepEqual(
    query
      .captures(root)
      .filter(({ node }) => node.type === "literal_suffix")
      .map(({ node, name }) => [node.text, name]),
    [
      ["f80", "number.float"],
      ["invalidSuffix", "number"],
      ["tag", "string"],
      ["名前", "character"],
    ],
  );
});

test("Numeric leaf queries return the original radix, digit runs, exponent and suffix", () => {
  const parser = createParser();
  const source =
    "m!{0xff_u8 0o_7isize 0b10 1.5E-2f64 1e+_03 0xFE 1_000usize 4. 9名前}";
  const tree = parser.parse(source);
  assert.equal(tree.rootNode.hasError, false);
  const query = new Parser.Query(
    rust,
    `
    [(literal_prefix) (number_digits) (decimal_point)
     (exponent_marker) (exponent_sign) (literal_suffix)] @part
  `,
  );
  const parts = Map.groupBy(
    query.captures(tree.rootNode),
    ({ node }) => node.type,
  );
  const texts = (kind) => parts.get(kind)?.map(({ node }) => node.text);
  assert.deepEqual(texts("literal_prefix"), ["0x", "0o", "0b", "0x"]);
  assert.deepEqual(texts("number_digits"), [
    "ff",
    "7",
    "10",
    "1",
    "5",
    "2",
    "1",
    "03",
    "FE",
    "1",
    "000",
    "4",
    "9",
  ]);
  assert.deepEqual(texts("decimal_point"), [".", "."]);
  assert.deepEqual(texts("exponent_marker"), ["E", "e"]);
  assert.deepEqual(texts("exponent_sign"), ["-", "+"]);
  assert.deepEqual(texts("literal_suffix"), [
    "u8",
    "isize",
    "f64",
    "usize",
    "名前",
  ]);
});

test("The continuation capture spans the original CRLF and its trailing whitespace", () => {
  const parser = createParser();
  const source = 'fn f(){"字\\\r\n \t\nz"}';
  const tree = parser.parse(source);
  assert.equal(tree.rootNode.hasError, false);
  const query = new Parser.Query(rust, rust.HIGHLIGHTS_QUERY);
  assert.deepEqual(
    query
      .captures(tree.rootNode)
      .filter(({ name }) => name === "string.escape")
      .map(({ node }) => [node.type, node.text, node.childCount]),
    [["escape_sequence", "\\\r\n \t\n", 0]],
  );
});

test("Borrow and closure leaves have separate captures while logical operators stay whole", () => {
  const source = "fn f(){let &&x:&&T=&&v;||x && y || z; if let a=v && a {}}";
  const root = createParser().parse(source).rootNode;
  assert.equal(root.hasError, false);
  const query = new Parser.Query(rust, rust.HIGHLIGHTS_QUERY);
  assert.deepEqual(
    query
      .captures(root)
      .filter(({ node }) => /^[&|]+$/.test(node.text))
      .map(({ node, name }) => [node.startIndex, node.text, name]),
    [
      [11, "&", "operator"],
      [12, "&", "operator"],
      [15, "&", "operator"],
      [16, "&", "operator"],
      [19, "&", "operator"],
      [20, "&", "operator"],
      [23, "|", bracket],
      [24, "|", bracket],
      [27, "&&", "operator"],
      [32, "||", "operator"],
      [49, "&&", "operator"],
    ],
  );
});

test("Never types, rest patterns, omitted fields and struct updates capture the anonymous punctuation leaves", () => {
  const parser = createParser();
  const root = parser.parse(
    "type Never = !; fn f(x: T) { match x { [..] => 0 }; let S { a, .. } = x; let y = S { a, ..x }; }",
  ).rootNode;
  assert.equal(root.hasError, false);
  const query = new Parser.Query(rust, rust.HIGHLIGHTS_QUERY);
  const symbols = query
    .captures(root)
    .filter(({ node }) => ["!", ".."].includes(node.text));
  assert.deepEqual(
    symbols.map(({ name, node }) => [node.type, name, node.childCount]),
    [
      ["!", "type.builtin", 0],
      ["..", "operator", 0],
      ["..", "operator", 0],
      ["..", "operator", 0],
    ],
  );
});

test("separators and nested documentation delimiters inherit the role of their literal or comment", () => {
  const root = createParser().parse(
    String.raw`/** a /*b*/ */ m!{0x1_2 1.0_2 "\u{4_1}"}`,
  ).rootNode;
  assert.equal(root.hasError, false);
  const query = new Parser.Query(rust, rust.HIGHLIGHTS_QUERY);
  assert.deepEqual(
    query
      .captures(root)
      .filter(
        ({ node, name }) => node.text === "_" || name.startsWith("comment"),
      )
      .map(({ node, name }) => [node.text, name]),
    [
      ["/**", "comment.documentation"],
      [" a ", "comment.documentation"],
      ["/*", "comment.documentation"],
      ["b", "comment.documentation"],
      ["*/", "comment.documentation"],
      [" ", "comment.documentation"],
      ["*/", "comment.documentation"],
      ["_", "number"],
      ["_", "number.float"],
      ["_", "string.escape"],
    ],
  );
});
