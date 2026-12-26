#!/usr/bin/env node
/**
 * KhetRaah v2.0 OpenAPI Validator, Compatibility Diff Checker, and Typed TypeScript Client Generator.
 *
 * Usage:
 *   node contracts/scripts/check-contract.mjs --spec contracts/openapi/khetraah.v1.openapi.json --out apps/web/src/generated/api/index.ts [--baseline <path>]
 */

import fs from "node:fs";
import path from "node:path";

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === "--spec" && argv[i + 1]) args.spec = argv[++i];
    else if (argv[i] === "--out" && argv[i + 1]) args.out = argv[++i];
    else if (argv[i] === "--baseline" && argv[i + 1]) args.baseline = argv[++i];
  }
  if (!args.spec) {
    throw new Error("Missing required --spec <path>");
  }
  return args;
}

function collectRefs(node, refs = new Set()) {
  if (!node || typeof node !== "object") return refs;
  if (typeof node.$ref === "string") refs.add(node.$ref);
  for (const val of Object.values(node)) {
    if (Array.isArray(val)) val.forEach((item) => collectRefs(item, refs));
    else if (val && typeof val === "object") collectRefs(val, refs);
  }
  return refs;
}

function validateOpenApi(spec) {
  const errors = [];
  if (!spec.openapi || !String(spec.openapi).startsWith("3.")) {
    errors.push(`Expected OpenAPI 3.x version, found: ${spec.openapi}`);
  }
  if (!spec.info?.title || !spec.info?.version) {
    errors.push("Missing info.title or info.version");
  }
  if (!spec.paths || typeof spec.paths !== "object" || Object.keys(spec.paths).length === 0) {
    errors.push("OpenAPI spec must define at least one path");
  }
  const schemas = spec.components?.schemas ?? {};
  if (Object.keys(schemas).length === 0) {
    errors.push("OpenAPI spec must define components.schemas");
  }

  // Validate all $refs resolve cleanly
  const refs = collectRefs(spec);
  for (const ref of refs) {
    if (!ref.startsWith("#/components/schemas/")) {
      errors.push(`Unsupported $ref format: ${ref}`);
      continue;
    }
    const name = ref.slice("#/components/schemas/".length);
    if (!Object.prototype.hasOwnProperty.call(schemas, name)) {
      errors.push(`Broken $ref: ${ref} does not exist in components.schemas`);
    }
  }

  // Validate every operation has responses and unique operationId
  const seenOpIds = new Set();
  let operationCount = 0;
  for (const [routePath, methods] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(methods)) {
      if (!["get", "post", "put", "patch", "delete"].includes(method)) continue;
      operationCount++;
      if (op.operationId) {
        if (seenOpIds.has(op.operationId)) {
          errors.push(`Duplicate operationId: ${op.operationId}`);
        }
        seenOpIds.add(op.operationId);
      }
      if (!op.responses || Object.keys(op.responses).length === 0) {
        errors.push(`Operation ${method.toUpperCase()} ${routePath} has no responses`);
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(`OpenAPI validation failed with ${errors.length} error(s):\n- ${errors.join("\n- ")}`);
  }

  return {
    pathCount: Object.keys(spec.paths).length,
    operationCount,
    schemaCount: Object.keys(schemas).length,
  };
}

function checkBreakingDiff(baseline, current) {
  const breaking = [];
  const basePaths = baseline.paths ?? {};
  const currPaths = current.paths ?? {};

  for (const [p, baseMethods] of Object.entries(basePaths)) {
    if (!currPaths[p]) {
      breaking.push(`Removed path: ${p}`);
      continue;
    }
    for (const method of Object.keys(baseMethods)) {
      if (!["get", "post", "put", "patch", "delete"].includes(method)) continue;
      if (!currPaths[p][method]) {
        breaking.push(`Removed operation: ${method.toUpperCase()} ${p}`);
      }
    }
  }

  const baseSchemas = baseline.components?.schemas ?? {};
  const currSchemas = current.components?.schemas ?? {};
  for (const [name, baseSchema] of Object.entries(baseSchemas)) {
    if (!currSchemas[name]) {
      breaking.push(`Removed schema: ${name}`);
      continue;
    }
    const baseProps = baseSchema.properties ?? {};
    const currProps = currSchemas[name].properties ?? {};
    for (const prop of Object.keys(baseProps)) {
      if (!currProps[prop]) {
        breaking.push(`Removed property ${name}.${prop}`);
      }
    }
  }

  if (breaking.length > 0) {
    throw new Error(`Breaking OpenAPI diff detected (${breaking.length}):\n- ${breaking.join("\n- ")}`);
  }
}

function sanitizeIdent(name) {
  return name.replace(/[^A-Za-z0-9_]/g, "_");
}

function schemaToTs(schema) {
  if (!schema || typeof schema !== "object") return "unknown";
  if (schema.$ref) {
    return sanitizeIdent(schema.$ref.slice("#/components/schemas/".length));
  }
  if (Array.isArray(schema.oneOf)) {
    return schema.oneOf.map(schemaToTs).join(" | ");
  }
  if (Array.isArray(schema.anyOf)) {
    return schema.anyOf.map(schemaToTs).join(" | ");
  }
  if (Array.isArray(schema.allOf)) {
    return schema.allOf.map(schemaToTs).join(" & ");
  }
  if (Array.isArray(schema.enum)) {
    return schema.enum.map((v) => JSON.stringify(v)).join(" | ");
  }

  const rawType = schema.type;
  if (Array.isArray(rawType)) {
    const types = rawType.map((t) => schemaToTs({ ...schema, type: t }));
    return [...new Set(types)].join(" | ");
  }

  switch (rawType) {
    case "null":
      return "null";
    case "string":
      return "string";
    case "integer":
    case "number":
      return "number";
    case "boolean":
      return "boolean";
    case "array":
      return `Array<${schemaToTs(schema.items)}>`;
    case "object": {
      if (schema.properties && Object.keys(schema.properties).length > 0) {
        const required = new Set(schema.required ?? []);
        const fields = Object.entries(schema.properties).map(([k, v]) => {
          const opt = required.has(k) ? "" : "?";
          const propName = /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) ? k : JSON.stringify(k);
          return `  ${propName}${opt}: ${schemaToTs(v)};`;
        });
        return `{\n${fields.join("\n")}\n}`;
      }
      if (schema.additionalProperties && typeof schema.additionalProperties === "object") {
        return `Record<string, ${schemaToTs(schema.additionalProperties)}>`;
      }
      return "Record<string, unknown>";
    }
    default:
      return "unknown";
  }
}

function extractBodyType(contentObj) {
  const jsonSchema = contentObj?.["application/json"]?.schema;
  if (!jsonSchema) return "void";
  return schemaToTs(jsonSchema);
}

function generateTypeScriptClient(spec) {
  const lines = [
    "/* eslint-disable */",
    "// AUTO-GENERATED FROM contracts/openapi/khetraah.v1.openapi.json — DO NOT EDIT MANUALLY.",
    "",
  ];

  const schemas = spec.components?.schemas ?? {};
  for (const name of Object.keys(schemas).sort()) {
    const ident = sanitizeIdent(name);
    const tsType = schemaToTs(schemas[name]);
    lines.push(`export type ${ident} = ${tsType};`);
    lines.push("");
  }

  lines.push("export interface ApiOperations {");
  for (const routePath of Object.keys(spec.paths).sort()) {
    const methods = spec.paths[routePath];
    for (const method of Object.keys(methods).sort()) {
      if (!["get", "post", "put", "patch", "delete"].includes(method)) continue;
      const op = methods[method];
      const key = `${method.toUpperCase()} ${routePath}`;
      const reqType = op.requestBody?.content ? extractBodyType(op.requestBody.content) : "void";
      const okCode = ["200", "201", "202", "204"].find((c) => op.responses?.[c]);
      const resType = okCode && op.responses[okCode]?.content
        ? extractBodyType(op.responses[okCode].content)
        : "void";
      lines.push(`  ${JSON.stringify(key)}: { request: ${reqType}; response: ${resType} };`);
    }
  }
  lines.push("}");
  lines.push("");

  lines.push(`export class KhetRaahProblemError extends Error {
  public readonly problem: ProblemDetails;
  public readonly status: number;

  constructor(problem: ProblemDetails) {
    super(\`[\${problem.status} \${problem.code}] \${problem.detail}\`);
    this.name = "KhetRaahProblemError";
    this.problem = problem;
    this.status = problem.status;
  }
}

export interface RequestOptions {
  idempotencyKey?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export class KhetRaahApiClient {
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\\/+$/, "");
  }

  async request<K extends keyof ApiOperations>(
    operation: K,
    pathParams: Record<string, string | number>,
    body?: ApiOperations[K]["request"],
    options?: RequestOptions,
  ): Promise<ApiOperations[K]["response"]> {
    const opStr = String(operation);
    const spaceIdx = opStr.indexOf(" ");
    const method = opStr.slice(0, spaceIdx);
    let route = opStr.slice(spaceIdx + 1);
    for (const [k, v] of Object.entries(pathParams)) {
      route = route.replace(\`{\${k}}\`, encodeURIComponent(String(v)));
    }

    const headers: Record<string, string> = {
      Accept: "application/json, application/problem+json",
      ...(options?.headers ?? {}),
    };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (options?.idempotencyKey) {
      headers["Idempotency-Key"] = options.idempotencyKey;
    }

    const response = await fetch(\`\${this.baseUrl}\${route}\`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: options?.signal,
    });

    if (!response.ok) {
      const problem = (await response.json()) as ProblemDetails;
      throw new KhetRaahProblemError(problem);
    }

    if (response.status === 204) {
      return undefined as ApiOperations[K]["response"];
    }
    return (await response.json()) as ApiOperations[K]["response"];
  }
}
`);

  return lines.join("\n");
}

function main() {
  const args = parseArgs(process.argv);
  const spec = JSON.parse(fs.readFileSync(args.spec, "utf8"));
  const stats = validateOpenApi(spec);
  console.log(
    `OpenAPI spec valid: ${stats.pathCount} paths, ${stats.operationCount} operations, ${stats.schemaCount} schemas.`,
  );

  if (args.baseline && fs.existsSync(args.baseline)) {
    const baseline = JSON.parse(fs.readFileSync(args.baseline, "utf8"));
    checkBreakingDiff(baseline, spec);
    console.log("OpenAPI compatibility diff passed with zero breaking changes.");
  }

  if (args.out) {
    fs.mkdirSync(path.dirname(args.out), { recursive: true });
    const tsCode = generateTypeScriptClient(spec);
    fs.writeFileSync(args.out, tsCode, "utf8");
    console.log(`Generated typed TypeScript client at ${args.out}`);
  }
}

main();
