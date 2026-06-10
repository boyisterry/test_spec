/**
 * Command Reference Utilities
 *
 * Utilities for transforming command references to tool-specific formats.
 */

/**
 * Transforms colon-based command references to hyphen-based format.
 * Converts `/tpsx:` patterns to `/tpsx-` for tools that use hyphen syntax.
 *
 * @param text - The text containing command references
 * @returns Text with command references transformed to hyphen format
 *
 * @example
 * transformToHyphenCommands('/tpsx:new') // returns '/tpsx-new'
 * transformToHyphenCommands('Use /tpsx:apply to implement') // returns 'Use /tpsx-apply to implement'
 */
export function transformToHyphenCommands(text: string): string {
  return text.replace(/\/tpsx:/g, '/tpsx-');
}
