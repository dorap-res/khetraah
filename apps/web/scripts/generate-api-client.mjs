#!/usr/bin/env node
/**
 * Deterministic OpenAPI -> TypeScript contract generator.
 * Reads crates/contracts/openapi/openapi.json and emits apps/web/src/lib/api/generated.ts.
 * Pass --check in CI to verify zero schema/client drift.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../..");
const openApiPath = path.join(repoRoot, "crates/contracts/openapi/openapi.json");
const outPath = path.join(repoRoot, "apps/web/src/lib/api/generated.ts");

const checkOnly = process.argv.includes("--check");

function schemaToTs(schema, indent = "  ") {
  if (!schema) return "unknown";
  if (schema.$ref) {
    const name = schema.$ref.split("/").pop();
    return name;
  }
  if (schema.enum) {
    return schema.enum.map((v) => JSON.stringify(v)).join(" | ");
  }
  if (schema.type === "string") return "string";
  if (schema.type === "integer" || schema.type === "number") return "number";
  if (schema.type === "boolean") return "boolean";
  if (schema.type === "array") {
    return `Array<${schemaToTs(schema.items, indent)}>`;
  }
  if (schema.type === "object" || schema.properties) {
    const props = schema.properties ?? {};
    const required = new Set(schema.required ?? []);
    const lines = Object.keys(props).map((key) => {
      const opt = required.has(key) ? "" : "?";
      const val = schemaToTs(props[key], indent + "  ");
      return `${indent}${key}${opt}: ${val};`;
    });
    return `{\n${lines.join("\n")}\n${indent.slice(2)}}`;
  }
  return "unknown";
}

function generate(spec) {
  if (!spec.openapi || !spec.paths || !spec.components?.schemas) {
    throw new Error("Invalid OpenAPI specification: missing openapi, paths, or components.schemas");
  }

  const lines = [
    "// AUTO-GENERATED from crates/contracts/openapi/openapi.json",
    "// Do not edit manually. Run `npm run generate:api` to regenerate.",
    "",
    `export const OPENAPI_CONTRACT_VERSION = ${JSON.stringify(spec.info.version)} as const;`,
    "",
  ];

  const schemas = spec.components.schemas;
  for (const name of Object.keys(schemas)) {
    const schema = schemas[name];
    if (schema.type === "object" && schema.properties) {
      const required = new Set(schema.required ?? []);
      lines.push(`export interface ${name} {`);
      for (const propName of Object.keys(schema.properties)) {
        const opt = required.has(propName) ? "" : "?";
        const tsType = schemaToTs(schema.properties[propName], "    ");
        lines.push(`  ${propName}${opt}: ${tsType};`);
      }
      lines.push("}");
      lines.push("");
    } else {
      lines.push(`export type ${name} = ${schemaToTs(schema, "  ")};`);
      lines.push("");
    }
  }

  lines.push("export interface ApiOperations {");
  for (const [routePath, methods] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(methods)) {
      const opId = op.operationId;
      if (!opId) continue;
      const reqSchema = op.requestBody?.content?.["application/json"]?.schema;
      const reqType = reqSchema ? schemaToTs(reqSchema, "      ") : "never";
      const okResp =
        op.responses?.["200"] ?? op.responses?.["201"] ?? op.responses?.["202"];
      const resSchema = okResp?.content?.["application/json"]?.schema;
      const resType = resSchema ? schemaToTs(resSchema, "      ") : "void";
      const hasIdem = (op.parameters ?? []).some(
        (p) => p.in === "header" && p.name === "Idempotency-Key"
      );
      lines.push(`  ${opId}: {`);
      lines.push(`    method: ${JSON.stringify(method.toUpperCase())};`);
      lines.push(`    path: ${JSON.stringify(routePath)};`);
      lines.push(`    requiresIdempotencyKey: ${hasIdem};`);
      lines.push(`    request: ${reqType};`);
      lines.push(`    response: ${resType};`);
      lines.push("  };");
    }
  }
  lines.push("}");
  lines.push("");
  return lines.join("\n");
}

const raw = fs.readFileSync(openApiPath, "utf8");
const spec = JSON.parse(raw);
const generated = generate(spec);

if (checkOnly) {
  if (!fs.existsSync(outPath)) {
    console.error("ERROR: Generated API client is missing. Run `npm run generate:api`.");
    process.exit(1);
  }
  const existing = fs.readFileSync(outPath, "utf8");
  if (existing !== generated) {
    console.error("ERROR: apps/web/src/lib/api/generated.ts is out of sync with crates/contracts/openapi/openapi.json.");
    process.exit(1);
  }
  console.log(`OK: OpenAPI contract v${spec.info.version} and generated TypeScript client are in sync.`);
  process.exit(0);
}

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, generated, "utf8");
console.log(`Generated ${outPath} from ${openApiPath} (v${spec.info.version}).`);
