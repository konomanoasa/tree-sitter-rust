import assert from "node:assert/strict";
import { test } from "node:test";
import { buildParser, createTreeSitter } from "../scripts/tree-sitter.js";

const before = "fn before() {}";
const after = "fn after() {}";
const last = "fn last() {}";
const surrounding = [before, after, last];

function parse(runner, args, input, status, edits = []) {
  const result = runner.run(
    [...args, ...edits.flatMap((edit) => ["--edits", edit])],
    { input, timeout: 10_000 },
  );
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.equal(result.status, status, result.stderr + result.stdout);
  const [tree, report] = result.stdout.trim().split(/\r?\nstdin\b/);
  if (status === 1) {
    assert.match(report ?? "", /\((?:ERROR|MISSING)\b/);
    assert.match(tree, /^0:0 +- +4:0 +•(?:crate|ERROR)\b/);
  } else {
    assert.match(tree, /^0:0 +- +4:0 +crate\b/);
  }
  return tree;
}

function location(tree, row, line, kind, text = line) {
  const index = line.lastIndexOf(text);
  assert.ok(index >= 0, text);
  const column = Buffer.byteLength(line.slice(0, index));
  const limit = column + Buffer.byteLength(text);
  const path = [];
  const nodes = /^(\d+):(\d+) +- +(\d+):(\d+) +(?:\w+: )?•?(\w+)/gm;
  for (const match of tree.matchAll(nodes)) {
    const [start, left, end, right] = match.slice(1, 5).map(Number);
    if (start > row || (start === row && left > column)) continue;
    if (end < row || (end === row && right <= column)) continue;
    if (
      match[5] === kind &&
      start === row &&
      left === column &&
      end === row &&
      right === limit
    )
      return { found: true, owner: path.join("/") };
    path.push(match[5]);
  }
  return { found: false, owner: path.join("/") };
}

const cases = [
  {
    name: "A missing repetition close in a transcriber preserves surrounding functions",
    source: "macro_rules! m { ($($i:ident),*) => { $($i)* } }",
    remove: ")",
    kept: surrounding,
    outsideError: { kind: "macro_metavariable", text: "$i" },
  },
  {
    name: "Closers in a string and a comment do not extend damage past the transcriber",
    source: 'macro_rules! m { ($($i:ident),*) => { $(f(")"); /* ) */ $i)* } }',
    remove: ")",
    kept: surrounding,
  },
  {
    name: "A missing repetition close in a bracketed matcher preserves the binding and surrounding functions",
    source: "macro_rules! m { [$($i:ident),*] => {} }",
    remove: ")",
    kept: surrounding,
    outsideError: { kind: "macro_binding", text: "$i:ident" },
  },
  {
    name: "A rule arrow keeps a parenthesized matcher from swallowing the following functions",
    source: "macro_rules! m { ($($i:ident),*) => {} }",
    remove: "),*",
    insert: ",*",
    kept: surrounding,
    outsideError: { kind: "macro_binding", text: "$i:ident" },
  },
  {
    name: "A broken matcher before a repeating transcriber preserves the preceding function",
    source: "macro_rules! m { ($($i:ident),*) => { $($i)* } }",
    remove: "),*",
    insert: ",*",
    kept: [before],
  },
  {
    name: "An unclosed outer repetition preserves the inner repetition and surrounding functions",
    source: "macro_rules! m { ($($($i:ident),*);*) => { $($($i),*);* } }",
    remove: ")",
    kept: surrounding,
    outsideError: { kind: "transcriber_repetition", text: "$($i),*" },
  },
  {
    name: "An unclosed struct preserves surrounding functions",
    source: "struct S { x: u8 }",
    remove: "}",
    kept: surrounding,
  },
  {
    name: "An unclosed function body still allows all functions to be recognized",
    source: "fn f() { run(); }",
    remove: "}",
    kept: [before],
    recognized: [after, last],
  },
  {
    name: "An unclosed impl still allows all functions to be recognized",
    source: "impl S { fn f() {} }",
    remove: "}",
    kept: [before],
    recognized: [after, last],
  },
  {
    name: "An unclosed impl and method still allow all surrounding functions to be recognized",
    source: "impl Foo { fn f() {} }",
    remove: "} }",
    kept: [],
    recognized: surrounding,
  },
  {
    name: "A missing type argument close preserves surrounding functions",
    source: "type A = Vec<u8>;",
    remove: ">",
    kept: surrounding,
  },
  {
    name: "A truncated type argument list preserves surrounding functions",
    source: "type A = Vec<u8>;",
    remove: "u8>;",
    kept: surrounding,
  },
  {
    name: "A comment before the following function name leaves the first and last functions intact",
    source: "type A = Vec<u8>;",
    next: "fn /* next */ after() {}",
    remove: "u8>;",
    kept: [before, last],
  },
  {
    name: "A nested type argument cut before a function preserves its name and parameters",
    source: "type A = Vec<Vec<u8>>;",
    remove: "u8>>;",
    kept: surrounding,
  },
  {
    name: "An unfinished function pointer result preserves a following named function",
    source: "type A = Option<fn(u8) -> usize>;",
    remove: " usize>;",
    kept: surrounding,
  },
  {
    name: "An incomplete local type in an unclosed function preserves all three functions",
    source: "fn f() { let x: Vec<u8>; }",
    remove: "u8>; }",
    kept: [before],
    recognized: [after, last],
  },
  {
    name: "An incomplete associated type in an unclosed impl preserves all three functions",
    source: "impl S { type T = Vec<u8>; }",
    remove: "u8>; }",
    kept: [before],
    recognized: [after, last],
  },
  {
    name: "A missing pattern close after a multibyte name preserves surrounding functions",
    source: "fn f() { let Some(値) = v; }",
    remove: ")",
    kept: surrounding,
  },
  {
    name: "A missing initializer before a semicolon preserves surrounding functions",
    source: "fn f() { let x = 1; }",
    remove: "1",
    kept: surrounding,
  },
  {
    name: "A truncated call in an initializer still allows the first and last functions to be recognized",
    source: "fn f() { let a = foo(x, y); }",
    remove: "x, y); }",
    kept: [before],
    recognized: [last],
  },
  {
    name: "A match missing both closing braces still allows the last function to be recognized",
    source: "fn f() { match v { Some(x) => x, _ => 0 } }",
    remove: " } }",
    kept: [before],
    recognized: [last],
  },
  {
    name: "An invalid escape before a closing quote preserves surrounding functions",
    source: 'const S: &str = "a\\n";',
    remove: "\\n",
    insert: "\\q",
    kept: surrounding,
  },
  {
    name: "A raw string with no remaining terminator preserves surrounding functions",
    source: 'const S: &str = r#"abc"#;',
    remove: '"#',
    kept: surrounding,
  },
  {
    name: "A raw string ending on the next line preserves functions outside the literal",
    source: 'const S: &str = r#"abc"#;',
    next: 'fn after() { log(r#"end"#); }',
    remove: '"#',
    kept: [before, last],
  },
];

test("Rust recovery limits damage and repair restores the original CST", async (t) => {
  using runner = createTreeSitter();
  const library = buildParser(runner);
  const args = [
    "parse",
    "--lib-path",
    library,
    "--lang-name",
    "rust",
    "--encoding",
    "utf8",
    "--cst",
  ];
  for (const entry of cases) {
    await t.test(entry.name, (t) => {
      const {
        source,
        next = after,
        remove,
        insert = "",
        kept,
        recognized = [],
        outsideError,
      } = entry;
      const index = source.lastIndexOf(remove);
      assert.ok(index >= 0, source);
      const prefix = `${before}\n${source.slice(0, index)}`;
      const suffix = `${source.slice(index + remove.length)}\n${next}\n${last}\n`;
      const initial = prefix + remove + suffix;
      const damaged = prefix + insert + suffix;
      const lines = damaged.split("\n");
      const byte = Buffer.byteLength(prefix);
      const edit = `${byte} ${Buffer.byteLength(remove)} ${insert}`;
      const repair = `${byte} ${Buffer.byteLength(insert)} ${remove}`;
      const original = parse(runner, args, initial, 0);
      const fresh = parse(runner, args, damaged, 1);
      assert.equal(parse(runner, args, damaged, 1), fresh);
      const incremental = parse(runner, args, initial, 1, [edit]);
      for (const [stage, tree] of [
        ["fresh", fresh],
        ["incremental", incremental],
      ]) {
        if (outsideError) {
          const { kind, text } = outsideError;
          const { found, owner } = location(tree, 1, lines[1], kind, text);
          assert.ok(
            found && !owner.includes("ERROR"),
            `${stage} ${text}\n${tree}`,
          );
        }
        for (const text of [before, next, last]) {
          const { found, owner } = location(
            tree,
            lines.indexOf(text),
            text,
            "function",
          );
          if (kept.includes(text) || recognized.includes(text))
            assert.ok(found, `${stage} ${text}\n${tree}`);
          if (kept.includes(text)) {
            assert.equal(owner, "crate/item", `${stage} ${text}\n${tree}`);
          } else {
            t.diagnostic(
              `${stage} ${text} — ${found ? owner : `absent at ${owner}`}`,
            );
          }
        }
      }
      assert.equal(parse(runner, args, initial, 0, [edit, repair]), original);
    });
  }
});
