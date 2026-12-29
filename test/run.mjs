// Builds the site of a small test course with the package as it is in this
// folder (packed, installed and used like a course does), and checks what comes
// out of it: the pages, the slides, the runners of the code blocks, the options.
//
//   npm test            (add --keep to keep the folder of the test course)

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { matchGlob, resolveOptions, splitDir } from '../lib/config.mjs';

const run = promisify(execFile);
const PKG = fileURLToPath(new URL('..', import.meta.url));
const keep = process.argv.includes('--keep');
const checks = [];
const check = (what, fn) => checks.push([what, fn]);
const decode = (b64) => Buffer.from(b64, 'base64').toString();

/** The files of the test course, by path relative to its root. */
function course(tgz) {
  const deck = [
    '---', 'marp: true', 'theme: default', 'paginate: true', "header: 'Test deck'", "footer: 'Test'", 'style: |', '  section { font-size: 20px; }', '---', '',
    '<!-- _class: lead -->', '', '# First lesson', '', 'Subtitle', '', '---', '',
    '## A runnable block', '<!-- run: browser -->', '~~~javascript', "console.log('hello from the browser');", '~~~', '', '---', '',
    '## Local with env', '<!-- run: local env=API_URL,API_KEY note="Get a key first." -->', '~~~javascript', "import 'dotenv/config'", 'console.log(process.env.API_URL)', '~~~', '', '---', '',
    '## Git terminal', '<!-- run: git -->', '~~~bash', 'git init', 'git status', '~~~', '', '---', '',
    '## Standalone terminal', '<!-- run: git -->', '', '---', '',
    '## OpenAPI', '<!-- run: openapi -->', '~~~yaml', 'openapi: 3.0.0', "info: { title: T, version: '1' }", 'paths: {}', '~~~', '', '---', '',
    '## Visualizer', '<!-- run: gitviz command="git commit; git checkout -b feature" -->', '', '---', '',
    '## Node on StackBlitz with a file', '<!-- run: node files=extra/file.txt -->', '~~~javascript', "import { readFileSync } from 'fs';", "console.log(readFileSync('file.txt', 'utf8'));", '~~~', '', '---', '',
    '## Whole folder', '<!-- run: stackblitz path=01-First/project open=index.js start="node index.js" -->', '', '---', '',
    '## An HTML file', '<!-- run: browser file=01-First/hello.html -->', '', '---', '',
    '## Images', '![w:300](img/dot.svg) and ![h:120px](../logo.svg)', '', '---', '',
    '<!-- a commented-out slide', '', '## Not here', '-->', '', '---', '',
    '# Questions?', '',
  ].join('\n');
  return {
    '01-First/README.md': deck,
    '01-First/img/dot.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5"/></svg>\n',
    '01-First/hello.html': '<!doctype html><html><body><script src="hello.js"></script></body></html>\n',
    '01-First/hello.js': "console.log('from the html file');\n",
    '01-First/project/package.json': JSON.stringify({ name: 'project', scripts: { start: 'node index.js' } }, null, 2) + '\n',
    '01-First/project/index.js': "console.log('a whole folder');\n",
    'logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"/>',
    'extra/file.txt': 'a file sent to StackBlitz\n',
    'site/astro.config.mjs': "import { openCodelab } from 'open-codelab';\nimport course from './open-codelab.config.mjs';\n\nexport default openCodelab(course);\n",
    'site/open-codelab.config.mjs': [
      "import { defineConfig } from 'open-codelab';", '',
      'export default defineConfig({',
      "  repo: 'teacher/Course.js',",
      "  title: 'Course · Lab',",
      "  author: 'Teacher',",
      '  home: { title: "Course — Lab", tagline: "Slides that run.", start: "Start from lesson 01", content: "## More\\n\\nText after the cards." },',
      "  pages: [{ file: 'site/pages/02-notes.md', num: '02', name: 'Notes', section: 'Preliminary' }],",
      "  local: { hint: 'needs a server: it cannot run in the browser', env: { API_URL: 'http://localhost:3000', API_KEY: '<your key>' } },",
      '  community: { firebase: { apiKey: \'test-key\', authDomain: \'test.firebaseapp.com\', projectId: \'test-project\' } },',
      '  footer: \'University · <a href="https://example.com/license">CC BY 4.0</a>\',',
      '});', '',
    ].join('\n'),
    'site/pages/02-notes.md': '# Notes\n\nSome text.\n\n<!-- run: local -->\n~~~js\nconsole.log(1)\n~~~\n',
    'site/src/content.config.ts': "import { defineCollection } from 'astro:content';\nimport { docsLoader } from '@astrojs/starlight/loaders';\nimport { docsSchema } from '@astrojs/starlight/schema';\n\nexport const collections = {\n  docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),\n};\n",
    'site/package.json': JSON.stringify({
      name: 'course-site', private: true, type: 'module',
      scripts: { dev: 'astro dev', build: 'astro build', preview: 'astro preview' },
      dependencies: {
        '@astrojs/starlight': '^0.43.2', '@astrojs/svelte': '^9.0.1', astro: '^7.3.8',
        'open-codelab': `file:${tgz}`, svelte: '^5.59.2',
      },
    }, null, 2) + '\n',
  };
}

// ------------------------------------------------------------------ options

check('folder names give number and name of a lesson', () => {
  assert.deepEqual(splitDir('01-GitWorkflows'), { num: '01', name: 'Git Workflows' });
  assert.deepEqual(splitDir('12-GitHubActions'), { num: '12', name: 'GitHub Actions' });
  assert.deepEqual(splitDir('lab1-DeliverooAPIs'), { num: '01', name: 'DeliverooAPIs' });
  assert.deepEqual(splitDir('labExtra'), { num: null, name: 'Extra' });
});
check('lesson patterns', () => {
  assert.ok(matchGlob('[0-9][0-9]-*', '05-Javascript') && !matchGlob('[0-9][0-9]-*', 'lab1-x'));
  assert.ok(matchGlob('lab*', 'labExtra') && matchGlob('lab*', 'labs') && !matchGlob('lab?', 'labExtra'));
});
check('defaults: the GitHub Pages of the repository', () => {
  const o = resolveOptions({ repo: 'Teacher/Course.js', title: 'T', base: '/Course.js/', site: 'https://teacher.github.io/' });
  assert.equal(o.site, 'https://teacher.github.io');
  assert.equal(o.base, '/Course.js');
  assert.equal(resolveOptions({ repo: 'a/b', title: 'T' }).base, '/b');
  assert.equal(o.lessons, '[0-9][0-9]-*');
  assert.throws(() => resolveOptions({ title: 'T' }), /repo/);
  assert.throws(() => resolveOptions({ repo: 'a/b' }), /title/);
});
check('community: the Firebase config is required, the features default on', () => {
  const base = { repo: 'a/b', title: 'T' };
  assert.equal(resolveOptions(base).community, undefined);
  assert.throws(() => resolveOptions({ ...base, community: {} }), /community\.firebase/);
  assert.throws(() => resolveOptions({ ...base, community: { firebase: { apiKey: 'k' } } }), /authDomain/);
  const firebase = { apiKey: 'k', authDomain: 'a.firebaseapp.com', projectId: 'p' };
  assert.deepEqual(resolveOptions({ ...base, community: { firebase } }).community,
    { chat: true, qa: true, announcements: true, firebase });
  assert.equal(resolveOptions({ ...base, community: { firebase, chat: false } }).community.chat, false);
});

// ------------------------------------------------------------- the test site

let site;
let log = '';
let builtOk = false;
const built = () => assert.ok(builtOk, log.slice(-2000));
check('one box per slide, with its bar (an empty slide has none)', async () => {
  const deck = await read('src/content/docs/01-first.md');
  assert.equal((deck.match(/<div class="slide-bar" id="slide-\d+"/g) ?? []).length, 12);
  assert.match(deck, /id="slide-2" data-title="A runnable block"/);
  assert.match(deck, /id="slide-13" data-title="Questions\?"/);
  assert.doesNotMatch(deck, /data-title="Not here"/); // the commented-out slide is still a comment
  assert.match(deck, /<!-- a commented-out slide\n\n## Not here\n-->/);
});
check('the title of the deck is the title of the page; links to the slides and to the sources', async () => {
  const deck = await read('src/content/docs/01-first.md');
  assert.match(deck, /^title: "First lesson"$/m);
  assert.match(deck, /label: "01 · First"/);
  assert.match(deck, /<p class="deck-title">First lesson<\/p>/);
  assert.match(deck, /\[← All lessons\]\(\/Course\.js\/\) · \[Slides\]\(\/Course\.js\/slides\/01-First\/index\.html\) · \[Source on GitHub\]\(https:\/\/github\.com\/teacher\/Course\.js\/tree\/main\/01-First\)/);
  assert.match(deck, /editUrl: https:\/\/github\.com\/teacher\/Course\.js\/edit\/main\/01-First\/README\.md/);
  assert.match(deck, /href="\/Course\.js\/slides\/01-First\/index\.html#3"/);
  assert.match(deck, /https:\/\/github\.com\/teacher\/Course\.js\/blob\/main\/01-First\/README\.md\?plain=1#L\d+-L\d+"/);
});
check('Marp image sizes, and images from outside the folder', async () => {
  const deck = await read('src/content/docs/01-first.md');
  assert.match(deck, /<span class="mimg" style="width:calc\(300 \* 100cqw \/ 1140\)">!\[\]\(\.\/01-first\/img_dot\.svg\)<\/span>/);
  assert.match(deck, /<span class="mimg mimg-h" style="--h:calc\(120 \* 100cqw \/ 1140\)">!\[\]\(\.\/01-first\/up_logo\.svg\)<\/span>/);
  assert.ok(await read('src/content/docs/01-first/img_dot.svg'));
});
check('the runners', async () => {
  const deck = await read('src/content/docs/01-first.md');
  const divs = [...deck.matchAll(/<div class="runnable" [^>]*><\/div>/g)].map((m) => m[0]);
  // the attributes are HTML-escaped in the page (the components get them decoded)
  const attr = (d, name) => d.match(new RegExp(`data-${name}="([^"]*)"`))?.[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  assert.deepEqual(divs.map((d) => attr(d, 'run')), ['browser', 'local', 'git', 'git', 'openapi', 'gitviz', 'node', 'stackblitz', 'browser']);
  assert.equal(decode(attr(divs[0], 'code')), "console.log('hello from the browser');");
  assert.equal(attr(divs[0], 'title'), '01 · A runnable block');
  assert.equal(attr(divs[1], 'env'), 'API_URL,API_KEY');
  assert.equal(attr(divs[1], 'note'), 'Get a key first.');
  assert.equal(attr(divs[1], 'hint'), 'needs a server: it cannot run in the browser');
  assert.deepEqual(JSON.parse(attr(divs[1], 'env-example')), { API_URL: 'http://localhost:3000', API_KEY: '<your key>' });
  assert.equal(attr(divs[2], 'id'), '01-first-1');
  assert.equal(decode(attr(divs[2], 'code')), 'git init\ngit status');
  assert.equal(attr(divs[3], 'id'), '01-first-2');
  assert.equal(attr(divs[3], 'code'), undefined);
  assert.equal(attr(divs[3], 'title'), '01 · Standalone terminal');
  assert.equal(attr(divs[4], 'lang'), 'yaml');
  assert.equal(attr(divs[5], 'command'), 'git commit; git checkout -b feature');
  assert.deepEqual(JSON.parse(decode(attr(divs[6], 'files'))), { 'file.txt': 'a file sent to StackBlitz\n' });
  assert.deepEqual(Object.keys(JSON.parse(decode(attr(divs[7], 'files')))).sort(), ['index.js', 'package.json']);
  assert.equal(attr(divs[7], 'path'), '01-First/project');
  assert.equal(attr(divs[7], 'open'), 'index.js');
  assert.equal(attr(divs[7], 'start'), 'node index.js');
  assert.equal(attr(divs[8], 'path'), '01-First/hello.html');
  assert.equal(attr(divs[8], 'lang'), 'html');
  assert.match(decode(attr(divs[8], 'code')), /<script>\s*console\.log\('from the html file'\);\s*<\/script>/);
});
check('the HTML slides, with the images they show', async () => {
  assert.match(await read('public/slides/01-First/index.html'), /<section/);
  assert.ok(await read('public/slides/01-First/img/dot.svg'));
  assert.ok(await read('public/slides/logo.svg'));
  assert.equal(await read('public/slides/site/index.html'), null); // only decks are exported
});
check('a plain Markdown page: title, no slides, runners', async () => {
  const notes = await read('src/content/docs/02-notes.md');
  assert.match(notes, /^title: "Notes"$/m);
  assert.match(notes, /label: "02 · Notes"/);
  assert.match(notes, /editUrl: https:\/\/github\.com\/teacher\/Course\.js\/edit\/main\/site\/pages\/02-notes\.md/);
  assert.doesNotMatch(notes, /slide-bar|slide-page|deck-title/);
  assert.match(notes, /\[← All lessons\]\(\/Course\.js\/\) · \[Source on GitHub\]\(https:\/\/github\.com\/teacher\/Course\.js\/tree\/main\/site\/pages\)/);
  assert.match(notes, /data-run="local" data-lang="js"/);
});
check('the home page', async () => {
  const home = await read('src/content/docs/index.md');
  assert.match(home, /tagline: "Slides that run\."/);
  assert.match(home, /text: "Start from lesson 01"\n\s+link: "\/Course\.js\/01-first\/"/);
  assert.match(home, /<span class="lesson-num">01<\/span><span class="lesson-body"><span class="lesson-name">First<\/span><span class="lesson-title">First lesson<\/span><span class="lesson-tags"><span>runs in the browser<\/span><span>run locally<\/span><span>Git terminal<\/span><span>Swagger UI<\/span><span>Git visualizer<\/span><span>StackBlitz<\/span><\/span>/);
  assert.match(home, /<a class="lesson" href="\/Course\.js\/02-notes\/"><span class="lesson-num">02<\/span><span class="lesson-body"><span class="lesson-name">Notes<\/span><span class="lesson-title">Notes<\/span><span class="lesson-tags"><span>run locally<\/span>/);
  assert.match(home, /## More\n\nText after the cards\./);
});
check('the home page groups the lessons by section, in order of first appearance', async () => {
  const home = await read('src/content/docs/index.md');
  // the lessons with no section stay under the heading of the home page; the page of the section comes after
  assert.match(home, /## Lessons\n\n<div class="lessons"><a class="lesson" href="\/Course\.js\/01-first\/">[\s\S]*?<\/div>\n\n## Preliminary\n\n<div class="lessons"><a class="lesson" href="\/Course\.js\/02-notes\/">/);
  assert.equal((home.match(/^## /gm) || []).length, 4); // Lessons, Preliminary, Community, and "More" after the cards
});
check('the community pages, and the home page links to them', async () => {
  const home = await read('src/content/docs/index.md');
  assert.match(home, /## Community\n\n<div class="lessons"><a class="lesson" href="\/Course\.js\/chat\/">/);
  assert.match(home, /href="\/Course\.js\/questions\/"/);
  assert.match(home, /href="\/Course\.js\/announcements\/"/);
  assert.match(home, /href="\/Course\.js\/account\/"/);
  // each community page is a placeholder the community component is mounted on
  for (const [file, feature] of [['chat', 'chat'], ['questions', 'qa'], ['announcements', 'announcements'], ['account', 'account']]) {
    const page = await read(`src/content/docs/${file}.md`);
    assert.ok(page, `${file}.md is missing`);
    assert.match(page, new RegExp(`<div class="community-slot" data-community="${feature}"></div>`));
    assert.match(page, /editUrl: false/);
    assert.match(page, /tableOfContents: false/);
  }
});
check('the pages that embed StackBlitz are listed', async () => {
  assert.equal(await read('src/generated/isolated-pages.json'), '[\n  "01-first"\n]\n');
});
check('the built site', async () => {
  for (const file of ['index.html', '01-first/index.html', '02-notes/index.html', 'coi-sw.js', 'slides/01-First/index.html', 'slides/logo.svg',
    'chat/index.html', 'questions/index.html', 'announcements/index.html', 'account/index.html']) {
    assert.ok(await read(`dist/${file}`), `dist/${file} is missing`);
  }
  const page = await read('dist/01-first/index.html');
  assert.match(page, /01 · First/);
  assert.match(page, /© \d{4} Teacher · University · <a href="https:\/\/example\.com\/license">CC BY 4\.0<\/a> · <a href="https:\/\/github\.com\/teacher\/Course\.js"[^>]*>source on GitHub<\/a>/);
  assert.match(page, /data-run="stackblitz"/);
  assert.match(page, /navigator\.serviceWorker\.register\('\/Course\.js\/coi-sw\.js', \{ scope: '\/Course\.js\/01-first\/' \}\)/);
  // the community: the header links to the account, the chat page carries its placeholder
  assert.match(page, /href="\/Course\.js\/account\/"/);
  const chat = await read('dist/chat/index.html');
  assert.match(chat, /<div class="community-slot" data-community="chat"><\/div>/);
  const notes = await read('dist/02-notes/index.html');
  assert.match(notes, /<h1[^>]*>Notes<\/h1>/);
  assert.doesNotMatch(notes, /serviceWorker\.register/);
});
check('the command line generates the same pages', async () => {
  const before = await read('src/content/docs/01-first.md');
  await fs.rm(path.join(site, 'src/content/docs'), { recursive: true, force: true });
  const cli = await run(path.join(site, 'node_modules/.bin/open-codelab'), ['sync'], { cwd: site });
  assert.match(cli.stdout, /✓ 2 lessons/);
  assert.equal(await read('src/content/docs/01-first.md'), before);
});

const read = (file) => fs.readFile(path.join(site, file), 'utf8').catch(() => null);

// --------------------------------------------------------------------- main

let failed = 0;
try {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'open-codelab-test-'));
  const tgz = path.join(dir, 'open-codelab.tgz');
  const pack = await run('npm', ['pack', '--json', '--pack-destination', dir], { cwd: PKG });
  // npm 11 lists the packed packages, npm 12 indexes them by name
  const packed = JSON.parse(pack.stdout);
  await fs.rename(path.join(dir, (Array.isArray(packed) ? packed[0] : Object.values(packed)[0]).filename), tgz);
  for (const [file, content] of Object.entries(course(tgz))) {
    const target = path.join(dir, 'course', file);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content);
  }
  site = path.join(dir, 'course', 'site');
  const report = (what, e) => { failed++; console.log(`  ✗ ${what}\n${String(e.message).split('\n').map((l) => `      ${l.slice(0, 300)}`).join('\n')}`); };
  for (const [what, fn] of checks.slice(0, 3)) {
    try { fn(); console.log(`  ✓ ${what}`); } catch (e) { report(what, e); }
  }
  console.log('installing and building the site of the test course…');
  await run('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: site });
  try {
    const out = await run('npm', ['run', 'build'], { cwd: site });
    log = out.stdout + out.stderr;
    builtOk = true;
  } catch (e) {
    log = `${e.stdout ?? ''}\n${e.stderr ?? ''}`;
  }
  check('the site of the test course is built', built);
  for (const [what, fn] of checks.slice(3)) {
    try { await fn(); console.log(`  ✓ ${what}`); } catch (e) { report(what, e); }
  }
  if (failed && log) console.log(`\n--- build log (end)\n${log.slice(-3000)}`);
  console.log(failed ? `\n${failed} of ${checks.length} checks failed` : `\n${checks.length} checks passed`);
  if (keep) console.log(`test course in ${path.join(dir, 'course')}`);
  else await fs.rm(dir, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
} catch (e) {
  console.error(e);
  process.exit(1);
}
