<script>
  // The community features (enrollment, chat, questions, announcements) as one
  // component, mounted on each generated community page (lib/sync.mjs writes the
  // placeholder, MarkdownContent.astro mounts this) with a `feature` prop.
  //
  // It owns the sign-in and enrollment state and gates chat, questions and
  // announcements on being a member of the course (an enrolled student or a teacher).
  // The account page is where you sign in, ask to join, and — as a teacher — approve
  // requests and make other users teachers or students.
  import {
    onAuth, enrollment, isTeacher, signIn, signOut,
    requestEnrollment, allEnrollments, decideEnrollment, setRole,
  } from '../../lib/community.js';
  import Chat from './Chat.svelte';
  import Questions from './Questions.svelte';
  import Announcements from './Announcements.svelte';

  let { feature } = $props();

  let user = $state(null);
  // undefined: still loading · null: never asked · 'pending' | 'approved' | 'rejected'
  let status = $state(undefined);
  let role = $state(null); // 'student' | 'teacher', from the user's record
  let teacher = $state(false);
  let users = $state([]); // every record, for the teacher's panel
  let busy = $state(false);
  let error = $state('');
  let refreshedFor = null; // the uid whose ID token we have refreshed this session

  async function load(u) {
    user = u;
    if (!u) { status = null; role = null; teacher = false; users = []; refreshedFor = null; return; }
    try {
      const e = await enrollment(u.uid); // the rules let a student read their own record
      status = e?.status ?? null;
      role = e?.role ?? null;
      // Custom claims ride in the ID token: refresh it once so a claim granted since
      // the token was issued (the first teacher's `role`) takes effect now.
      if (refreshedFor !== u.uid) {
        refreshedFor = u.uid;
        await u.getIdToken(true);
      }
      // a teacher by record, or by the bootstrap claim
      teacher = (await isTeacher(u)) || role === 'teacher';
      users = teacher ? await allEnrollments() : [];
    } catch (err) {
      error = err?.message ?? String(err);
      status = null;
    }
  }

  $effect(() => {
    let stop = null;
    let dead = false;
    (async () => {
      try {
        const unsub = await onAuth(load); // subscribe first, so no state change is missed
        if (dead) { unsub(); return; }
        stop = unsub;
      } catch (err) {
        error = err?.message ?? String(err);
      }
    })();
    return () => { dead = true; stop?.(); };
  });

  async function act(fn) {
    if (busy) return;
    busy = true; error = '';
    try { await fn(); } catch (err) { error = err?.message ?? String(err); }
    busy = false;
  }

  const requestAccess = () => act(() => requestEnrollment(user));
  const decide = (uid, decision) => act(async () => {
    await decideEnrollment(uid, decision);
    users = await allEnrollments();
  });
  const makeRole = (uid, r) => act(async () => {
    await setRole(uid, r);
    users = await allEnrollments();
    if (uid === user?.uid) { role = r; teacher = r === 'teacher'; }
  });
  const leave = () => act(() => signOut());
</script>

<div class="community">
  {#if feature === 'account'}
    {#if !user}
      <p class="lead">Sign in with your Google account to join the course.</p>
      <button class="primary" onclick={() => act(() => signIn())} disabled={busy}>Sign in with Google</button>
    {:else}
      <p>Signed in as <strong>{user.email}</strong>.</p>
      <p>Role: <strong>{teacher ? 'teacher' : 'student'}</strong></p>
      {#if status === 'approved' || teacher}
        <p class="ok">✓ You are enrolled in the course.</p>
      {:else if status === 'pending'}
        <p class="wait">⏳ Your request is waiting for a teacher to approve it.</p>
      {:else if status === 'rejected'}
        <p class="wait">✗ Your request to join was declined.</p>
        <button onclick={requestAccess} disabled={busy}>Ask again</button>
      {:else}
        <p>You are not enrolled yet.</p>
        <button class="primary" onclick={requestAccess} disabled={busy}>Request access</button>
      {/if}
      <button onclick={leave} disabled={busy}>Sign out</button>

      {#if teacher}
        <hr />
        <h2>Users</h2>
        {#if users.length === 0}
          <p class="muted">No users yet.</p>
        {:else}
          <table class="users">
            <thead><tr><th>Name</th><th>Email</th><th>Status</th><th>Role</th><th></th></tr></thead>
            <tbody>
              {#each users as u (u.uid)}
                <tr>
                  <td>{u.name || '—'}</td>
                  <td>{u.email || '—'}</td>
                  <td><span class="badge {u.status}">{u.status ?? '—'}</span></td>
                  <td><span class="badge {u.role ?? 'student'}">{u.role ?? 'student'}</span></td>
                  <td class="actions">
                    {#if u.status === 'pending'}
                      <button onclick={() => decide(u.uid, 'approved')} disabled={busy}>Approve</button>
                      <button onclick={() => decide(u.uid, 'rejected')} disabled={busy}>Reject</button>
                    {/if}
                    {#if (u.role ?? 'student') === 'teacher'}
                      <button onclick={() => makeRole(u.uid, 'student')} disabled={busy}>Make student</button>
                    {:else}
                      <button onclick={() => makeRole(u.uid, 'teacher')} disabled={busy}>Make teacher</button>
                    {/if}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
      {/if}
    {/if}
  {:else if status === undefined}
    <p class="muted">Loading…</p>
  {:else if !user}
    <p class="lead">Sign in with your Google account to take part.</p>
    <button class="primary" onclick={() => act(() => signIn())} disabled={busy}>Sign in with Google</button>
  {:else if status !== 'approved' && !teacher}
    {#if status === 'pending'}
      <p class="wait">⏳ Your request to join is waiting for a teacher to approve it.</p>
    {:else}
      <p>{status === 'rejected' ? 'Your request to join was declined.' : 'You are not enrolled yet.'}</p>
      <button onclick={requestAccess} disabled={busy}>{status === 'rejected' ? 'Ask again' : 'Request access'}</button>
    {/if}
  {:else if feature === 'chat'}
    <Chat {user} />
  {:else if feature === 'qa'}
    <Questions {user} {teacher} />
  {:else if feature === 'announcements'}
    <Announcements {user} {teacher} />
  {/if}
  {#if error}<p class="error">{error}</p>{/if}
</div>

<style>
  .community { margin-block: 1rem; }
  .lead { font-size: var(--sl-text-lg, 1.1rem); }
  .muted { color: var(--sl-color-gray-3); }
  .ok { color: var(--sl-color-green-high, #4c4); }
  .wait { color: var(--sl-color-orange-high, #fa3); }
  .error { color: var(--sl-color-red-high, #f66); }
  button {
    font: inherit;
    cursor: pointer;
    margin: 0.3rem 0.4rem 0.3rem 0;
    padding: 0.25rem 0.8rem;
    border: 1px solid var(--sl-color-gray-4);
    border-radius: 0.3rem;
    background: var(--sl-color-gray-6);
    color: var(--sl-color-white);
  }
  button:hover:not(:disabled) { border-color: var(--sl-color-accent); }
  button:disabled { opacity: 0.5; cursor: default; }
  button.primary { background: var(--sl-color-accent); border-color: var(--sl-color-accent); color: var(--sl-color-black); }
  .users { width: 100%; border-collapse: collapse; font-size: var(--sl-text-sm); }
  .users th, .users td { text-align: left; padding: 0.4rem 0.6rem; border-bottom: 1px solid var(--sl-color-gray-6); }
  .users th { color: var(--sl-color-gray-3); font-weight: 600; }
  .users .actions { white-space: nowrap; }
  .users button { margin: 0.15rem 0.25rem 0.15rem 0; padding: 0.15rem 0.6rem; font-size: var(--sl-text-xs); }
  .badge {
    display: inline-block; padding: 0.05rem 0.5rem; border-radius: 1rem;
    font-size: var(--sl-text-xs); background: var(--sl-color-gray-6); color: var(--sl-color-gray-2);
  }
  .badge.approved { background: var(--sl-color-accent-low); color: var(--sl-color-accent-high); }
  .badge.pending { color: var(--sl-color-orange-high, #fa3); }
  .badge.rejected { color: var(--sl-color-red-high, #f66); }
  .badge.teacher { background: var(--sl-color-accent); color: var(--sl-color-black); }
</style>
