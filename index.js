// open-codelab: the site of a course, generated from its Marp decks and its
// Markdown pages. It is an Astro configuration, with Starlight and Svelte:
//
//   // astro.config.mjs
//   import { openCodelab } from 'open-codelab';
//   export default openCodelab({ repo: 'owner/repository', title: '…', lessons: […] });
//
// The integration generates the pages before `astro dev` and `astro build` look
// at them (lib/sync.mjs), and keeps them up to date while `astro dev` runs.

import starlight from '@astrojs/starlight';
import svelte from '@astrojs/svelte';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createContext, resolveOptions } from './lib/config.mjs';
import { syncAll, watchSources } from './lib/sync.mjs';
import { editorTypes } from './lib/editor-types.mjs';

export { defineConfig } from './lib/config.mjs';

/** What the components need to know about the course, as an importable module. */
const COURSE = 'virtual:open-codelab/course';

function courseModule(data) {
  return {
    name: 'open-codelab:course',
    resolveId: (id) => (id === COURSE ? id : undefined),
    load: (id) => (id === COURSE ? `export default ${JSON.stringify(data)}` : undefined),
  };
}

/**
 * In `astro dev`, sends the cross-origin isolation headers, required by embedded
 * StackBlitz (WebContainers) projects, only to the pages that have them (listed
 * by the sync): on the other pages they would block cross-origin iframes such
 * as Learn Git Branching.
 */
function isolationHeaders(ctx) {
  const headers = {
    // `credentialless` (not `require-corp`) keeps CDN scripts and images loading
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'credentialless',
  };
  const { base } = ctx.config;
  // the address may come with or without the base path of the site, depending on
  // which middlewares ran before this one
  const pathOf = (url) => (url.startsWith(`${base}/`) ? url.slice(base.length) : url);
  const middleware = (req, res, next) => {
    let slugs = [];
    try { slugs = JSON.parse(fs.readFileSync(ctx.isolatedPages, 'utf8')); } catch { /* not synced yet */ }
    const url = pathOf(req.url ?? '');
    if (slugs.some((s) => url === `/${s}` || url.startsWith(`/${s}/`)) ||
        url.split('?')[0].endsWith('/open-codelab/editor/language.worker.js')) {
      for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    }
    next();
  };
  return {
    name: 'open-codelab:isolation-headers',
    configureServer: (server) => { server.middlewares.use(middleware); },
  };
}

/**
 * The Astro configuration of the site of a course (options: index.d.ts). Add
 * other Astro options by spreading it: `defineConfig({ ...openCodelab(opts), … })`.
 */
export function openCodelab(options) {
  const config = resolveOptions(options);
  const { repo, author } = config;
  let ctx; // the folders of the course and its lessons, read once at startup
  let unwatch;

  return {
    site: config.site,
    base: config.base,
    ...(config.settings ? { redirects: { '/setup': `${config.base.replace(/\/$/, '')}/settings/` } } : {}),
    integrations: [
      starlight({
        title: config.title,
        customCss: ['open-codelab/styles/custom.css'],
        head: author ? [{ tag: 'meta', attrs: { name: 'author', content: author } }] : [],
        // no left sidebar with the lessons: they are chosen from the home page
        routeMiddleware: 'open-codelab/route-data',
        // deck headings are shifted down one level (`#` → h2): show them all, down to `#####`
        tableOfContents: { minHeadingLevel: 2, maxHeadingLevel: 6 },
        social: [{ icon: 'github', label: 'GitHub', href: `https://github.com/${repo}` }, ...(config.social ?? [])],
        components: {
          MarkdownContent: 'open-codelab/components/MarkdownContent.astro',
          TableOfContents: 'open-codelab/components/SlideTimeline.astro',
          Header: 'open-codelab/components/Header.astro',
          Footer: 'open-codelab/components/Footer.astro',
        },
        ...config.starlight,
      }),
      svelte(),
      {
        name: 'open-codelab',
        hooks: {
          'astro:config:setup': async ({ command, config: astroConfig, updateConfig, logger, isRestart }) => {
            ctx ??= await createContext(config, fileURLToPath(astroConfig.root));
            // the links of the footer, and the editor of the "open in VS Code" links (dev only)
            const course = {
              repo, branch: config.branch, author, footer: config.footer,
              repoRoot: command === 'dev' ? ctx.root : '',
              hasSettings: Boolean(config.settings),
              settingsEnvironment: ctx.settingsEnvironment,
              community: config.community,
            };
            updateConfig({
              vite: {
                plugins: [courseModule(course), isolationHeaders(ctx), editorTypes(config.editor?.loadTypes)],
                worker: { plugins: () => [editorTypes(config.editor?.loadTypes)] },
                // one copy of these wherever the components import them from
                resolve: { dedupe: ['svelte', '@astrojs/starlight'] },
                // prebundled at startup: discovered lazily they would be served
                // raw (the dev server does not crawl into this package), and the
                // dev server would answer 504 "Outdated Optimize Dep" for the SDK
                optimizeDeps: {
                  exclude: ['open-codelab/editor'],
                  include: [
                    '@stackblitz/sdk', 'buffer', 'isomorphic-git', '@isomorphic-git/lightning-fs',
                    'codemirror', '@codemirror/autocomplete', '@codemirror/lang-javascript',
                    '@codemirror/lint', '@codemirror/state', '@codemirror/view', 'typescript',
                  ],
                },
              },
            });
            // the pages exist before Astro looks at them (nothing to do on a restart of the dev server)
            if (!isRestart && (command === 'dev' || command === 'build' || command === 'sync')) {
              await syncAll(ctx, logger);
            }
          },
          'astro:server:setup': ({ logger }) => {
            // a lesson is generated again whenever one of its files changes
            unwatch?.();
            unwatch = watchSources(ctx, logger);
          },
          'astro:server:done': () => {
            unwatch?.();
            unwatch = null;
          },
        },
      },
    ],
  };
}
