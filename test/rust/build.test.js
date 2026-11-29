import assert from "node:assert/strict";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import { extract, npmArchive, root, run } from "../support/build.js";

test("Cargo metadata agrees with the grammar", {
  skip: Boolean(process.env.CI) && process.platform !== "darwin",
}, () => {
  const { metadata } = JSON.parse(
    readFileSync(join(root, "tree-sitter.json"), "utf8"),
  );
  const [crate] = JSON.parse(
    run("cargo", [
      "metadata",
      "--locked",
      "--offline",
      "--no-deps",
      "--format-version",
      "1",
    ]),
  ).packages;
  assert.equal(crate.name, "konomanoasa-tree-sitter-rust");
  for (const key of ["version", "description", "license"])
    assert.equal(crate[key], metadata[key], key);
  assert.equal(crate.repository, metadata.links.repository);
});

test("A separate Rust consumer builds and parses with both Cargo and npm archives", () => {
  const directory = mkdtempSync(join(tmpdir(), "rust-dist-"));
  try {
    const target = join(directory, "target");
    run("cargo", [
      "package",
      "--offline",
      "--locked",
      "--allow-dirty",
      "--no-verify",
      "--target-dir",
      target,
    ]);
    const archives = join(target, "package");
    const crates = readdirSync(archives).filter((file) =>
      file.endsWith(".crate"),
    );
    assert.equal(crates.length, 1);
    const crate = crates[0];
    extract(join(archives, crate), join(directory, "cargo"));
    extract(npmArchive(directory), join(directory, "npm"));
    const sources = [
      join(directory, "cargo", basename(crate, ".crate")),
      join(directory, "npm", "package"),
    ];
    const consumer = join(directory, "consumer");
    mkdirSync(join(consumer, "tests"), { recursive: true });
    const [metadata] = JSON.parse(
      run("cargo", [
        "metadata",
        "--locked",
        "--offline",
        "--no-deps",
        "--format-version",
        "1",
      ]),
    ).packages;
    const runtime = metadata.dependencies.find(
      (dep) => dep.name === "tree-sitter",
    ).req;
    for (const source of sources) {
      writeFileSync(
        join(consumer, "Cargo.toml"),
        [
          "[package]",
          'name = "rust-grammar-consumer"',
          'version = "0.0.0"',
          'edition = "2024"',
          "[dependencies]",
          `konomanoasa-tree-sitter-rust = { path = ${JSON.stringify(source)} }`,
          `tree-sitter = ${JSON.stringify(runtime)}`,
          "",
        ].join("\n"),
      );
      copyFileSync(
        join(source, "test/bindings.test.rs"),
        join(consumer, "tests/bindings.rs"),
      );
      const result = run(
        "cargo",
        ["test", "--offline", "--target-dir", target, "--test", "bindings"],
        consumer,
      );
      assert.match(result, /test result: ok[.] 1 passed/);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
