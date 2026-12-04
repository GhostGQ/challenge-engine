#!/usr/bin/env node
// `challenge-engine-sandbox build|check`. See README.md. Node stdlib only.
import process from 'node:process';
import { main } from '../cli.mjs';

process.exitCode = await main(process.argv.slice(2));
