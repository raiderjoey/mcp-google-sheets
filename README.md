<div align="center">
  <b>mcp-google-sheets</b>
  <p align="center"><i>Your AI assistant's gateway to Google Sheets, running on Cloudflare Workers.</i> 📊</p>

![GitHub License](https://img.shields.io/github/license/raiderjoey/mcp-google-sheets)
![Tests](https://img.shields.io/github/actions/workflow/status/raiderjoey/mcp-google-sheets/tests.yml?label=tests)
</div>

---

## 🤔 What is this?

`mcp-google-sheets` is a remote [Model Context Protocol](https://modelcontextprotocol.io) server that lets MCP clients such as Claude Code, Claude Desktop, and Cursor read and write Google Sheets and browse Google Drive.

This fork is a TypeScript port of [xing5/mcp-google-sheets](https://github.com/xing5/mcp-google-sheets) that runs on **Cloudflare Workers** using the **Streamable HTTP** transport. It exposes the same 20 tools and the same tool and argument names, so prompts written for the original server keep working.

Why Workers:

*   No server to run. Deploy once, get a globally available HTTPS endpoint.
*   No Python toolchain on the client. Any MCP client that speaks HTTP can connect.
*   Secrets live in Cloudflare, not in a config file on every machine.

**Key features**

*   **Comprehensive tools:** read, write, batch update, insert rows and columns, copy and rename sheets, search, find, share, charts, and raw `batchUpdate` access.
*   **Drive aware:** list and create spreadsheets inside a chosen folder, browse folders, search by name or content.
*   **Tool filtering:** register only the tools you need with `ENABLED_TOOLS` to keep the client's context small.
*   **Secure by default:** bearer-token gate, constant-time comparison, fail-closed configuration, service-account scope limited to what you share.
*   **Tested:** 66 unit and end-to-end tests run inside the Workers runtime, plus an opt-in live suite that exercises every tool against Google.

---

## 🚀 Quick Start

**Prerequisites**

*   Node.js 20 or newer and a free [Cloudflare account](https://dash.cloudflare.com/sign-up).
*   A Google Cloud project with the **Google Sheets API** and **Google Drive API** enabled, and a **service account** key file (see [Google Cloud setup](#️-google-cloud-setup)).

**1. Install and log in**

```bash
git clone https://github.com/raiderjoey/mcp-google-sheets.git
cd mcp-google-sheets
npm install
npx wrangler login
```

**2. Set the secrets**

```bash
# Pipe the service-account JSON key file in directly.
npx wrangler secret put GOOGLE_SERVICE_ACCOUNT_JSON < service-account-key.json

# Any long random string. Claude Code and mcp-remote send it as a bearer token.
# Avoid colons: a value shaped like an issued OAuth token (a:b:c) is never matched.
openssl rand -base64 32 | npx wrangler secret put MCP_AUTH_TOKEN

# OAuth sign-in for claude.ai connectors (see "Google sign-in for OAuth" below).
npx wrangler secret put GOOGLE_OAUTH_CLIENT_ID
npx wrangler secret put GOOGLE_OAUTH_CLIENT_SECRET
npx wrangler secret put ALLOWED_EMAIL
```

Create the KV namespace that holds OAuth clients and tokens, then paste the printed `id` into the `kv_namespaces` entry in `wrangler.jsonc`:

```bash
npx wrangler kv namespace create OAUTH_KV
```

On Windows PowerShell:

```powershell
Get-Content service-account-key.json -Raw | npx wrangler secret put GOOGLE_SERVICE_ACCOUNT_JSON
-join ((1..48) | ForEach-Object { [char](Get-Random -InputObject ([char[]]"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")) }) | npx wrangler secret put MCP_AUTH_TOKEN
```

The key can also be supplied base64-encoded (handy for CI variables or pasting into the Cloudflare dashboard): `base64 -w 0 service-account-key.json` on Linux, `base64 -i service-account-key.json` on macOS, or `[Convert]::ToBase64String([IO.File]::ReadAllBytes("service-account-key.json"))` in PowerShell. Avoid pasting credentials into online encoders.

**3. Deploy**

```bash
npm run deploy
```

Wrangler prints your Worker URL, for example `https://mcp-google-sheets.<your-subdomain>.workers.dev`. The MCP endpoint is `/mcp` on that host.

**4. Share a Drive folder with the service account**

Create a folder in Google Drive, share it with the service account's email address (`...@...iam.gserviceaccount.com`) as an **Editor**, and optionally set that folder as the default with:

```bash
npx wrangler secret put DRIVE_FOLDER_ID   # or add it under "vars" in wrangler.jsonc
```

**5. Connect a client**

See [Connecting MCP clients](#-connecting-mcp-clients).

---

## ☁️ Google Cloud setup

1.  **Create or select a project** in the [Google Cloud Console](https://console.cloud.google.com/).
2.  **Enable the APIs.** Go to **APIs & Services → Library** and enable both **Google Sheets API** and **Google Drive API**.
3.  **Create a service account.** Go to **IAM & Admin → Service Accounts → Create service account**, name it (for example `mcp-sheets-service`), and click Done. No project roles are required: access is granted by sharing Drive items with the account.
4.  **Create a key.** Open the account, choose **Keys → Add key → Create new key → JSON**, and download the file. Store it securely; it is the only credential the server uses.
5.  **Create and share a Drive folder.** In [Google Drive](https://drive.google.com/) create a folder (for example "AI Managed Sheets"), note its ID from the URL, then **Share** it with the service account's email address (the `client_email` value in the key file) as **Editor**. Untick "Notify people".
6.  **Point the server at the folder** by setting `DRIVE_FOLDER_ID` to that ID. Anything else the account needs must be shared with it the same way.

**Google sign-in for OAuth.** OAuth clients (claude.ai custom connectors) are authorized by signing in with Google, and only `ALLOWED_EMAIL` is accepted. In the same project:

1.  **Configure the consent screen** under **APIs & Services → OAuth consent screen** (External, Testing is fine; add your own address as a test user). Only the `openid` and `email` scopes are requested.
2.  **Create the client** under **APIs & Services → Credentials → Create credentials → OAuth client ID → Web application**. Add the authorized redirect URI `https://mcp-google-sheets.<your-subdomain>.workers.dev/callback` (and `http://localhost:8787/callback` for local development).
3.  **Store the client ID and secret** with `wrangler secret put GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET`, and your address with `wrangler secret put ALLOWED_EMAIL`.

> **Service accounts and Drive storage.** A service account has no My Drive quota, so it cannot own new files in its own root. Always create spreadsheets inside a folder you own that is shared with the service account, or in a Shared Drive. `DRIVE_FOLDER_ID` makes that the default.

---

## 🔑 Configuration

Secrets are set with `npx wrangler secret put <NAME>`. Plain variables can go under `vars` in `wrangler.jsonc` or also be set as secrets.

| Name | Required | Description |
| --- | --- | --- |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | yes | Service-account key file contents, either raw JSON or base64-encoded. `CREDENTIALS_CONFIG` is accepted as an alias for compatibility with the original server. |
| `MCP_AUTH_TOKEN` | for static-token clients | Shared secret for Claude Code, mcp-remote and other clients that send `Authorization: Bearer <token>`. When unset, static tokens get `503`; OAuth access tokens still work. |
| `GOOGLE_OAUTH_CLIENT_ID` | for OAuth | Google OAuth client (Web application) used to sign the owner in at `/authorize`. |
| `GOOGLE_OAUTH_CLIENT_SECRET` | for OAuth | Its client secret. |
| `ALLOWED_EMAIL` | for OAuth | The only Google account allowed to authorize an OAuth client. Set it as a secret so it stays out of the repo. `/authorize` answers `503` if any of these three is unset. |
| `ALLOW_CLIENT_REGISTRATION` | to connect an OAuth client | `true` opens `/register` so a new OAuth client can be added. Anything else keeps it closed. Set it only while connecting a client; see [Adding a new OAuth client](#adding-a-new-oauth-client). |
| `OAUTH_KV` | yes | KV namespace binding (in `wrangler.jsonc`) holding OAuth clients, grants and tokens. Create it with `npx wrangler kv namespace create OAUTH_KV`. Every route except the health check answers `503` without it. |
| `DRIVE_FOLDER_ID` | no | Default folder for `list_spreadsheets` and `create_spreadsheet`. |
| `VAULT_FOLDER_ID` | no | Drive folder holding the Obsidian vault, for `vault_find`, `vault_read`, `vault_append` and `vault_edit`. Share it with the service account as editor. |
| `ENABLED_TOOLS` | no | Comma-separated allow-list of tool names, e.g. `get_sheet_data,update_cells`. Unset enables every tool. |
| `MCP_PATH` | no | Path of the MCP endpoint. Defaults to `/mcp`. |
| `MCP_ALLOWED_HOSTNAMES` | no | Comma-separated hostnames to accept in the `Host` header. Only needed when serving from a custom domain; `workers.dev` and localhost are allowed by default. |

**Authentication model.** The Worker authenticates to Google as the service account by signing a JWT with WebCrypto and exchanging it for an access token, which is cached per isolate. The interactive OAuth flow, token files, and Application Default Credentials from the original server do not exist on Workers and are not supported.

**Client authentication.** The MCP endpoint accepts two kinds of bearer token: OAuth 2.1 access tokens issued by this Worker (via [`@cloudflare/workers-oauth-provider`](https://github.com/cloudflare/workers-oauth-provider), with dynamic client registration and PKCE), and the static `MCP_AUTH_TOKEN`. Signing in to Google at `/authorize` only proves you are `ALLOWED_EMAIL`; tool calls still run as the service account. Clients may register only `https://claude.ai/api/mcp/auth_callback` or a loopback `http://localhost`/`127.0.0.1`/`[::1]` redirect URI.

---

## 🔌 Connecting MCP clients

Replace `https://mcp-google-sheets.example.workers.dev` with your Worker URL and `<token>` with your `MCP_AUTH_TOKEN`.

### Adding a new OAuth client

New OAuth clients can register only while registration is open. It is closed by default, because an open `/register` lets anyone use up the daily KV write quota. This applies to claude.ai connectors and to Claude Code without a token. Clients that send `MCP_AUTH_TOKEN` do not need it.

1.  Open registration, and enter `true` when asked for the value:

    ```bash
    npx wrangler secret put ALLOW_CLIENT_REGISTRATION
    ```

2.  Connect the client and finish the sign-in, as described below.
3.  Close registration again:

    ```bash
    npx wrangler secret delete ALLOW_CLIENT_REGISTRATION
    ```

Both commands take effect without a deploy. Connected clients keep working while registration is closed, as long as they refresh their token at least once every 90 days; each refresh restarts the 90 days and keeps the registration alive. A client that goes unused for longer has to sign in again. If it registers itself again when it does (some clients do), or if you remove and re-add it, repeat these steps.

### Client setup

**claude.ai custom connector** (also covers Claude Desktop, mobile, and cloud routines). This uses OAuth, so no token is pasted anywhere. [Open registration](#adding-a-new-oauth-client) first.

1.  In claude.ai, open **Settings → Connectors → Add custom connector**.
2.  Name it (for example `google-sheets`) and enter the URL `https://mcp-google-sheets.example.workers.dev/mcp`. Leave the advanced OAuth client fields empty; claude.ai registers itself.
3.  Click **Connect**. You'll see this server's consent page naming the client and `claude.ai` as the destination; click **Allow**, then sign in with Google as `ALLOWED_EMAIL`. Any other account is refused.
4.  Close registration again.

**Claude Code**

```bash
claude mcp add --transport http google-sheets https://mcp-google-sheets.example.workers.dev/mcp \
  --header "Authorization: Bearer <token>"
```

**Clients that support remote servers with custom headers** (Cursor, Windsurf, VS Code, and similar). Add an entry like:

```json
{
  "mcpServers": {
    "google-sheets": {
      "type": "http",
      "url": "https://mcp-google-sheets.example.workers.dev/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

**Clients that only speak stdio** (Claude Desktop's `claude_desktop_config.json`). Bridge with [`mcp-remote`](https://github.com/geelen/mcp-remote):

```json
{
  "mcpServers": {
    "google-sheets": {
      "command": "npx",
      "args": [
        "-y", "mcp-remote",
        "https://mcp-google-sheets.example.workers.dev/mcp",
        "--header", "Authorization: Bearer ${SHEETS_MCP_TOKEN}"
      ],
      "env": { "SHEETS_MCP_TOKEN": "<token>" }
    }
  }
}
```

Claude Code can also connect without a token, using OAuth with a loopback redirect: run `claude mcp add --transport http google-sheets <url>/mcp` without `--header`, then `/mcp` to sign in. [Registration must be open](#adding-a-new-oauth-client) for the first sign-in.

---

## 🎯 Tool filtering (reduce context usage)

Set `ENABLED_TOOLS` to a comma-separated list of tool names to register only those tools. This keeps the tool list small for clients with limited context.

```bash
npx wrangler secret put ENABLED_TOOLS   # e.g. get_sheet_data,update_cells,list_spreadsheets
```

By default all 20 tools are registered, which costs roughly 13K tokens of context before the conversation starts. A common minimal subset:

```
get_sheet_data,update_cells,list_spreadsheets,list_sheets
```

All tool names, for copy and paste:

```
add_chart, add_columns, add_rows, batch_update, batch_update_cells, copy_sheet, create_sheet,
create_spreadsheet, find_in_spreadsheet, get_multiple_sheet_data, get_multiple_spreadsheet_summary,
get_sheet_data, get_sheet_formulas, list_folders, list_sheets, list_spreadsheets, rename_sheet,
search_spreadsheets, share_spreadsheet, update_cells
```

Whitespace around names is ignored. If `ENABLED_TOOLS` is unset or empty, every tool is enabled.

---

## 🛠️ Available tools and resources

_Refer to the [ID Reference Guide](#-id-reference-guide) for more information about the IDs used below._

*(Input parameters are strings unless otherwise specified.)*

Tools that take a spreadsheet ID, and the `spreadsheet://` resource, refuse spreadsheets inside a `90_Private` folder at any depth. Each call first looks up the file and the folders above it, and fails if that lookup fails. `list_spreadsheets`, `list_folders` and `search_spreadsheets` can still show names and IDs from that folder; to prevent that, do not share it with the service account.

*   **`list_spreadsheets`**: Lists spreadsheets in a Drive folder.
    *   `folder_id` (optional): Folder ID to search in. If omitted, uses `DRIVE_FOLDER_ID` or lists everything the service account can access.
    *   _Returns:_ `[{id, title}]`
*   **`create_spreadsheet`**: Creates a new spreadsheet. Service accounts have no Drive storage quota, so this fails with "The user's Drive storage quota has been exceeded" unless the folder is on a Shared Drive. Create the sheet yourself in the folder instead, or drop the tool with `ENABLED_TOOLS`.
    *   `title`: Title for the spreadsheet.
    *   `folder_id` (optional): Folder to create it in. Defaults to `DRIVE_FOLDER_ID`, then root.
    *   _Returns:_ `{spreadsheetId, title, folder}`
*   **`vault_find`**: Looks up an Obsidian note in the `VAULT_FOLDER_ID` folder by vault-relative path (case-insensitive, `.md` only, no hidden or `..` segments). Call it before any create, append or edit. All four vault tools refuse any path with a segment that starts with `90_Private` (the vault's private folder), in any letter case.
    *   `path`: e.g. `01_Projects/Hermes/Plan.md`.
    *   _Returns:_ `{path, exists, file, duplicates?, folder_id, missing_folders, next_step}`. `next_step` says whether to append, to create the note with the Google Drive connector's `create_file` (with the folder ID, `text/markdown` and conversion disabled), or to ask before creating folders. The service account cannot create files itself (no storage quota).
*   **`vault_read`**: Returns a note's exact text and md5. Read through this before `vault_edit`: other readers (such as the Google Drive connector) may reformat text, and `old_text` must match the stored note exactly.
    *   `path`.
    *   Refuses missing, duplicated, non-text or over-1 MB notes, and notes that change while being read.
    *   _Returns:_ `{path, file_id, md5, size, modified_time, content}` or `{error}`. Pass `md5` to `vault_edit` as `expected_md5`.
*   **`vault_append`**: Adds text to an existing note in place (same file, no copy). Append-only.
    *   `path`, `text` (max 20,000 characters), `under_heading` (optional: the text goes at the end of that section).
    *   Refuses missing, duplicated, non-text or over-1 MB notes, and notes that change while being updated. Keeps CRLF line endings and a BOM.
    *   _Returns:_ `{success, path, file_id, modified_time, appended_chars, under_heading}` or `{error}`.
*   **`vault_edit`**: Changes existing text in a note in place (same file, no copy). All edits apply or none do.
    *   `path`, plus exactly one of:
        *   `edits`: 1 to 20 `{old_text, new_text, replace_all?}` find-and-replace pairs (each max 20,000 characters), applied in order. Each `old_text` must match exactly once unless `replace_all` is set; an empty `new_text` deletes. LF text matches CRLF notes.
        *   `content`: the whole new note. Requires `expected_md5`.
    *   `dry_run` (optional): returns the unified diff and the note's `md5` without writing. `expected_md5` (from `vault_read` or a dry run; optional for `edits`): the write is refused if the note's md5 differs, so a previewed change can't land on a note edited since.
    *   Refuses missing, duplicated, non-text or over-1 MB notes (before or after the edit), and notes that change while being updated. Keeps CRLF line endings and a BOM.
    *   _Returns:_ `{success, path, file_id, mode, replacements, changed, diff, diff_truncated?, md5, modified_time}`, `{dry_run: true, ...}`, or `{error}`.
*   **`get_sheet_data`**: Reads data from a range in a sheet/tab.
    *   `spreadsheet_id`, `sheet`, `range` (optional A1 notation, e.g. `A1:C10`).
    *   `include_grid_data` (optional boolean, default `false`): Return full grid data with formatting (much larger).
    *   _Returns:_ Values result `{spreadsheetId, valueRanges: [{range, values}]}`, or the full [`spreadsheets.get`](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/get#response-body) response when `include_grid_data` is `true`.
*   **`get_sheet_formulas`**: Reads formulas from a range.
    *   `spreadsheet_id`, `sheet`, `range` (optional).
    *   _Returns:_ 2D array of formulas.
*   **`update_cells`**: Writes a 2D array to a range. Overwrites existing data.
    *   `spreadsheet_id`, `sheet`, `range`, `data` (array of arrays, e.g. `[[1, 2, 3], ["a", "b", "c"]]`).
    *   _Returns:_ [`values.update`](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/update#response-body) response.
*   **`batch_update_cells`**: Updates several ranges in one call.
    *   `spreadsheet_id`, `sheet`, `ranges` (object mapping A1 ranges to 2D arrays, e.g. `{"A1:B2": [[1, 2], [3, 4]], "D5": [["Hello"]]}`).
    *   _Returns:_ [`values.batchUpdate`](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/batchUpdate#response-body) response.
*   **`add_rows`**: Inserts empty rows.
    *   `spreadsheet_id`, `sheet`, `count` (integer), `start_row` (optional integer, 0-based, default `0`).
*   **`add_columns`**: Inserts empty columns.
    *   `spreadsheet_id`, `sheet`, `count` (integer), `start_column` (optional integer, 0-based, default `0`).
*   **`list_sheets`**: Lists sheet/tab names in a spreadsheet.
    *   `spreadsheet_id`.
    *   _Returns:_ `["Sheet1", "Sheet2"]`
*   **`create_sheet`**: Adds a new sheet/tab.
    *   `spreadsheet_id`, `title`.
    *   _Returns:_ `{sheetId, title, index, spreadsheetId}`
*   **`copy_sheet`**: Copies a sheet/tab to another spreadsheet and renames it.
    *   `src_spreadsheet`, `src_sheet`, `dst_spreadsheet`, `dst_sheet`.
*   **`rename_sheet`**: Renames a sheet/tab.
    *   `spreadsheet`, `sheet`, `new_name`.
*   **`get_multiple_sheet_data`**: Fetches several ranges, possibly across spreadsheets, in one call.
    *   `queries`: array of `{spreadsheet_id, sheet, range}`.
    *   _Returns:_ Each query with `data` or `error`.
*   **`get_multiple_spreadsheet_summary`**: Titles, sheet names, headers, and first rows of several spreadsheets.
    *   `spreadsheet_ids` (array of strings), `rows_to_fetch` (optional integer, default `5`).
*   **`share_spreadsheet`**: Shares a spreadsheet with users. Refuses folders, notes and other files that are not Google spreadsheets, and anything in a `90_Private` folder.
    *   `spreadsheet_id`, `recipients` (array of `{email_address, role}` where role is `reader`, `commenter`, or `writer`), `send_notification` (optional boolean, default `true`).
    *   _Returns:_ `{successes, failures}`
*   **`list_folders`**: Lists folders in a Drive folder.
    *   `parent_folder_id` (optional): Defaults to the root of My Drive.
    *   _Returns:_ `[{id, name, parent}]`
*   **`search_spreadsheets`**: Searches Drive for spreadsheets by name or content.
    *   `query`, `max_results` (optional integer, default `20`, max `100`).
    *   _Returns:_ `[{id, name, created_time, modified_time, owners, web_link}]`
*   **`find_in_spreadsheet`**: Finds cells containing text.
    *   `spreadsheet_id`, `query`, `sheet` (optional), `case_sensitive` (optional boolean, default `false`), `max_results` (optional integer, default `50`).
    *   _Returns:_ `[{sheet, cell, value}]`
*   **`batch_update`**: Runs arbitrary [`spreadsheets.batchUpdate`](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/batchUpdate) requests (formatting, borders, conditional formats, dimension changes, and more).
    *   `spreadsheet_id`, `requests` (array of request objects).
*   **`add_chart`**: Adds a floating chart from a data range.
    *   `spreadsheet_id`, `sheet`, `chart_type` (`COLUMN`, `BAR`, `LINE`, `AREA`, `PIE`, `SCATTER`, `COMBO`, `HISTOGRAM`), `data_range` (A1 notation, first row treated as headers).
    *   `title`, `x_axis_label`, `y_axis_label` (optional), `position_x`, `position_y` (optional integers, default `0`), `width`, `height` (optional integers, default `600` × `400`).
    *   _Returns:_ `{success, message, chartId, result}`

**MCP resources**

*   **`spreadsheet://{spreadsheet_id}/info`**: Basic metadata about a spreadsheet as JSON (title and sheets).

---

## 🧪 Local development and testing

```bash
cp .dev.vars.example .dev.vars   # fill in a service-account key and a token
npm run dev                      # http://localhost:8787
```

Smoke test the running server:

```bash
curl http://localhost:8787/                       # health check, no auth
curl http://localhost:8787/.well-known/oauth-authorization-server
curl -X POST http://localhost:8787/mcp \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

To point an MCP client at the local server while developing, use `http://localhost:8787/mcp` with the token from `.dev.vars`, for example:

```bash
claude mcp add --transport http google-sheets-local http://localhost:8787/mcp \
  --header "Authorization: Bearer <token from .dev.vars>"
```

Tests run inside the Workers runtime with Vitest and need no Google credentials:

```bash
npm run typecheck
npm test
```

The live integration test exercises every tool except `create_spreadsheet` against Google. It needs two spreadsheets that you own, in the folder, shared with the service account as editor. It works in tabs named `it-*` inside them and deletes those tabs afterwards; it never creates Drive files.

```bash
RUN_GOOGLE_INTEGRATION=1 \
DRIVE_FOLDER_ID=<folder id> \
GOOGLE_TEST_SPREADSHEET_ID=<first spreadsheet id> \
GOOGLE_TEST_COPY_TARGET_ID=<second spreadsheet id> \
GOOGLE_SERVICE_ACCOUNT_JSON="$(cat service-account.json)" \
npm run test:integration
```

Set `GOOGLE_TEST_SHARE_EMAIL` to also exercise a real share call.

---

## 🚢 Deploying from GitHub Actions

`.github/workflows/deploy.yml` deploys on every push to `main` after the unit tests pass. Add these repository secrets:

*   `CLOUDFLARE_API_TOKEN`: an API token with the **Workers Scripts: Edit** permission.
*   `CLOUDFLARE_ACCOUNT_ID`: your account ID from the Cloudflare dashboard.

Worker secrets (`GOOGLE_SERVICE_ACCOUNT_JSON`, `MCP_AUTH_TOKEN`, `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `ALLOWED_EMAIL`) are set once with `wrangler secret put` and persist across deploys.

To gate deploys on the live Google tests, set the repository variable `RUN_LIVE_TESTS_BEFORE_DEPLOY` to `true` and add the Google secrets used by `.github/workflows/google-integration.yml` (`GOOGLE_DRIVE_FOLDER_ID`, `GOOGLE_TEST_SPREADSHEET_ID`, `GOOGLE_TEST_COPY_TARGET_ID`, plus `GOOGLE_SERVICE_ACCOUNT_JSON` or `GOOGLE_CREDENTIALS_CONFIG`).

---

## 🔒 Security notes

*   The endpoint fails closed: a static token with no `MCP_AUTH_TOKEN` configured answers `503`, and a missing or wrong token answers `401` with a `WWW-Authenticate` challenge pointing at `/.well-known/oauth-protected-resource/mcp`. Static-token comparison is constant-time.
*   OAuth clients can register only while `ALLOW_CLIENT_REGISTRATION` is `true`, and only with claude.ai's callback or a loopback redirect URI, and nobody but `ALLOWED_EMAIL` (with a Google-verified address) can finish `/authorize`. The consent page names the client and the redirect host, cannot be framed, and is bound to the browser with a single-use handle and `__Host-` cookie.
*   The consent page is the only defence against someone who starts a connector flow in *their* claude.ai account and sends you the `/authorize` link: if you click Allow and sign in, their connector gets access. Only approve a page you opened yourself by clicking Connect.
*   `/register` (while open), and `/authorize` for a registered client, write to KV without authentication. The KV free tier allows 1,000 writes a day, and token refreshes need some of them, so keep registration closed. Clients registered by others while it was open stay valid for 180 days: list them with `npx wrangler kv key list --binding OAUTH_KV --prefix client: --remote`, and delete any you do not recognise.
*   Request bodies are capped at 1 MiB on the MCP endpoint (after the token check) and 16 KiB everywhere else.
*   Whoever completes `/authorize` gets edit access to everything shared with the service account, for as long as their client keeps refreshing its token (it expires after 90 days without a refresh). To revoke OAuth access, delete the grant's keys from the `OAUTH_KV` namespace, or rotate by emptying the namespace.
*   The service account can only reach files explicitly shared with it. Share single folders rather than your whole Drive.
*   The health check at `/` needs no token and reveals only the server name and version. CORS preflight (`OPTIONS`) requests are also answered without a token, since they carry no credentials and return no data; this is what lets browser-hosted MCP clients connect.
*   For extra protection put the Worker behind [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/policies/access/) or restrict it to a custom domain with `MCP_ALLOWED_HOSTNAMES`.

---

## 🔁 Differences from the original Python server

*   Transport is Streamable HTTP only. There is no stdio or SSE mode.
*   Google access is service account only. Google OAuth user credentials, token files, and Application Default Credentials are not available on Workers. (The Worker's own OAuth layer authenticates MCP clients, not Google.)
*   Configuration comes from Worker secrets and vars, not command-line flags or key files on disk.
*   Drive search queries escape quotes and backslashes in the search text.
*   Sheet lookups request only the fields they need, which reduces response size without changing results.

---

## 💬 Example prompts

*   "List all spreadsheets in my AI Managed Sheets folder."
*   "Create a new spreadsheet titled 'Quarterly Sales Report Q3'."
*   "In the 'Quarterly Sales Report' spreadsheet, get the data from Sheet1 range A1 to E10."
*   "Add a new sheet named 'Summary' to the spreadsheet with ID `1aBcDeFgHiJkLmNoPqRsTuVwXyZ`."
*   "In my 'Project Tasks' spreadsheet, Sheet 'Tasks', update cell B2 to 'In Progress'."
*   "Get a summary of the spreadsheets 'Sales Data' and 'Inventory Count'."
*   "Share the 'Team Vacation Schedule' spreadsheet with `team@example.com` as a reader. Don't send notifications."
*   "Create a column chart in my 'Sales Report' spreadsheet showing monthly revenue from range A1:B13."

---

## 🆔 ID Reference Guide

```
Google Cloud Project ID:
  https://console.cloud.google.com/apis/dashboard?project=sheets-mcp-server-123456
                                                          └───── Project ID ─────┘

Google Drive Folder ID:
  https://drive.google.com/drive/u/0/folders/1xcRQCU9xrNVBPTeNzHqx4hrG7yR91WIa
                                             └────────── Folder ID ──────────┘

Google Sheets Spreadsheet ID:
  https://docs.google.com/spreadsheets/d/25_-_raTaKjaVxu9nJzA7-FCrNhnkd3cXC54BPAOXemI/edit
                                         └───────────── Spreadsheet ID ─────────────┘
```

---

## 🤝 Contributing

Contributions are welcome. Please open an issue to discuss bugs or feature requests. New tools must add unit coverage and be added to the live integration test.

## 📄 License

MIT. See [LICENSE](LICENSE).

## 🙏 Credits

*   Original server: [xing5/mcp-google-sheets](https://github.com/xing5/mcp-google-sheets) by Xing Wu.
*   Built with the [Cloudflare Agents SDK](https://developers.cloudflare.com/agents/) and the [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk).
