import assert from "node:assert/strict";
import { test } from "node:test";
import { snapshot } from "./support/cst.js";
import { createParser } from "./support/parser.js";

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
