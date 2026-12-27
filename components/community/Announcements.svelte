<script>
  // Announcements (Firestore `announcements`): teachers post, enrolled students
  // read (and receive them by e-mail, through the Cloud Function in firebase/).
  import { onAnnouncements, postAnnouncement } from '../../lib/community.js';

  let { user, teacher } = $props();

  let announcements = $state([]);
  let error = $state('');
  let busy = $state(false);
  let title = $state('');
  let body = $state('');

  $effect(() => {
    let stop = null;
    let dead = false;
    (async () => {
      try {
        const unsub = await onAnnouncements((list) => { announcements = list; });
        if (dead) unsub(); else stop = unsub;
      } catch (err) { error = err?.message ?? String(err); }
    })();
    return () => { dead = true; stop?.(); };
  });

  async function post() {
    const t = title.trim();
    const b = body.trim();
    if (!t || !b || busy) return;
    busy = true; error = '';
    try { await postAnnouncement(user, t, b); title = ''; body = ''; } catch (err) { error = err?.message ?? String(err); }
    busy = false;
  }

  const time = (ts) => (ts?.toDate ? ts.toDate().toLocaleString() : '');
</script>

<div class="announcements">
  {#if teacher}
    <form class="post" onsubmit={(e) => { e.preventDefault(); post(); }}>
      <h2>New announcement</h2>
      <p class="hint">Enrolled students also receive it by e-mail.</p>
      <input type="text" bind:value={title} placeholder="Title" maxlength="200" aria-label="Announcement title" />
      <textarea bind:value={body} rows="4" placeholder="Your announcement…" maxlength="8000" aria-label="Announcement body"></textarea>
      <button type="submit" disabled={busy || !title.trim() || !body.trim()}>Publish</button>
    </form>
  {/if}

  {#each announcements as a (a.id)}
    <article class="announcement">
      <h2>{a.title}</h2>
      <p class="meta">{a.authorName} · {time(a.createdAt)}</p>
      <p class="body">{a.body}</p>
    </article>
  {:else}
    <p class="muted">No announcements yet.</p>
  {/each}
  {#if error}<p class="error">{error}</p>{/if}
</div>

<style>
  .post {
    border: 1px solid var(--sl-color-gray-5); border-radius: 0.4rem;
    padding: 0.75rem; margin-bottom: 1.25rem;
  }
  .post h2 { margin-top: 0; }
  .hint { font-size: var(--sl-text-sm); color: var(--sl-color-gray-3); }
  input, textarea {
    display: block; width: 100%; font: inherit; margin-bottom: 0.5rem;
    padding: 0.4rem 0.6rem; border: 1px solid var(--sl-color-gray-5); border-radius: 0.3rem;
    background: var(--sl-color-black); color: var(--sl-color-white);
  }
  button {
    font: inherit; cursor: pointer; padding: 0.3rem 0.9rem;
    border: 1px solid var(--sl-color-accent); border-radius: 0.3rem;
    background: var(--sl-color-accent); color: var(--sl-color-black);
  }
  button:disabled { opacity: 0.5; cursor: default; }
  .announcement {
    border: 1px solid var(--sl-color-gray-6); border-left: 3px solid var(--sl-color-accent);
    border-radius: 0.4rem; padding: 0.75rem; margin-bottom: 0.75rem;
  }
  .announcement h2 { margin: 0 0 0.2rem; font-size: var(--sl-text-h4, 1.1rem); }
  .meta { font-size: var(--sl-text-xs); color: var(--sl-color-gray-3); margin: 0 0 0.4rem; }
  .body { overflow-wrap: anywhere; white-space: pre-wrap; margin: 0; }
  .muted { color: var(--sl-color-gray-3); }
  .error { color: var(--sl-color-red-high, #f66); }
</style>
