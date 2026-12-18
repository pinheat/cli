#!/usr/bin/env node
import { run } from "./run.js";

// `pinheat scans | head -3` closes the pipe early: that is not an error.
process.stdout.on("error", (e) => {
  if (e.code !== "EPIPE") throw e;
  process.exit(0);
});

process.exitCode = await run(process.argv.slice(2), process);
