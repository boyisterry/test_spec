/**
 * Shared YAML frontmatter helpers for command adapters.
 *
 * Command names (e.g. `TPSX: Apply`) and descriptions can contain characters
 * that are special in YAML (notably `:`). Interpolating them unquoted produces
 * invalid frontmatter, so every adapter that emits YAML must route scalar
 * values through {@link escapeYamlValue} and tag arrays through
 * {@link formatTagsArray}.
 */

/**
 * Escapes a string value for safe YAML output.
 * Quotes the string if it contains special YAML characters.
 */
export function escapeYamlValue(value: string): string {
  // Quote when the value contains YAML-significant characters or has
  // leading/trailing whitespace that would otherwise be stripped.
  const needsQuoting = /[:\n\r#{}[\],&*!|>'"%@`]|^\s|\s$/.test(value);
  if (needsQuoting) {
    // Use double quotes and escape internal backslashes, quotes, and newlines.
    const escaped = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
    return `"${escaped}"`;
  }
  return value;
}

/**
 * Formats a tags array as a YAML inline array with each entry escaped.
 */
export function formatTagsArray(tags: string[]): string {
  const escapedTags = tags.map((tag) => escapeYamlValue(tag));
  return `[${escapedTags.join(', ')}]`;
}

/**
 * Escapes a string value for safe TOML double-quoted basic-string output.
 * Escapes backslashes, double quotes, and control characters (newlines/tabs).
 */
export function escapeTomlValue(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t');
}
