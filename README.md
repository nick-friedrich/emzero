# Emzero

A private, multi-account desktop mail client for Linux and macOS, with a Laravel-powered product website.

![Emzero's unified inbox across two accounts, in the Light theme](./media/screenshots/inbox-light.webp)

## Screenshots

| | |
| --- | --- |
| ![Reading a conversation in the Rosé Pine Dawn theme with the Source Serif 4 font](./media/screenshots/reading-rose-pine-dawn.webp) | ![Quick appearance dialog with nine color themes and four interface fonts](./media/screenshots/quick-appearance.webp) |
| Read threads beside the unified inbox. Rosé Pine Dawn with Source Serif 4. | Quick appearance (⌘⇧P) switches theme and font instantly. |
| ![Unified inbox in the Tokyo Night theme with JetBrains Mono](./media/screenshots/inbox-tokyo-night.webp) | ![Unified inbox in the Gruvbox Dark theme](./media/screenshots/inbox-gruvbox-dark.webp) |
| Tokyo Night with JetBrains Mono. | Gruvbox Dark. |
| ![Unified inbox in the Rosé Pine Dawn theme](./media/screenshots/inbox-rose-pine-dawn.webp) | |
| Starred, unread, and other mail grouped, with per-account colors and hover actions. | |

## Install

### macOS

```sh
brew install --cask nick-friedrich/tap/emzero
```

Apple Silicon and Intel are both supported on macOS 12 (Monterey) or newer. Homebrew selects the matching build. Releases are signed with a Developer ID certificate and notarized by Apple, so they launch without a Gatekeeper prompt.

Upgrade later with `brew upgrade --cask emzero`.

### Linux

Download the package for your distribution from the [latest release](https://github.com/nick-friedrich/emzero/releases/latest) and install it:

```sh
sudo apt install ./emzero_*_amd64.deb
```

```sh
sudo dnf install ./emzero-*.x86_64.rpm
```

Linux packages are currently built for x86_64 only.

macOS builds are also published as `.zip` archives on the [releases page](https://github.com/nick-friedrich/emzero/releases/latest) for anyone not using Homebrew. Direct downloads do not update themselves.

### From source

There is no Arch Linux package yet, and building yourself is also the way to run only code you have inspected. See [docs/BUILDING.md](./docs/BUILDING.md) for the build steps, the system tools each package format needs, and how to verify a published build against its recorded checksum.

## Development

Requirements: Node.js and pnpm 11.22. pnpm runs the project's scripts with Node.js 24 whatever your system version is, downloading it if needed (`devEngines` in `package.json`); packaging fails silently on newer Node releases.

```sh
corepack enable
pnpm install
pnpm dev
```

The initial application lives in `apps/desktop`. Electron main and preload own desktop capabilities; the sandboxed React renderer contains the shadcn-based UI.

## Commands

- `pnpm dev` — start the desktop app with hot reload
- `pnpm check` — run linting, type checks, unit tests, and packaged Electron smoke tests
- `pnpm build` — create an unpacked application in `apps/desktop/out`
- `pnpm --filter @emzero/desktop make` — create platform installers
- `EMZERO_DEMO=1 pnpm dev` — start in demo mode

## Demo mode

Demo mode runs Emzero on a sample mailbox, for presentations and screenshots. It uses a separate `Demo` profile inside the app's data directory. Your accounts and mail are never loaded, and nothing is sent over the network. Reading, replying, sending, drafts, starring, moving, deleting, folders, search, and smart inboxes all work on the sample mail. Mail sent to one of the demo addresses arrives in that account's Inbox. AI drafting keeps using the provider configured in your own profile.

You can start demo mode in three ways: launch with `--demo` (or `EMZERO_DEMO=1`), click **Restart in demo mode** in Settings → General, or click the logo five times. The sample mailbox resets every time demo mode starts. Exit it from the sidebar or from Settings.

See [plan.md](./plan.md) for the current product scope.

## Connect a local AI agent

Emzero supports local MCP clients on macOS and Linux. Start Emzero before connecting and keep it running. The client needs Node.js on its PATH. To try the workflow with sample messages first, use demo mode. Demo connections only work in that profile.

1. Open **Settings → Agents**. Give each client a separate connection name.
2. Choose **Read only** or **Read & draft** for each mailbox you want to share. All other accounts stay off. Click **Create connection**.
3. In **Quick setup**, select **Codex** or **Claude Code**, copy the command and run it in a terminal. For other local stdio clients, merge the **MCP JSON** entry into their configuration. Restart the client or reconnect the server.
4. Ask the agent to list your Emzero accounts. Then try “Find unread messages that need a response. Draft replies for my review and list any decisions you need from me.”

Access covers all folders in the selected accounts. Treat the launcher and its path as private. Any process running as your OS user with access to the launcher can use that connection. Clients may send mail content to their model provider. The local bridge authenticates over a Unix socket and opens no network port. No mailbox password or OAuth token goes into client configuration.

- `list_accounts`, `list_emails`, `search_emails`, `read_email`, `read_thread` and `list_drafts` are available with read access. Search uses the local index. Use `refresh: true` on a folder listing to sync recent messages. Filters include unread, starred, important, due and overdue. Reading leaves unread flags intact. Threads include up to 15 recent messages from the selected folder and cached Inbox, Sent and Drafts.
- `check_sender` reports the SPF, DKIM and DMARC results your mail provider recorded for a message, with a `pass`, `fail` or `unverified` verdict. It is available with read access and fetches only the message headers. Results that can't be tied to your provider stay `unverified`, since a sender can write such headers too. A pass confirms the From domain, not that the sender is trustworthy.
- Enable **Read attachments in selected accounts** under **Settings → Agents** for a new or existing connection. This is off by default. Both read and draft connections can use it. Clients may share attachment contents with their AI provider.
- Use `read_email` to find the `attachmentIndex`, then pass it with the same `accountId`, `folderPath` and `uid` to `read_attachment`. Non-inline files up to 25 MiB are supported. The default returns a private local path. Read it before switching attachments, disconnecting or leaving it idle for 15 minutes. Clients without local file access can request `format: "text"` (UTF-8) or `format: "base64"` and pass each `nextOffset` as the next byte `offset` until null. Treat files as untrusted data.
- `create_draft`, `draft_reply` and `update_draft` save drafts to the provider’s Drafts folder. Updates require a draft created by that connection with its original signed Message-ID. Use the new UID returned after each save. If a save is uncertain, refresh Drafts before retrying. Review recipients, text and files in Emzero before sending. There are no tools to send, delete or move mail.

### Draft attachments and inline images

**Read & draft** lets a client supply files without enabling **Read attachments**. Supply bytes as standard padded base64, without a data URL prefix. Local paths and remote URLs are unsupported. For example, include these fields in a draft call:

```json
{
  "attachments": [{ "filename": "hello.txt", "base64": "SGVsbG8K" }],
  "inlineImages": [{ "alt": "Pixel", "base64": "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" }]
}
```

Images appear below the plain text in list order. On `update_draft`, omit either list to keep it, supply a new list to replace it, or use `[]` to clear it. A draft can have up to 20 files (25 MiB each, 50 MiB total) and 20 PNG, JPEG, GIF or WebP images (5 MiB each, 20 MiB total).

Keep each MCP request below 1 MiB. For larger payloads, call `upload_draft_file` with `base64` chunks of up to 700,000 characters, encoding each chunk separately. For subsequent chunks, include the returned `uploadId` and use `nextOffset` as the byte `offset`. In the draft call replace `base64` with `uploadId` for that file. Uploads stay in memory in the same session until used by a successful save, disconnection, or 15 minutes without an upload.

To disconnect, choose **Revoke** in Emzero and remove the server entry in the client. Revocation closes active sessions. A save already submitted to the mail server can still finish. To change mailbox access, revoke and create a new connection. Connections are local to this profile and excluded from backup exports.

## Website

The Laravel 13 website lives in `apps/web` and uses Inertia, React, and SQLite locally. It includes the public landing page, waitlist, blog, and a private admin area.

```sh
cd apps/web
composer run setup
php artisan app:create-admin you@example.com --name="Your Name"
composer run dev
```

Open <http://localhost:8000>. The development command runs PHP, the queue listener, logs, and Vite together.

Production does not need a Node.js server. Run `npm ci && npm run build` during deployment, deploy the resulting application and `public/build` assets, point the web server document root at `apps/web/public`, and send PHP requests to the shared PHP-FPM container. Then run `php artisan migrate --force` and the usual Laravel cache commands. Configure a persistent production database; SQLite is only the local default.

Public registration is disabled. Create or promote the owner account on the production host with `php artisan app:create-admin you@example.com`; the command prompts securely for the password.

## Personal provider setup

### Gmail

Emzero currently connects to Gmail over IMAP and SMTP with a Google app password:

1. Turn on 2-Step Verification for your Google account.
2. Create a 16-character [Google app password](https://myaccount.google.com/apppasswords).
3. Add the account in Emzero, select **Gmail / Google Workspace**, and enter the app password instead of your normal Google password.

This transitional flow requires no Emzero Google OAuth project. Native Google OAuth and a Gmail API backend can replace it later without changing password-based accounts.

### Outlook and Microsoft 365

Emzero uses its registered Microsoft public-client application and device-code OAuth:

1. Add an account and select **Outlook / Microsoft 365**.
2. Select **Connect with Microsoft**.
3. Copy the displayed device code, select **Open Microsoft**, and approve mail access in the browser.

The public Microsoft application ID is stored with the account. The Microsoft refresh token is encrypted with Electron's operating-system credential storage; access tokens are kept in memory and refreshed as needed.

## License

Emzero is licensed under the [MIT License](./LICENSE). Third-party dependencies retain their own licenses and notices.

## Automated checks

The root GitHub Actions workflow runs on pushes to `main`, version tags (`v*`), pull requests, and manual dispatch. It scans the full Git history with Gitleaks, runs desktop checks and creates packages on Linux and macOS, and builds and checks the website. The nested website workflow is a starter-template file; GitHub uses the root workflow for this monorepo.

To scan locally with Gitleaks 8.30.1:

```sh
gitleaks git . --log-opts="--all" --config=.gitleaks.toml --redact=100
```

These checks validate unsigned packages. Pushing a `v*` tag runs the release workflow, which packages Linux and macOS builds and publishes them as GitHub Release assets; the macOS build is signed and notarized only when the `APPLE_SIGNING_IDENTITY`, `APPLE_CERTIFICATE_P12`, `APPLE_CERTIFICATE_PASSWORD`, `KEYCHAIN_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, and `APPLE_TEAM_ID` repository secrets are configured. Passing CI alone does not publish a release or change repository visibility.
