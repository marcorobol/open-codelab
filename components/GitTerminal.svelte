<script>
  // In-page Git terminal (marker `<!-- run: git -->`, see lib/sync.mjs).
  // The repository lives in the browser (IndexedDB, via LightningFS): one per
  // terminal, kept across reloads until "Reset".
  import './buffer-shim.js';
  import FS from '@isomorphic-git/lightning-fs';
  import { tick } from 'svelte';
  import { GitShell, isCommandLine } from './git-shell.js';

  let { id = 'default', code = '', title = '' } = $props();

  const decode = (s) => (s ? new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0))) : '');
  // command lines of the attached code block ("$ " prefix allowed, indented output lines skipped)
  const steps = decode(code)
    .split('\n')
    .filter((l) => l.trim() && !/^\s/.test(l))
    .map((l) => l.replace(/^\$\s*/, '').trim())
    .filter(isCommandLine);

  const fsName = `is-git-${id}`;
  const fs = new FS(fsName);
  let shell = new GitShell(fs);
  const intro = { kind: 'out', text: 'Git in your browser: type "help" for the commands, "git init" to start.' };
  let lines = $state([intro]);
  let input = $state('');
  let prompt = $state('~/repo $');
  let busy = $state(false);
  let history = [];
  let histIdx = 0;
  let screen = $state(null);
  let field = $state(null);

  shell.prompt().then((p) => (prompt = p));

  async function scroll() {
    await tick();
    if (screen) screen.scrollTop = screen.scrollHeight;
  }

  async function execute(line) {
    lines.push({ kind: 'cmd', prompt, text: line });
    if (!line.trim()) return scroll();
    busy = true;
    try {
      const r = await shell.run(line);
      if (r.clear) lines = [];
      if (r.text) lines.push({ kind: 'out', text: r.text });
    } catch (e) {
      lines.push({ kind: 'err', text: String(e.message ?? e) });
    }
    prompt = await shell.prompt();
    busy = false;
    await scroll();
  }

  async function onKeydown(e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (busy) return;
      const line = input;
      input = '';
      if (line.trim()) history.push(line);
      histIdx = history.length;
      await execute(line);
      field?.focus();
    } else if (e.key === 'ArrowUp' && histIdx > 0) {
      e.preventDefault();
      input = history[--histIdx];
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      histIdx = Math.min(history.length, histIdx + 1);
      input = history[histIdx] ?? '';
    } else if (e.key === 'l' && e.ctrlKey) {
      e.preventDefault();
      lines = [];
    }
  }

  async function runSteps() {
    for (const s of steps) {
      await execute(s);
      await new Promise((r) => setTimeout(r, 120));
    }
    field?.focus();
  }

  async function reset() {
    // re-initialize the same LightningFS instance: a second instance on the same
    // name would steal its lock (AbortError "Lock broken by another request")
    await fs.init(fsName, { wipe: true });
    shell = new GitShell(fs);
    lines = [{ kind: 'out', text: 'Repository deleted: start again with "git init".' }];
    prompt = await shell.prompt();
    field?.focus();
  }
</script>

<div class="gt not-content">
  <div class="bar">
    {#if steps.length}
      <button class="primary" onclick={runSteps} disabled={busy}>▶ Run these commands ({steps.length})</button>
    {/if}
    <button onclick={reset} disabled={busy} title="Delete this repository and start again">↺ Reset</button>
    <span class="hint">git terminal in your browser{title ? ` · ${title}` : ''}</span>
  </div>
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="screen" bind:this={screen} onclick={() => field?.focus()}>
    {#each lines as l}
      {#if l.kind === 'cmd'}
        <div><span class="prompt">{l.prompt}</span> {l.text}</div>
      {:else}
        <pre class:err={l.kind === 'err'}>{l.text}</pre>
      {/if}
    {/each}
    <div class="line">
      <span class="prompt">{prompt}</span>
      <input
        bind:this={field}
        bind:value={input}
        onkeydown={onKeydown}
        disabled={busy}
        spellcheck="false"
        autocomplete="off"
        autocapitalize="off"
        aria-label="Command"
      />
    </div>
  </div>
</div>

<style>
  .gt {
    margin-top: 0.4rem !important;
    border: 1px solid var(--sl-color-gray-5);
    border-radius: 0.4rem;
    padding: 0.5rem;
    font-size: var(--sl-text-sm);
  }
  .bar { display: flex; flex-wrap: wrap; gap: 0.4rem; align-items: center; margin-bottom: 0.5rem; }
  button {
    font: inherit;
    cursor: pointer;
    border: 1px solid var(--sl-color-gray-4);
    background: var(--sl-color-gray-6);
    color: var(--sl-color-white);
    border-radius: 0.3rem;
    padding: 0.15rem 0.6rem;
  }
  button:hover:not(:disabled) { border-color: var(--sl-color-accent); }
  button:disabled { opacity: 0.5; cursor: default; }
  button.primary { background: var(--sl-color-accent); border-color: var(--sl-color-accent); color: var(--sl-color-black); }
  .hint { color: var(--sl-color-gray-3); margin-left: auto; font-size: var(--sl-text-xs); }
  .screen {
    background: #14161a;
    color: #e6e6e6;
    border-radius: 0.3rem;
    padding: 0.6rem 0.7rem;
    height: 22rem;
    overflow: auto;
    font-family: var(--__sl-font-mono, ui-monospace, monospace);
    font-size: var(--sl-text-xs);
    line-height: 1.45;
    cursor: text;
  }
  .screen div, .screen pre { margin: 0; padding: 0; background: none; border: 0; white-space: pre-wrap; word-break: break-word; font: inherit; color: inherit; }
  .prompt { color: #7ee787; user-select: none; }
  .err { color: #ff7b72 !important; }
  .line { display: flex; gap: 0.5em; align-items: baseline; }
  input {
    flex: 1;
    min-width: 0;
    background: transparent;
    border: 0;
    outline: none;
    color: inherit;
    font: inherit;
    padding: 0;
  }
</style>
