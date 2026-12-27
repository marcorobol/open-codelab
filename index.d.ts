import type { AstroUserConfig } from 'astro';

/** A folder of the repository with the deck of a lesson (its `README.md`). */
export interface Lesson {
  /** folder, from the root of the repository (e.g. "05-Javascript") */
  dir: string;
  /** name of the lesson on the site; by default taken from the folder name ("GitWorkflows" → "Git Workflows") */
  label?: string;
  /** number of the lesson (e.g. "5", shown as "05"); by default the digits at the start of the folder name */
  num?: string;
  /** address of the lesson; by default the folder name, in lowercase */
  slug?: string;
  /** section of the home page the lesson is listed in ("Preliminary"); by default none, under `home.heading` */
  section?: string;
}

/** A lesson that is a Markdown file outside the lesson folders (e.g. one with no deck). */
export interface Page {
  /** the file, from the root of the repository */
  file: string;
  num?: string;
  /** name of the lesson on the site; by default the name of the file */
  name?: string;
  /** title of the page; by default its first `#` heading */
  title?: string;
  /** address of the page; by default the name of the file, in lowercase */
  slug?: string;
  /** section of the home page the page is listed in; by default none, under `home.heading` */
  section?: string;
}

export interface Action {
  text: string;
  link: string;
  icon?: string;
  variant?: string;
}

export interface Home {
  /** title of the home page; by default `title` */
  title?: string;
  tagline?: string;
  /** title over the lessons ("Lessons") */
  heading?: string;
  /** text of the first action ("Start from lesson 00") */
  start?: string;
  /** more actions, after "Start…" and "Source on GitHub" */
  actions?: Action[];
  /** Markdown after the lessons: a string, or the path of a `.md` file, from the root of the repository */
  content?: string;
}

export interface Settings {
  /** Optional course-specific Markdown shown above the settings. */
  content?: string;
  environment?: {
    /** Public .env.example file, relative to the repository root. Comments can explain the settings. */
    example: string;
    /** Enable editing and saving in the browser; otherwise the example is shown read-only. */
    browser?: {
      /** Override the course-specific storage key, e.g. to keep existing settings. */
      storageKey?: string;
    };
  };
}

export interface Community {
  /**
   * The config of your Firebase web app (Project settings → General → Your apps). These are
   * public values; what they can do is limited by the Firestore/Storage security rules.
   */
  firebase: {
    apiKey: string;
    authDomain: string;
    projectId: string;
    storageBucket?: string;
    appId?: string;
  };
  /** The chat page, where enrolled students talk (default true). */
  chat?: boolean;
  /** The questions page, where enrolled students post and answer (default true). */
  qa?: boolean;
  /** The announcements page, posted by the teachers (default true). */
  announcements?: boolean;
}

export interface Options {
  /** the course on GitHub, as "owner/repository": links, and address of the site by default */
  repo: string;
  /** the branch that the links to the sources point to ("main") */
  branch?: string;
  /** where the site is published (by default "https://<owner>.github.io") */
  site?: string;
  /** the path of the site there (by default "/<repository>") */
  base?: string;
  /** the root of the repository, if it is not the folder that contains the site; relative to that folder */
  root?: string;
  /** the title of the site, in its header and in the browser tab */
  title: string;
  author?: string;
  home?: Home;
  settings?: Settings;
  /** The community features: enrollment, chat, questions and announcements, on Firebase. */
  community?: Community;
  /**
   * The lesson folders, from the root of the repository: names, or patterns
   * where `*` matches anything but "/" ("lab*"). "01-Git" is lesson 01, "Git";
   * "lab1-DeliverooAPIs" is lesson 01, "DeliverooAPIs". A folder whose README
   * has no Marp front matter becomes a plain page. ("[0-9][0-9]-*")
   */
  lessons?: string | (string | Lesson)[];
  /** lessons that are Markdown files outside the lesson folders */
  pages?: Page[];
  /** HTML shown in the footer, between the author and the link to the repository */
  footer?: string;
  /** of the `<!-- run: local -->` blocks */
  local?: {
    /** what the bar says after "Run it on your machine" ("it cannot run in the browser") */
    hint?: string;
    /** the values suggested for the `.env` file, by variable name */
    env?: Record<string, string>;
  };
  /** more links in the header, next to the one of the repository */
  social?: { icon: string; label: string; href: string }[];
  /** Extra public definitions for the JavaScript editor's virtual filesystem. */
  editor?: {
    loadTypes?: () => {
      /** Absolute virtual file paths mapped to JavaScript or declaration source text. */
      files?: Record<string, string>;
      /** Module specifiers mapped to their absolute virtual entry paths. */
      paths?: Record<string, string[]>;
    };
  };
  /** more options of Starlight */
  starlight?: Record<string, unknown>;
}

/** Only gives types to the editor: it returns the options as they are. */
export function defineConfig(options: Options): Options;

/** The Astro configuration of the site of a course. */
export function openCodelab(options: Options): AstroUserConfig;
