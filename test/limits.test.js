import assert from "node:assert/strict";
import { test } from "node:test";
import { createParser, replace } from "./support/parser.js";

test("Long names and large matchers leave every transcribed metavariable intact", () => {
  const nameBytes = 8192;
  const bindingCount = 300;
  const long = "x".repeat(nameBytes);
  const bindings = Array.from(
    { length: bindingCount },
    (_, i) => `$n${i}:tt`,
  ).join(" ");
  const lastName = `n${bindingCount - 1}`;
  const source = `macro_rules! m { (${bindings} $${long}:tt) => { $n0 $${lastName} $${long} $other } }`;
  const root = createParser().parse(source).rootNode;
  assert.equal(root.hasError, false);
  assert.deepEqual(
    root
      .descendantsOfType("macro_metavariable")
      .map((node) => node.childForFieldName("name")?.text),
    ["n0", lastName, long, "other"],
  );
});

test("A deeply nested macro keeps function tokens in their original group after an edit", () => {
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
    assert.deepEqual(
      group.namedChildren.map((node) => node.type),
      ["identifier", "delim_token_tree", "delim_token_tree"],
    );
  }
});
