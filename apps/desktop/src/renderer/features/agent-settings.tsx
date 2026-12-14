import { useEffect, useState } from 'react';
import { Check, Copy, Plus, Unplug } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { AccountSummary } from '../../shared/accounts';
import type { AgentConnection, AgentRequest } from '../../shared/agents';

const clients = ['Codex', 'Claude Code', 'MCP JSON'] as const;
type Client = (typeof clients)[number];

function setupText(connection: AgentConnection, client: Client) {
  const name = 'emzero-' + connection.id.slice(0, 8);
  const quoted = "'" + connection.launcher.replaceAll("'", "'\\''") + "'";
  if (client === 'Codex') return `codex mcp add ${name} -- node ${quoted}`;
  if (client === 'Claude Code')
    return `claude mcp add --scope user --transport stdio ${name} -- node ${quoted}`;
  return JSON.stringify(
    { mcpServers: { [name]: { command: 'node', args: [connection.launcher] } } },
    null,
    2,
  );
}

function QuickSetup({ connection }: { connection: AgentConnection }) {
  const [client, setClient] = useState<Client>('Codex');
  const [status, setStatus] = useState('');
  const text = setupText(connection, client);
  return (
    <div className="mt-4 border-t border-border pt-4">
      <div className="mb-3 flex flex-wrap gap-1">
        {clients.map((item) => (
          <Button
            key={item}
            variant={client === item ? 'secondary' : 'ghost'}
            aria-pressed={client === item}
            onClick={() => {
              setClient(item);
              setStatus('');
            }}
            className="h-8 px-3"
          >
            {item}
          </Button>
        ))}
      </div>
      <pre className="select-text whitespace-pre-wrap break-all rounded-lg bg-secondary/60 p-3 font-mono text-xs leading-5">
        {text}
      </pre>
      <p className="my-3 text-xs leading-5 text-muted-foreground">
        {client === 'MCP JSON'
          ? 'Merge this entry into your local MCP configuration.'
          : 'Run this command in Terminal to install for your user account.'}{' '}
        Restart the client, then ask it to list your Emzero accounts. Requires Node.js and a running Emzero
        app.
      </p>
      <div className="flex items-center gap-3">
        <Button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setStatus('Copied');
            } catch {
              setStatus('Select and copy the text above.');
            }
          }}
        >
          {status === 'Copied' ? <Check className="size-4" /> : <Copy className="size-4" />}
          {client === 'MCP JSON' ? 'Copy JSON' : 'Copy command'}
        </Button>
        <span role="status" className="text-xs text-muted-foreground">
          {status}
        </span>
      </div>
    </div>
  );
}

export function AgentSettings({ accounts }: { accounts: AccountSummary[] }) {
  const [connections, setConnections] = useState<AgentConnection[] | null>(null);
  const [name, setName] = useState('');
  const [access, setAccess] = useState<AgentRequest['accounts']>([]);
  const [attachments, setAttachments] = useState(false);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    void window.emzero.agents
      .list()
      .then((items) => {
        setConnections(items);
        setCreating(!items.length);
      })
      .catch(() => setError('Could not load connections.'));
  }, []);

  async function create() {
    setBusy(true);
    setError('');
    try {
      const item = await window.emzero.agents.create({ name: name.trim(), accounts: access, attachments });
      setConnections((current) => [item, ...(current ?? [])]);
      setOpen(item.id);
      setName('');
      setAccess([]);
      setAttachments(false);
      setCreating(false);
    } catch {
      setError('Could not create connection. Check your accounts and try again.');
    } finally {
      setBusy(false);
    }
  }
  async function setAttachmentAccess(id: string, enabled: boolean) {
    setBusy(true);
    setError('');
    try {
      const updated = await window.emzero.agents.setAttachments(id, enabled);
      setConnections((current) => (current ?? []).map((item) => (item.id === id ? updated : item)));
    } catch {
      setError('Could not update attachment access.');
    } finally {
      setBusy(false);
    }
  }
  async function revoke(item: AgentConnection) {
    if (!window.confirm(`Revoke access for ${item.name}? Remove the server entry in your client afterward.`))
      return;
    setBusy(true);
    setError('');
    try {
      await window.emzero.agents.revoke(item.id);
      setConnections((current) => (current ?? []).filter((c) => c.id !== item.id));
    } catch {
      setError('Could not confirm revocation. Reload settings to check.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Agents</h2>
        {connections && !creating && (
          <Button onClick={() => setCreating(true)}>
            <Plus className="size-4" />
            New connection
          </Button>
        )}
      </div>
      <p className="text-sm leading-6 text-muted-foreground">
        Connect a local MCP client to search and read mail or prepare drafts for review. Agents cannot send or
        delete mail.
      </p>
      <p className="rounded-lg bg-accent/60 p-3 text-xs leading-5 text-accent-foreground">
        Only connect trusted clients. They can share mail and attachments with their AI provider. Access
        covers every folder in each selected account. Drafts sync to your mail server.
      </p>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {creating && (
        <form
          className="space-y-4 rounded-xl border border-border bg-card p-5"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <label className="block text-sm font-medium">
            Connection name
            <input
              className="field mt-2"
              maxLength={64}
              required
              placeholder="e.g. Codex on my Mac"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <div className="divide-y divide-border">
            {!accounts.length && <p className="text-sm">Add a mail account to get started.</p>}
            {accounts.map(({ id, email }) => (
              <label key={id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span className="truncate">{email}</span>
                <select
                  className="field max-w-40"
                  aria-label={email}
                  value={access.find((item) => item.accountId === id)?.access ?? 'off'}
                  onChange={(event) => {
                    const value = event.target.value;
                    const next = access.filter((item) => item.accountId !== id);
                    if (value === 'read' || value === 'draft') next.push({ accountId: id, access: value });
                    setAccess(next);
                  }}
                >
                  <option value="off">No access</option>
                  <option value="read">Read only</option>
                  <option value="draft">Read & draft</option>
                </select>
              </label>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={attachments}
              onChange={(event) => setAttachments(event.target.checked)}
            />
            Read attachments in selected accounts
          </label>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy || !access.length || !name.trim()}>
              Create connection
            </Button>
            {Boolean(connections?.length) && (
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setCreating(false);
                  setAccess([]);
                  setName('');
                }}
              >
                Cancel
              </Button>
            )}
          </div>
        </form>
      )}
      {connections?.map((item) => (
        <article key={item.id} className="rounded-xl border border-border bg-card p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="truncate text-sm font-semibold">{item.name}</h3>
            <div className="flex gap-1">
              <Button
                variant="secondary"
                disabled={!item.available}
                aria-expanded={open === item.id}
                onClick={() => setOpen(open === item.id ? '' : item.id)}
              >
                Quick setup
              </Button>
              <Button
                variant="ghost"
                className="text-danger"
                disabled={busy}
                onClick={() => void revoke(item)}
              >
                <Unplug className="size-4" />
                Revoke
              </Button>
            </div>
          </div>
          {!item.available && <p className="text-xs text-danger">Unavailable. Restart Emzero to retry.</p>}
          {item.accounts.map(({ accountId, access }) => (
            <p key={accountId} className="mt-2 flex justify-between gap-3 text-xs text-muted-foreground">
              <span className="truncate">
                {accounts.find((a) => a.id === accountId)?.email ?? 'Removed account'}
              </span>
              <span className={cn('shrink-0', access === 'draft' && 'text-primary')}>
                {access === 'draft' ? 'Read & draft' : 'Read only'}
              </span>
            </p>
          ))}
          <label className="mt-3 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              disabled={busy}
              checked={item.attachments ?? false}
              onChange={(event) => void setAttachmentAccess(item.id, event.target.checked)}
            />
            Read attachments in selected accounts
          </label>
          {open === item.id && <QuickSetup connection={item} />}
        </article>
      ))}
    </section>
  );
}
