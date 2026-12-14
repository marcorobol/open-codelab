// Builds StackBlitz projects (template "node" = WebContainers: Node.js runs in
// the browser). Dependencies must be declared in package.json.

const BUILTINS = new Set(
  'assert buffer child_process cluster crypto dgram dns events fs http http2 https net os path perf_hooks process querystring readline stream string_decoder timers tls tty url util v8 vm worker_threads zlib'.split(' '),
);

export function detectDependencies(code) {
  const deps = {};
  const re = /(?:require\(\s*|from\s+|import\s+)['"]([^'"]+)['"]/g;
  for (const [, spec] of code.matchAll(re)) {
    if (spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('node:')) continue;
    const parts = spec.split('/');
    const name = spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
    if (!BUILTINS.has(name.split('/')[0])) deps[name] = 'latest';
  }
  return deps;
}

/** A single code block (+ optional extra files) as index.js. */
export function nodeProject(source, extraFiles, title) {
  const isModule = /^\s*(import\s[^(]|export\s)/m.test(source);
  const pkg = {
    name: 'open-codelab-example',
    private: true,
    ...(isModule ? { type: 'module' } : {}),
    scripts: { start: 'node index.js' },
    dependencies: detectDependencies(source),
  };
  return {
    openFile: 'index.js',
    project: {
      title,
      template: 'node',
      files: { ...extraFiles, 'index.js': source, 'package.json': JSON.stringify(pkg, null, 2) },
    },
  };
}

/**
 * A project folder from the repo. With a package.json it runs on Node
 * (adding a start script when missing, or replacing it with `start`);
 * without, it is a static site served from index.html.
 */
export function folderProject(files, title, open, start) {
  files = { ...files };
  if (!files['package.json']) {
    const pages = Object.keys(files).filter((f) => f.endsWith('.html'));
    if (!files['index.html'] && pages.length === 1) {
      files['index.html'] = files[pages[0]];
      delete files[pages[0]];
    }
    return { openFile: open || 'index.html', project: { title, template: 'html', files } };
  }
  let main = 'index.js';
  {
    const pkg = JSON.parse(files['package.json']);
    main = pkg.main || (files['app.js'] ? 'app.js' : 'index.js');
    if (start || !pkg.scripts?.start) {
      pkg.scripts = { ...pkg.scripts, start: start || `node ${main}` };
      files['package.json'] = JSON.stringify(pkg, null, 2);
    }
  }
  return { openFile: open || main, project: { title, template: 'node', files } };
}
