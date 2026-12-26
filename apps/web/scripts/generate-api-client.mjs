#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const webRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(webRoot, '..', '..');

const openApiPath = path.join(repoRoot, 'crates', 'contracts', 'openapi', 'openapi.yaml');
const outPath = path.join(webRoot, 'src', 'lib', 'api', 'generated.ts');

const isCheckMode = process.argv.includes('--check');

function resolveRefName(ref) {
  const prefix = '#/components/schemas/';
  if (!ref.startsWith(prefix)) {
    throw new Error(`Unsupported $ref: ${ref}`);
  }
  return ref.slice(prefix.length);
}

function schemaToTs(schema, indent = '  ') {
  if (!schema) return 'unknown';
  if (schema.$ref) return resolveRefName(schema.$ref);
  if (schema.enum) {
    return schema.enum.map((v) => JSON.stringify(v)).join(' | ');
  }
  switch (schema.type) {
    case 'string':
      return 'string';
    case 'integer':
    case 'number':
      return 'number';
    case 'boolean':
      return 'boolean';
    case 'array':
      return `Array<${schemaToTs(schema.items, indent)}>`;
    case 'object': {
      const props = schema.properties ?? {};
      const required = new Set(schema.required ?? []);
      const entries = Object.entries(props).map(([key, propSchema]) => {
        const opt = required.has(key) ? '' : '?';
        return `${indent}${key}${opt}: ${schemaToTs(propSchema, indent + '  ')};`;
      });
      if (entries.length === 0) return 'Record<string, unknown>';
      return `{\n${entries.join('\n')}\n${indent.slice(2)}}`;
    }
    default:
      return 'unknown';
  }
}

function generateClientSource(spec) {
  const lines = [];
  lines.push('// AUTO-GENERATED FROM crates/contracts/openapi/openapi.yaml');
  lines.push('// Do not edit manually. Run `npm run generate:api` to regenerate.');
  lines.push('');

  const schemas = spec.components?.schemas ?? {};
  for (const [name, schema] of Object.entries(schemas)) {
    if (schema.type === 'object') {
      lines.push(`export interface ${name} ${schemaToTs(schema, '  ')}`);
    } else {
      lines.push(`export type ${name} = ${schemaToTs(schema, '  ')};`);
    }
    lines.push('');
  }

  lines.push('export class ApiError extends Error {');
  lines.push('  public readonly status: number;');
  lines.push('  public readonly problem: ProblemDetails;');
  lines.push('');
  lines.push('  constructor(problem: ProblemDetails) {');
  lines.push('    super(problem.detail || problem.title);');
  lines.push('    this.name = "ApiError";');
  lines.push('    this.status = problem.status;');
  lines.push('    this.problem = problem;');
  lines.push('  }');
  lines.push('}');
  lines.push('');

  lines.push('export interface RequestOptions {');
  lines.push('  idempotencyKey?: string;');
  lines.push('  signal?: AbortSignal;');
  lines.push('  headers?: Record<string, string>;');
  lines.push('}');
  lines.push('');

  lines.push('export class KhetRaahApiClient {');
  lines.push('  private readonly baseUrl: string;');
  lines.push('');
  lines.push('  constructor(baseUrl = "/api/v1") {');
  lines.push('    this.baseUrl = baseUrl.replace(/\\/$/, "");');
  lines.push('  }');
  lines.push('');
  lines.push('  private async request<T>(method: string, path: string, body?: unknown, options?: RequestOptions): Promise<T> {');
  lines.push('    const headers: Record<string, string> = {');
  lines.push('      Accept: "application/json",');
  lines.push('      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),');
  lines.push('      ...(options?.idempotencyKey ? { "Idempotency-Key": options.idempotencyKey } : {}),');
  lines.push('      ...(options?.headers ?? {}),');
  lines.push('    };');
  lines.push('    const response = await fetch(`${this.baseUrl}${path}`, {');
  lines.push('      method,');
  lines.push('      headers,');
  lines.push('      credentials: "same-origin",');
  lines.push('      cache: "no-store",');
  lines.push('      body: body !== undefined ? JSON.stringify(body) : undefined,');
  lines.push('      signal: options?.signal,');
  lines.push('    });');
  lines.push('    if (!response.ok) {');
  lines.push('      let problem: ProblemDetails;');
  lines.push('      try {');
  lines.push('        problem = (await response.json()) as ProblemDetails;');
  lines.push('      } catch {');
  lines.push('        problem = {');
  lines.push('          type: "about:blank",');
  lines.push('          title: response.statusText || "Request failed",');
  lines.push('          status: response.status,');
  lines.push('          code: "HTTP_ERROR",');
  lines.push('          detail: `Request failed with status ${response.status}`,');
  lines.push('          trace_id: "client-fallback",');
  lines.push('        };');
  lines.push('      }');
  lines.push('      throw new ApiError(problem);');
  lines.push('    }');
  lines.push('    return (await response.json()) as T;');
  lines.push('  }');
  lines.push('');

  for (const [routePath, pathItem] of Object.entries(spec.paths ?? {})) {
    for (const [method, operation] of Object.entries(pathItem)) {
      const httpMethod = method.toUpperCase();
      const opId = operation.operationId;
      if (!opId) continue;

      const pathParams = (operation.parameters ?? []).filter((p) => p.in === 'path');
      const bodySchema = operation.requestBody?.content?.['application/json']?.schema;
      const responseEntry = Object.entries(operation.responses ?? {}).find(([code]) =>
        code.startsWith('2'),
      );
      const responseSchema = responseEntry?.[1]?.content?.['application/json']?.schema;
      const returnType = responseSchema ? schemaToTs(responseSchema) : 'void';

      const args = [];
      for (const param of pathParams) {
        args.push(`${param.name}: ${schemaToTs(param.schema)}`);
      }
      if (bodySchema) {
        args.push(`body: ${schemaToTs(bodySchema)}`);
      }
      args.push('options?: RequestOptions');

      const interpolatedPath = routePath.replace(/\{([^}]+)\}/g, (_, p) => `\${encodeURIComponent(${p})}`);
      const bodyArg = bodySchema ? 'body' : 'undefined';

      lines.push(`  async ${opId}(${args.join(', ')}): Promise<${returnType}> {`);
      lines.push(`    return this.request<${returnType}>(${JSON.stringify(httpMethod)}, \`${interpolatedPath}\`, ${bodyArg}, options);`);
      lines.push('  }');
      lines.push('');
    }
  }

  lines.push('}');
  lines.push('');
  lines.push('export const apiClient = new KhetRaahApiClient();');
  lines.push('');

  return lines.join('\n');
}

const rawYaml = fs.readFileSync(openApiPath, 'utf8');
const spec = YAML.parse(rawYaml);
const generated = generateClientSource(spec);

if (isCheckMode) {
  if (!fs.existsSync(outPath)) {
    console.error(`Contract check failed: ${outPath} does not exist. Run npm run generate:api.`);
    process.exit(1);
  }
  const existing = fs.readFileSync(outPath, 'utf8');
  if (existing !== generated) {
    console.error(
      'Contract check failed: apps/web/src/lib/api/generated.ts is out of sync with crates/contracts/openapi/openapi.yaml. Run npm run generate:api.',
    );
    process.exit(1);
  }
  console.log('OpenAPI contract check passed: generated TypeScript client is up to date.');
} else {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, generated, 'utf8');
  console.log(`Generated ${path.relative(repoRoot, outPath)} from ${path.relative(repoRoot, openApiPath)}`);
}
