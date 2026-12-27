// Converts the sources of a course (Marp decks, Markdown pages) into the pages
// of its site, and exports each deck as HTML slides. The sources stay the only
// thing to edit: everything written here is generated, and git-ignored by the course.
//
//   src/content/docs/<slug>.md         reading page, one per lesson
//   src/content/docs/<slug>/            its images
//   public/slides/<dir>/index.html      Marp HTML export (+ images)
//   public/coi-sw.js                    cross-origin isolation on GitHub Pages
//   src/generated/isolated-pages.json   pages that embed StackBlitz
//
// Code blocks become interactive when preceded by a marker comment,
// invisible to Marp:
//   <!-- run: browser -->                    JS/HTML in a sandboxed iframe
//   <!-- run: node files=05-Javascript/file.txt -->   single file on StackBlitz
//   <!-- run: stackblitz path=06-Express/myproject --> whole folder on StackBlitz (no code block)
//        options: open=file.js  start="jest someModule" (command run on load)
//   <!-- run: browser file=09-Frontend/Fetch/fetch.html --> a repo HTML file in the iframe (no code block)
//   <!-- run: openapi -->                    YAML rendered with Swagger UI (fragments get a minimal header)
//   <!-- run: local env=DB_URL -->           commands to run it on the user's machine
//        options: note="…" (a note shown under the commands)
//   <!-- run: git -->                         Git terminal (isomorphic-git); before a code block,
//                                            its command lines become "Run these commands"
//   <!-- run: gitviz command="git commit; git branch x" --> Learn Git Branching visualizer
// Paths are relative to the root of the repository.

import { execFile } from 'node:child_process';
import { watch } from 'node:fs';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const COI_SW = fileURLToPath(new URL('../public/coi-sw.js', import.meta.url));

const IMAGE_EXT = /\.(png|jpe?g|gif|svg|webp)$/i;
const SKIP_DIRS = new Set(['node_modules', '.git', 'tmp', 'dist', 'coverage']);
const SKIP_FILES = new Set(['.DS_Store', 'package-lock.json']);
const BINARY_EXT = /\.(png|jpe?g|gif|svg|webp|ico|pdf|zip|gz|woff2?|ttf|eot|mp4|mp3)$/i;
const MARP_IMAGE_KEYWORD =
  /^(bg|fit|contain|cover|auto|left|right|vertical|\d+%|(w|h|width|height|left|right):\S+|(blur|brightness|contrast|drop-shadow|grayscale|hue-rotate|invert|opacity|saturate|sepia)(:\S*)?)$/;
/** What the home page says about a lesson for each kind of runnable block it has. */
const BADGES = {
  browser: 'runs in the browser', openapi: 'Swagger UI', node: 'StackBlitz', stackblitz: 'StackBlitz',
  git: 'Git terminal', gitviz: 'Git visualizer', local: 'run locally',
};

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const exists = (p) => fs.access(p).then(() => true, () => false);
const warn = (...a) => console.warn('  ⚠', ...a);
// `log` is Astro's logger, or the console
const say = (log, level, msg) =>
  typeof log[level] === 'function' ? log[level](msg) : console[level === 'info' ? 'log' : level](msg);

async function walk(dir, rel = '') {
  const out = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name) || SKIP_FILES.has(e.name)) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...(await walk(path.join(dir, e.name), r)));
    else out.push(r);
  }
  return out;
}

/** Text files of a folder, for StackBlitz ({ "index.js": "..." }). */
async function projectFiles(root, relDir) {
  const files = {};
  for (const f of await walk(path.join(root, relDir))) {
    if (BINARY_EXT.test(f)) { warn(`${relDir}/${f}: binary file not sent to StackBlitz`); continue; }
    const content = await fs.readFile(path.join(root, relDir, f), 'utf8');
    if (content.length > 200_000) { warn(`${relDir}/${f}: too large, skipped`); continue; }
    files[f] = content;
  }
  return files;
}

function parseMarker(spec) {
  const type = spec.trim().split(/\s+/)[0];
  const opts = {};
  for (const [, k, q, v] of spec.matchAll(/(\w+)=(?:"([^"]*)"|(\S+))/g)) opts[k] = q ?? v;
  return { type, opts };
}

/** A repo HTML file with its local <script src> / stylesheet links inlined. */
async function inlinedHtml(root, relFile) {
  const dir = path.dirname(path.join(root, relFile));
  let html = await fs.readFile(path.join(root, relFile), 'utf8');
  const local = (u) => !/^(https?:)?\/\//.test(u);
  for (const m of [...html.matchAll(/<script\s+src="([^"]+)"\s*><\/script>/g)]) {
    if (!local(m[1])) continue;
    const js = await fs.readFile(path.join(dir, m[1]), 'utf8');
    html = html.replace(m[0], () => `<script>\n${js}\n</script>`);
  }
  for (const m of [...html.matchAll(/<link\s+rel="stylesheet"\s+href="([^"]+)"\s*\/?>/g)]) {
    if (!local(m[1])) continue;
    const css = await fs.readFile(path.join(dir, m[1]), 'utf8');
    html = html.replace(m[0], () => `<style>\n${css}\n</style>`);
  }
  return html;
}

function runnableDiv(attrs) {
  const a = Object.entries(attrs)
    .filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => `data-${k}="${String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}"`)
    .join(' ');
  return `<div class="runnable" ${a}></div>`;
}

/** A `local` block: the values suggested for the `.env` file, the note and the hint of the bar. */
function localAttrs(config, opts) {
  const names = (opts.env ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const examples = Object.fromEntries(names.filter((n) => config.local.env[n]).map((n) => [n, config.local.env[n]]));
  return {
    note: opts.note,
    hint: config.local.hint,
    'env-example': Object.keys(examples).length ? JSON.stringify(examples) : undefined,
  };
}

/**
 * Marp image sizes (`w:400`, `h:300px`, `width:50%`, `bg 88%`…) as a size on the site,
 * proportional to the slide: on a 1280px slide the content is about 1140px wide, so
 * 400px become 400/1140 of the slide box width (cqw units, see styles/custom.css).
 * The Markdown image stays as it is (Astro optimises it), wrapped in a sized span.
 */
function sizeImage(tokens, md) {
  const slide = (v) => {
    const [, n, unit] = v.match(/^([\d.]+)(px|%)?$/) ?? [];
    if (!n) return null;
    return unit === '%' ? `${n}%` : `calc(${n} * 100cqw / 1140)`;
  };
  let width = null;
  let height = null;
  for (const t of tokens) {
    const kv = t.match(/^(w|width|h|height):(.+)$/);
    if (kv) {
      if (kv[1][0] === 'w') width = slide(kv[2]);
      else height = slide(kv[2]);
    } else if (/^\d+%$/.test(t) && tokens.includes('bg')) width = t; // bg 88%
  }
  if (height) return `<span class="mimg mimg-h" style="--h:${height}">${md}</span>`;
  if (width) return `<span class="mimg" style="width:${width}">${md}</span>`;
  return md;
}

const attr = (t) => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A line of Markdown as short plain text (for slide titles in the timeline). */
function plainText(line) {
  const t = line
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')          // images
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')        // links
    .replace(/<[^>]+>/g, '')                       // html
    .replace(/^\s*(>\s*)*([-*+]|\d+\.)?\s*/, '')   // quote / list markers
    .replace(/[*_`]/g, '')
    .trim();
  return t.length > 60 ? t.slice(0, 57).trimEnd() + '…' : t;
}

const cleanHeading = (s) => s.replace(/[*_`]/g, '').replace(/<[^>]+>/g, '').trim();

/** A Marp deck starts with a front matter that turns Marp on; any other Markdown is a plain page. */
const isDeck = (source) => /^---\r?\n[\s\S]*?^marp:\s*true\s*$/m.test(source);

/**
 * Converts one lesson: a Marp deck, where each slide becomes a box
 * (<div class="slide-page">, one screen tall) with its bar, or a plain Markdown page.
 * Returns the page title, its body and whether it embeds StackBlitz.
 */
async function convertSource(ctx, entry, source, outDir) {
  const { config } = ctx;
  const { repo, branch, base } = config;
  const asDeck = isDeck(source);
  const sourceRel = entry.dir ? `${entry.dir}/${entry.readme}` : entry.file;
  const dirName = entry.dir ?? path.dirname(entry.file);
  const srcDir = path.dirname(path.join(ctx.root, sourceRel));
  const readme = entry.readme ?? path.basename(entry.file);
  // what the runners and the terminals are titled with: lesson number · last heading
  const tag = (s) => (entry.num ? `${entry.num} · ${s}` : s);
  const links = [`← All lessons`, `Slides`, `Source on GitHub`];
  const linkUrls = [`${base}/`, asDeck ? `${base}/slides/${dirName}/index.html` : null, `https://github.com/${repo}/tree/${branch}/${dirName}`];
  const homeLinks = () => links.map((text, i) => linkUrls[i] && `[${text}](${linkUrls[i]})`).filter(Boolean).join(' · ');

  // drop the front matter
  let body = source.replace(/\r\n/g, '\n');
  let offset = 0; // lines of front matter, to map page lines back to the .md file
  if (body.startsWith('---')) {
    const end = body.indexOf('\n---', 3);
    if (end > 0) {
      const cut = body.indexOf('\n', end + 1) + 1;
      offset = body.slice(0, cut).split('\n').length - 1;
      body = body.slice(cut);
    }
  }
  // one per slide: number, link to the HTML slide, link to its lines on GitHub
  const slides = asDeck ? [{ outIdx: 0, start: offset + 1, content: false }] : null;
  const blob = `https://github.com/${repo}/blob/${branch}/${sourceRel}`;

  const lines = body.split('\n');
  const out = [];
  let title = entry.title ?? null;
  let lastHeading = '';
  let fence = null;          // { char, len, lang, start, run }
  let inComment = false;
  let pendingRun = null;
  let gitTerminals = 0;
  // each Git terminal keeps its own repository in the browser (IndexedDB), named by this id
  const gitTerminal = (extra = {}) => runnableDiv({ run: 'git', id: `${entry.slug}-${++gitTerminals}`, title: tag(lastHeading), ...extra });
  const copied = new Map();

  const rewriteImages = async (line) => {
    const re = /!\[([^\]]*)\]\(([^)\s]+)((?:\s+"[^"]*")?)\)/g;
    let result = '';
    let last = 0;
    for (const m of line.matchAll(re)) {
      result += line.slice(last, m.index);
      last = m.index + m[0].length;
      const tokens = m[1].split(/\s+/).filter(Boolean);
      const alt = tokens.filter((t) => !MARP_IMAGE_KEYWORD.test(t)).join(' ');
      const sized = (md) => sizeImage(tokens, md);
      const url = m[2];
      if (/^(https?:)?\/\//.test(url) || url.startsWith('data:')) { result += sized(`![${alt}](${url})`); continue; }
      const abs = path.resolve(srcDir, decodeURI(url));
      if (!(await exists(abs))) { warn(`${dirName}: missing image ${url}`); continue; }
      let name = copied.get(abs);
      if (!name) {
        name = path.relative(srcDir, abs).replace(/\.\.\//g, 'up_').replace(/[\/\s]/g, '_');
        await fs.copyFile(abs, path.join(outDir, name));
        copied.set(abs, name);
      }
      result += sized(`![${alt}](./${path.basename(outDir)}/${encodeURI(name)})`);
    }
    return result + line.slice(last);
  };

  // a page whose title comes from the options starts with the links (a deck puts them in its first slide)
  if (!asDeck && title) out.push(homeLinks(), '');

  for (const [i, line] of lines.entries()) {
    const srcLine = offset + i + 1;
    // a comment (also one that opens here and closes later) is not something to show
    if (slides && !fence && !inComment && line.trim() && !/^-{3,}\s*$/.test(line) && !/^\s*<!--/.test(line)) {
      const slide = slides[slides.length - 1];
      slide.content = true;
      slide.firstLine ??= srcLine; // where the "open in VS Code" link lands
      // fallback title for the timeline: the first line of text of a slide without headings
      if (!slide.text && !/^\s*(#|`{3}|~{3}|<)/.test(line)) slide.text = plainText(line);
    }
    // ---- inside a code fence
    if (fence) {
      const t = line.replace(/^\s*(>\s?)*/, '').trim(); // fences may sit in a blockquote
      const closes = t.length >= fence.len && t === fence.char.repeat(t.length);
      if (!closes) {
        // Marp trick: spaces and an empty `//` at the end of a line widen the block so that
        // Marp shrinks its font; on the site it only adds horizontal scrolling
        const clean = line.replace(/\s{4,}\/\/\s*$/, '').replace(/^(\s*>)\s*\/\/\s*$/, '$1');
        fence.code.push(clean);
        out.push(clean);
        continue;
      }
      out.push(line);
      if (fence.run) {
        const { type, opts } = fence.run;
        const code = fence.code.join('\n');
        if (type === 'git') { out.push('', gitTerminal({ code: b64(code) }), ''); fence = null; continue; }
        const attrs = { run: type, lang: fence.lang, code: b64(code), title: tag(lastHeading), env: opts.env };
        if (type === 'local') Object.assign(attrs, localAttrs(config, opts));
        if (opts.files) {
          const extra = {};
          for (const f of opts.files.split(',')) extra[path.basename(f)] = await fs.readFile(path.join(ctx.root, f), 'utf8');
          attrs.files = b64(JSON.stringify(extra));
        }
        // blank line after: an HTML block would otherwise swallow the next line (e.g. a `>` quote)
        out.push('', runnableDiv(attrs), '');
      }
      fence = null;
      continue;
    }

    // ---- inside a multi-line HTML comment
    if (inComment) { out.push(line); if (line.includes('-->')) inComment = false; continue; }

    const marker = line.match(/^\s*<!--\s*run:\s*(.*?)\s*-->\s*$/);
    if (marker) {
      const m = parseMarker(marker[1]);
      if (m.type === 'gitviz') {
        // Learn Git Branching, with optional commands to set up the graph
        out.push('', runnableDiv({ run: 'gitviz', title: tag(lastHeading), command: m.opts.command }), '');
      } else if (m.type === 'stackblitz') {
        if (!m.opts.path) { warn(`${dirName}: stackblitz marker without path=`); continue; }
        const files = await projectFiles(ctx.root, m.opts.path);
        out.push('', runnableDiv({
          run: 'stackblitz', title: tag(m.opts.path.split('/').pop()),
          path: m.opts.path, open: m.opts.open, start: m.opts.start, files: b64(JSON.stringify(files)),
        }), '');
      } else if (m.type === 'browser' && m.opts.file) {
        const ext = path.extname(m.opts.file).slice(1);
        const code = ext === 'html' ? await inlinedHtml(ctx.root, m.opts.file) : await fs.readFile(path.join(ctx.root, m.opts.file), 'utf8');
        out.push('', runnableDiv({
          run: 'browser', lang: ext === 'js' ? 'javascript' : ext, code: b64(code),
          title: tag(path.basename(m.opts.file)), path: m.opts.file,
        }), '');
      } else {
        pendingRun = m;
      }
      continue;
    }

    // fences may also open in a blockquote ("> ```") or in a list item ("3. ```")
    const fenceOpen = line.match(/^\s*(?:>\s?)*(?:(?:\d+\.|[-*+])\s+)?(`{3,}|~{3,})\s*([\w+-]*)/);
    if (fenceOpen) {
      fence = { char: fenceOpen[1][0], len: fenceOpen[1].length, lang: fenceOpen[2] || 'text', code: [], run: pendingRun };
      pendingRun = null;
      out.push(line);
      continue;
    }
    if (pendingRun && line.trim()) {
      // a Git terminal can stand alone; other runners need a code block
      if (pendingRun.type === 'git') out.push('', gitTerminal(), '');
      else warn(`${dirName}: run marker not followed by a code block`);
      pendingRun = null;
    }

    if (line.includes('<!--') && !line.slice(line.indexOf('<!--')).includes('-->')) {
      inComment = true; out.push(line); continue;
    }
    if (/^\s*<style\b[^>]*>.*<\/style>\s*$/.test(line)) continue; // Marp per-slide styles

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const text = cleanHeading(heading[2]);
      // the first `#` is the title of the lesson: the page has it, the body gets the links
      if (!title && heading[1] === '#') {
        title = text;
        // shown inside the first slide box (Starlight's page title is hidden on lessons)
        if (asDeck) out.push(`<p class="deck-title">${attr(text)}</p>`, '');
        out.push(homeLinks(), '');
        continue;
      }
      if (asDeck) {
        // title slide: author, course… are layout, not sections: bold text, out of the table of contents
        if (slides.length === 1) { out.push(`**${heading[2].replace(/\*\*/g, '')}**`); continue; }
        // from here on the headings name the sections (and the runners, see `tag`)
        lastHeading = text;
        const slide = slides[slides.length - 1];
        if (!slide.title) { slide.title = text; slide.level = Math.min(heading[1].length, 3); }
        // one level down: the title of the deck is the `#` of the page
        out.push((heading[1].length < 6 ? '#' : '') + line);
      } else {
        lastHeading = text;
        out.push(line);
      }
      continue;
    }

    if (slides && /^-{3,}\s*$/.test(line)) {
      if (out.length && out[out.length - 1].trim() !== '') out.push('');
      out.push('---');
      slides[slides.length - 1].end = srcLine - 1;
      slides.push({ outIdx: out.length, start: srcLine + 1, content: false });
      continue;
    }

    out.push(line.includes('![') ? await rewriteImages(line) : line);
  }

  const page = out.join('\n');
  if (!asDeck) return { title: title ?? entry.name, body: page, isolated: /data-run="(node|stackblitz)"/.test(page) };

  slides[slides.length - 1].end = offset + lines.length;

  // outline level of each slide (1 = `#`, 2 = `##`, 3 = deeper), as in a table of contents;
  // the title slide is 1, slides without headings stay at the level of the previous one
  let level = 1;
  // a level is never more than one below the previous slide (a `###` right after a `#`
  // becomes 2), so that the timeline draws a tree without gaps
  slides.forEach((sl, k) => { sl.level = k === 0 ? 1 : Math.min(sl.level ?? level, level + 1); level = sl.level; });

  // Each slide becomes a box starting with its bar; the `---` separators become
  // the closing tags. Inserted from the last slide, so that earlier indexes stay valid.
  const hasContentBefore = (k) => slides.slice(0, k).some((sl) => sl.content);
  if (slides.some((sl) => sl.content)) out.push('', '</div>');
  for (let n = slides.length; n >= 1; n--) {
    const { outIdx, start, end, content } = slides[n - 1];
    if (n > 1) {
      if (out[outIdx - 1] !== '---') throw new Error(`${dirName}: slide ${n} does not start after a separator`);
      // closes the previous box; an empty slide has no box of its own
      out[outIdx - 1] = content && hasContentBefore(n - 1) ? '</div>' : '';
    }
    // slide 1 is the title slide: its title is the deck title
    const slideTitle = (n === 1 && title) || slides[n - 1].title || slides[n - 1].text || 'Image';
    if (!content) continue; // empty slide (e.g. a commented-out one)
    const bar =
      `<div class="slide-bar" id="slide-${n}" data-title="${attr(slideTitle)}" data-level="${slides[n - 1].level}" data-src="${sourceRel}" data-line="${slides[n - 1].firstLine ?? start}"><span>Slide ${n}</span>` +
      `<a href="${base}/slides/${dirName}/index.html#${n}">view slide</a>` +
      `<a href="${blob}?plain=1#L${start}-L${Math.max(start, end)}" title="Lines ${start}–${end} of ${sourceRel}: use the pencil icon on GitHub to edit">edit on GitHub ↗</a></div>`;
    out.splice(outIdx, 0, '', `<div class="slide-page">`, '', bar, '');
  }

  const bodyOut = out.join('\n');
  return { title: title ?? dirName, body: bodyOut, isolated: /data-run="(node|stackblitz)"/.test(bodyOut) };
}

/** `@marp-team/marp-cli`, installed with the site or with this package. */
function findMarpCli(ctx) {
  for (const from of [path.join(ctx.siteDir, 'package.json'), new URL('../package.json', import.meta.url)]) {
    try { return createRequire(from).resolve('@marp-team/marp-cli/marp-cli.js'); } catch { /* try the next */ }
  }
  return null;
}

/** The deck as self-contained HTML slides (public/slides/<dir>/index.html), with the images it uses. */
async function exportSlides(ctx, entry, source) {
  const deckDir = path.join(ctx.root, entry.dir);
  const outDir = path.join(ctx.slides, entry.dir);
  await fs.mkdir(outDir, { recursive: true });
  const copy = async (abs, dest) => {
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.copyFile(abs, dest);
  };
  // the images of the folder (some are only referenced by the CSS)…
  for (const f of await walk(deckDir)) {
    if (!IMAGE_EXT.test(f)) continue;
    await copy(path.join(deckDir, f), path.join(outDir, f));
  }
  // …and those outside it that the deck shows (e.g. ../logo.png): same path, from the root of the repository
  for (const [, url] of source.matchAll(/!\[[^\]]*\]\(([^)\s]+)/g)) {
    if (/^(https?:)?\/\/|^data:|^\//.test(url)) continue;
    const abs = path.resolve(deckDir, decodeURI(url));
    const rel = path.relative(ctx.root, abs);
    if (rel.startsWith('..') || !IMAGE_EXT.test(abs) || !(await exists(abs))) continue;
    if (!rel.startsWith(`${entry.dir}/`)) await copy(abs, path.join(ctx.slides, rel));
  }
  const marp = (ctx.marpCli ??= findMarpCli(ctx));
  if (!marp) throw new Error('@marp-team/marp-cli is not installed');
  await run(process.execPath, [marp, '--no-stdin', path.join(deckDir, entry.readme), '-o', path.join(outDir, 'index.html')]);
}

/**
 * Inline <head> script for the pages with StackBlitz embeds. Where the server
 * sends no isolation headers (GitHub Pages), it registers coi-sw.js, scoped to
 * this page only, and reloads once so the page comes from it. Nothing happens
 * in `astro dev`, which sends the headers itself.
 */
function isolationScript(ctx, slug) {
  const { base } = ctx.config;
  return [
    `if (!self.crossOriginIsolated && self.isSecureContext && 'serviceWorker' in navigator) {`,
    `  const key = 'coi-reload:' + location.pathname;`,
    `  navigator.serviceWorker.register('${base}/coi-sw.js', { scope: '${base}/${slug}/' }).then(() => navigator.serviceWorker.ready).then(() => {`,
    // already served by the worker but still not isolated: the browser lacks support, don't loop
    `    if (!sessionStorage.getItem(key)) { sessionStorage.setItem(key, '1'); location.reload(); }`,
    `  }).catch(() => {});`,
    `}`,
  ].join('\n');
}

/** Converts one lesson: its reading page, its images, and the HTML export of its slides. */
async function syncEntry(ctx, entry) {
  const { config } = ctx;
  const sourceRel = entry.dir ? `${entry.dir}/${entry.readme}` : entry.file;
  const source = await fs.readFile(path.join(ctx.root, sourceRel), 'utf8');
  const outDir = path.join(ctx.docs, entry.slug);
  await fs.rm(outDir, { recursive: true, force: true });
  await fs.mkdir(outDir, { recursive: true });
  const { title, body, isolated } = await convertSource(ctx, entry, source, outDir);
  const page = [
    '---',
    `title: ${JSON.stringify(title)}`,
    'sidebar:',
    `  order: ${entry.num ? Number(entry.num) : 1000}`,
    `  label: ${JSON.stringify(`${entry.num ? `${entry.num} · ` : ''}${entry.name}`)}`,
    `editUrl: https://github.com/${config.repo}/edit/${config.branch}/${sourceRel}`,
    ...(isolated ? ['head:', '  - tag: script', `    content: ${JSON.stringify(isolationScript(ctx, entry.slug))}`] : []),
    '---',
    '',
    body,
  ].join('\n');
  await fs.writeFile(path.join(ctx.docs, `${entry.slug}.md`), page);
  if (entry.dir && isDeck(source)) {
    await exportSlides(ctx, entry, source).catch((e) => warn(`${entry.dir}: slide export failed: ${e.message}`));
  }
  return { slug: entry.slug, num: entry.num, name: entry.name, title, section: entry.section };
}

/** The home page: one card per lesson, and the list of the pages that embed StackBlitz. */
async function writeIndex(ctx, chapters) {
  const { config } = ctx;
  const { repo, base, home } = config;
  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  // the cards by section (the title of the group), in order of first appearance; lessons with no section
  // go under the heading of the home page
  const groups = new Map();
  const isolated = [];
  for (const c of chapters) {
    const page = await fs.readFile(path.join(ctx.docs, `${c.slug}.md`), 'utf8');
    const runs = [...new Set([...page.matchAll(/data-run="([a-z]+)"/g)].map((m) => m[1]))];
    // pages embedding StackBlitz need cross-origin isolation headers (see index.js)
    if (runs.some((r) => r === 'node' || r === 'stackblitz')) isolated.push(c.slug);
    const kinds = [...new Set(runs.map((r) => BADGES[r]).filter(Boolean))];
    const key = c.section ?? home.heading;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(
      `<a class="lesson" href="${base}/${c.slug}/">` +
        (c.num ? `<span class="lesson-num">${esc(c.num)}</span>` : '') +
        `<span class="lesson-body"><span class="lesson-name">${esc(c.name)}</span><span class="lesson-title">${esc(c.title)}</span>` +
        (kinds.length ? `<span class="lesson-tags">${kinds.map((k) => `<span>${esc(k)}</span>`).join('')}</span>` : '') +
        '</span></a>',
    );
  }
  // the home page is the only way to pick a lesson (pages have no left sidebar, see route-data.js)
  const first = chapters[0];
  const actions = [
    { text: home.start ?? (first?.num ? `Start from lesson ${first.num}` : `Start from ${first?.name ?? 'the first lesson'}`), link: `${base}/${first?.slug ?? ''}/`, icon: 'right-arrow' },
    { text: 'Source on GitHub', link: `https://github.com/${repo}`, icon: 'external', variant: 'minimal' },
    ...(home.actions ?? []),
  ];
  let content = '';
  if (home.content) {
    content = /\.md$/i.test(home.content) ? await fs.readFile(path.resolve(ctx.root, home.content), 'utf8') : home.content;
  }
  // the community pages, when the course enables them
  const communityCard = (slug, name, title) =>
    `<a class="lesson" href="${base}/${slug}/"><span class="lesson-body"><span class="lesson-name">${esc(name)}</span><span class="lesson-title">${esc(title)}</span></span></a>`;
  const communityLinks = config.community ? [
    config.community.chat && communityCard('chat', 'Chat', 'Talk with your course mates'),
    config.community.qa && communityCard('questions', 'Questions', 'Ask and answer'),
    config.community.announcements && communityCard('announcements', 'Announcements', 'News from the teachers'),
    communityCard('account', 'Account', 'Enrol and sign in'),
  ].filter(Boolean) : [];
  const title = home.title ?? config.title;
  const index = [
    '---',
    `title: ${JSON.stringify(title)}`,
    'template: splash',
    'hero:',
    `  title: ${JSON.stringify(title)}`,
    ...(home.tagline ? [`  tagline: ${JSON.stringify(home.tagline)}`] : []),
    '  actions:',
    ...actions.map((a) => `    - ${Object.entries(a).map(([k, v]) => `${k}: ${k === 'icon' ? v : JSON.stringify(v)}`).join('\n      ')}`),
    'sidebar:',
    '  order: -1',
    '  label: Home',
    '---',
    '',
    // an empty course keeps the heading of the lessons, as before
    ...(groups.size ? [...groups] : [[home.heading, []]]).flatMap(([title, group]) => [
      `## ${title}`,
      '',
      `<div class="lessons">${group.join('')}</div>`,
      '',
    ]),
    ...(communityLinks.length ? ['## Community', '', `<div class="lessons">${communityLinks.join('')}</div>`, ''] : []),
    ...(content.trim() ? [content.trim(), ''] : []),
  ].join('\n');
  await fs.writeFile(path.join(ctx.docs, 'index.md'), index);

  await fs.mkdir(path.dirname(ctx.isolatedPages), { recursive: true });
  await fs.writeFile(ctx.isolatedPages, JSON.stringify(isolated, null, 2) + '\n');
}

/** Generates everything the site is made of; returns the lessons, in the order of the site. */
export async function syncAll(ctx, log = console) {
  await fs.rm(ctx.docs, { recursive: true, force: true });
  await fs.rm(ctx.slides, { recursive: true, force: true });
  await fs.mkdir(ctx.docs, { recursive: true });
  await fs.mkdir(ctx.slides, { recursive: true });
  // cross-origin isolation on GitHub Pages (see isolationScript)
  await fs.mkdir(path.join(ctx.siteDir, 'public'), { recursive: true });
  await fs.copyFile(COI_SW, path.join(ctx.siteDir, 'public/coi-sw.js'));

  // Promise.all keeps the order of the lessons, whatever finishes first
  ctx.chapters = await Promise.all(
    ctx.entries.map(async (entry) => {
      const chapter = await syncEntry(ctx, entry);
      say(log, 'info', `✓ ${entry.dir ?? entry.file}`);
      return chapter;
    }),
  );
  await writeIndex(ctx, ctx.chapters);
  if (ctx.config.settings) {
    await fs.writeFile(path.join(ctx.docs, 'settings.md'), `---\ntitle: Settings\n---\n\n${ctx.config.settings.content?.trim() ?? ''}\n`);
  }
  if (ctx.config.community) await writeCommunity(ctx);
  say(log, 'info', `✓ ${ctx.chapters.length} lessons in src/content/docs/, slides in public/slides/`);
  return ctx.chapters;
}

/**
 * The community pages (enrollment/account, chat, questions, announcements): each is a
 * Starlight page whose content is just the placeholder MarkdownContent.astro mounts the
 * community component on. Written only when the course enables `community`.
 */
async function writeCommunity(ctx) {
  const { community } = ctx.config;
  const page = (title, feature) => [
    '---',
    `title: ${JSON.stringify(title)}`,
    'editUrl: false',
    'tableOfContents: false',
    '---',
    '',
    `<div class="community-slot" data-community="${feature}"></div>`,
    '',
  ].join('\n');
  const pages = [];
  if (community.chat) pages.push(['chat', 'Chat', 'chat']);
  if (community.qa) pages.push(['questions', 'Questions', 'qa']);
  if (community.announcements) pages.push(['announcements', 'Announcements', 'announcements']);
  pages.push(['account', 'Account', 'account']); // the hub to sign in and enrol, always present
  for (const [slug, title, feature] of pages) {
    await fs.writeFile(path.join(ctx.docs, `${slug}.md`), page(title, feature));
  }
}

/**
 * Used by `astro dev`: re-syncs a lesson when a file of its folder changes (the
 * deck, its images, or the example files that its markers embed), and the home
 * page when its content does. Returns a function that stops watching.
 */
export function watchSources(ctx, log = console) {
  const pending = new Map();
  const site = path.relative(ctx.root, ctx.siteDir).split(path.sep).join('/');
  const homeContent = ctx.config.home.content?.match(/\.md$/i) ? ctx.config.home.content : null;
  // inside the folder of the site, only what is written by hand is watched
  const written = new Set([...ctx.entries.filter((e) => !e.dir).map((e) => e.file), homeContent].filter(Boolean));
  const isGenerated = (file) => !!site && (file === site || (file.startsWith(`${site}/`) && !written.has(file)));
  const entryOf = (file) =>
    ctx.entries.find((e) => (e.dir ? file === e.dir || file.startsWith(`${e.dir}/`) : file === e.file));
  const rebuild = (key, what) => {
    clearTimeout(pending.get(key));
    pending.set(key, setTimeout(async () => {
      pending.delete(key);
      try {
        if (what) {
          const chapter = await syncEntry(ctx, what);
          ctx.chapters[ctx.chapters.findIndex((c) => c.slug === chapter.slug)] = chapter;
          log.info(`re-synced ${what.dir ?? what.file}`);
        }
        await writeIndex(ctx, ctx.chapters);
      } catch (e) {
        log.error(`sync of ${what?.dir ?? what?.file ?? 'the home page'} failed: ${e.message}`);
      }
    }, 300));
  };
  const watcher = watch(ctx.root, { recursive: true }, (_event, file) => {
    if (!file) return;
    const rel = file.split(path.sep).join('/');
    // only what is written by hand is watched inside the folder of the site
    if (isGenerated(rel)) return;
    if (rel.split('/').some((p) => SKIP_DIRS.has(p)) || /\.pdf$/i.test(rel)) return;
    const entry = entryOf(rel);
    if (entry) rebuild(entry, entry);
    else if (homeContent && rel === homeContent) rebuild('home', null);
  });
  return () => watcher.close();
}
