// Shell steps to run a code block on the user's machine (marker
// `<!-- run: local -->`): for the examples that a browser cannot run, e.g.
// because they open a TCP connection that only Node.js can.
import { detectDependencies } from './stackblitz.js';

/**
 * @param source the code of the block
 * @param env names of the variables to put in the `.env` file, comma separated
 * @param examples their values, by name (from the options of the course)
 * @param note a note shown under the steps (from the marker)
 */
export function localSteps(source, env, examples = {}, note = '') {
  const isModule = /^\s*(import\s[^(]|export\s)/m.test(source);
  const file = isModule ? 'index.mjs' : 'index.js';
  const deps = Object.keys(detectDependencies(source));
  const usesDotenv = /dotenv/.test(source);
  const names = env ? env.split(',').map((s) => s.trim()).filter(Boolean) : [];
  const lines = ['mkdir example && cd example', 'npm init -y'];
  if (deps.length) lines.push(`npm install ${deps.join(' ')}`);
  lines.push(`# save the code above as ${file}`);
  if (names.length) {
    lines.push('# put your values in a .env file');
    names.forEach((name, i) => lines.push(`echo '${name}=${examples[name] ?? '<value>'}' ${i ? '>>' : '>'} .env`));
  }
  lines.push(names.length && !usesDotenv ? `node --env-file=.env ${file}   # Node.js >= 20.6` : `node ${file}`);
  return { script: lines.join('\n'), notes: note ? [note] : [] };
}
