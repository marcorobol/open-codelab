// Options of a course site (index.d.ts has the reference), with their defaults,
// and the list of its lessons.

import fs from 'node:fs/promises';
import path from 'node:path';

/** Only gives types to the editor: it returns the options as they are. */
export function defineConfig(options) {
  return options;
}

/** Fills in what a course leaves out. */
export function resolveOptions(options = {}) {
  if (typeof options !== 'object' || options === null || Array.isArray(options)) {
    throw new Error('open-codelab: the options must be an object');
  }
  const repo = String(options.repo ?? '');
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new Error('open-codelab: set `repo` to "owner/repository" of the course on GitHub');
  }
  if (!options.title) throw new Error('open-codelab: set `title`, the title of the site');
  if (options.community) {
    const fb = options.community.firebase ?? {};
    for (const key of ['apiKey', 'authDomain', 'projectId']) {
      if (!fb[key]) {
        throw new Error(`open-codelab: community.firebase needs \`${key}\` (the config of your Firebase web app)`);
      }
    }
  }
  // GitHub Pages: one site per repository, at https://<owner>.github.io/<repository>
  const [owner, name] = repo.split('/');
  return {
    branch: 'main',
    author: '',
    lessons: '[0-9][0-9]-*',
    pages: [],
    footer: '',
    ...options,
    site: String(options.site ?? `https://${owner.toLowerCase()}.github.io`).replace(/\/+$/, ''),
    base: `/${String(options.base ?? `/${name}`).replace(/^\/+|\/+$/g, '')}`,
    home: { heading: 'Lessons', ...options.home },
    local: { hint: 'it cannot run in the browser', env: {}, ...options.local },
    community: options.community && {
      chat: true, qa: true, announcements: true, ...options.community,
    },
  };
}

/** `*` matches anything but "/", `?` one character; the rest is literal (but for `[…]`). */
export function matchGlob(pattern, name) {
  const re = [...pattern]
    .map((c) => (c === '*' ? '[^/]*' : c === '?' ? '[^/]' : c.replace(/[.+$^{}()|\\]/g, '\\$&')))
    .join('');
  return new RegExp(`^${re}$`).test(name);
}

const pad = (n) => String(Number(n)).padStart(2, '0');
const prettify = (s) => s.replace(/([a-z])(?=[A-Z][a-z])/g, '$1 ').replace('Git Hub', 'GitHub');

/**
 * Number and name of a lesson folder: "01-GitWorkflows" is lesson 01, "Git Workflows";
 * "lab1-DeliverooAPIs" is lesson 01, "DeliverooAPIs"; "labExtra" has no number.
 */
export function splitDir(dir) {
  const m = dir.match(/^(?:lab)?[_-]?(\d+)[-_ ]+(.*)$/i);
  return m
    ? { num: pad(m[1]), name: prettify(m[2]) }
    : { num: null, name: prettify(dir.replace(/^lab[_-]?/i, '')) };
}

/** A folder of the repository with its Marp deck (or plain `README.md`) in it. */
async function deckEntry(spec, root) {
  if (!spec.dir) throw new Error('open-codelab: a lesson needs a `dir`');
  const files = await fs.readdir(path.join(root, spec.dir)).catch(() => null);
  const readme = files?.find((f) => /^readme\.md$/i.test(f));
  if (!readme) throw new Error(`open-codelab: no README.md in ${spec.dir}/`);
  const { num, name } = splitDir(spec.dir);
  return {
    kind: 'deck',
    dir: spec.dir,
    readme,
    slug: (spec.slug ?? spec.dir).toLowerCase(),
    num: spec.num == null ? num : pad(spec.num),
    name: spec.label ?? name,
    section: spec.section,
  };
}

/** A Markdown file outside the lesson folders (e.g. a lesson with no deck). */
function pageEntry(spec) {
  if (!spec.file) throw new Error('open-codelab: a page needs a `file`');
  const stem = path.basename(spec.file).replace(/\.[^.]+$/, '');
  return {
    kind: 'page',
    file: spec.file,
    slug: spec.slug ?? stem.toLowerCase(),
    num: spec.num == null ? null : pad(spec.num),
    name: spec.name ?? prettify(stem),
    title: spec.title,
    section: spec.section,
  };
}

/** The lessons and pages of the course, in the order they get in the site (home, previous/next). */
export async function resolveEntries(config, root) {
  const dirs = (await fs.readdir(root, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name);
  const lessons = config.lessons ?? [];
  const entries = [];
  for (const spec of Array.isArray(lessons) ? lessons : [lessons]) {
    if (typeof spec === 'string') {
      const found = dirs.filter((d) => d === spec || matchGlob(spec, d)).sort();
      if (!found.length) throw new Error(`open-codelab: no folder of the repository matches the lesson "${spec}"`);
      for (const dir of found) entries.push(await deckEntry({ dir }, root));
    } else {
      entries.push(await deckEntry(spec, root));
    }
  }
  for (const spec of config.pages ?? []) entries.push(pageEntry(spec));
  const slugs = new Set();
  for (const e of entries) {
    if (config.settings && ['settings', 'setup'].includes(e.slug)) {
      throw new Error(`open-codelab: "${e.slug}" is reserved for course settings`);
    }
    if (slugs.has(e.slug)) throw new Error(`open-codelab: two lessons with the same address "${e.slug}"`);
    slugs.add(e.slug);
  }
  return entries;
}

/** What the sync needs: the options, the folders of the course, and its lessons. */
export async function createContext(options, siteDir) {
  const config = resolveOptions(options);
  siteDir = path.resolve(siteDir);
  // sources are relative to the root of the repository, the folder that contains the site
  const root = options.root ? path.resolve(path.dirname(siteDir), options.root) : path.dirname(siteDir);
  const environment = config.settings?.environment;
  let settingsEnvironment;
  if (environment) {
    const repository = await fs.realpath(root);
    const example = await fs.realpath(path.resolve(repository, environment.example));
    if (!example.startsWith(repository + path.sep) || path.basename(example) !== '.env.example') {
      throw new Error('open-codelab: settings.environment.example must point to a public .env.example inside the repository');
    }
    settingsEnvironment = {
      example: await fs.readFile(example, 'utf8'),
      storageKey: environment.browser && (environment.browser.storageKey ?? `open-codelab:${config.repo}:env`),
    };
  }
  return {
    config,
    settingsEnvironment,
    root,
    siteDir,
    docs: path.join(siteDir, 'src/content/docs'),
    slides: path.join(siteDir, 'public/slides'),
    isolatedPages: path.join(siteDir, 'src/generated/isolated-pages.json'),
    entries: await resolveEntries(config, root),
  };
}
