import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dirname, "../..");
const commandTimeoutMs = 180_000;
const outputLimitBytes = 16 * 1024 * 1024;

export function run(command, args, cwd = root) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    timeout: commandTimeoutMs,
    maxBuffer: outputLimitBytes,
    killSignal: "SIGKILL",
    windowsHide: true,
  });
  assert.ifError(result.error);
  assert.equal(
    result.status,
    0,
    [command, ...args, result.stdout, result.stderr].join("\n"),
  );
  return result.stdout;
}

export function npmCommand(args, cwd = root) {
  const executable = process.env.npm_execpath;
  assert.ok(executable, "Run distribution tests through npm exec.");
  return run(process.execPath, [executable, ...args], cwd);
}

export function npmArchive(directory) {
  const archives = JSON.parse(
    npmCommand([
      "pack",
      "--json",
      "--ignore-scripts",
      "--pack-destination",
      directory,
    ]),
  );
  const [archive] = Object.values(archives);
  return join(directory, archive.filename);
}

export function extract(archive, destination) {
  mkdirSync(destination, { recursive: true });
  run("tar", ["-xf", archive, "-C", destination], destination);
}
