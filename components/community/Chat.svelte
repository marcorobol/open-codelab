<script>
  // The chat: a real-time message feed (Firestore `messages`), for enrolled students.
  import { onMessages, postMessage } from '../../lib/community.js';

  let { user } = $props();

  let messages = $state([]);
  let text = $state('');
  let busy = $state(false);
  let error = $state('');
  let feed = $state(null);

  $effect(() => {
    let stop = null;
    let dead = false;
    (async () => {
      try {
        const unsub = await onMessages((msgs) => {
          messages = msgs;
          // keep the view at the newest message
          queueMicrotask(() => feed?.scrollTo?.({ top: feed.scrollHeight }));
        });
        if (dead) unsub(); else stop = unsub;
      } catch (err) { error = err?.message ?? String(err); }
    })();
    return () => { dead = true; stop?.(); };
  });

  async function send() {
    const t = text.trim();
    if (!t || busy) return;
    busy = true; error = '';
    try { await postMessage(user, t); text = ''; } catch (err) { error = err?.message ?? String(err); }
    busy = false;
  }

  const time = (ts) => (ts?.toDate ? ts.toDate().toLocaleString() : '');
</script>

<div class="chat">
  <div class="feed" bind:this={feed}>
    {#each messages as m (m.id)}
      <div class="msg">
        <span class="who">{m.name}</span>
        <span class="text">{m.text}</span>
        <span class="time">{time(m.createdAt)}</span>
      </div>
    {:else}
      <p class="muted">No messages yet — say hello.</p>
    {/each}
  </div>
  <form onsubmit={(e) => { e.preventDefault(); send(); }}>
    <input type="text" bind:value={text} placeholder="Write a message…" maxlength="2000" aria-label="Message" />
    <button type="submit" disabled={busy || !text.trim()}>Send</button>
  </form>
  {#if error}<p class="error">{error}</p>{/if}
</div>

<style>
  .feed {
    max-height: 24rem; overflow-y: auto;
    border: 1px solid var(--sl-color-gray-5); border-radius: 0.4rem;
    padding: 0.6rem; background: var(--sl-color-gray-7, var(--sl-color-black));
  }
  .msg {
    display: flex; gap: 0.5rem; align-items: baseline;
    padding: 0.25rem 0; border-bottom: 1px solid var(--sl-color-gray-6);
  }
  .msg:last-child { border-bottom: 0; }
  .who { font-weight: 600; color: var(--sl-color-white); flex: none; max-width: 30%; overflow-wrap: anywhere; }
  .text { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
  .time { flex: none; font-size: var(--sl-text-xs); color: var(--sl-color-gray-3); }
  .muted { color: var(--sl-color-gray-3); }
  form { display: flex; gap: 0.4rem; margin-top: 0.5rem; }
  input {
    flex: 1 1 auto; min-width: 0; font: inherit; padding: 0.35rem 0.6rem;
    border: 1px solid var(--sl-color-gray-5); border-radius: 0.3rem;
    background: var(--sl-color-black); color: var(--sl-color-white);
  }
  button {
    font: inherit; cursor: pointer; padding: 0.3rem 0.9rem;
    border: 1px solid var(--sl-color-accent); border-radius: 0.3rem;
    background: var(--sl-color-accent); color: var(--sl-color-black);
  }
  button:disabled { opacity: 0.5; cursor: default; }
  .error { color: var(--sl-color-red-high, #f66); }
</style>
