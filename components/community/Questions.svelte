<script>
  // Questions & answers (Firestore `questions`): teachers ask, everyone in the course
  // answers. Answers live in the question document.
  import { onQuestions, postQuestion, postAnswer } from '../../lib/community.js';

  let { user, teacher = false } = $props();

  let questions = $state([]);
  let error = $state('');
  let busy = $state(false);

  // the "ask a question" form
  let title = $state('');
  let body = $state('');
  // open answer forms, by question id
  let answering = $state({});

  $effect(() => {
    let stop = null;
    let dead = false;
    (async () => {
      try {
        const unsub = await onQuestions((qs) => { questions = qs; });
        if (dead) unsub(); else stop = unsub;
      } catch (err) { error = err?.message ?? String(err); }
    })();
    return () => { dead = true; stop?.(); };
  });

  async function ask() {
    const t = title.trim();
    const b = body.trim();
    if (!t || !b || busy) return;
    busy = true; error = '';
    try { await postQuestion(user, t, b); title = ''; body = ''; } catch (err) { error = err?.message ?? String(err); }
    busy = false;
  }

  async function answer(qid) {
    const field = document.querySelector(`[data-answer="${qid}"]`);
    const text = field?.value?.trim();
    if (!text || busy) return;
    busy = true; error = '';
    try {
      await postAnswer(user, qid, text);
      answering = { ...answering, [qid]: false };
      if (field) field.value = '';
    } catch (err) { error = err?.message ?? String(err); }
    busy = false;
  }

  const time = (ts) => (ts?.toDate ? ts.toDate().toLocaleString() : '');
  const answerTime = (a) => (a.at ? new Date(a.at).toLocaleString() : '');
</script>

<div class="qa">
  {#if teacher}
    <form class="ask" onsubmit={(e) => { e.preventDefault(); ask(); }}>
      <h2>Ask a question</h2>
      <input type="text" bind:value={title} placeholder="Title" maxlength="200" aria-label="Question title" />
      <textarea bind:value={body} rows="3" placeholder="Your question…" maxlength="4000" aria-label="Question body"></textarea>
      <button type="submit" disabled={busy || !title.trim() || !body.trim()}>Post question</button>
    </form>
  {/if}

  <h2>Questions</h2>
  {#each questions as q (q.id)}
    <article class="question">
      <h3>{q.title}</h3>
      <p class="meta">{q.name} · {time(q.createdAt)}</p>
      <p class="body">{q.body}</p>

      {#if q.answers?.length}
        <div class="answers">
          {#each q.answers as a (a.at)}
            <div class="answer">
              <span class="meta">{a.name} · {answerTime(a)}</span>
              <p class="body">{a.body}</p>
            </div>
          {/each}
        </div>
      {/if}

      {#if answering[q.id]}
        <textarea data-answer={q.id} rows="2" placeholder="Your answer…" maxlength="4000" aria-label="Answer"></textarea>
        <button onclick={() => answer(q.id)} disabled={busy}>Post answer</button>
        <button onclick={() => (answering[q.id] = false)}>Cancel</button>
      {:else}
        <button onclick={() => (answering[q.id] = true)}>Answer</button>
      {/if}
    </article>
  {:else}
    <p class="muted">No questions yet — be the first to ask.</p>
  {/each}
  {#if error}<p class="error">{error}</p>{/if}
</div>

<style>
  .ask {
    border: 1px solid var(--sl-color-gray-5); border-radius: 0.4rem;
    padding: 0.75rem; margin-bottom: 1.25rem;
  }
  .ask h2 { margin-top: 0; }
  input, textarea {
    display: block; width: 100%; font: inherit; margin-bottom: 0.5rem;
    padding: 0.4rem 0.6rem; border: 1px solid var(--sl-color-gray-5); border-radius: 0.3rem;
    background: var(--sl-color-black); color: var(--sl-color-white);
  }
  button {
    font: inherit; cursor: pointer; margin: 0 0.4rem 0.3rem 0; padding: 0.25rem 0.8rem;
    border: 1px solid var(--sl-color-gray-4); border-radius: 0.3rem;
    background: var(--sl-color-gray-6); color: var(--sl-color-white);
  }
  button:hover:not(:disabled) { border-color: var(--sl-color-accent); }
  button:disabled { opacity: 0.5; cursor: default; }
  .ask button[type='submit'] { background: var(--sl-color-accent); border-color: var(--sl-color-accent); color: var(--sl-color-black); }
  .question {
    border: 1px solid var(--sl-color-gray-6); border-radius: 0.4rem;
    padding: 0.75rem; margin-bottom: 0.75rem;
  }
  .question h3 { margin: 0 0 0.2rem; }
  .meta { font-size: var(--sl-text-xs); color: var(--sl-color-gray-3); margin: 0 0 0.4rem; }
  .body { overflow-wrap: anywhere; white-space: pre-wrap; margin: 0.3rem 0; }
  .answers { margin-top: 0.5rem; padding-top: 0.5rem; border-top: 1px dashed var(--sl-color-gray-6); }
  .answer { margin-bottom: 0.5rem; }
  .muted { color: var(--sl-color-gray-3); }
  .error { color: var(--sl-color-red-high, #f66); }
</style>
