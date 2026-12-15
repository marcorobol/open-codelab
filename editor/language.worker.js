import ts from 'typescript';
import libraries from 'virtual:open-codelab/editor-types';

const files = new Map(Object.entries(libraries.files));
const file = '/agent.js';
const libDir = '/node_modules/typescript/lib';
const options = {
  allowJs: true,
  checkJs: true,
  // Courses can supply JSDoc-annotated packages as well as declarations.
  maxNodeModuleJsDepth: 3,
  strict: true,
  noEmit: true,
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  moduleDetection: ts.ModuleDetectionKind.Force,
  paths: libraries.paths,
};

let version = 0;
const host = {
  getCompilationSettings: () => options,
  getScriptFileNames: () => [file],
  getScriptVersion: name => name === file ? String(version) : '0',
  getScriptSnapshot: name => files.has(name) ? ts.ScriptSnapshot.fromString(files.get(name)) : undefined,
  getCurrentDirectory: () => '/',
  getDefaultLibFileName: () => `${libDir}/lib.es2022.full.d.ts`,
  fileExists: name => files.has(name),
  readFile: name => files.get(name),
};
const service = ts.createLanguageService(host);
const display = parts => ts.displayPartsToString(parts);

function objectDetails(position) {
  const program = service.getProgram();
  const checker = program.getTypeChecker();
  const node = ts.getTokenAtPosition(program.getSourceFile(file), position);
  const type = checker.getNonNullableType(checker.getTypeAtLocation(node));
  if (!(type.isUnion() ? type.types : [type]).every(part => part.flags & ts.TypeFlags.Object)) return;
  const symbol = type.aliasSymbol ?? type.getSymbol();
  // Keep the tooltip focused on data types, rather than listing Array,
  // Promise, or Function APIs every time one of those values is hovered.
  if (symbol?.declarations?.some(declaration => program.isSourceFileDefaultLibrary(declaration.getSourceFile())) ||
      checker.getSignaturesOfType(type, ts.SignatureKind.Call).length) return;
  const properties = checker.getPropertiesOfType(type);
  if (!properties.length) return;
  const limit = 16;
  return {
    name: symbol?.getName().startsWith('__') ? undefined : symbol?.getName(),
    documentation: display(symbol?.getDocumentationComment(checker)),
    properties: properties.slice(0, limit).map(property => ({
      name: property.getName() + (property.flags & ts.SymbolFlags.Optional ? '?' : ''),
      type: checker.typeToString(checker.getTypeOfSymbolAtLocation(property, node), node),
      documentation: display(property.getDocumentationComment(checker)),
    })),
    remaining: Math.max(0, properties.length - limit),
  };
}

function answer(kind, position) {
  switch (kind) {
    case 'completion': {
      const completion = service.getCompletionsAtPosition(file, position, {});
      return completion?.entries.map(entry => ({ label: entry.name, type: entry.kind })) ?? [];
    }
    case 'hover': {
      const info = service.getQuickInfoAtPosition(file, position);
      if (!info) return null;
      return {
        from: info.textSpan.start,
        to: info.textSpan.start + info.textSpan.length,
        text: display(info.displayParts),
        documentation: display(info.documentation),
        details: objectDetails(info.textSpan.start),
      };
    }
    case 'signature': {
      const help = service.getSignatureHelpItems(file, position, { triggerReason: { kind: 'invoked' } });
      if (!help) return null;
      const signature = help.items[help.selectedItemIndex];
      return {
        prefix: display(signature.prefixDisplayParts),
        parameters: signature.parameters.map(parameter => display(parameter.displayParts)),
        separator: display(signature.separatorDisplayParts),
        suffix: display(signature.suffixDisplayParts),
        active: help.argumentIndex,
      };
    }
    case 'diagnostics':
      return [...service.getSyntacticDiagnostics(file), ...service.getSemanticDiagnostics(file)]
        .filter(diagnostic => diagnostic.start !== undefined)
        .map(diagnostic => ({
          from: diagnostic.start,
          to: diagnostic.start + (diagnostic.length ?? 0),
          severity: diagnostic.category === ts.DiagnosticCategory.Error ? 'error' : 'warning',
          message: ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
        }));
  }
}

self.onmessage = ({ data: { id, kind, source, position } }) => {
  try {
    if (files.get(file) !== source) {
      files.set(file, source);
      version++;
    }
    self.postMessage({ id, result: answer(kind, position) });
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
};
