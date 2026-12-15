<script>
  // Toolbar + output attached under a code block generated from a
  // `<!-- run: … -->` marker (see lib/sync.mjs).
  //   run="browser"     JS or HTML executed in a sandboxed iframe, console captured
  //   run="node"        single file sent to StackBlitz (WebContainers)
  //   run="stackblitz"  whole project folder sent to StackBlitz
  //   run="openapi"     OpenAPI YAML rendered with Swagger UI
  //   run="local"       instructions to run it on your machine (e.g. MongoDB)
  //   run="gitviz"      Learn Git Branching (https://learngitbranching.js.org, MIT)
  import { tick } from 'svelte';
  import sdk from '@stackblitz/sdk';
  import { browserSrcdoc, openapiSrcdoc } from './browser-runner.js';
  import { nodeProject, folderProject } from './stackblitz.js';
  import { localSteps } from './local-steps.js';

  let { run, lang = 'javascript', code = '', files = '', title = 'Example', path = '', open = '', start = '', env = '', command = '', note = '', hint = '', envExample = '' } = $props();

  const decode = (s) => (s ? new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0))) : '');
  const original = decode(code);
  const extraFiles = files ? JSON.parse(decode(files)) : {};
  const isHtml = lang === 'html';
  const inPage = run === 'browser' || run === 'openapi';
  const showsFrame = isHtml || run === 'openapi';
  const isJavaScript = ['javascript', 'js', 'mjs'].includes(lang);

  let source = $state(original);
  let editing = $state(false);
  let editorLoaded = $state(false);
  let output = $state([]); // { level, text }
  let ran = $state(false);
  let frame = $state(null);
  let embedTarget = $state(null);
  let embedded = $state(false);
  let srcdoc = $state('');
  let copied = $state(false);
  // a `local` block: the steps to run the code on the user's machine
  const parseExamples = (s) => { try { return s ? JSON.parse(s) : {}; } catch { return {}; /* not JSON: no values to suggest */ } };
  const local = run === 'local' ? localSteps(original, env, parseExamples(envExample), note) : null;
  // Commands can't be preloaded via `?command=`: the hosted app rewrites its URL
  // (spaces become "+") before reading it. Students paste the setup instead.
  const GITVIZ = 'https://learngitbranching.js.org/?NODEMO';
  let gitvizSrc = $state(run === 'gitviz' ? GITVIZ : '');
  let setupCopied = $state(false);
  async function copySetup() {
    await navigator.clipboard.writeText(command);
    setupCopied = true;
    setTimeout(() => (setupCopied = false), 1500);
  }

  async function copySteps() {
    await navigator.clipboard.writeText(local.script);
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }

  function onMessage(e) {
    if (!frame || e.source !== frame.contentWindow || !e.data?.__run) return;
    output = [...output, { level: e.data.level, text: e.data.text }];
  }

  function runBrowser() {
    output = [];
    ran = true;
    // a new srcdoc string reloads the iframe even when the code is unchanged
    const doc = run === 'openapi' ? openapiSrcdoc(source) : browserSrcdoc(source, isHtml);
    srcdoc = doc + `<!-- ${Date.now()} -->`;
  }

  function reset() {
    source = original;
    editing = false;
  }

  function onKeydown(e) {
    if (e.key === 'Tab') {
      e.preventDefault();
      const t = e.currentTarget;
      const { selectionStart: s, selectionEnd: end } = t;
      source = source.slice(0, s) + '  ' + source.slice(end);
      requestAnimationFrame(() => (t.selectionStart = t.selectionEnd = s + 2));
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && inPage) runBrowser();
  }

  function mountEditor(parent) {
    let disposed = false;
    let editor;
    import('../editor/index.js').then(({ createEditor }) => {
      if (disposed) return;
      editor = createEditor({
        source, parent, label: title,
        onChange: value => { source = value; },
        onRun: inPage ? runBrowser : undefined,
      });
      editorLoaded = true;
    }).catch(error => console.warn('Could not load the JavaScript editor:', error));
    return {
      destroy() {
        disposed = true;
        editor?.destroy();
        editorLoaded = false;
      },
    };
  }

  async function stackblitz() {
    const { project, openFile } =
      run === 'stackblitz' ? folderProject(extraFiles, title, open, start) : nodeProject(source, extraFiles, title);
    // embedded WebContainers need a cross-origin isolated page (headers from index.js
    // or public/coi-sw.js); elsewhere (e.g. Safari) open a new tab
    if (!window.crossOriginIsolated) {
      sdk.openProject(project, { openFile, startScript: 'start', newWindow: true });
      return;
    }
    embedded = true;
    await tick();
    await sdk.embedProject(embedTarget, project, { openFile, startScript: 'start', height: 520, terminalHeight: 45, crossOriginIsolated: true });
  }
</script>

<svelte:window onmessage={onMessage} />

<div class="rb not-content">
  {#if run === 'gitviz'}
    <div class="bar">
      <strong>Try it in Learn Git Branching</strong>
      <button onclick={() => (gitvizSrc = `${GITVIZ}&t=${Date.now()}`)}>↺ Reset</button>
      <span class="hint">type git commands in the visualizer · <code>undo</code> and <code>reset</code> also work</span>
    </div>
    {#if command}
      <p class="note">
        To start from the situation in the slide, paste these commands in the visualizer:
        <code>{command}</code>
        <button onclick={copySetup}>{setupCopied ? 'Copied ✓' : 'Copy'}</button>
      </p>
    {/if}
    <iframe class="gitviz" src={gitvizSrc} title="Learn Git Branching" loading="lazy"></iframe>
  {:else if local}
    <div class="bar">
      <strong>Run it on your machine</strong>
      <button onclick={copySteps}>{copied ? 'Copied ✓' : 'Copy commands'}</button>
      <span class="hint">{hint || 'it cannot run in the browser'}</span>
    </div>
    {#each local.notes as note}<p class="note">{note}</p>{/each}
    <pre class="console">{local.script}</pre>
  {:else}
  <div class="bar">
    {#if inPage}
      <button class="primary" onclick={runBrowser} title="Run (Ctrl/⌘+Enter while editing)">▶ Run</button>
    {:else}
      <button class="primary" onclick={stackblitz} disabled={embedded}>▶ Run here</button>
    {/if}
    {#if run !== 'stackblitz'}
      <button onclick={() => (editing = !editing)} aria-pressed={editing}>✎ Edit</button>
      {#if source !== original}<button onclick={reset}>↺ Reset</button>{/if}
    {/if}
    <span class="hint">
      {#if run === 'openapi'}rendered with Swagger UI{:else if run === 'browser' && path}<code>{path}</code> in your browser{:else if run === 'browser'}runs in your browser{:else if run === 'node'}Node.js in the browser (StackBlitz){:else}project <code>{path}</code> on StackBlitz{/if}
    </span>
  </div>

  {#if editing}
    <textarea hidden={editorLoaded} bind:value={source} onkeydown={onKeydown} spellcheck="false" rows={Math.min(25, source.split('\n').length + 1)}></textarea>
    {#if isJavaScript}<div class="code-editor" use:mountEditor></div>{/if}
  {/if}

  {#if inPage && ran}
    <iframe
      bind:this={frame}
      class="frame"
      class:visible={showsFrame}
      class:tall={run === 'openapi'}
      sandbox="allow-scripts allow-forms"
      title="Output"
      {srcdoc}
    ></iframe>
    <pre class="console" aria-live="polite">{#each output as line}<span class={line.level}>{line.text}
</span>{:else}<span class="muted">{showsFrame ? '(no console output)' : '(no output yet…)'}</span>{/each}</pre>
  {/if}

  {#if embedded}<div class="embed"><div bind:this={embedTarget}></div></div>{/if}
  {/if}
</div>

<style>
  .rb {
    margin-top: 0.4rem !important;
    border: 1px solid var(--sl-color-gray-5);
    border-radius: 0.4rem;
    padding: 0.5rem;
    font-size: var(--sl-text-sm);
  }
  .bar { display: flex; flex-wrap: wrap; gap: 0.4rem; align-items: center; }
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
  button[aria-pressed='true'] { border-color: var(--sl-color-accent); }
  .hint { color: var(--sl-color-gray-3); margin-left: auto; font-size: var(--sl-text-xs); }
  textarea {
    width: 100%;
    margin-top: 0.5rem;
    font-family: var(--__sl-font-mono, monospace);
    font-size: var(--sl-text-sm);
    background: var(--sl-color-gray-7, var(--sl-color-black));
    color: var(--sl-color-white);
    border: 1px solid var(--sl-color-gray-5);
    border-radius: 0.3rem;
    padding: 0.5rem;
    tab-size: 2;
  }
  .frame { display: none; }
  .frame.visible {
    display: block;
    width: 100%;
    height: 280px;
    margin-top: 0.5rem;
    border: 1px solid var(--sl-color-gray-5);
    border-radius: 0.3rem;
    background: #fff;
  }
  .frame.tall { height: 520px; }
  .console {
    margin: 0.5rem 0 0;
    padding: 0.5rem;
    max-height: 18rem;
    overflow: auto;
    background: var(--sl-color-gray-6);
    border-radius: 0.3rem;
    font-size: var(--sl-text-xs);
    white-space: pre-wrap;
  }
  .console .error { color: var(--sl-color-red-high, #f66); }
  .console .warn { color: var(--sl-color-orange-high, #fa3); }
  .console .muted { color: var(--sl-color-gray-3); }
  .embed { margin-top: 0.5rem; }
  .note { margin: 0.5rem 0 0; color: var(--sl-color-gray-2); }
  .gitviz { display: block; width: 100%; height: 560px; margin-top: 0.5rem; border: 1px solid var(--sl-color-gray-5); border-radius: 0.3rem; background: #fff; }
  /* the SDK replaces the target div with its iframe, copying its classes */
  .embed :global(iframe) { display: block; width: 100%; height: 520px; border: 0; border-radius: 0.3rem; }
</style>
