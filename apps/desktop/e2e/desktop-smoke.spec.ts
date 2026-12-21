import { existsSync } from 'node:fs';
import path from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

function packagedExecutable(): string | undefined {
  const bundle = path.resolve(`out/Emzero-${process.platform}-${process.arch}`);
  const candidates = process.platform === 'darwin'
    ? [path.join(bundle, 'Emzero.app', 'Contents', 'MacOS', 'Emzero')]
    : process.platform === 'win32'
      ? [path.join(bundle, 'emzero.exe'), path.join(bundle, 'Emzero.exe')]
      : [path.join(bundle, 'emzero')];
  return candidates.find(existsSync);
}

test('navigates the desktop app and reads sample mail', async () => {
  const testInfo = test.info();
  const profilePath = testInfo.outputPath('electron-profile');
  const executablePath = packagedExecutable();
  expect(executablePath, 'Build the packaged Electron app before running smoke tests').toBeDefined();
  const launchArgs = executablePath
    ? [`--user-data-dir=${profilePath}`, '--demo']
    : [
        path.resolve('.vite/build/main.cjs'),
        `--user-data-dir=${profilePath}`,
        '--demo',
      ];
  if (process.platform === 'linux') launchArgs.push('--no-sandbox');
  const launchEnv = { ...process.env };
  delete launchEnv.ELECTRON_RUN_AS_NODE;

  const application = await electron.launch({
    ...(executablePath ? { executablePath } : {}),
    args: launchArgs,
    env: {
      ...launchEnv,
      ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
      EMZERO_HIDDEN_WINDOWS: process.env.EMZERO_E2E_SHOW_WINDOWS === '1' ? '' : '1',
    },
  });

  try {
    const userDataPath = await application.evaluate(({ app }) => app.getPath('userData'));
    expect(path.resolve(userDataPath)).toBe(path.join(path.resolve(profilePath), 'Demo'));
    const page = await application.firstWindow();
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.getByText('Demo', { exact: true })).toBeVisible();

    await expect(page.getByRole('heading', { name: 'Inbox', exact: true })).toBeVisible();
    // Newsletters are filed into their smart inbox and hidden from Inbox.
    await expect(page.getByRole('list', { name: 'Messages' }).getByRole('listitem')).toHaveCount(13);
    await page.screenshot({ path: testInfo.outputPath('modern-inbox.png') });

    const accountFilter = page.getByRole('toolbar', { name: 'Filter by account' });
    await accountFilter.getByRole('button', { name: 'Alex Morgan' }).click();
    await expect(accountFilter.getByRole('button', { name: 'Alex Morgan' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('list', { name: 'Messages' }).getByRole('listitem')).not.toHaveCount(13);
    await accountFilter.getByRole('button', { name: 'All accounts' }).click();
    await expect(page.getByRole('list', { name: 'Messages' }).getByRole('listitem')).toHaveCount(13);

    const firstRow = page.getByRole('list', { name: 'Messages' }).getByRole('listitem').first();
    await firstRow.click({ button: 'right' });
    const conversationActions = page.getByRole('dialog', { name: 'Conversation actions' });
    await expect(conversationActions.getByRole('button', { name: 'Move to folder' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(conversationActions).toBeHidden();
    await firstRow.hover();
    await firstRow.getByRole('button', { name: 'More conversation actions' }).click();
    await expect(conversationActions).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'View options', exact: true }).click();
    await page.screenshot({ path: testInfo.outputPath('modern-view-options.png') });
    const grouping = page.getByRole('checkbox', { name: 'Group starred and unread' });
    await expect(grouping).not.toBeChecked();
    const starredGroup = page.getByRole('group', { name: 'Starred', exact: true });
    await grouping.check();
    await expect(starredGroup.getByRole('listitem')).toHaveCount(3);
    await grouping.uncheck();
    await expect(starredGroup).toHaveCount(0);
    await page.getByRole('button', { name: 'Use three-column layout' }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /The launch page is ready for review/ }).click();
    await expect(page.getByRole('heading', { name: 'The launch page is ready for review' })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('modern-split.png') });
    await page.getByRole('button', { name: 'Close message', exact: true }).click();
    await page.getByRole('button', { name: 'View options', exact: true }).click();
    await page.getByRole('button', { name: 'Use list layout' }).click();
    await page.keyboard.press('Escape');

    const appearanceShortcut = process.platform === 'darwin' ? 'Meta+Shift+P' : 'Control+Shift+P';
    const appearance = page.getByRole('dialog', { name: 'Quick appearance' });
    await page.keyboard.press(appearanceShortcut);
    await expect(appearance.getByRole('radio', { name: 'Light', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.keyboard.press('Escape');
    await page.screenshot({ path: testInfo.outputPath('modern-dark.png') });
    await page.getByRole('button', { name: /The launch page is ready for review/ }).click();
    await expect(page.getByRole('heading', { name: 'The launch page is ready for review' })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('modern-dark-reader.png') });
    await page.keyboard.press('Escape');
    await page.keyboard.press(appearanceShortcut);
    await page.keyboard.press('Tab');
    await expect(appearance.getByRole('radio', { name: 'Inter', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('html')).toHaveAttribute('data-font', 'system');
    await page.keyboard.press('Escape');
    await expect(appearance).toBeHidden();
    await page.keyboard.press(appearanceShortcut);
    await expect(appearance.getByRole('radio', { name: 'Dark', exact: true })).toBeChecked();
    await expect(appearance.getByRole('radio', { name: /^(SF Pro|System)$/ })).toBeChecked();
    await appearance.getByText('Light', { exact: true }).click();
    await appearance.getByText('Inter', { exact: true }).click();
    await page.keyboard.press(appearanceShortcut);
    await expect(appearance).toBeHidden();

    await application.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setSize(800, 700);
    });
    await page.setViewportSize({ width: 800, height: 700 });
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await expect(page.getByRole('navigation', { name: 'Mailboxes' })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('modern-narrow-navigation.png') });
    await page.getByRole('button', { name: 'Close navigation' }).click();
    await expect(page.getByRole('button', { name: 'Open navigation' })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('modern-narrow-inbox.png') });
    await application.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setSize(1280, 800);
    });
    await page.setViewportSize({ width: 1280, height: 800 });

    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowUp');
    const launchConversation = page.getByRole('button', {
      name: /The launch page is ready for review/,
    });
    await expect(launchConversation).toBeFocused();
    await expect(launchConversation).toHaveCSS('box-shadow', 'none');
    await expect(launchConversation.locator('..')).toHaveCSS('box-shadow', /1px.*inset|inset.*1px/);
    await page.keyboard.press('Enter');

    await expect(page.getByRole('heading', {
      name: 'The launch page is ready for review',
    })).toBeVisible();
    await expect(page.getByText('launch-checklist.pdf')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('modern-reader.png') });
    const replyButton = page.getByRole('button', { name: 'Reply', exact: true });
    await expect(replyButton).toBeEnabled();
    const messageDetails = page.getByRole('button', { name: 'Details', exact: true });
    await expect(messageDetails).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByText(/Reply-To:/)).toHaveCount(0);
    await messageDetails.click();
    await expect(messageDetails).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByText(/Reply-To:/)).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: 'Inbox', exact: true })).toBeVisible();

    const filters = page.getByRole('group', { name: 'Filter inbox' });
    const unread = filters.getByRole('button', { name: 'Unread (4)' });
    await unread.click();
    // Reading the launch conversation above marked it read in the demo mailbox.
    await expect(page.getByRole('list', { name: 'Messages' }).getByRole('listitem')).toHaveCount(4);
    await expect(launchConversation).toHaveCount(0);
    const rows = page.getByRole('list', { name: 'Messages' }).getByRole('listitem');
    await filters.getByRole('button', { name: 'Starred (3)' }).click();
    await expect(rows).toHaveCount(3);
    await accountFilter.getByRole('button', { name: 'Alex Morgan' }).click();
    await expect(filters.getByRole('button', { name: 'Starred (1)' })).toHaveAttribute('aria-pressed', 'true');
    await expect(rows).toHaveCount(1);
    await accountFilter.getByRole('button', { name: 'All accounts' }).click();
    await filters.getByRole('button', { name: 'Important (2)' }).click();
    await expect(rows).toHaveCount(2);
    const due = filters.getByRole('button', { name: 'Due (2)' });
    await due.click();
    await expect(due).toHaveAttribute('aria-pressed', 'true');
    await expect(rows).toHaveCount(2);
    await due.click();
    await expect(rows).toHaveCount(13);

    const list = page.getByRole('list', { name: 'Messages' });
    const offset = await list.evaluate((node) => {
      node.scrollTop = node.scrollHeight;
      return node.scrollTop;
    });
    expect(offset).toBeGreaterThan(0);
    const lastMessage = rows.last().locator(':scope > button').first();
    await lastMessage.click();
    const back = page.getByRole('button', { name: 'Back', exact: true });
    await expect(back).toBeVisible();
    const cdp = await page.context().newCDPSession(page);
    for (const type of ['mousePressed', 'mouseReleased'] as const) {
      await cdp.send('Input.dispatchMouseEvent', {
        type, x: 650, y: 150, button: 'back', buttons: type === 'mousePressed' ? 8 : 0, clickCount: 1,
      });
    }
    await cdp.detach();
    await expect(list).toHaveJSProperty('scrollTop', offset);
    await lastMessage.click();
    await expect(back).toBeVisible();
    await application.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].emit('app-command', {}, 'browser-backward');
    });
    await expect(list).toHaveJSProperty('scrollTop', offset);
    await lastMessage.click();
    await back.click();
    await expect(list).toHaveJSProperty('scrollTop', offset);

    await page.getByRole('navigation', { name: 'Mailboxes' })
      .getByRole('button', { name: 'Starred', exact: true })
      .click();
    await expect(page.getByRole('heading', { name: 'Starred', exact: true })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Messages' }).getByRole('listitem')).toHaveCount(3);

    await page.getByRole('navigation', { name: 'Mailboxes' })
      .getByRole('button', { name: /^Drafts \d+ drafts$/ })
      .first()
      .click();
    await expect(page.getByRole('heading', { name: 'Drafts', exact: true })).toBeVisible();
    await expect(page.getByRole('checkbox', {
      name: 'Select conversation: Wedding toast — draft v2', exact: true,
    })).toBeVisible();

    // A finished draft is sent from its row, without opening it.
    const draftRow = page.getByRole('listitem').filter({ hasText: 'Wedding toast — draft v2' });
    await draftRow.hover();
    await draftRow.getByRole('button', { name: 'Send draft', exact: true }).click();
    const sendConfirmation = page.getByRole('alertdialog', { name: 'Send this email?' });
    await expect(sendConfirmation).toContainText('Wedding toast — draft v2');
    await sendConfirmation.getByRole('button', { name: 'Cancel' }).click();
    await expect(draftRow).toHaveCount(1);
    await draftRow.hover();
    await page.screenshot({ path: testInfo.outputPath('draft-row-send.png') });
    await draftRow.getByRole('button', { name: 'Send draft', exact: true }).click();
    await sendConfirmation.getByRole('button', { name: 'Send email' }).click();
    await expect(page.getByText('Message sent', { exact: true })).toBeVisible();
    await expect(draftRow).toHaveCount(0);

    // The reader sends an unedited draft too.
    await page.getByRole('button', { name: /Proposal: Halcyon brand refresh/ }).first().click();
    await page.getByRole('button', { name: 'Send draft', exact: true }).click();
    await page.screenshot({ path: testInfo.outputPath('draft-reader-send.png') });
    await sendConfirmation.getByRole('button', { name: 'Send email' }).click();
    await expect(page.getByRole('button', { name: 'Send draft', exact: true })).toHaveCount(0);
    const backToDrafts = page.getByRole('button', { name: 'Back', exact: true });
    if (await backToDrafts.isVisible()) await backToDrafts.click();

    await page.getByRole('navigation', { name: 'Mailboxes' })
      .getByRole('button', { name: 'Trash', exact: true })
      .first()
      .click();
    await expect(page.getByRole('button', { name: /Last chance: 40% off conference tickets/ })).toBeVisible();

    const search = page.getByRole('searchbox', { name: 'Search mail' });
    await search.fill('launch page');
    await search.press('Enter');
    await expect(page.getByRole('searchbox', { name: 'Search cached mail' })).toHaveValue('launch page');
    await expect(page.getByRole('list', { name: 'Search results' }).getByText('The launch page is ready for review', { exact: true })).toBeVisible();
  } finally {
    await application.close();
  }
});

for (const mailbox of ['unified', 'folder'] as const) {
  test(`preserves inline replies across sync and navigation in ${mailbox} inbox`, async () => {
    const executablePath = packagedExecutable();
    expect(executablePath).toBeDefined();
    const launchEnv = { ...process.env };
    delete launchEnv.ELECTRON_RUN_AS_NODE;
    const application = await electron.launch({
      executablePath,
      args: [
        `--user-data-dir=${test.info().outputPath('reply-profile')}`,
        ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
      ],
      env: { ...launchEnv, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
        EMZERO_HIDDEN_WINDOWS: process.env.EMZERO_E2E_SHOW_WINDOWS === '1' ? '' : '1' },
    });
    try {
      // Replace mail IPC only in this isolated test process; no server is contacted.
      await application.evaluate(({ ipcMain }) => {
        const account = {
          id: 'reply-test', name: 'Reply Test', email: 'me@example.test',
          username: 'me@example.test', authentication: 'password', createdAt: '', color: 'blue',
          aliases: [{ address: 'support@product.test', name: 'Product' }],
          imap: { host: 'example.test', port: 993, secure: true },
          smtp: { host: 'example.test', port: 465, secure: true },
        };
        const folders = [
          { path: 'INBOX', name: 'Inbox', specialUse: '\\Inbox' },
          { path: 'Sent', name: 'Sent', specialUse: '\\Sent' },
          { path: 'Drafts', name: 'Drafts', specialUse: '\\Drafts' },
        ].map((folder) => ({
          ...folder, parentPath: '', delimiter: '/', selectable: true, unreadCount: 0,
        }));
        const message = {
          folderPath: 'INBOX', uid: 1, messageId: '<reply-test@example.test>',
          inReplyTo: null, references: [], subject: 'Reply persistence test',
          from: [{ name: 'Sender', address: 'sender@example.test' }],
          to: [{ address: account.email }], sentAt: '2026-09-18T10:00:00Z',
          receivedAt: '2026-09-18T10:00:00Z', unread: false, flagged: false,
          important: false, dueDate: null, color: null, size: 100,
        };
        const other = { ...message, uid: 2, messageId: '<other@example.test>', subject: 'Unrelated thread',
          to: [{ address: 'info@product.test' }] };
        const reply = {
          ...message, uid: 3, folderPath: 'Sent', messageId: '<sent@example.test>',
          inReplyTo: message.messageId, subject: 'Re: Reply persistence test',
          from: message.to, to: message.from, sentAt: '2026-09-18T11:00:00Z',
        };
        let delivered = false;
        const state = {
          saves: [] as { text: string; html?: string; previous: unknown }[],
          completed: 0, deleted: 0, lists: 0,
        };
        Object.assign(globalThis, { replyTestState: state });
        const handlers: Record<string, Parameters<typeof ipcMain.handle>[1]> = {
          'accounts:list': () => [account],
          'signatures:list': () => ({
            signatures: [{ id: 'sig', name: 'Default', body: 'Nick\nEmzero', accountIds: [account.id] }],
            initialized: true,
          }),
          'folders:list': () => ({ ok: true, folders }),
          'messages:list': (_event, _account, folder) => {
            state.lists += 1;
            const messages = folder === 'INBOX' ? [message, other] : folder === 'Sent' && delivered ? [reply] : [];
            return { ok: true, messages, total: messages.length };
          },
          'messages:send-reply': (event, accountId, draft) => {
            // Complete delivery only after the user has switched conversations.
            Object.assign(globalThis, { finishReply: () => {
              delivered = true;
              event.sender.send('messages:send-changed', {
                jobId: 'delayed', accountId, kind: 'reply', state: 'sent',
                subject: draft.subject, sentMessage: reply,
              });
            } });
            return { ok: true, jobId: 'delayed' };
          },
          'messages:get': (_event, _account, _folder, uid) => ({ ok: true, messageDetail: {
            ...(uid === 3 ? reply : uid === 2 ? other : message), cc: [], replyTo: [],
            text: uid === 3 ? 'Delayed reply' : uid === 2 ? 'Other body' : `Please reply.\n\n${'A long paragraph that pushes the reply box below the fold.\n\n'.repeat(40)}`,
            html: null,
            htmlHasQuotedText: false, attachments: [],
          } }),
          'drafts:save': async (_event, _account, draft, previous) => {
            state.saves.push({ text: draft.text, html: draft.html, previous });
            const uid = state.saves.length;
            await new Promise((resolve) => setTimeout(resolve, 400));
            state.completed += 1;
            return { ok: true, draft: { folderPath: 'Drafts', uid } };
          },
          'drafts:delete': () => { state.deleted += 1; return { ok: true }; },
        };
        for (const [channel, handler] of Object.entries(handlers)) {
          ipcMain.removeHandler(channel);
          ipcMain.handle(channel, handler);
        }
      });
      const page = await application.firstWindow();
      await page.reload();
      await page.setViewportSize({ width: 1280, height: 800 });
      if (mailbox === 'folder') {
        await page.getByRole('button', { name: 'R Reply Test me@example.test', exact: true }).click();
      }
      const readState = () => application.evaluate(() =>
        (globalThis as unknown as { replyTestState: {
          saves: { text: string; html?: string; previous?: { uid: number } }[];
          completed: number; deleted: number; lists: number;
        } }).replyTestState,
      );
      const openReply = async (entry: 'Write a reply…' | 'Reply' = 'Write a reply…') => {
        await page.getByRole('button', { name: /Sender.*Reply persistence test/ }).click();
        await page.getByRole('button', { name: entry, exact: true }).click();
      };
      await openReply('Reply');
      const editor = page.getByRole('region', { name: 'Reply composer' }).getByRole('textbox', { name: 'Message', exact: true });
      const composer = page.getByRole('region', { name: 'Reply composer' });
      await expect(composer).toHaveCSS('position', 'relative');
      await expect(composer).toBeVisible();
      // Opening a reply below a long message brings the composer into view, ready to type.
      await expect(composer).toBeInViewport();
      await expect(editor).toBeFocused();
      // Google Docs wraps pasted text in a normal-weight <b>; only truly bold text stays bold.
      await editor.evaluate((node) => {
        const data = new DataTransfer();
        data.setData('text/html', '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1">'
          + '<span style="font-weight:400">Pasted from Docs </span><span style="font-weight:700">bold part</span></b>');
        data.setData('text/plain', 'Pasted from Docs bold part');
        node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      });
      await expect(editor).toContainText('Pasted from Docs bold part');
      await expect(editor.locator('b')).toHaveText('bold part');
      if (mailbox === 'unified') await page.screenshot({ path: test.info().outputPath('reply-scrolled.png') });
      // Files dropped on the composer are handed to the main process and attached.
      await composer.evaluate((node) => {
        const data = new DataTransfer();
        data.items.add(new File(['quarterly numbers'], 'report.txt', { type: 'text/plain' }));
        for (const type of ['dragenter', 'dragover', 'drop']) {
          node.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
        }
      });
      await expect(composer.getByLabel('Selected attachments')).toContainText('report.txt');
      await composer.getByRole('button', { name: 'Remove report.txt' }).click();
      await expect(composer.getByRole('textbox', { name: 'Subject', exact: true })).toBeHidden();
      await composer.getByRole('button', { name: 'Edit details', exact: true }).click();
      await expect(composer.getByRole('textbox', { name: 'Subject', exact: true })).toBeVisible();
      await composer.getByRole('button', { name: 'Hide details', exact: true }).click();
      await editor.fill('First part');
      if (mailbox === 'unified') {
        await page.setViewportSize({ width: 1440, height: 1100 });
        await page.screenshot({ path: test.info().outputPath('modern-reply.png') });
        await page.setViewportSize({ width: 1280, height: 800 });
      }
      const listsBeforeSync = (await readState()).lists;
      await application.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0].webContents.send('sync:mailbox-changed', {});
        BrowserWindow.getAllWindows()[0].webContents.send('sync:changed', {
          state: 'idle', lastSyncedAt: null,
        });
      });
      await expect.poll(async () => (await readState()).lists).toBeGreaterThan(listsBeforeSync);
      await expect(editor).toHaveText('First part');
      await expect.poll(async () => (await readState()).saves.length).toBe(1);
      // Leave with new text before the debounce, while the first save is in flight.
      await editor.fill('First part\nThe complete final paragraph.');
      await page.getByRole('button', { name: 'Back', exact: true }).click();
      await expect.poll(async () => (await readState()).completed).toBe(2);
      const saved = (await readState()).saves;
      expect(saved[1].text).toContain('First part\nThe complete final paragraph.');
      expect(saved[1].previous?.uid).toBe(1);

      await openReply();
      await editor.fill('A reply written before the first autosave.');
      await page.getByRole('button', { name: 'Back', exact: true }).click();
      await expect.poll(async () => (await readState()).completed).toBe(3);
      expect((await readState()).saves[2].text).toContain(
        'A reply written before the first autosave.',
      );

      await openReply();
      await editor.fill('Discard this draft');
      await page.getByRole('button', { name: 'Delete draft', exact: true }).click();
      await page.getByRole('alertdialog').getByRole('button', { name: /Delete/ }).click();
      // Give a wrongly retained debounce a chance to run after discard.
      await page.waitForTimeout(1_400);
      expect((await readState()).saves).toHaveLength(3);
      await page.getByRole('button', { name: 'Write a reply…', exact: true }).click();
      await expect(editor).not.toContainText('Discard this draft');
      // The signature shows without a divider; the plain-text part carries the "-- " delimiter.
      await expect(editor.locator('#Signature')).toHaveText('NickEmzero');
      await expect(editor).not.toContainText('--');
      await expect(editor).toBeFocused();
      await page.keyboard.type('Thanks');
      // Under load the 1.2s debounce can fire mid-typing, so wait for the save of the full text.
      await expect.poll(async () => (await readState()).saves.at(-1)?.text)
        .toBe('Thanks\n\n-- \nNick\nEmzero');
      const signed = (await readState()).saves.at(-1)!;
      expect(signed.html).toContain('<div id="Signature">Nick<br>Emzero</div>');
      expect(signed.html).not.toContain('--');
      await composer.getByRole('button', { name: 'Edit details', exact: true }).click();
      await expect(composer.getByRole('textbox', { name: 'Subject', exact: true })).toHaveValue('Re: Reply persistence test');
      await page.getByRole('button', { name: 'Delete draft', exact: true }).click();
      await page.getByRole('alertdialog').getByRole('button', { name: /Delete/ }).click();
      await page.getByRole('button', { name: 'Back', exact: true }).click();

      await openReply();
      await editor.fill('Delayed reply');
      await composer.getByRole('button', { name: 'Send', exact: true }).click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Send email' }).click();
      await expect(composer).toHaveCount(0);
      await page.getByRole('button', { name: 'Back', exact: true }).click();
      await page.getByRole('button', { name: /Sender.*Unrelated thread/ }).click();
      await expect(page.getByText('Other body', { exact: true })).toBeVisible();
      await application.evaluate(() => (globalThis as unknown as { finishReply(): void }).finishReply());
      await expect(page.getByText('Reply sent', { exact: true })).toBeVisible();
      await expect(page.locator('article')).toHaveCount(1);
      await expect(page.getByText('Other body', { exact: true })).toBeVisible();

      // Mail to info@ is answered as the alias on that domain, shown before and while confirming.
      await page.getByRole('button', { name: 'Write a reply…', exact: true }).click();
      const from = composer.getByRole('combobox', { name: 'From', exact: true });
      await expect(from).toBeVisible();
      await expect(from.locator('option:checked')).toHaveText('Product — support@product.test');
      await editor.fill('Happy to help.');
      if (mailbox === 'unified') await page.screenshot({ path: test.info().outputPath('reply-sender.png') });
      await composer.getByRole('button', { name: 'Send', exact: true }).click();
      const confirmation = page.getByRole('alertdialog');
      await expect(confirmation).toContainText('From: support@product.test');
      await confirmation.getByRole('button', { name: 'Cancel' }).click();
      await composer.getByRole('button', { name: 'Delete draft', exact: true }).click();
      await page.getByRole('alertdialog').getByRole('button', { name: /Delete/ }).click();
      await page.getByRole('button', { name: 'Back', exact: true }).click();
      await page.getByRole('button', { name: /Reply persistence test/ }).first().click();
      await expect(page.getByText('Delayed reply', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Back', exact: true }).click();

      // New messages occupy the mail area and autosave when navigating away.
      await page.getByRole('button', { name: 'Compose', exact: true }).click();
      const newMessage = page.getByRole('region', { name: 'New message', exact: true });
      await expect(newMessage).toHaveCSS('position', 'relative');
      await expect(page.getByRole('list', { name: 'Messages' })).toHaveCount(0);
      await expect(newMessage.getByRole('button', { name: 'Expand to message area' })).toHaveCount(0);
      await newMessage.getByRole('combobox', { name: 'To', exact: true }).fill('friend@example.test');
      await newMessage.getByRole('textbox', { name: 'Subject', exact: true }).fill('A dedicated compose page');
      const newEditor = newMessage.getByRole('textbox', { name: 'Message', exact: true });
      await newEditor.fill('Room to write without covering the inbox.');
      await page.getByRole('button', { name: 'Compose', exact: true }).click();
      await expect(newEditor).toHaveText('Room to write without covering the inbox.');
      if (mailbox === 'unified') {
        await page.setViewportSize({ width: 1440, height: 1100 });
        await page.screenshot({ path: test.info().outputPath('modern-compose-page.png') });
        await page.setViewportSize({ width: 1280, height: 800 });
      }
      await page.getByRole('navigation', { name: 'Mailboxes' }).getByRole('button', { name: 'Inbox', exact: true }).first().click();
      await expect(newMessage).toHaveCount(0);
      await expect(page.getByRole('list', { name: 'Messages' })).toBeVisible();
      await expect.poll(async () => (await readState()).saves.at(-1)?.text)
        .toBe('Room to write without covering the inbox.');
    } finally {
      await application.close();
    }
  });
}
