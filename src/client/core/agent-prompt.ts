export function defaultAgentPromptPath(agentId: string): string {
  return `testspec/agents/${agentId}.md`;
}

export function resolveAgentPromptPath(agentId: string, formPath: string): string {
  const trimmed = formPath.trim();
  return trimmed || defaultAgentPromptPath(agentId);
}
