#!/usr/bin/env node
import { existsSync, readdirSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { join, resolve } from "node:path";

const ROOT_DIR = resolve(import.meta.dirname, "..");
const ML_DIR = join(ROOT_DIR, "apps", "ml");
const MOBILE_DIR = join(ROOT_DIR, "apps", "mobile");

const [, , domain, subcommand, ...rawExtraArgs] = process.argv;
const extraArgs =
  rawExtraArgs[0] === "--" ? rawExtraArgs.slice(1) : rawExtraArgs;

function resolvePythonExecutable() {
  const candidates =
    process.platform === "win32"
      ? [
          join(ML_DIR, ".venv", "Scripts", "python.exe"),
          join(ML_DIR, "venv", "Scripts", "python.exe"),
        ]
      : [
          join(ML_DIR, ".venv", "bin", "python"),
          join(ML_DIR, ".venv", "bin", "python3"),
          join(ML_DIR, "venv", "bin", "python"),
        ];

  const found = candidates.find((candidate) => existsSync(candidate));
  if (found) return found;
  return process.platform === "win32" ? "python" : "python3";
}

function ensureMlVenvPython() {
  const venvDir = join(ML_DIR, ".venv");
  const expected =
    process.platform === "win32"
      ? join(venvDir, "Scripts", "python.exe")
      : join(venvDir, "bin", "python");

  if (existsSync(expected)) return expected;

  const existing = resolvePythonExecutable();
  if (existing.includes(".venv") || existing.includes("venv")) {
    return existing;
  }

  console.log("[polyglot-task] Creating Python virtual environment in apps/ml/.venv...");
  const create = spawnSync(existing, ["-m", "venv", ".venv"], {
    cwd: ML_DIR,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (create.status !== 0) {
    process.exit(create.status ?? 1);
  }
  return expected;
}

function runProcess(cmd, args, cwd, label) {
  const child = spawn(cmd, args, {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32",
  });

  child.on("error", (err) => {
    if (err && err.code === "ENOENT") {
      console.error(
        `[polyglot-task] '${cmd}' was not found in PATH while running '${label}'.`
      );
      process.exit(127);
    }
    console.error(`[polyglot-task] Failed to run '${label}':`, err);
    process.exit(1);
  });

  child.on("exit", (code, signal) => {
    if (signal) {
      process.exit(1);
    }
    process.exit(code ?? 0);
  });
}

if (domain === "ml") {
  const python = resolvePythonExecutable();
  if (subcommand === "dev") {
    const hasHostFlag = extraArgs.includes("--host");
    const hasPortFlag = extraArgs.includes("--port");
    const defaults = [
      "-m",
      "uvicorn",
      "app.main:app",
      ...(hasHostFlag ? [] : ["--host", "127.0.0.1"]),
      ...(hasPortFlag ? [] : ["--port", "8000"]),
    ];
    runProcess(python, [...defaults, ...extraArgs], ML_DIR, "ml:dev");
  } else if (subcommand === "check") {
    const appDir = join(ML_DIR, "app");
    const pyFiles = readdirSync(appDir)
      .filter((name) => name.endsWith(".py"))
      .map((name) => join("app", name));
    if (pyFiles.length === 0) {
      console.error("No Python files found in apps/ml/app.");
      process.exit(1);
    }
    runProcess(python, ["-m", "py_compile", ...pyFiles], ML_DIR, "ml:check");
  } else if (subcommand === "install") {
    const venvPython = ensureMlVenvPython();
    runProcess(
      venvPython,
      ["-m", "pip", "install", "-r", "requirements.txt", ...extraArgs],
      ML_DIR,
      "ml:install"
    );
  } else if (subcommand === "pip") {
    if (extraArgs.length === 0) {
      console.error("Usage: pnpm ml:pip -- <pip-subcommand> [args...]");
      process.exit(1);
    }
    const venvPython = ensureMlVenvPython();
    runProcess(venvPython, ["-m", "pip", ...extraArgs], ML_DIR, "ml:pip");
  } else if (subcommand === "test") {
    if (existsSync(join(ML_DIR, "tests"))) {
      runProcess(python, ["-m", "pytest", ...extraArgs], ML_DIR, "ml:test");
    } else {
      const appDir = join(ML_DIR, "app");
      const pyFiles = readdirSync(appDir)
        .filter((name) => name.endsWith(".py"))
        .map((name) => join("app", name));
      runProcess(python, ["-m", "py_compile", ...pyFiles], ML_DIR, "ml:test");
    }
  } else {
    console.error(`Unknown ml subcommand: ${subcommand ?? "(none)"}`);
    process.exit(1);
  }
} else if (domain === "mobile") {
  if (!subcommand) {
    console.error("Missing flutter subcommand for mobile.");
    process.exit(1);
  }
  runProcess(
    "flutter",
    [subcommand, ...extraArgs],
    MOBILE_DIR,
    `mobile:${subcommand}`
  );
} else {
  console.error(
    "Usage: node scripts/polyglot-task.mjs <ml|mobile> <subcommand> [args...]"
  );
  process.exit(1);
}
