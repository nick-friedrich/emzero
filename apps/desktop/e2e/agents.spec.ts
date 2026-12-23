import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

test('connects a real MCP client to scoped demo mail and revokes live access', async () => {
  const info = test.info();
  const bundle = path.resolve(`out/Emzero-${process.platform}-${process.arch}`);
  const executablePath =
    process.platform === 'darwin'
      ? path.join(bundle, 'Emzero.app/Contents/MacOS/Emzero')
      : path.join(bundle, 'emzero');
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({
    executablePath,
    args: [
      `--user-data-dir=${info.outputPath('profile with spaces')}`,
      '--demo',
      ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
    ],
    env: { ...env, EMZERO_HIDDEN_WINDOWS: '1' },
  });
  const clients: Client[] = [];
  const connect = async (launcher: string) => {
    const client = new Client({ name: 'emzero-test', version: '1' });
    clients.push(client);
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [launcher] }));
    return client;
  };
  try {
    const main = await app.firstWindow();
    const settingsOpened = app.waitForEvent('window');
    await main.getByRole('button', { name: 'Settings', exact: true }).click();
    const settings = await settingsOpened;
    await settings.getByRole('button', { name: 'Agents', exact: true }).click();
    await settings.getByLabel('Connection name').fill('Review assistant');
    const create = settings.getByRole('button', { name: 'Create connection' });
    await expect(create).toBeDisabled();
    await settings.getByLabel('alex@northstar.example').selectOption('draft');
    await create.click();
    await expect(settings.locator('pre')).toContainText('codex mcp add');
    await settings.getByRole('button', { name: 'Claude Code' }).click();
    await expect(settings.locator('pre')).toContainText('claude mcp add --scope user');
    await settings.screenshot({ path: info.outputPath('agents.png') });
    await settings.getByRole('button', { name: 'MCP JSON' }).click();
    const config = JSON.parse(await settings.locator('pre').innerText());
    const [entry] = Object.values(config.mcpServers) as { command: string; args: string[] }[];
    expect(entry.command).toBe('node');
    const client = await connect(entry.args[0]);
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
      return JSON.parse((result.content as { text: string }[])[0].text);
    };
    expect((await client.listTools()).tools.map((t) => t.name).sort()).toEqual([
      'check_sender',
      'create_draft',
      'draft_reply',
      'list_accounts',
      'list_drafts',
      'list_emails',
      'read_attachment',
      'read_email',
      'read_thread',
      'search_emails',
      'update_draft',
      'upload_draft_file',
    ]);
    const accountId = 'demo-studio';
    expect(await call('list_accounts')).toMatchObject([{
      accountId,
      access: 'draft',
      senders: [
        { address: 'alex@northstar.example' },
        { address: 'hello@northstar.example', name: 'Northstar Studio' },
      ],
    }]);
    expect(
      (await client.callTool({ name: 'list_emails', arguments: { accountId: 'demo-personal' } })).isError,
    ).toBe(true);
    expect(await call('search_emails', { query: 'cardamom buns' })).toEqual([]);
    const [launch] = await call('search_emails', { query: 'launch page' });
    const target = { accountId, folderPath: launch.folderPath, uid: launch.uid };
    const email = await call('read_email', target);
    expect(email.text).toContain('responsive');
    expect(email.attachments[0]).toMatchObject({ filename: 'launch-checklist.pdf', attachmentIndex: 0 });
    expect(await call('check_sender', target)).toMatchObject({
      verdict: 'pass',
      spf: { result: 'pass' },
      dkim: { result: 'pass' },
      dmarc: { result: 'pass' },
    });
    const attachment = { ...target, attachmentIndex: 0 };
    const denied = async (args: Record<string, unknown>) =>
      expect((await client.callTool({ name: 'read_attachment', arguments: args })).isError).toBe(true);
    await denied(attachment);
    const toggle = settings.getByRole('article').getByLabel('Read attachments in selected accounts');
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect.poll(async () => (await call('list_accounts'))[0].canReadAttachments).toBe(true);
    await denied({ ...attachment, accountId: 'demo-personal' });
    await denied({ ...attachment, attachmentIndex: 1 });
    const file = await call('read_attachment', attachment);
    expect(statSync(file.path).mode & 0o777).toBe(0o600);
    const bytes = readFileSync(file.path);
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    expect(await call('read_attachment', { ...attachment, format: 'base64', offset: 5 })).toMatchObject({
      data: bytes.subarray(5).toString('base64'),
      nextOffset: null,
    });
    expect((await call('read_attachment', { ...attachment, format: 'text' })).data).toContain('%PDF-');
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect.poll(() => existsSync(file.path)).toBe(false);
    await denied(attachment);
    expect((await call('list_emails', { accountId, filter: 'unread' })).messages).toContainEqual(
      expect.objectContaining({ uid: launch.uid, folderPath: launch.folderPath }),
    );
    const original = (await call('list_drafts', { accountId })).messages[0];
    expect(
      (
        await client.callTool({
          name: 'update_draft',
          arguments: {
            accountId,
            folderPath: 'Drafts',
            uid: original.uid,
            text: 'Not allowed',
          },
        })
      ).isError,
    ).toBe(true);
    const inlineImages = [{ base64: 'R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', alt: 'Pixel' }];
    const reply = await call('draft_reply', { ...target, text: 'Thanks for the update.', inlineImages });
    expect(reply.inlineImageCount).toBe(1);
    expect(reply.sent).toBe(false);
    expect((await call('read_thread', target)).messages).toContainEqual(
      expect.objectContaining({ text: 'Thanks for the update.' }),
    );
    const alias = { address: 'hello@northstar.example', name: 'Northstar Studio' };
    expect((await call('draft_reply', { ...target, from: alias.address, text: 'From the studio.' })).from)
      .toEqual(alias);
    const foreign = await client.callTool({
      name: 'create_draft',
      arguments: { accountId, from: 'ceo@other.example', to: ['hello@example.com'], subject: 'No', text: 'No' },
    });
    expect(foreign.isError).toBe(true);
    const { uploadId, nextOffset } = await call('upload_draft_file', { base64: 'YWJj' });
    await call('upload_draft_file', { uploadId, offset: nextOffset, base64: 'ZA==' });
    const draft = await call('create_draft', {
      accountId,
      from: alias.address,
      to: ['hello@example.com'],
      subject: 'Demo',
      text: 'First version',
      attachments: [{ filename: 'notes.txt', uploadId }],
      inlineImages,
    });
    const updated = await call('update_draft', {
      accountId,
      folderPath: 'Drafts',
      uid: draft.uid,
      text: 'Second version',
    });
    const stored = await call('read_email', { accountId, folderPath: 'Drafts', uid: updated.uid });
    expect(stored.text).toBe('Second version');
    expect(updated.inlineImageCount).toBe(1);
    expect(stored.attachments[0]).toMatchObject({ filename: 'notes.txt', size: 4 });
    const notes = { accountId, folderPath: 'Drafts', uid: updated.uid, attachmentIndex: 0 };
    await denied(notes);
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect.poll(async () => (await call('list_accounts'))[0].canReadAttachments).toBe(true);
    expect((await call('read_attachment', { ...notes, format: 'text' })).data).toBe('abcd');
    expect(stored.from[0].address).toBe(alias.address);
    const moved = await call('update_draft', {
      accountId,
      folderPath: 'Drafts',
      uid: updated.uid,
      from: 'alex@northstar.example',
      attachments: [],
      inlineImages: [],
    });
    const resent = await call('read_email', { accountId, folderPath: 'Drafts', uid: moved.uid });
    expect(resent.text).toBe('Second version');
    expect(resent.attachments).toEqual([]);
    expect(moved.inlineImageCount).toBe(0);
    expect(resent.from[0].address).toBe('alex@northstar.example');
    await settings.getByRole('button', { name: 'New connection' }).click();
    await settings.getByLabel('Connection name').fill('Reader');
    await settings.getByLabel('alex.morgan@mail.example').selectOption('read');
    await create.click();
    await settings.getByRole('button', { name: 'MCP JSON' }).click();
    const readerConfig = JSON.parse(await settings.locator('pre').innerText());
    const [reader] = Object.values(readerConfig.mcpServers) as { args: string[] }[];
    const readOnly = await connect(reader.args[0]);
    expect((await readOnly.listTools()).tools.map((t) => t.name)).not.toContain('create_draft');
    expect((await readOnly.listTools()).tools.map((t) => t.name)).not.toContain('upload_draft_file');
    await settings.reload();
    await settings.getByRole('button', { name: 'Agents', exact: true }).click();
    await expect(settings.getByRole('article')).toHaveCount(2);
    const closed = new Promise<void>((resolve) => {
      client.onclose = resolve;
    });
    settings.once('dialog', (dialog) => void dialog.accept());
    await settings
      .getByRole('article')
      .filter({ hasText: 'Review assistant' })
      .getByRole('button', { name: 'Revoke' })
      .click();
    await closed;
    expect(existsSync(entry.args[0])).toBe(false);
    expect((await readOnly.listTools()).tools).toHaveLength(8);
  } finally {
    await Promise.all(clients.map((client) => client.close()));
    await app.close();
  }
});
