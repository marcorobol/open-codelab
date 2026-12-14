#!/usr/bin/env node
// `open-codelab sync` generates the pages of a course site from the folder of
// the site, reading its options from open-codelab.config.mjs. `astro dev` and
// `astro build` do this by themselves: the command is to look at what they get.

import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createContext } from '../lib/config.mjs';
import { syncAll } from '../lib/sync.mjs';

const usage = 'Usage: open-codelab sync [--config <file>]';
const [command, ...args] = process.argv.slice(2);

if (command === '--help' || command === '-h' || command === 'help') {
  console.log(usage);
  process.exit(0);
}
if (command && command !== 'sync') {
  console.error(`open-codelab: unknown command "${command}"\n${usage}`);
  process.exit(1);
}

try {
  const siteDir = process.cwd();
  const names = args.includes('--config') ? [args[args.indexOf('--config') + 1]] : ['open-codelab.config.mjs', 'open-codelab.config.js'];
  if (!names[0]) throw new Error('--config needs the path of the file with the options');
  let file = null;
  for (const name of names) {
    if (await fs.stat(path.resolve(siteDir, name)).then(() => true, () => false)) { file = path.resolve(siteDir, name); break; }
  }
  if (!file) throw new Error(`no options found: ${names.join(' or ')} in ${siteDir}`);
  const options = (await import(pathToFileURL(file).href)).default;
  if (!options) throw new Error(`${path.basename(file)} has no default export`);
  const ctx = await createContext(options, siteDir);
  await syncAll(ctx);
} catch (e) {
  console.error(`open-codelab: ${e.message}`);
  process.exit(1);
}
