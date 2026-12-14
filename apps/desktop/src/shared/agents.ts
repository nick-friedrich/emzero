export const AGENT_CHANNELS = {
  list: 'agents:list',
  create: 'agents:create',
  attachments: 'agents:attachments',
  revoke: 'agents:revoke',
} as const;

export interface AgentRequest {
  name: string;
  attachments?: boolean;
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
  setAttachments(id: string, enabled: boolean): Promise<AgentConnection>;
  revoke(id: string): Promise<void>;
}
