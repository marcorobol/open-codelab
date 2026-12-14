// A small shell with a `git` command implemented on isomorphic-git, for the
// in-page Git terminal (GitTerminal.svelte). It works on any isomorphic-git
// compatible fs: LightningFS (IndexedDB) in the browser, node:fs in tests.
//
// Only what the Git slides use is implemented; everything prints output
// shaped like real git so that it matches the slides.

import * as git from 'isomorphic-git';

const DEFAULT_AUTHOR = { name: 'Student', email: 'student@example.com' };
const UNSUPPORTED = {
  rebase: 'git rebase is not available in this terminal: try it in the Learn Git Branching visualizer, or run it locally.',
  clone: 'remote repositories are not available in this terminal: run clone/pull/push/fetch locally.',
  pull: null, push: null, fetch: null, remote: null,
  mergetool: 'git mergetool needs a desktop tool: run it locally.',
  bisect: null, submodule: null, worktree: null,
};
const SHELL_COMMANDS = ['git', 'echo', 'cat', 'ls', 'touch', 'rm', 'mkdir', 'pwd', 'clear', 'help'];

export const isCommandLine = (line) => SHELL_COMMANDS.includes(tokenize(line)[0]?.value);

// ---------------------------------------------------------------- tokenizer

/** Splits a command line into tokens, operators (; && > >>) and quoted strings. */
export function tokenize(line) {
  const out = [];
  let cur = null;
  const push = () => { if (cur !== null) out.push({ value: cur }); cur = null; };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"' || c === "'") {
      const end = line.indexOf(c, i + 1);
      const s = end < 0 ? line.slice(i + 1) : line.slice(i + 1, end);
      cur = (cur ?? '') + s;
      i = end < 0 ? line.length : end;
    } else if (/\s/.test(c)) push();
    else if (c === ';') { push(); out.push({ op: ';' }); }
    else if (c === '&' && line[i + 1] === '&') { push(); out.push({ op: '&&' }); i++; }
    else if (c === '>') {
      push();
      if (line[i + 1] === '>') { out.push({ op: '>>' }); i++; } else out.push({ op: '>' });
    } else if (c === '#' && cur === null) break; // comment
    else cur = (cur ?? '') + c;
  }
  push();
  return out;
}

// ---------------------------------------------------------------- helpers

const enc = new TextEncoder();
const dec = new TextDecoder();
const short = (oid) => oid.slice(0, 7);
const firstLine = (msg) => msg.split('\n')[0];

function gitDate(ts, offset) {
  // e.g. "Mon Dec 1 10:00:00 2026 +0100" (offset is minutes, inverted sign as in Date)
  const d = new Date((ts - offset * 60) * 1000);
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const p = (n) => String(n).padStart(2, '0');
  const o = -offset;
  const tz = (o >= 0 ? '+' : '-') + p(Math.floor(Math.abs(o) / 60)) + p(Math.abs(o) % 60);
  return `${days[d.getUTCDay()]} ${months[d.getUTCMonth()]} ${d.getUTCDate()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} ${d.getUTCFullYear()} ${tz}`;
}

/** Line diff (LCS) → list of { op: ' ' | '-' | '+', line }. Fine for small files. */
function diffLines(a, b) {
  const A = a === '' ? [] : a.replace(/\n$/, '').split('\n');
  const B = b === '' ? [] : b.replace(/\n$/, '').split('\n');
  const n = A.length, m = B.length;
  const L = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  }
  const ops = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { ops.push({ op: ' ', line: A[i] }); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) ops.push({ op: '-', line: A[i++] });
    else ops.push({ op: '+', line: B[j++] });
  }
  while (i < n) ops.push({ op: '-', line: A[i++] });
  while (j < m) ops.push({ op: '+', line: B[j++] });
  return ops;
}

/** Unified diff hunks with 3 lines of context. */
function unified(ops) {
  const out = [];
  const changed = ops.map((o, k) => (o.op !== ' ' ? k : -1)).filter((k) => k >= 0);
  if (!changed.length) return out;
  let k = 0;
  while (k < changed.length) {
    let start = Math.max(0, changed[k] - 3);
    let end = Math.min(ops.length, changed[k] + 4);
    while (k + 1 < changed.length && changed[k + 1] - 3 <= end) { k++; end = Math.min(ops.length, changed[k] + 4); }
    k++;
    let aStart = 1, bStart = 1;
    for (let x = 0; x < start; x++) { if (ops[x].op !== '+') aStart++; if (ops[x].op !== '-') bStart++; }
    const slice = ops.slice(start, end);
    const aLen = slice.filter((o) => o.op !== '+').length;
    const bLen = slice.filter((o) => o.op !== '-').length;
    const range = (start, len) => (len === 1 ? `${start}` : `${len ? start : start - 1},${len}`);
    out.push(`@@ -${range(aStart, aLen)} +${range(bStart, bLen)} @@`);
    for (const o of slice) out.push(o.op + o.line);
  }
  return out;
}

// ---------------------------------------------------------------- the shell

export class GitShell {
  /** @param fs isomorphic-git compatible fs (has `.promises`) */
  constructor(fs, dir = '/repo') {
    this.fs = fs;
    this.dir = dir;
    this.p = fs.promises;
    this.cache = {};
  }

  async ensureDir() {
    try { await this.p.mkdir(this.dir); } catch { /* exists */ }
  }

  prompt = async () => {
    const b = await this.branchLabel().catch(() => null);
    return `~/repo${b ? ` (${b})` : ''} $`;
  };

  /** Runs one command line; returns the output text. `clear` returns { clear: true }. */
  async run(line) {
    await this.ensureDir();
    const tokens = tokenize(line);
    const out = [];
    let clear = false;
    let cmd = [];
    let ok = true;
    let skip = false;
    const flush = async () => {
      if (!cmd.length) return;
      const words = [];
      let redirect = null;
      for (let i = 0; i < cmd.length; i++) {
        const t = cmd[i];
        if (t.op === '>' || t.op === '>>') { redirect = { append: t.op === '>>', file: cmd[i + 1]?.value }; i++; }
        else words.push(t.value);
      }
      cmd = [];
      if (skip) return;
      try {
        const r = await this.exec(words);
        if (r?.clear) { clear = true; return; }
        let text = r ?? '';
        if (redirect) {
          if (!redirect.file) throw new Error('syntax error near unexpected token `newline\'');
          await this.writeText(redirect.file, text + (text && !text.endsWith('\n') ? '\n' : ''), redirect.append);
          text = '';
        }
        if (text) out.push(text.replace(/\n$/, ''));
        ok = true;
      } catch (e) {
        out.push(e.message.replace(/\n$/, ''));
        ok = false;
      }
    };
    for (const t of tokens) {
      if (t.op === ';' || t.op === '&&') {
        await flush();
        skip = t.op === '&&' && !ok;
        if (t.op === ';') skip = false;
      } else cmd.push(t);
    }
    await flush();
    return clear ? { clear: true, text: out.join('\n') } : { text: out.join('\n') };
  }

  // ---- files

  path(f) {
    const parts = [];
    for (const seg of f.replace(/^\.\/?/, '').split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') { if (!parts.length) throw new Error(`${f}: outside of the repository folder`); parts.pop(); }
      else parts.push(seg);
    }
    return parts.join('/');
  }
  abs(f) { const r = this.path(f); return r ? `${this.dir}/${r}` : this.dir; }

  async readText(f) { return dec.decode(await this.p.readFile(this.abs(f))); }
  async writeText(f, text, append = false) {
    const prev = append ? await this.readText(f).catch(() => '') : '';
    await this.p.writeFile(this.abs(f), enc.encode(prev + text));
  }
  async exists(f) { try { await this.p.stat(this.abs(f)); return true; } catch { return false; } }

  async rmrf(abs) {
    const st = await this.p.lstat(abs);
    if (st.isDirectory()) {
      for (const e of await this.p.readdir(abs)) await this.rmrf(`${abs}/${e}`);
      await this.p.rmdir(abs);
    } else await this.p.unlink(abs);
  }

  async exec([cmd, ...args]) {
    switch (cmd) {
      case undefined: return '';
      case 'echo': return args.filter((a) => a !== '-e' && a !== '-n').join(' ');
      case 'pwd': return '/home/student/repo';
      case 'clear': return { clear: true };
      case 'help': return this.help();
      case 'cat': {
        const outs = [];
        for (const f of args) {
          try { outs.push((await this.readText(f)).replace(/\n$/, '')); } catch { throw new Error(`cat: ${f}: No such file or directory`); }
        }
        return outs.join('\n');
      }
      case 'ls': {
        const all = args.some((a) => /^-\w*a/.test(a));
        const target = args.find((a) => !a.startsWith('-')) ?? '.';
        let entries;
        try { entries = await this.p.readdir(this.abs(target)); } catch { throw new Error(`ls: cannot access '${target}': No such file or directory`); }
        entries = entries.filter((e) => all || !e.startsWith('.')).sort();
        const shown = [];
        for (const e of entries) {
          const st = await this.p.stat(`${this.abs(target)}/${e}`);
          shown.push(st.isDirectory() ? `${e}/` : e);
        }
        return shown.join('  ');
      }
      case 'touch':
        for (const f of args) if (!(await this.exists(f))) await this.writeText(f, '');
        return '';
      case 'mkdir':
        for (const f of args.filter((a) => !a.startsWith('-'))) {
          const parts = this.path(f).split('/');
          for (let i = 1; i <= parts.length; i++) {
            try { await this.p.mkdir(`${this.dir}/${parts.slice(0, i).join('/')}`); } catch { /* exists */ }
          }
        }
        return '';
      case 'rm': {
        const recursive = args.some((a) => /^-\w*r/i.test(a));
        for (const f of args.filter((a) => !a.startsWith('-'))) {
          if (!(await this.exists(f))) throw new Error(`rm: cannot remove '${f}': No such file or directory`);
          const st = await this.p.stat(this.abs(f));
          if (st.isDirectory() && !recursive) throw new Error(`rm: cannot remove '${f}': Is a directory`);
          await this.rmrf(this.abs(f));
        }
        return '';
      }
      case 'git': return this.git(args);
      default: throw new Error(`${cmd}: command not found (type "help" for the available commands)`);
    }
  }

  help() {
    return [
      'A git terminal running in your browser (isomorphic-git). Files live in ~/repo.',
      'Shell:  echo "text" > file   echo "more" >> file   cat  ls  touch  mkdir  rm  clear',
      'Git:    init config status add rm diff commit log show branch switch checkout merge',
      '        tag restore reset revert cherry-pick stash',
      'Not available here: rebase, clone, pull, push, fetch, remote (use Learn Git Branching or run them locally).',
    ].join('\n');
  }

  // ---- git plumbing helpers

  g(extra = {}) { return { fs: this.fs, dir: this.dir, cache: this.cache, ...extra }; }

  async isRepo() { try { await this.p.stat(`${this.dir}/.git`); return true; } catch { return false; } }

  async requireRepo() {
    if (!(await this.isRepo())) throw new Error('fatal: not a git repository (or any of the parent directories): .git');
  }

  async branchLabel() {
    if (!(await this.isRepo())) return null;
    const b = await git.currentBranch(this.g());
    if (b) return b;
    return short(await git.resolveRef(this.g({ ref: 'HEAD' })));
  }

  async headOid() {
    try { return await git.resolveRef(this.g({ ref: 'HEAD' })); } catch { return null; }
  }

  async author() {
    const name = (await git.getConfig(this.g({ path: 'user.name' }))) ?? DEFAULT_AUTHOR.name;
    const email = (await git.getConfig(this.g({ path: 'user.email' }))) ?? DEFAULT_AUTHOR.email;
    // strictly increasing timestamps keep `log` ordered even when commands run in the same second
    const file = `${this.dir}/.git/open-codelab-clock`;
    let last = 0;
    try { last = Number(dec.decode(await this.p.readFile(file))) || 0; } catch { /* first commit */ }
    const timestamp = Math.max(Math.floor(Date.now() / 1000), last + 1);
    await this.p.writeFile(file, enc.encode(String(timestamp)));
    return { name, email, timestamp, timezoneOffset: new Date().getTimezoneOffset() };
  }

  /** Resolves HEAD, HEAD~2, main^, a tag or a (short) oid to a commit oid. */
  async rev(spec) {
    const m = spec.match(/^(.*?)((?:[~^]\d*)*)$/);
    let base = m[1] || 'HEAD';
    let oid;
    try { oid = await git.resolveRef(this.g({ ref: base })); } catch {
      try { oid = await git.expandOid(this.g({ oid: base })); } catch {
        throw new Error(`fatal: ambiguous argument '${spec}': unknown revision or path not in the working tree.`);
      }
    }
    // annotated tags → commit
    try { const t = await git.readTag(this.g({ oid })); oid = t.tag.object; } catch { /* not a tag object */ }
    for (const [, op, n] of m[2].matchAll(/([~^])(\d*)/g)) {
      const count = n === '' ? 1 : Number(n);
      if (op === '~') {
        for (let i = 0; i < count; i++) {
          const c = await git.readCommit(this.g({ oid }));
          if (!c.commit.parent.length) throw new Error(`fatal: ambiguous argument '${spec}': unknown revision or path not in the working tree.`);
          oid = c.commit.parent[0];
        }
      } else {
        const c = await git.readCommit(this.g({ oid }));
        const p = c.commit.parent[(count || 1) - 1];
        if (!p) throw new Error(`fatal: ambiguous argument '${spec}': unknown revision or path not in the working tree.`);
        oid = p;
      }
    }
    return oid;
  }

  async isRev(spec) { try { await this.rev(spec); return true; } catch { return false; } }

  /** Files that differ between two trees (oids or null for empty), with contents. */
  async treeChanges(fromOid, toOid) {
    const trees = [git.TREE({ ref: fromOid ?? undefined }), git.TREE({ ref: toOid })];
    if (!fromOid) {
      const files = await git.listFiles(this.g({ ref: toOid }));
      const out = [];
      for (const f of files) {
        const { blob } = await git.readBlob(this.g({ oid: toOid, filepath: f }));
        out.push({ path: f, a: null, b: dec.decode(blob) });
      }
      return out;
    }
    const res = await git.walk(this.g({
      trees,
      map: async (filepath, [A, B]) => {
        if (filepath === '.') return undefined;
        const ta = A && (await A.type()), tb = B && (await B.type());
        if (ta === 'tree' || tb === 'tree') return undefined;
        const oa = A && (await A.oid()), ob = B && (await B.oid());
        if (oa === ob) return undefined;
        return {
          path: filepath,
          a: A ? dec.decode(await A.content()) : null,
          b: B ? dec.decode(await B.content()) : null,
        };
      },
    }));
    return res.filter(Boolean);
  }

  /** Same for HEAD↔index (staged) or index↔worktree (unstaged). */
  async indexChanges(staged) {
    const head = await this.headOid();
    const trees = staged ? [head ? git.TREE({ ref: head }) : null, git.STAGE()] : [git.STAGE(), git.WORKDIR()];
    if (staged && !head) trees[0] = git.TREE({ ref: undefined });
    const tracked = new Set(await git.listFiles(this.g()));
    const res = await git.walk(this.g({
      trees: staged && !head ? [git.STAGE()] : trees,
      map: async (filepath, entries) => {
        if (filepath === '.') return undefined;
        let A, B;
        if (staged && !head) { [B] = entries; A = null; } else [A, B] = entries;
        const ta = A && (await A.type()), tb = B && (await B.type());
        if (ta === 'tree' || tb === 'tree') return undefined;
        if (!staged && !tracked.has(filepath)) return undefined; // untracked files are not in `git diff`
        // STAGE entries have no content(): read the blob by oid
        const read = async (E, isStage) => (E ? dec.decode(isStage ? (await git.readBlob(this.g({ oid: await E.oid() }))).blob : await E.content()) : null);
        const ca = await read(A, !staged);
        const cb = await read(B, staged);
        if (ca === cb) return undefined;
        return { path: filepath, a: ca, b: cb };
      },
    }));
    return res.filter(Boolean);
  }

  patch(changes) {
    const out = [];
    for (const { path, a, b } of changes) {
      out.push(`diff --git a/${path} b/${path}`);
      if (a === null) out.push('new file mode 100644');
      if (b === null) out.push('deleted file mode 100644');
      out.push(a === null ? '--- /dev/null' : `--- a/${path}`);
      out.push(b === null ? '+++ /dev/null' : `+++ b/${path}`);
      out.push(...unified(diffLines(a ?? '', b ?? '')));
    }
    return out.join('\n');
  }

  stat(changes, withFiles = true) {
    let ins = 0, del = 0;
    const rows = changes.map(({ path, a, b }) => {
      const ops = diffLines(a ?? '', b ?? '');
      const i = ops.filter((o) => o.op === '+').length, d = ops.filter((o) => o.op === '-').length;
      ins += i; del += d;
      return { path, i, d };
    });
    const width = Math.max(0, ...rows.map((r) => r.path.length));
    const lines = withFiles ? rows.map((r) => ` ${r.path.padEnd(width)} | ${r.i + r.d} ${'+'.repeat(r.i)}${'-'.repeat(r.d)}`) : [];
    const parts = [`${changes.length} file${changes.length === 1 ? '' : 's'} changed`];
    if (ins || !del) parts.push(`${ins} insertion${ins === 1 ? '' : 's'}(+)`);
    if (del) parts.push(`${del} deletion${del === 1 ? '' : 's'}(-)`);
    lines.push(' ' + parts.join(', '));
    return lines.join('\n');
  }

  async refsByOid() {
    const map = new Map();
    const add = (oid, label) => { if (!map.has(oid)) map.set(oid, []); map.get(oid).push(label); };
    const current = await git.currentBranch(this.g());
    const head = await this.headOid();
    for (const b of await git.listBranches(this.g())) {
      const oid = await git.resolveRef(this.g({ ref: b }));
      add(oid, b === current ? `HEAD -> ${b}` : b);
    }
    if (!current && head) add(head, 'HEAD');
    for (const t of await git.listTags(this.g())) add(await this.rev(t), `tag: ${t}`);
    for (const labels of map.values()) labels.sort((x, y) => (y.startsWith('HEAD') ? 1 : 0) - (x.startsWith('HEAD') ? 1 : 0));
    return map;
  }

  /** Commits reachable from `starts`, newest first, children before parents. */
  async collect(starts) {
    const commits = new Map();
    const stack = [...starts];
    while (stack.length) {
      const oid = stack.pop();
      if (commits.has(oid)) continue;
      const c = await git.readCommit(this.g({ oid }));
      commits.set(oid, c);
      stack.push(...c.commit.parent);
    }
    const pending = new Map([...commits.keys()].map((o) => [o, 0]));
    for (const c of commits.values()) for (const p of c.commit.parent) if (pending.has(p)) pending.set(p, pending.get(p) + 1);
    const ready = [...commits.keys()].filter((o) => pending.get(o) === 0);
    const ordered = [];
    const ts = (o) => commits.get(o).commit.committer.timestamp;
    while (ready.length) {
      ready.sort((x, y) => ts(y) - ts(x));
      const o = ready.shift();
      ordered.push(commits.get(o));
      for (const p of commits.get(o).commit.parent) {
        pending.set(p, pending.get(p) - 1);
        if (pending.get(p) === 0) ready.push(p);
      }
    }
    return ordered;
  }

  /** ASCII graph like `git log --graph`: returns [prefix, followUpRows] per commit. */
  graph(ordered) {
    let lanes = [];
    const rows = [];
    for (const c of ordered) {
      let idx = lanes.indexOf(c.oid);
      if (idx < 0) { lanes.push(c.oid); idx = lanes.length - 1; }
      const prefix = lanes.map((l, i) => (i === idx ? '*' : '|')).join(' ');
      const after = [];
      const parents = c.commit.parent;
      const next = [...lanes];
      if (!parents.length) next.splice(idx, 1);
      else {
        next[idx] = parents[0];
        const extra = parents.slice(1).filter((p) => !next.includes(p));
        if (extra.length) {
          next.splice(idx + 1, 0, ...extra);
          after.push(next.map((l, i) => (i === idx + 1 ? '\\' : '|')).join(' ').replace(/ \\/, '\\').padEnd(0));
        }
      }
      // two lanes waiting for the same commit: merge them
      for (let i = next.length - 1; i >= 0; i--) {
        const first = next.indexOf(next[i]);
        if (first < i) {
          after.push(next.map((l, k) => (k === i ? '/' : '|')).join(' ').replace(/\| \/$/, '|/').replace(/ \//, '/'));
          next.splice(i, 1);
        }
      }
      lanes = next;
      rows.push({ c, prefix, after, width: lanes.length });
    }
    return rows;
  }

  // ---- git porcelain

  async git(args) {
    const [sub, ...a] = args;
    if (!sub || sub === 'help' || sub === '--help') return this.help();
    if (sub === 'version' || sub === '--version') return `git version 2.47.0 (isomorphic-git ${git.version()} in your browser)`;
    if (sub in UNSUPPORTED) throw new Error(UNSUPPORTED[sub] ?? `git ${sub} needs a remote repository: run it locally (or try remotes in Learn Git Branching).`);
    if (sub === 'init') return this.init();
    await this.requireRepo();
    const handlers = {
      config: () => this.config(a),
      status: () => this.status(a),
      add: () => this.add(a),
      rm: () => this.rm(a),
      diff: () => this.diff(a),
      commit: () => this.commit(a),
      log: () => this.log(a),
      show: () => this.show(a),
      branch: () => this.branch(a),
      switch: () => this.switch(a),
      checkout: () => this.checkout(a),
      merge: () => this.merge(a),
      tag: () => this.tag(a),
      restore: () => this.restore(a),
      reset: () => this.reset(a),
      revert: () => this.revert(a),
      'cherry-pick': () => this.cherryPick(a),
      stash: () => this.stash(a),
    };
    if (!handlers[sub]) throw new Error(`git: '${sub}' is not a git command (or not available in this terminal). See 'git help'.`);
    return handlers[sub]();
  }

  async init() {
    const again = await this.isRepo();
    await git.init(this.g({ defaultBranch: 'main' }));
    if (!again) {
      // default identity (stash needs one); `git config user.name ...` overrides it
      await git.setConfig(this.g({ path: 'user.name', value: DEFAULT_AUTHOR.name }));
      await git.setConfig(this.g({ path: 'user.email', value: DEFAULT_AUTHOR.email }));
    }
    return `${again ? 'Reinitialized existing' : 'Initialized empty'} Git repository in /home/student/repo/.git/`;
  }

  async config(a) {
    const args = a.filter((x) => !['--global', '--local', '--system'].includes(x));
    if (args[0] === '--list' || args[0] === '-l') {
      return dec.decode(await this.p.readFile(`${this.dir}/.git/config`)).trim();
    }
    const [key, ...val] = args;
    if (!key) throw new Error('usage: git config <name> [<value>]');
    if (!val.length) {
      const v = await git.getConfig(this.g({ path: key }));
      if (v === undefined) throw new Error('');
      return String(v);
    }
    await git.setConfig(this.g({ path: key, value: val.join(' ') }));
    return '';
  }

  async mergeHead() {
    try { return dec.decode(await this.p.readFile(`${this.dir}/.git/MERGE_HEAD`)).trim(); } catch { return null; }
  }

  async status(a) {
    const shortFmt = a.includes('-s') || a.includes('--short');
    const matrix = await git.statusMatrix(this.g());
    const staged = [], untracked = [];
    let unstaged = [];
    for (const [f, h, w, s] of matrix) {
      if (h === 0 && w === 2 && s === 0) { untracked.push(f); continue; }
      if (h === 0 && s !== 0) staged.push(['new file', f]);
      else if (h === 1 && s === 0) staged.push(['deleted', f]);
      else if (h === 1 && (s === 2 || s === 3) && !(w === 1 && s === 1)) {
        if (!(s === 2 && w === 1)) staged.push(['modified', f]);
      }
      if (w === 0 && s !== 0) unstaged.push(['deleted', f]);
      else if (s !== 0 && ((s === 1 && w === 2) || s === 3)) unstaged.push(['modified', f]);
    }
    if (shortFmt) {
      const code = new Map();
      for (const [k, f] of staged) code.set(f, [k === 'new file' ? 'A' : k === 'deleted' ? 'D' : 'M', ' ']);
      for (const [k, f] of unstaged) { const c = code.get(f) ?? [' ', ' ']; c[1] = k === 'deleted' ? 'D' : 'M'; code.set(f, c); }
      return [...[...code].map(([f, c]) => `${c.join('')} ${f}`), ...untracked.map((f) => `?? ${f}`)].join('\n');
    }
    const out = [];
    const b = await git.currentBranch(this.g());
    const head = await this.headOid();
    out.push(b ? `On branch ${b}` : `HEAD detached at ${short(head)}`);
    if (!head) out.push('', 'No commits yet');
    const mh = await this.mergeHead();
    let unmerged = [];
    if (mh) {
      const conflicts = await this.p.readFile(`${this.dir}/.git/IS_CONFLICTS`).then((b) => dec.decode(b).split('\n').filter(Boolean)).catch(() => []);
      unmerged = conflicts.filter((f) => matrix.some(([g, , w, st]) => g === f && st !== 2 && w !== 0));
      if (unmerged.length) out.push('', 'You have unmerged paths.', '  (fix conflicts and run "git commit")', '  (use "git merge --abort" to abort the merge)');
      else out.push('', 'All conflicts fixed but you are still merging.', '  (use "git commit" to conclude merge)');
    }
    if (staged.length) {
      out.push('', 'Changes to be committed:', '  (use "git restore --staged <file>..." to unstage)');
      for (const [k, f] of staged) out.push(`\t${(k + ':').padEnd(12)}${f}`);
    }
    if (unmerged.length) {
      out.push('', 'Unmerged paths:', '  (use "git add <file>..." to mark resolution)');
      for (const f of unmerged) out.push(`\tboth modified:   ${f}`);
    }
    unstaged = unstaged.filter(([, f]) => !unmerged.includes(f));
    if (unstaged.length) {
      out.push('', 'Changes not staged for commit:', '  (use "git add <file>..." to update what will be committed)',
        '  (use "git restore <file>..." to discard changes in working directory)');
      for (const [k, f] of unstaged) out.push(`\t${(k + ':').padEnd(12)}${f}`);
    }
    if (untracked.length) {
      out.push('', 'Untracked files:', '  (use "git add <file>..." to include in what will be committed)');
      for (const f of untracked) out.push(`\t${f}`);
    }
    out.push('');
    if (!staged.length && !unstaged.length && !unmerged.length) {
      if (untracked.length) out.push('nothing added to commit but untracked files present (use "git add" to track)');
      else out.push(head ? 'nothing to commit, working tree clean' : 'nothing to commit (create/copy files and use "git add" to track)');
    } else if (!staged.length) out.push('no changes added to commit (use "git add" and/or "git commit -a")');
    return out.join('\n');
  }

  async add(a) {
    const paths = a.filter((x) => !x.startsWith('-'));
    const all = a.includes('-A') || a.includes('--all');
    if (!paths.length && !all) return 'Nothing specified, nothing added.\nhint: Maybe you wanted to say \'git add .\'?';
    const matrix = await git.statusMatrix(this.g());
    const everything = all || paths.some((p) => this.path(p) === '');
    const targets = everything ? [''] : paths.map((p) => this.path(p));
    let matched = false;
    for (const [f, h, w, s] of matrix) {
      if (!targets.some((t) => t === '' || f === t || f.startsWith(t + '/'))) continue;
      matched = true;
      if (w === 0) { if (s !== 0) await git.remove(this.g({ filepath: f })); }
      else if (!(h === 1 && w === 1 && s === 1)) await git.add(this.g({ filepath: f }));
    }
    if (!matched && !everything) throw new Error(`fatal: pathspec '${paths[0]}' did not match any files`);
    return '';
  }

  async rm(a) {
    const cached = a.includes('--cached');
    const files = a.filter((x) => !x.startsWith('-'));
    const tracked = new Set(await git.listFiles(this.g()));
    const out = [];
    for (const f of files) {
      const p = this.path(f);
      if (!tracked.has(p)) throw new Error(`fatal: pathspec '${f}' did not match any files`);
      await git.remove(this.g({ filepath: p }));
      if (!cached) await this.p.unlink(this.abs(p)).catch(() => {});
      out.push(`rm '${p}'`);
    }
    return out.join('\n');
  }

  async diff(a) {
    const staged = a.includes('--staged') || a.includes('--cached');
    const revs = a.filter((x) => !x.startsWith('-'));
    let changes;
    if (revs.length >= 2) changes = await this.treeChanges(await this.rev(revs[0]), await this.rev(revs[1]));
    else if (revs.length === 1 && (await this.isRev(revs[0]))) {
      // commit ↔ working tree
      const base = await this.rev(revs[0]);
      const files = new Set([...(await git.listFiles(this.g({ ref: base }))), ...(await git.listFiles(this.g()))]);
      changes = [];
      for (const f of files) {
        const av = await git.readBlob(this.g({ oid: base, filepath: f })).then((r) => dec.decode(r.blob)).catch(() => null);
        const bv = await this.readText(f).catch(() => null);
        if (av !== bv) changes.push({ path: f, a: av, b: bv });
      }
    } else changes = await this.indexChanges(staged);
    if (revs.length === 1 && !(await this.isRev(revs[0]))) changes = changes.filter((c) => c.path === this.path(revs[0]));
    return this.patch(changes);
  }

  async commit(a) {
    let message = null, all = false, amend = false;
    for (let i = 0; i < a.length; i++) {
      const t = a[i];
      if (t === '--amend') amend = true;
      else if (t === '--all') all = true;
      else if (t === '--message' || t.startsWith('--message=')) message = t.includes('=') ? t.split('=').slice(1).join('=') : a[++i];
      else if (/^-[a-zA-Z]+/.test(t) && !t.startsWith('--')) {
        for (let k = 1; k < t.length; k++) {
          if (t[k] === 'a') all = true;
          else if (t[k] === 'm') { message = t.slice(k + 1) || a[++i]; break; }
        }
      }
    }
    if (message === null && !amend) {
      throw new Error('This terminal has no text editor: write the message with -m, e.g. git commit -m "first commit"');
    }
    if (all) {
      for (const [f, h, w, s] of await git.statusMatrix(this.g())) {
        if (h === 1 && w === 0) await git.remove(this.g({ filepath: f }));
        else if (h === 1 && w === 2 && s !== 2) await git.add(this.g({ filepath: f }));
      }
    }
    const head = await this.headOid();
    const mh = await this.mergeHead();
    const changesStaged = (await this.indexChanges(true)).length > 0;
    if (!changesStaged && !mh && !amend) {
      const st = await this.status([]);
      throw new Error(st.split('\n').filter((l) => !l.startsWith('  (')).join('\n'));
    }
    const author = await this.author();
    let parent;
    if (mh) parent = [head, mh];
    if (amend) {
      const prev = await git.readCommit(this.g({ oid: head }));
      parent = prev.commit.parent;
      message = message ?? prev.commit.message;
    }
    const oid = await git.commit(this.g({ message, author, committer: author, ...(parent ? { parent } : {}) }));
    if (mh) {
      await this.p.unlink(`${this.dir}/.git/MERGE_HEAD`).catch(() => {});
      await this.p.unlink(`${this.dir}/.git/IS_CONFLICTS`).catch(() => {});
    }
    const branch = await this.branchLabel();
    const changes = await this.treeChanges(parent ? parent[0] ?? null : head, oid);
    const root = !head ? ' (root-commit)' : '';
    return `[${branch}${root} ${short(oid)}] ${firstLine(message)}\n${this.stat(changes, false)}`;
  }

  formatCommit(c, refs, { oneline, decorate = true, prefix = '', cont = '' }) {
    const labels = decorate && refs.get(c.oid);
    const deco = labels ? ` (${labels.join(', ')})` : '';
    const { author, message } = c.commit;
    if (oneline) return [`${prefix}${short(c.oid)}${deco} ${firstLine(message)}`];
    const lines = [`${prefix}commit ${c.oid}${deco}`];
    if (c.commit.parent.length > 1) lines.push(`${cont}Merge: ${c.commit.parent.map(short).join(' ')}`);
    lines.push(`${cont}Author: ${author.name} <${author.email}>`, `${cont}Date:   ${gitDate(author.timestamp, author.timezoneOffset)}`, cont.trimEnd());
    for (const l of message.replace(/\n$/, '').split('\n')) lines.push(`${cont}    ${l}`);
    return lines;
  }

  async log(a) {
    const flag = (f) => a.includes(f);
    const oneline = flag('--oneline');
    const graph = flag('--graph');
    const withStat = flag('--stat');
    const withPatch = flag('--patch') || flag('-p');
    const nIdx = a.findIndex((x) => /^-\d+$/.test(x) || x === '-n');
    const limit = nIdx < 0 ? Infinity : a[nIdx] === '-n' ? Number(a[nIdx + 1]) : Number(a[nIdx].slice(1));
    const revArgs = a.filter((x, i) => !x.startsWith('-') && !(nIdx >= 0 && a[nIdx] === '-n' && i === nIdx + 1));
    const head = await this.headOid();
    if (!head && !flag('--all')) {
      const b = await git.currentBranch(this.g());
      throw new Error(`fatal: your current branch '${b}' does not have any commits yet`);
    }
    let starts;
    if (flag('--all')) {
      starts = [];
      for (const b of await git.listBranches(this.g())) starts.push(await git.resolveRef(this.g({ ref: b })));
      for (const t of await git.listTags(this.g())) starts.push(await this.rev(t));
      if (head) starts.push(head);
    } else starts = revArgs.length ? [await this.rev(revArgs[0])] : [head];
    const ordered = (await this.collect(starts)).slice(0, limit);
    const refs = await this.refsByOid();
    const out = [];
    const rows = graph ? this.graph(ordered) : ordered.map((c) => ({ c, prefix: '', after: [], width: 1 }));
    for (const { c, prefix, after, width } of rows) {
      const lane = graph ? Array(Math.max(width, 1)).fill('|').join(' ') + ' ' : '';
      const pre = graph ? prefix + ' ' : '';
      out.push(...this.formatCommit(c, refs, { oneline, prefix: pre, cont: lane }));
      if (withStat || withPatch) {
        const changes = await this.treeChanges(c.commit.parent[0] ?? null, c.oid);
        if (!oneline) out.push(lane.trimEnd());
        const body = withPatch ? this.patch(changes) : this.stat(changes);
        out.push(...body.split('\n').map((l) => lane + l));
        if (!oneline) out.push(lane.trimEnd());
      } else if (!oneline && !graph) out.push('');
      out.push(...after);
    }
    while (out.length && out[out.length - 1].trim() === '') out.pop();
    return out.join('\n');
  }

  async show(a) {
    const oid = await this.rev(a.find((x) => !x.startsWith('-')) ?? 'HEAD');
    const c = await git.readCommit(this.g({ oid }));
    const refs = await this.refsByOid();
    const lines = this.formatCommit(c, refs, { oneline: false });
    const changes = await this.treeChanges(c.commit.parent[0] ?? null, oid);
    return [...lines, '', a.includes('--stat') ? this.stat(changes) : this.patch(changes)].join('\n');
  }

  async branch(a) {
    const del = a.find((x) => x === '-d' || x === '-D' || x === '--delete');
    const names = a.filter((x) => !x.startsWith('-'));
    if (del) {
      const out = [];
      for (const n of names) {
        if (n === (await git.currentBranch(this.g()))) throw new Error(`error: cannot delete branch '${n}' used by worktree at '/home/student/repo'`);
        const oid = await git.resolveRef(this.g({ ref: n })).catch(() => { throw new Error(`error: branch '${n}' not found.`); });
        await git.deleteBranch(this.g({ ref: n }));
        out.push(`Deleted branch ${n} (was ${short(oid)}).`);
      }
      return out.join('\n');
    }
    if (names.length) {
      if (!(await this.headOid())) throw new Error(`fatal: not a valid object name: '${await git.currentBranch(this.g())}'`);
      const object = names[1] ? await this.rev(names[1]) : undefined;
      try { await git.branch(this.g({ ref: names[0], object })); } catch (e) {
        if (e.code === 'AlreadyExistsError') throw new Error(`fatal: a branch named '${names[0]}' already exists`);
        throw e;
      }
      return '';
    }
    const current = await git.currentBranch(this.g());
    const branches = await git.listBranches(this.g());
    const verbose = a.includes('-v');
    const out = [];
    if (!current && (await this.headOid())) out.push(`* (HEAD detached at ${short(await this.headOid())})`);
    for (const b of branches.sort()) {
      let line = `${b === current ? '*' : ' '} ${b}`;
      if (verbose) {
        const oid = await git.resolveRef(this.g({ ref: b }));
        const c = await git.readCommit(this.g({ oid }));
        line += ` ${short(oid)} ${firstLine(c.commit.message)}`;
      }
      out.push(line);
    }
    return out.join('\n');
  }

  async doCheckout(ref, create, startPoint) {
    const branches = await git.listBranches(this.g());
    if (create) {
      if (branches.includes(ref)) throw new Error(`fatal: a branch named '${ref}' already exists`);
      await git.branch(this.g({ ref, object: startPoint ? await this.rev(startPoint) : undefined }));
    }
    try {
      if (branches.includes(ref) || create) await git.checkout(this.g({ ref }));
      else {
        const oid = await this.rev(ref);
        await git.checkout(this.g({ ref: oid }));
        return `Note: switching to '${ref}'.\n\nYou are in 'detached HEAD' state. You can look around, make experimental\nchanges and commit them. Switch back with: git switch -\n\nHEAD is now at ${short(oid)} ${firstLine((await git.readCommit(this.g({ oid }))).commit.message)}`;
      }
    } catch (e) {
      if (e.code === 'CheckoutConflictError') {
        throw new Error(`error: Your local changes to the following files would be overwritten by checkout:\n\t${(e.data?.filepaths ?? []).join('\n\t')}\nPlease commit your changes or stash them before you switch branches.\nAborting`);
      }
      throw e;
    }
    return create ? `Switched to a new branch '${ref}'` : `Switched to branch '${ref}'`;
  }

  async switch(a) {
    const create = a.find((x) => x === '-c' || x === '-C' || x === '--create');
    const names = a.filter((x) => !x.startsWith('-'));
    if (!names.length) throw new Error('fatal: missing branch or commit argument');
    const branches = await git.listBranches(this.g());
    if (!create && !branches.includes(names[0])) {
      if (a.includes('--detach') || a.includes('-d')) return this.doCheckout(names[0], false);
      throw new Error(`fatal: invalid reference: ${names[0]}`);
    }
    return this.doCheckout(names[0], !!create, names[1]);
  }

  async checkout(a) {
    const dash = a.indexOf('--');
    if (dash >= 0) return this.restore(a.slice(dash + 1));
    const create = a.find((x) => x === '-b' || x === '-B');
    const names = a.filter((x) => !x.startsWith('-'));
    if (!names.length) throw new Error('fatal: you must specify a branch or a commit');
    if (!create && !(await this.isRev(names[0])) && !(await git.listBranches(this.g())).includes(names[0])) {
      const tracked = await git.listFiles(this.g());
      if (tracked.includes(this.path(names[0]))) return this.restore(names);
      throw new Error(`error: pathspec '${names[0]}' did not match any file(s) known to git`);
    }
    return this.doCheckout(names[0], !!create, names[1]);
  }

  async merge(a) {
    if (a.includes('--abort')) {
      if (!(await this.mergeHead())) throw new Error('fatal: There is no merge to abort (MERGE_HEAD missing).');
      await this.p.unlink(`${this.dir}/.git/MERGE_HEAD`);
      const b = await git.currentBranch(this.g());
      await git.checkout(this.g({ ref: b ?? (await this.headOid()), force: true }));
      return '';
    }
    const theirs = a.find((x) => !x.startsWith('-'));
    if (!theirs) throw new Error('fatal: No remote for the current branch.');
    const ours = await git.currentBranch(this.g());
    const before = await this.headOid();
    const theirOid = await this.rev(theirs);
    const author = await this.author();
    const noFF = a.includes('--no-ff');
    let result;
    try {
      result = await git.merge(this.g({
        ours, theirs: (await git.listBranches(this.g())).includes(theirs) ? theirs : theirOid, fastForward: !noFF, abortOnConflict: false,
        message: `Merge branch '${theirs}'${ours && ours !== 'main' && ours !== 'master' ? ` into ${ours}` : ''}`,
        author, committer: author,
      }));
    } catch (e) {
      if (e.code === 'MergeConflictError') {
        await this.p.writeFile(`${this.dir}/.git/MERGE_HEAD`, enc.encode(theirOid + '\n'));
        const files = e.data?.filepaths ?? [];
        await this.p.writeFile(`${this.dir}/.git/IS_CONFLICTS`, enc.encode(files.join('\n')));
        return [...files.map((f) => `Auto-merging ${f}\nCONFLICT (content): Merge conflict in ${f}`),
          'Automatic merge failed; fix conflicts and then commit the result.'].join('\n');
      }
      if (e.code === 'MergeNotSupportedError') throw new Error('error: this merge is too complex for the browser terminal (try it locally).');
      throw e;
    }
    if (result.alreadyMerged) return 'Already up to date.';
    // bring the working tree to the merged commit
    await git.checkout(this.g({ ref: ours }));
    const changes = await this.treeChanges(before, result.oid);
    if (result.fastForward) return `Updating ${short(before)}..${short(result.oid)}\nFast-forward\n${this.stat(changes)}`;
    return `Merge made by the 'ort' strategy.\n${this.stat(changes)}`;
  }

  async tag(a) {
    const del = a.includes('-d');
    const names = a.filter((x) => !x.startsWith('-'));
    if (del) { await git.deleteTag(this.g({ ref: names[0] })); return `Deleted tag '${names[0]}'`; }
    if (!names.length) return (await git.listTags(this.g())).sort().join('\n');
    await git.tag(this.g({ ref: names[0], object: names[1] ? await this.rev(names[1]) : undefined }));
    return '';
  }

  async restore(a) {
    const staged = a.includes('--staged') || a.includes('-S');
    const sourceArg = a.find((x) => x.startsWith('--source=') || x.startsWith('-s'));
    const source = sourceArg ? (sourceArg.startsWith('--source=') ? sourceArg.slice(9) : sourceArg.slice(2)) : null;
    const files = a.filter((x) => !x.startsWith('-'));
    if (!files.length) throw new Error('fatal: you must specify path(s) to restore');
    for (const f of files) {
      const p = this.path(f);
      if (staged) { await git.resetIndex(this.g({ filepath: p, ref: source ?? 'HEAD' })); continue; }
      let content = null;
      if (source) {
        const oid = await this.rev(source);
        content = await git.readBlob(this.g({ oid, filepath: p })).then((r) => r.blob).catch(() => null);
      } else {
        const [entry] = await git.walk(this.g({
          trees: [git.STAGE()],
          map: async (fp, [s]) => (fp === p && s && (await s.type()) === 'blob' ? (await git.readBlob(this.g({ oid: await s.oid() }))).blob : undefined),
        }));
        content = entry ?? null;
      }
      if (content === null) throw new Error(`error: pathspec '${f}' did not match any file(s) known to git`);
      await this.p.writeFile(this.abs(p), content);
    }
    return '';
  }

  async reset(a) {
    const mode = a.includes('--hard') ? 'hard' : a.includes('--soft') ? 'soft' : 'mixed';
    const words = a.filter((x) => !x.startsWith('-'));
    const head = await this.headOid();
    // `git reset [<rev>] <file>...`: unstage
    if (words.length && !(await this.isRev(words[0])) || words.length > 1) {
      const isRevFirst = await this.isRev(words[0]);
      const ref = isRevFirst ? words[0] : 'HEAD';
      for (const f of isRevFirst ? words.slice(1) : words) await git.resetIndex(this.g({ filepath: this.path(f), ref: await this.rev(ref) }));
      return '';
    }
    const target = await this.rev(words[0] ?? 'HEAD');
    const branch = await git.currentBranch(this.g());
    if (branch) await git.writeRef(this.g({ ref: `refs/heads/${branch}`, value: target, force: true }));
    else await git.writeRef(this.g({ ref: 'HEAD', value: target, force: true }));
    await this.p.unlink(`${this.dir}/.git/MERGE_HEAD`).catch(() => {});
    if (mode === 'soft') return '';
    // index ← target
    const files = new Set([...(await git.listFiles(this.g())), ...(await git.listFiles(this.g({ ref: target })))]);
    for (const f of files) await git.resetIndex(this.g({ filepath: f, ref: target }));
    if (mode === 'mixed') {
      const changed = (await this.indexChanges(false)).map((c) => `M\t${c.path}`);
      return changed.length ? `Unstaged changes after reset:\n${changed.join('\n')}` : '';
    }
    await git.checkout(this.g({ ref: branch ?? target, force: true }));
    // files that were tracked before but not in the target: removed like real git
    if (head) {
      for (const f of await git.listFiles(this.g({ ref: head }))) {
        if (!files.has(f)) continue;
        const inTarget = await git.readBlob(this.g({ oid: target, filepath: f })).then(() => true).catch(() => false);
        if (!inTarget) await this.p.unlink(this.abs(f)).catch(() => {});
      }
    }
    const c = await git.readCommit(this.g({ oid: target }));
    return `HEAD is now at ${short(target)} ${firstLine(c.commit.message)}`;
  }

  async revert(a) {
    const spec = a.find((x) => !x.startsWith('-'));
    if (!spec) throw new Error('usage: git revert <commit>');
    const oid = await this.rev(spec);
    const c = await git.readCommit(this.g({ oid }));
    if (c.commit.parent.length !== 1) throw new Error('error: reverting merge (or root) commits is not supported in the browser terminal: try it locally.');
    if ((await this.indexChanges(true)).length || (await this.indexChanges(false)).length) {
      throw new Error('error: your local changes would be overwritten by revert.\nhint: commit your changes or stash them to proceed.');
    }
    const parent = c.commit.parent[0];
    const head = await this.headOid();
    const changes = await this.treeChanges(parent, oid);
    for (const ch of changes) {
      const now = await git.readBlob(this.g({ oid: head, filepath: ch.path })).then((r) => dec.decode(r.blob)).catch(() => null);
      if (now !== ch.b) {
        throw new Error(`error: could not revert ${short(oid)}: ${ch.path} changed in later commits.\nhint: conflict resolution for revert is not supported in the browser terminal: try it locally.`);
      }
    }
    for (const ch of changes) {
      if (ch.a === null) { await this.p.unlink(this.abs(ch.path)); await git.remove(this.g({ filepath: ch.path })); }
      else { await this.writeText(ch.path, ch.a); await git.add(this.g({ filepath: ch.path })); }
    }
    const subject = firstLine(c.commit.message);
    const message = `Revert "${subject}"\n\nThis reverts commit ${oid}.\n`;
    const author = await this.author();
    const newOid = await git.commit(this.g({ message, author, committer: author }));
    const reverted = changes.map(({ path, a: x, b: y }) => ({ path, a: y, b: x }));
    return `[${await this.branchLabel()} ${short(newOid)}] Revert "${subject}"\n${this.stat(reverted, false)}`;
  }

  async cherryPick(a) {
    const spec = a.find((x) => !x.startsWith('-'));
    if (!spec) throw new Error('usage: git cherry-pick <commit>');
    const oid = await this.rev(spec);
    const author = await this.author();
    let newOid;
    try {
      newOid = await git.cherryPick(this.g({ oid, committer: author }));
    } catch (e) {
      if (e.code === 'MergeConflictError') throw new Error(`error: could not apply ${short(oid)}: conflicts are not supported here (try it locally).`);
      if (e.code === 'CherryPickLocalChangesError') throw new Error('error: your local changes would be overwritten by cherry-pick.\nhint: commit your changes or stash them to proceed.');
      throw e;
    }
    const branch = await git.currentBranch(this.g());
    await git.checkout(this.g({ ref: branch ?? newOid }));
    const c = await git.readCommit(this.g({ oid: newOid }));
    return `[${await this.branchLabel()} ${short(newOid)}] ${firstLine(c.commit.message)}`;
  }

  async stash(a) {
    const op = a[0] && !a[0].startsWith('-') ? a[0] : 'push';
    const map = { push: 'push', save: 'push', pop: 'pop', apply: 'apply', list: 'list', drop: 'drop', clear: 'clear' };
    if (!map[op]) throw new Error(`error: unknown subcommand: ${op}`);
    if (map[op] === 'push') {
      if (!(await this.indexChanges(true)).length && !(await this.indexChanges(false)).length) return 'No local changes to save';
    }
    const msgIdx = a.indexOf('-m');
    const r = await git.stash(this.g({ op: map[op], ...(msgIdx >= 0 ? { message: a[msgIdx + 1] } : {}) }));
    if (map[op] === 'push') {
      // isomorphic-git writes the whole HEAD message into the stash reflog; a multi-line
      // message then breaks `stash pop`. Keep one line per entry, as git does.
      const log = `${this.dir}/.git/logs/refs/stash`;
      const lines = dec.decode(await this.p.readFile(log)).split('\n');
      await this.p.writeFile(log, enc.encode(lines.filter((l) => /^[0-9a-f]{40} /.test(l)).join('\n') + '\n'));
      const head = await this.headOid();
      const c = await git.readCommit(this.g({ oid: head }));
      return `Saved working directory and index state WIP on ${await this.branchLabel()}: ${short(head)} ${firstLine(c.commit.message)}`;
    }
    if (map[op] === 'list') return Array.isArray(r) ? r.join('\n') : (r ?? '');
    if (map[op] === 'pop' || map[op] === 'apply') return await this.status([]);
    return typeof r === 'string' ? r : '';
  }
}
