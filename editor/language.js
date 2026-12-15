import { autocompletion } from '@codemirror/autocomplete';
import { forceLinting, lintGutter, linter } from '@codemirror/lint';
import { StateEffect } from '@codemirror/state';
import { hoverTooltip, ViewPlugin } from '@codemirror/view';
import workerUrl from './language.worker.js?worker&url';

let workerReady;
let sequence = 0;
const pending = new Map();
const refreshDiagnostics = StateEffect.define();

function getWorker() {
  workerReady ??= (async () => {
    let url = workerUrl;
    if (import.meta.env.PROD) {
      // Static hosts cannot set COEP on the worker script. The bundled worker
      // has no imports; start it from a blob that inherits the page's policy.
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Could not load the language service (HTTP ${response.status})`);
      url = URL.createObjectURL(await response.blob());
    }
    let worker;
    try { worker = new Worker(url, { type: 'module' }); }
    finally { if (url !== workerUrl) URL.revokeObjectURL(url); }
    worker.onmessage = ({ data: { id, result, error } }) => {
      const callback = pending.get(id);
      pending.delete(id);
      if (error) console.warn('JavaScript language service:', error);
      callback?.(result);
    };
    worker.onerror = error => {
      console.warn('JavaScript language service unavailable:', error.message);
      for (const complete of pending.values()) complete(undefined);
      pending.clear();
      worker.terminate();
      workerReady = undefined;
    };
    return worker;
  })().catch(error => {
    workerReady = undefined;
    throw error;
  });
  return workerReady;
}

async function request(kind, doc, position) {
  let worker;
  try { worker = await getWorker(); }
  catch (error) {
    console.warn('JavaScript language service unavailable:', error.message);
    return undefined;
  }
  const id = ++sequence;
  return new Promise(resolve => {
    pending.set(id, resolve);
    worker.postMessage({ id, kind, source: doc.toString(), position });
  });
}

function typeLabel(kind) {
  if (kind === 'const' || kind === 'let' || kind === 'var' || kind === 'local var') return 'variable';
  return kind;
}

async function complete(context) {
  const word = context.matchBefore(/[$\w]+/);
  if (!context.explicit && !word && context.state.sliceDoc(context.pos - 1, context.pos) !== '.') return null;
  const entries = await request('completion', context.state.doc, context.pos);
  if (context.aborted || !entries?.length) return null;
  return { from: word?.from ?? context.pos, options: entries.map(entry => ({ ...entry, type: typeLabel(entry.type) })) };
}

function tooltip(view, pos) {
  const { doc } = view.state;
  return request('hover', doc, pos).then(info => {
    if (!info || doc !== view.state.doc) return null;
    return {
      pos: info.from,
      end: info.to,
      create() {
        const dom = document.createElement('div');
        dom.className = 'oc-type-tooltip';
        const type = document.createElement('code');
        type.textContent = info.text;
        dom.append(type);
        if (info.documentation) {
          const documentation = document.createElement('div');
          documentation.textContent = info.documentation;
          dom.append(documentation);
        }
        if (info.details) {
          const title = document.createElement('strong');
          title.className = 'oc-type-members-title';
          title.textContent = info.details.name ? `${info.details.name} properties` : 'Properties';
          dom.append(title);
          if (info.details.documentation && info.details.documentation !== info.documentation) {
            const documentation = document.createElement('div');
            documentation.textContent = info.details.documentation;
            dom.append(documentation);
          }
          const list = document.createElement('ul');
          for (const property of info.details.properties) {
            const item = document.createElement('li');
            const declaration = document.createElement('code');
            declaration.textContent = `${property.name}: ${property.type}`;
            item.append(declaration);
            if (property.documentation) item.append(` — ${property.documentation}`);
            list.append(item);
          }
          if (info.details.remaining) {
            const more = document.createElement('li');
            more.textContent = `… ${info.details.remaining} more`;
            list.append(more);
          }
          dom.append(list);
        }
        return { dom };
      },
    };
  });
}

export function languageSupport(parent, source) {
  const panel = document.createElement('div');
  panel.className = 'oc-type-support';
  const label = document.createElement('label');
  const check = document.createElement('input');
  check.type = 'checkbox';
  check.checked = /^\s*\/\/\s*@ts-check\b/m.test(source);
  label.append(check, ' Check types');
  const signature = document.createElement('code');
  signature.className = 'oc-signature';
  signature.hidden = true;
  panel.append(label, signature);
  parent.after(panel);

  const parameterHints = ViewPlugin.fromClass(class {
    timer;
    update(update) {
      if (!(update.selectionSet || update.docChanged || update.focusChanged)) return;
      clearTimeout(this.timer);
      signature.hidden = true;
      if (!update.view.hasFocus) return;
      const { doc, selection } = update.state;
      this.timer = setTimeout(async () => {
        const info = await request('signature', doc, selection.main.head);
        if (!info || !update.view.hasFocus || update.view.state.doc !== doc ||
            !update.view.state.selection.eq(selection)) return;
        signature.replaceChildren(info.prefix);
        info.parameters.forEach((value, index) => {
          if (index) signature.append(info.separator);
          if (index === info.active) {
            const active = document.createElement('strong');
            active.textContent = value;
            signature.append(active);
          } else signature.append(value);
        });
        signature.append(info.suffix);
        signature.hidden = false;
      }, 180);
    }
    destroy() { clearTimeout(this.timer); }
  });
  return {
    extensions: [
      autocompletion({ override: [complete] }),
      hoverTooltip(tooltip),
      parameterHints,
      lintGutter(),
      linter(async view => {
        if (!check.checked) return [];
        const diagnostics = await request('diagnostics', view.state.doc);
        return check.checked ? diagnostics ?? [] : [];
      }, {
        needsRefresh: update => update.transactions.some(transaction =>
          transaction.effects.some(effect => effect.is(refreshDiagnostics))),
      }),
    ],
    attach(view) {
      check.addEventListener('change', () => {
        view.dispatch({ effects: refreshDiagnostics.of(null) });
        forceLinting(view);
      });
    },
    destroy() { panel.remove(); },
  };
}
