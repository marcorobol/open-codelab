export interface EditorOptions {
  source: string;
  parent: HTMLElement;
  label?: string;
  readOnly?: boolean;
  onChange?: (source: string) => void;
  /** Handle Ctrl/⌘+Enter. If omitted, CodeMirror keeps its default binding. */
  onRun?: () => void;
}

export interface Editor {
  value(): string;
  reset(): void;
  destroy(): void;
}

export function createEditor(options: EditorOptions): Editor;
