#!/usr/bin/env node
import { run } from "./main.js";

// exitCode, not exit(): piped stdout must flush. `mcp` keeps serving until stdin closes.
process.exitCode = await run(process.argv.slice(2));
