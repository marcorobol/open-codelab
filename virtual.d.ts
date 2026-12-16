// The course a site is made of, as the components see it (index.js, `courseModule`).
declare module 'virtual:open-codelab/course' {
  const course: {
    /** "owner/repository" on GitHub */
    repo: string;
    /** the branch the links to the sources point to */
    branch: string;
    author: string;
    /** HTML, between the author and the link to the repository */
    footer: string;
    /** absolute path of the repository in `astro dev`, to open the sources in the editor */
    repoRoot: string;
    hasSettings: boolean;
    settingsEnvironment?: { example: string; storageKey?: string };
  };
  export default course;
}
