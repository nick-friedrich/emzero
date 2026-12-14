import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createServer, type Socket } from 'node:net';
import path from 'node:path';
import { app, ipcMain } from 'electron';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { AGENT_CHANNELS, type AgentConnection } from '../shared/agents.js';
import { readAccounts } from './account-storage.js';
import { attachmentReader } from './agent-attachments.js';
import { agentServer, type AgentGrant } from './agent-tools.js';

const request = z.strictObject({
  name: z.string().trim().min(1).max(64),
  attachments: z.boolean().optional(),
  accounts: z
    .array(
      z.strictObject({
        accountId: z.string().min(1).max(256),
        access: z.enum(['read', 'draft']),
      }),
    )
    .min(1)
    .max(100),
});
const stored = request.extend({ id: z.uuid(), signingKey: z.string().regex(/^[a-f0-9]{64}$/) });
const directory = () => path.join(app.getPath('userData'), 'agents');
const launcher = (id: string) => path.join(directory(), id + '.cjs');
const settings = () => path.join(directory(), 'connections.json');
const connections = new Map<
  string,
  { grant: AgentGrant; stop?: () => void; clearAttachments?: () => void }
>();

// Keep the command stable across restarts. The private file contains only a
// per-launch capability, never account credentials or the draft signing key.
function bridge(socketPath: string, token: Buffer) {
  return `const socket = require('node:net').connect(${JSON.stringify(socketPath)});
socket.on('error', () => {
  console.error('Cannot connect to Emzero. Open the app and check Settings > Agents.');
  process.exitCode = 1;
});
socket.on('close', () => process.stdin.destroy());
socket.once('connect', () => socket.write(Buffer.from('${token.toString('hex')}', 'hex')));
socket.once('data', () => {
  socket.pipe(process.stdout);
  process.stdin.pipe(socket);
});
`;
}

async function start(grant: AgentGrant) {
  // A short private path avoids the macOS Unix socket path limit.
  const temp = await mkdtemp('/tmp/emzero-mcp-');
  const endpoint = path.join(temp, 'mail.sock');
  const token = randomBytes(32);
  const clients = new Set<Socket>();
  const readers = new Set<() => void>();
  const clearAttachments = () => readers.forEach((clear) => clear());
  let active = true;
  const server = createServer((socket) => {
    clients.add(socket);
    socket.on('error', () => socket.destroy());
    socket.once('close', () => clients.delete(socket));
    socket.setTimeout(5000, () => socket.destroy());
    const authenticate = () => {
      const proof: Buffer | null = socket.read(token.length);
      if (!proof) return;
      socket.off('readable', authenticate);
      if (!active || !timingSafeEqual(proof, token)) return socket.destroy();
      socket.setTimeout(0);
      const connected = () => active && !socket.destroyed;
      const reader = attachmentReader(temp, () => connected() && Boolean(grant.attachments));
      readers.add(reader.clear);
      socket.once('close', () => {
        readers.delete(reader.clear);
        reader.clear();
      });
      const mcp = agentServer(grant, connected, reader);
      const transport = new StdioServerTransport(socket, socket, { maxBufferSize: 1024 * 1024 });
      socket.once('close', () => void mcp.close());
      void mcp
        .connect(transport)
        .then(() => {
          socket.write('1');
          socket.resume();
        })
        .catch(() => socket.destroy());
    };
    socket.on('readable', authenticate);
  });
  const stop = () => {
    active = false;
    clearAttachments();
    for (const client of clients) client.destroy();
    server.close();
    void rm(temp, { recursive: true, force: true }).catch(() => {});
  };
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(endpoint, resolve);
    });
    await writeFile(launcher(grant.id), bridge(endpoint, token), { mode: 0o600 });
    return { stop, clearAttachments };
  } catch (error) {
    stop();
    throw error;
  }
}

async function persist(grants: AgentGrant[]) {
  const temp = settings() + '.tmp';
  await writeFile(temp, JSON.stringify(grants), { mode: 0o600 });
  await rename(temp, settings());
}

function summary(grant: AgentGrant): AgentConnection {
  return {
    id: grant.id,
    name: grant.name,
    attachments: grant.attachments ?? false,
    accounts: grant.accounts,
    available: Boolean(connections.get(grant.id)?.stop),
    launcher: launcher(grant.id),
  };
}

async function restore() {
  await mkdir(directory(), { recursive: true, mode: 0o700 });
  const raw = await readFile(settings(), 'utf8').catch((error) => {
    if (error.code === 'ENOENT') return '[]';
    throw error;
  });
  const grants = z.array(stored).parse(JSON.parse(raw));
  for (const grant of grants) {
    const session = await start(grant).catch(() => undefined);
    connections.set(grant.id, { grant, ...session });
  }
}

export function registerAgentHandlers(trusted: (event: Electron.IpcMainInvokeEvent) => boolean) {
  let failed = false;
  let queue = restore().catch(() => {
    failed = true;
  });
  const handle = (channel: string, action: (value: unknown) => Promise<unknown>) => {
    ipcMain.handle(channel, (event, value: unknown) => {
      if (!trusted(event) || event.senderFrame !== event.sender.mainFrame)
        throw new Error('Untrusted sender');
      const result = queue.then(() => {
        if (failed) throw new Error('Agent settings unavailable');
        return action(value);
      });
      queue = result.then(
        () => {},
        () => {},
      );
      return result;
    });
  };
  const grants = () => [...connections.values()].map(({ grant }) => grant);
  handle(AGENT_CHANNELS.list, async () => grants().map(summary));
  handle(AGENT_CHANNELS.create, async (value) => {
    const input = request.parse(value);
    const accounts = await readAccounts();
    if (
      input.accounts.some((entry) => !accounts.some((a) => a.id === entry.accountId)) ||
      new Set(input.accounts.map((entry) => entry.accountId)).size !== input.accounts.length
    ) {
      throw new Error('Invalid accounts');
    }
    const grant = { ...input, id: randomUUID(), signingKey: randomBytes(32).toString('hex') };
    const session = await start(grant);
    try {
      await persist([...grants(), grant]);
    } catch (error) {
      session.stop();
      await rm(launcher(grant.id), { force: true });
      throw error;
    }
    connections.set(grant.id, { grant, ...session });
    return summary(grant);
  });
  handle(AGENT_CHANNELS.attachments, async (value) => {
    const { id, enabled } = z.strictObject({ id: z.uuid(), enabled: z.boolean() }).parse(value);
    const connection = connections.get(id);
    if (!connection) throw new Error('Unknown connection');
    await persist(grants().map((grant) => (grant.id === id ? { ...grant, attachments: enabled } : grant)));
    connection.grant.attachments = enabled;
    if (!enabled) connection.clearAttachments?.();
    return summary(connection.grant);
  });
  handle(AGENT_CHANNELS.revoke, async (value) => {
    const id = z.uuid().parse(value);
    const connection = connections.get(id);
    if (!connection) return;
    await persist(grants().filter((grant) => grant.id !== id));
    connection.stop?.();
    connections.delete(id);
    await rm(launcher(id), { force: true });
  });
  app.once('will-quit', () => {
    for (const connection of connections.values()) connection.stop?.();
  });
}
