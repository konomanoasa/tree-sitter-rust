import assert from "node:assert/strict";
import {
  copyFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { extract, npmArchive, root, run } from "../support/build.js";

const python = process.env.UV_PYTHON ?? "3.15";
function projectMetadata() {
  return JSON.parse(
    run("uv", [
      "run",
      "--no-sync",
      "python",
      "-c",
      "import json, tomllib; print(json.dumps(tomllib.load(open('pyproject.toml','rb'))))",
    ]),
  );
}
test("Python metadata agrees with the grammar", {
  skip: Boolean(process.env.CI) && process.platform !== "darwin",
}, () => {
  const { project } = projectMetadata();
  const { metadata } = JSON.parse(
    readFileSync(join(root, "tree-sitter.json"), "utf8"),
  );
  assert.equal(project.name, "konomanoasa-tree-sitter-rust");
  for (const key of ["version", "description", "license"])
    assert.equal(project[key], metadata[key], key);
  assert.equal(project.urls.Repository, metadata.links.repository);
});
test("Separate environments install wheels built from the Python sdist and npm tarball", () => {
  const directory = mkdtempSync(join(tmpdir(), "rust-python-"));
  try {
    const runtime = projectMetadata()["dependency-groups"].dev.find((name) =>
      name.startsWith("tree-sitter=="),
    );
    assert.ok(runtime);
    run(
      "uv",
      [
        "build",
        "--python",
        python,
        "--no-sources",
        "--sdist",
        "--out-dir",
        directory,
        root,
      ],
      directory,
    );
    const sdists = readdirSync(directory).filter((path) =>
      path.endsWith(".tar.gz"),
    );
    assert.equal(sdists.length, 1);
    extract(join(directory, sdists[0]), join(directory, "sdist"));
    extract(npmArchive(directory), join(directory, "npm"));
    copyFileSync(
      join(root, "test/bindings.test.py"),
      join(directory, "bindings.test.py"),
    );
    for (const [name, source] of [
      [
        "sdist",
        join(directory, "sdist", sdists[0].slice(0, -".tar.gz".length)),
      ],
      ["npm", join(directory, "npm", "package")],
    ]) {
      const output = join(directory, `${name}-wheel`);
      run(
        "uv",
        [
          "build",
          "--python",
          python,
          "--no-sources",
          "--wheel",
          "--out-dir",
          output,
          source,
        ],
        directory,
      );
      const wheels = readdirSync(output).filter((file) =>
        file.endsWith(".whl"),
      );
      assert.equal(wheels.length, 1);
      const wheel = join(output, wheels[0]);
      run(
        "uv",
        [
          "run",
          "--no-sync",
          "--project",
          root,
          "twine",
          "check",
          "--strict",
          wheel,
          join(directory, sdists[0]),
        ],
        directory,
      );
      const environment = join(directory, `${name}-env`);
      run("uv", ["venv", "--python", python, environment], directory);
      const executable = join(
        environment,
        process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
      );
      run(
        "uv",
        ["pip", "install", "--python", executable, wheel, runtime],
        directory,
      );
      run(executable, ["-I", "bindings.test.py"], directory);
      run(
        executable,
        [
          "-I",
          "-c",
          "from importlib.resources import files; p = files('tree_sitter_rust'); assert p.joinpath('binding.pyi').is_file() and p.joinpath('py.typed').is_file()",
        ],
        directory,
      );
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
