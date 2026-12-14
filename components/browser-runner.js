// Builds the srcdoc of a sandboxed iframe (sandbox="allow-scripts", opaque
// origin: no access to the page) that forwards console output to the parent.

const PRELUDE = `<script>
(() => {
  const fmt = (v, d = 0) => {
    if (typeof v === 'string') return d ? JSON.stringify(v) : v;
    if (typeof v === 'function') return '[Function: ' + (v.name || 'anonymous') + ']';
    if (typeof v === 'bigint') return v + 'n';
    if (v === null || typeof v !== 'object') return String(v);
    if (v instanceof Error) return (d ? '[' : '') + v.name + ': ' + v.message + (d ? ']' : '');
    if (v instanceof Promise) return 'Promise {…}';
    if (d > 2) return Array.isArray(v) ? '[Array]' : '[Object]';
    if (Array.isArray(v)) return '[ ' + v.map((x) => fmt(x, d + 1)).join(', ') + ' ]';
    if (v instanceof Map) return 'Map(' + v.size + ') { ' + [...v].map(([k, x]) => fmt(k, d + 1) + ' => ' + fmt(x, d + 1)).join(', ') + ' }';
    if (v instanceof Set) return 'Set(' + v.size + ') { ' + [...v].map((x) => fmt(x, d + 1)).join(', ') + ' }';
    if (typeof Node !== 'undefined' && v instanceof Node) return '<' + (v.nodeName || 'node').toLowerCase() + '>';
    const name = v.constructor && v.constructor !== Object ? v.constructor.name + ' ' : '';
    const keys = Object.keys(v);
    return name + (keys.length ? '{ ' + keys.map((k) => k + ': ' + fmt(v[k], d + 1)).join(', ') + ' }' : '{}');
  };
  const send = (level, args) => parent.postMessage({ __run: true, level, text: args.map((a) => fmt(a)).join(' ') }, '*');
  for (const level of ['log', 'info', 'warn', 'error', 'debug', 'table']) {
    const orig = console[level];
    console[level] = (...args) => { send(level === 'table' ? 'log' : level, args); orig.apply(console, args); };
  }
  window.alert = (m) => send('log', ['[alert] ' + m]);
  // the sandbox has an opaque origin: Web Storage throws, so give it an in-memory one
  for (const name of ['localStorage', 'sessionStorage']) {
    try { window[name].length; } catch {
      const data = new Map();
      const store = {
        getItem: (k) => (data.has(String(k)) ? data.get(String(k)) : null),
        setItem: (k, v) => data.set(String(k), String(v)),
        removeItem: (k) => data.delete(String(k)),
        clear: () => data.clear(),
        key: (i) => [...data.keys()][i] ?? null,
        get length() { return data.size; },
      };
      Object.defineProperty(window, name, { value: store, configurable: true });
    }
  }
  addEventListener('error', (e) => send('error', ['Uncaught ' + (e.error ? fmt(e.error) : e.message)]));
  addEventListener('unhandledrejection', (e) => send('error', ['Uncaught (in promise) ' + fmt(e.reason, 0)]));
})();
<\/script>`;

const escapeScript = (code) => code.replace(/<\/script/gi, '<\\/script');

export function browserSrcdoc(source, isHtml) {
  if (isHtml) {
    // put the prelude before anything else, keeping a user <!DOCTYPE> first
    const m = source.match(/^\s*<!doctype[^>]*>/i);
    return m ? m[0] + PRELUDE + source.slice(m[0].length) : PRELUDE + source;
  }
  // top-level await (on a non-indented line) needs a module script
  const type = /^(?:[\w$\s=,{}[\]]*\s)?await\s/m.test(source.replace(/^[ \t]+.*$/gm, '')) ? ' type="module"' : '';
  return `<!doctype html><meta charset="utf-8">${PRELUDE}<script${type}>\n${escapeScript(source)}\n<\/script>`;
}

const SWAGGER = 'https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.17.14';
const JSYAML = 'https://cdn.jsdelivr.net/npm/js-yaml@4.1.0/dist/js-yaml.min.js';

/** Swagger UI for an OpenAPI YAML; fragments (no `openapi:` key) get a minimal header. */
export function openapiSrcdoc(source) {
  let spec = source;
  if (!/^openapi:/m.test(spec)) {
    const has = (key) => new RegExp(`^${key}:`, 'm').test(spec);
    spec =
      'openapi: 3.0.0\n' +
      (has('info') ? '' : "info:\n  title: Fragment from the slides\n  version: '1.0'\n") +
      (has('paths') ? '' : 'paths: {}\n') +
      spec;
  }
  return `<!doctype html><meta charset="utf-8">${PRELUDE}
<link rel="stylesheet" href="${SWAGGER}/swagger-ui.css">
<style>body{margin:0} .swagger-ui .info{margin:16px 0}</style>
<div id="ui"></div>
<script src="${SWAGGER}/swagger-ui-bundle.js"><\/script>
<script src="${JSYAML}"><\/script>
<script>
  try {
    SwaggerUIBundle({ spec: jsyaml.load(${escapeScript(JSON.stringify(spec))}), dom_id: '#ui' });
  } catch (e) {
    document.getElementById('ui').textContent = 'Invalid YAML: ' + e.message;
    console.error('Invalid YAML: ' + e.message);
  }
<\/script>`;
}
