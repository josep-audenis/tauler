#!/usr/bin/env node
import { runMcp } from "./main.js";

process.exitCode = await runMcp(process.argv.slice(2));
