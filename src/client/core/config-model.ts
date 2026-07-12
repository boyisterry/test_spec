import type { GatewayAgentArgs, ResolvedGatewayConfig } from '../../gateway/config/index.js';

export interface ClientAgentView {
  name: string;
  description: string;
  prompt: string;
  resolvedCwd?: string;
  skills: string[];
  args?: GatewayAgentArgs;
  master: boolean;
}

export interface ClientAgentTemplateView {
  name: string;
  description: string;
  prompt: string;
  skills: string[];
  args?: GatewayAgentArgs;
  configured: boolean;
}

export function getAgentViews(config: ResolvedGatewayConfig): ClientAgentView[] {
  return Object.entries(config.agents)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, agent]) => ({
      name,
      description: agent.description,
      prompt: agent.prompt,
      resolvedCwd: config.agentWorkspaces[name],
      skills: [...agent.skills],
      args: agent.args,
      master: name === config.masterAgent,
    }));
}

export function getAgentTemplateViews(config: ResolvedGatewayConfig): ClientAgentTemplateView[] {
  return Object.entries(config.agentTemplates)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, agent]) => ({
      name,
      description: agent.description,
      prompt: agent.prompt,
      skills: [...agent.skills],
      args: agent.args,
      configured: Boolean(config.agents[name]),
    }));
}

export function getAgentView(config: ResolvedGatewayConfig, agentName: string): ClientAgentView | undefined {
  const agent = config.agents[agentName];
  return agent
    ? {
        name: agentName,
        description: agent.description,
        prompt: agent.prompt,
        resolvedCwd: config.agentWorkspaces[agentName],
        skills: [...agent.skills],
        args: agent.args,
        master: agentName === config.masterAgent,
      }
    : undefined;
}
