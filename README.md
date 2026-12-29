# open-codelab

Mini-sites for courses that teach coding. The Marp decks of a course become a website where each lesson reads like a presentation, and its code examples run in the page. Built on [Astro](https://astro.build), [Starlight](https://starlight.astro.build) and [Svelte](https://svelte.dev).

Used by [IS-Slides](https://unitn-software-engineering.github.io/IS-Slides/) and [DeliverooAgent.js](https://github.com/unitn-ASA/DeliverooAgent.js).

## What a course gets

- **A reading page per lesson**, generated from its deck: every slide is a box at least one screen tall. The ← / → keys move from slide to slide, the wheel scrolls freely, the URL follows the slide (`#slide-N`), and a timeline on the right shows where you are.
- **The slides as HTML**, exported with Marp, with a link to each of them and to the lines of the `.md` file that made it (to edit them on GitHub).
- **Runnable examples**: a comment before a code block makes it run in the page, on StackBlitz, or shows the commands to run it on the student's machine.
- **A home page** with one card per lesson, and a workflow that publishes everything on GitHub Pages.

The decks stay the only thing to edit: the site is generated from them.

## Use it in a course

Requirements: Node.js ≥ 24 and npm. In the repository of the course, create a `site/` folder with four files.

`site/package.json`:

```json
{
  "name": "my-course-site",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "astro dev",
    "build": "astro build",
    "preview": "astro preview"
  },
  "dependencies": {
    "@astrojs/starlight": "^0.43.2",
    "@astrojs/svelte": "^9.0.1",
    "astro": "^7.3.8",
    "open-codelab": "git+https://github.com/marcorobol/open-codelab.git",
    "svelte": "^5.59.2"
  }
}
```

(Add `#v0.1.0` to the address of open-codelab to stay on a release; the lockfile pins the exact commit either way.)

`site/src/content.config.ts`:

```ts
import { defineCollection } from 'astro:content';
import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';

export const collections = {
  docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
};
```

`site/astro.config.mjs`:

```js
import { openCodelab } from 'open-codelab';
import course from './open-codelab.config.mjs';

export default openCodelab(course);
```

`site/open-codelab.config.mjs`, with the options of the course:

```js
import { defineConfig } from 'open-codelab';

export default defineConfig({
  repo: 'teacher/my-course',            // on GitHub: links, and address of the site by default
  title: 'My Course · Lab',             // in the header and in the browser tab
  author: 'The Teacher',
  home: {
    tagline: 'Lab material of the My Course course, University of Town.',
    content: 'site/pages/home.md',      // optional Markdown after the lessons
  },
  lessons: '[0-9][0-9]-*',              // the folders "01-First", "02-Second"…
});
```

A `site/public/favicon.svg` completes it. Then:

```bash
cd site
npm install
npm run dev      # generates the site, serves it, and regenerates a lesson when its files change
npm run build    # the static site, in site/dist
```

On npm 12 or later, `npm install` stops with `EALLOWREMOTE` or `EALLOWGIT`: unless told to, npm no longer fetches a dependency that comes from an address (`allow-remote`) or from a git repository (`allow-git`), and open-codelab comes from one of the two. Allow the one in use; older versions of npm only warn that they do not know the option:

```bash
npm install --allow-remote=all    # open-codelab from the address of a commit or release
npm install --allow-git=all       # open-codelab from git+https
```

`npm config set allow-remote all` (or `allow-git`) remembers the choice for the user. The workflow on GitHub Actions is not affected: Node 24 comes with npm 11, which has no such restriction.

The site is published at `https://<owner>.github.io/<repository>/` by a workflow like [the one of IS-Slides](https://github.com/unitn-software-engineering/IS-Slides/blob/main/.github/workflows/site.yml) (*Settings → Pages → Source: GitHub Actions*).

### Options

| Option | Meaning | Default |
|---|---|---|
| `repo` | the course on GitHub, `"owner/repository"` | required |
| `title` | title of the site | required |
| `site`, `base` | where it is published, and its path there | `https://<owner>.github.io`, `/<repository>` |
| `branch` | the branch that the links to the sources point to | `main` |
| `author` | in the footer and in the metadata of the pages | |
| `home` | `title`, `tagline`, `heading` ("Lessons"), `start` (the text of the first action, "Start from lesson 00"), `actions` (more links of the hero), `content` (Markdown, or the path of a `.md` file, after the lessons) | |
| `settings` | Optional `content` (Markdown) and `environment` (`example` and optional `browser`). Adds `/settings/` and a header link. | |
| `community` | `{ firebase, chat, qa, announcements }`: enrollment, chat, questions and announcements on a Firebase project. Adds the community pages, home-page links and a header link. See `firebase/`. | |
| `lessons` | the folders of the repository with a deck: names or patterns with `*` and `?`, or objects `{ dir, label, num, slug, section }` (`section`: the heading of the home page they are listed under, by default the one of the other lessons) | `'[0-9][0-9]-*'` |
| `pages` | lessons that are Markdown files elsewhere: `{ file, num, name, title, slug, section }` | `[]` |
| `local` | of the `run: local` blocks: `hint` (what the bar says, "it cannot run in the browser") and `env` (the values suggested for the `.env` file, by variable) | |
| `footer` | HTML for the footer, between the author and the link to the repository | |
| `social` | more links in the header | |
| `starlight` | more [options of Starlight](https://starlight.astro.build/reference/configuration/) | |

Paths are relative to the root of the repository (the folder that contains `site/`, unless `root` says otherwise). `index.d.ts` has the same, for the editor.

`settings.environment.example` points to a public `.env.example` inside the repository. Use `#` comments to explain variables and include only examples or placeholders. The template is read-only unless `settings.environment.browser` is set (use `{}` to enable it with a course-specific storage key). In that case the example is the initial text of the `.env` editor and the fallback until a student saves. Browser settings are separate from `local.env` and are not passed to StackBlitz. Custom browser runners can import `readEnvironment` from `open-codelab/environment` and pass `course.settingsEnvironment` from `virtual:open-codelab/course`.

### Lessons

- A lesson folder has a `README.md` with a Marp deck (front matter with `marp: true`). Its name gives the number and the name of the lesson: `01-GitWorkflows` is lesson 01, "Git Workflows"; `lab1-DeliverooAPIs` is lesson 01 too, "DeliverooAPIs". A `label` in the options replaces the name, a `num` the number, a `slug` the address.
- A `README.md` without Marp front matter is a plain page: normal headings, no slides, but with the links of the page and the runnable blocks.
- The first `#` of a deck is the title of the lesson.

These are generated at every build (add them to `.gitignore`): `src/content/docs/` (the pages), `public/slides/` (the HTML slides), `public/coi-sw.js` and `src/generated/`.

## Making code runnable

The **Edit** button for runnable JavaScript opens CodeMirror. It offers completions (`Ctrl+Space`), JSDoc hover information with object properties, and parameter hints. **Check types** enables diagnostics; it is off by default unless the snippet contains `// @ts-check`. Other languages retain the plain-text editor.

Courses using `openCodelab()` can optionally supply public JavaScript or declaration sources from `editor.loadTypes()`. The function runs during bundling and returns `files` (absolute virtual paths → source strings) and `paths` (module specifiers → arrays of virtual paths). For example:

```js
editor: {
  loadTypes: () => ({
    files: { '/types/example.d.ts': 'export function hello(name: string): string;' },
    paths: { 'example': ['/types/example.d.ts'] },
  }),
},
```

Custom runners can load `createEditor` from `open-codelab/editor` and pass `{ source, parent, label, readOnly, onChange, onRun }`. `parent` is the DOM element to mount into. The editor returns `value()`, `reset()`, and `destroy()`. The language service starts in a browser worker on demand; the type sources are public and do not install runtime dependencies.

A comment right before a code block makes it interactive on the site. Marp doesn't show these comments on the slides; they only end up in the presenter notes.

| Marker | Effect |
|---|---|
| `<!-- run: browser -->` | runs the JavaScript or HTML of the block in the page (a sandboxed iframe), with console output |
| `<!-- run: browser file=path/to/page.html -->` | runs an HTML file of the repository, with its local scripts and styles inlined (no code block needed) |
| `<!-- run: openapi -->` | renders the OpenAPI YAML with Swagger UI |
| `<!-- run: node -->` | runs the block with Node.js on StackBlitz (WebContainers); the dependencies are detected from `require`/`import`, `files=a.txt,b.txt` adds files |
| `<!-- run: stackblitz path=folder start="npm test" open=app.js -->` | opens a whole folder of the repository on StackBlitz (no code block needed) |
| `<!-- run: local env=HOST,TOKEN note="…" -->` | no execution: the commands to run the block on the student's machine. `env` names the variables of the `.env` file (the values come from the `local.env` option), `note` adds a note |
| `<!-- run: git -->` | a Git terminal in the page (isomorphic-git): the command lines of the block after it become "Run these commands" |
| `<!-- run: gitviz command="git commit; git checkout -b feature" -->` | embeds [Learn Git Branching](https://learngitbranching.js.org); `command` is shown, to be pasted in the visualizer |

Only mark blocks that stand on their own: nothing defined on another slide, and nothing that only exists in Node.js for the blocks that run in the page (`fs`, `process.nextTick`, `setImmediate`…).

Limitations:

- **StackBlitz** (`node`, `stackblitz`) runs embedded only in Chromium-based browsers, on a cross-origin isolated page. `astro dev` sends the headers on the pages that need them; GitHub Pages can't, so there a service worker adds them and the first visit to such a page reloads it once. Where the page can't be isolated (e.g. Safari), "Run here" opens the project on StackBlitz in a new tab.
- **The Git terminal** has no `rebase`, and nothing that talks to a remote (`clone`, `pull`, `push`, `fetch`).
- **Learn Git Branching** can't be given commands in advance: students paste them.

## Community: enrollment, chat, questions, announcements

The `community` option turns a course site into a small place where the class meets. A
student signs in with Google, asks to join, and — once a teacher approves — reaches:

- **Chat** (`/chat/`): a real-time feed the whole course talks on.
- **Questions** (`/questions/`): teachers post the questions, students answer them.
- **Announcements** (`/announcements/`): what the teachers post; enrolled students also
  receive it by e-mail.
- **Account** (`/account/`): sign in, see your role and status, ask to join. Teachers get
  a **Users** panel here: approve requests, make other users teachers or students.

The home page links to them and the header has an *Account* link. Everything is backed by
a Firebase project (Auth, Firestore): the site loads the Firebase SDK from Google's CDN,
so the course installs no extra dependency. Signing in uses a popup, so the community
pages must not send COOP/COEP headers (they would sever the opener): the engine isolates
only the pages that embed StackBlitz, and the community pages are not among them.

Enabling it is the `community` option plus what you deploy to Firebase — the security
rules, and (optionally) the Cloud Function that e-mails announcements. Access is decided
by the **rules reading each user's record** (`enrollmentRequests/{uid}`: status and role),
never by what the browser claims: approving a request unlocks the course at once, and a
teacher promotes others from the *Account* page — no Cloud Function, no Blaze plan. Only
the very first teacher is bootstrapped by hand; `firebase/README.md` walks through it.

## Develop open-codelab

```
index.js, lib/         the Astro integration, the conversion of the sources
components/, styles/   the Starlight overrides (header, timeline…) and the runners
public/coi-sw.js       cross-origin isolation on GitHub Pages
test/run.mjs           builds the site of a test course and checks it
```

The package ships its sources as they are, so a course uses them directly. To try a change in the site of a course without touching its files:

```bash
scripts/install.sh ../../IS/IS-Slides/site    # packs what is here, installs it there
```

`npm test` packs the package, installs it in a small test course with a temporary folder, builds its site and checks what comes out.

## License

[MIT](LICENSE)
