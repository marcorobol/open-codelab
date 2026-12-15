import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const moduleId = 'virtual:open-codelab/editor-types';
const libDir = '/node_modules/typescript/lib';
const require = createRequire(import.meta.url);

export function editorTypes(courseTypes) {
  let source;
  return {
    name: 'open-codelab:editor-types',
    resolveId: id => id === moduleId ? `\0${moduleId}` : undefined,
    load(id) {
      if (id !== `\0${moduleId}`) return;
      if (source !== undefined) return source;
      const directory = path.dirname(require.resolve('typescript'));
      const libraries = readdirSync(directory)
        .filter(name => /^lib\.(es.*|dom(?:\.\w+)*|decorators(?:\.\w+)*)\.d\.ts$/.test(name))
        .map(name => [`${libDir}/${name}`, readFileSync(path.join(directory, name), 'utf8')]);
      const { files = {}, paths = {} } = courseTypes?.() ?? {};
      source = `export default ${JSON.stringify({ files: { ...Object.fromEntries(libraries), ...files }, paths })};`;
      return source;
    },
  };
}
