import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const specPath = path.join(root, 'contracts/openapi.yaml');
const eventSchemaPath = path.join(
  root,
  'contracts/events/image-optimize.v1.schema.json',
);
const generatedDir = path.join(root, 'packages/shared/src/generated');
const goContractDir = path.join(root, 'worker/internal/contract');
const apiContractDir = path.join(root, 'api/internal/contract');

mkdirSync(generatedDir, { recursive: true });
mkdirSync(goContractDir, { recursive: true });
mkdirSync(apiContractDir, { recursive: true });

execSync(
  `npx openapi-typescript "${specPath}" -o "${path.join(generatedDir, 'api.ts')}"`,
  { cwd: root, stdio: 'inherit' },
);

const goBin = process.env.GO_BIN || 'go';
execSync(
  `"${goBin}" run github.com/oapi-codegen/oapi-codegen/v2/cmd/oapi-codegen@v2.5.0 -generate types -package contract -o "${path.join(root, 'api/internal/contract/openapi_gen.go')}" "${specPath}"`,
  { cwd: root, stdio: 'inherit' },
);

const schema = JSON.parse(readFileSync(eventSchemaPath, 'utf8'));

function tsType(property) {
  if (property.const !== undefined) {
    return JSON.stringify(property.const);
  }
  if (Array.isArray(property.enum)) {
    return property.enum.map((value) => JSON.stringify(value)).join(' | ');
  }
  if (property.type === 'integer' || property.type === 'number') {
    return 'number';
  }
  if (property.type === 'string') {
    return 'string';
  }
  if (property.type === 'boolean') {
    return 'boolean';
  }
  return 'unknown';
}

const required = new Set(schema.required ?? []);
const properties = Object.entries(schema.properties ?? {});

const eventTs = [
  '/** Generated from contracts/events/image-optimize.v1.schema.json — do not edit. */',
  `export interface ${schema.title} {`,
  ...properties.map(([name, property]) => {
    const optional = required.has(name) ? '' : '?';
    return `  ${name}${optional}: ${tsType(property)};`;
  }),
  '}',
  '',
  'export const IMAGE_OPTIMIZE_EVENT_VERSION = 1 as const;',
  '',
  'export function validateImageOptimizeEvent(event: ImageOptimizeEventV1): boolean {',
  '  return (',
  '    event.version === IMAGE_OPTIMIZE_EVENT_VERSION &&',
  "    event.path.length > 0 && !event.path.includes('..') &&",
  "    (event.kind === 'avatars' || event.kind === 'products' || event.kind === 'chat') &&",
  "    event.filename.length > 0 && event.path.split('/').pop() === event.filename",
  '  );',
  '}',
  '',
].join('\n');
writeFileSync(path.join(generatedDir, 'events.ts'), eventTs, 'utf8');

const goFieldSpecs = properties.map(([name, property]) => {
  const goType =
    property.type === 'integer'
      ? 'int'
      : property.type === 'number'
        ? 'float64'
        : property.type === 'boolean'
          ? 'bool'
          : 'string';
  const fieldName = name.charAt(0).toUpperCase() + name.slice(1);
  const tag = required.has(name) ? `\`json:"${name}"\`` : `\`json:"${name},omitempty"\``;
  return { fieldName, goType, tag };
});
const maxFieldName = Math.max(...goFieldSpecs.map((field) => field.fieldName.length));
const maxGoType = Math.max(...goFieldSpecs.map((field) => field.goType.length));
const goFields = goFieldSpecs.map(
  ({ fieldName, goType, tag }) =>
    `\t${fieldName.padEnd(maxFieldName)} ${goType.padEnd(maxGoType)} ${tag}`,
);

const goSource = [
  '// Code generated from contracts/events/image-optimize.v1.schema.json. DO NOT EDIT.',
  'package contract',
  '',
  'import (',
  '\t"fmt"',
  '\t"path"',
  '\t"strings"',
  ')',
  '',
  'const ImageOptimizeEventVersion = 1',
  '',
  `type ${schema.title} struct {`,
  ...goFields,
  '}',
  '',
  `func (e ${schema.title}) Validate() error {`,
  '\tif e.Version != ImageOptimizeEventVersion {',
  '\t\treturn fmt.Errorf("unsupported event version %d", e.Version)',
  '\t}',
  '\tif e.Path == "" || strings.Contains(e.Path, "..") {',
  '\t\treturn fmt.Errorf("invalid path %q", e.Path)',
  '\t}',
  '\tif e.Kind != "avatars" && e.Kind != "products" && e.Kind != "chat" {',
  '\t\treturn fmt.Errorf("invalid kind %q", e.Kind)',
  '\t}',
  '\tif e.Filename == "" || path.Base(e.Path) != e.Filename {',
  '\t\treturn fmt.Errorf("filename %q does not match path %q", e.Filename, e.Path)',
  '\t}',
  '\treturn nil',
  '}',
  '',
].join('\n');
writeFileSync(path.join(goContractDir, 'events_gen.go'), goSource, 'utf8');

const indexTs = [
  '/** Generated contract exports — do not edit. */',
  "export type { paths as ApiPaths, components as ApiComponents } from './api';",
  `export type { ${schema.title} } from './events';`,
  "export { IMAGE_OPTIMIZE_EVENT_VERSION, validateImageOptimizeEvent } from './events';",
  '',
].join('\n');
writeFileSync(path.join(generatedDir, 'index.ts'), indexTs, 'utf8');

console.log('contract artifacts generated');
