// Catalog templates are positional, not executable JavaScript.
export function revive(_: string, value: unknown) {
  if (
    value &&
    typeof value === "object" &&
    "template" in value &&
    typeof value.template === "string"
  ) {
    const template = value.template;
    return (...args: (string | number)[]) =>
      template.replace(/\{(\d+)\}/g, (_, index) => String(args[index]));
  }
  return value;
}
