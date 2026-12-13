export const AGENT_CHANNELS = {
  list: 'agents:list',
  create: 'agents:create',
  revoke: 'agents:revoke',
} as const;

export interface AgentRequest {
  name: string;
  accounts: { accountId: string; access: 'read' | 'draft' }[];
}

export interface AgentConnection extends AgentRequest {
  id: string;
  launcher: string;
  available: boolean;
}

export interface AgentApi {
  list(): Promise<AgentConnection[]>;
  create(request: AgentRequest): Promise<AgentConnection>;
  revoke(id: string): Promise<void>;
}
