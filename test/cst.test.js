import assert from "node:assert/strict";
import { test } from "node:test";
import nodeTypes from "../src/node-types.json" with { type: "json" };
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
