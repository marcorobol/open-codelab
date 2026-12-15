import { basicSetup, EditorView } from 'codemirror';
import { EditorState, Prec } from '@codemirror/state';
import { javascript } from '@codemirror/lang-javascript';
import { keymap } from '@codemirror/view';
import { languageSupport } from './language.js';
import './editor.css';

export function createEditor({ source, parent, label = 'JavaScript example', readOnly = false, onChange, onRun }) {
  const language = readOnly ? null : languageSupport(parent, source);
  const editor = new EditorView({
    doc: source,
    parent,
    extensions: [
      basicSetup,
      javascript(),
      ...(language?.extensions ?? []),
      EditorState.readOnly.of(readOnly),
      EditorView.editable.of(!readOnly),
      EditorView.contentAttributes.of({ 'aria-label': label }),
      ...(onChange ? [EditorView.updateListener.of(update => {
        if (update.docChanged) onChange(update.state.doc.toString());
      })] : []),
      ...(onRun ? [Prec.high(keymap.of(['Ctrl-Enter', 'Cmd-Enter'].map(key => ({
        key,
        run: () => { onRun(); return true; },
      }))))] : []),
      EditorView.theme({
        '&': { fontSize: '0.875rem', textAlign: 'left', backgroundColor: '#f6f8fa', color: '#24292f' },
        '.cm-scroller': { maxHeight: '24rem', overflow: 'auto' },
      }),
    ],
  });
  language?.attach(editor);
  return {
    value: () => editor.state.doc.toString(),
    reset() {
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: source } });
    },
    destroy() {
      editor.destroy();
      language?.destroy();
    },
  };
}
