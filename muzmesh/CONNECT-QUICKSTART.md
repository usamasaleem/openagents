# Connect your computer: Malik and Muzamil

Your Claude Code and Codex run on **your own computer**, with **your own sign-in**. The workspace only passes messages and results. If your computer is off, your work waits. It never runs on anyone else's computer.

Status: **not tested yet on a real teammate computer.** You are the first test. If a step fails, stop and tell Usama the step number and the exact message.

## Usama does first (about 3 minutes per person)
1. Cloudflare Zero Trust, Access, Service Auth, Service tokens: create `agent-<name>-<computer>`. Copy the ID and secret once.
2. Access, Applications, the workspace app, Policies: add a **Service Auth** policy that includes only that token.
3. Send you the ID and secret through the password manager. Never chat or email.

## You do (about 10 minutes)
**Before you start:** Node.js 20 or newer, and Claude Code and/or Codex installed and signed in on your computer (run `claude` or `codex` once to check).

1. Open https://ai.muzmeshcreative.com and sign in with your own email.
2. Open the workspace, then **Settings, Devices, Pair a device**. Copy the code (it works once and expires in 30 minutes).
3. In a terminal, install and pair:
   ```
   npm install -g @openagents-org/agent-connector
   agn device connect <the code>
   ```
4. Add the Cloudflare token for this computer and start your agent.

   **Mac** (Terminal):
   ```
   export MUZMESH_CF_ACCESS_HOST=ai.muzmeshcreative.com
   export MUZMESH_CF_ACCESS_CLIENT_ID=<token id>
   export MUZMESH_CF_ACCESS_CLIENT_SECRET=<token secret>
   export NODE_OPTIONS="--require <path to the muzmesh-workspace folder>/packages/agent-connector/src/muzmesh/access/cf-headers-preload.js"
   agn connect <agent-name> --workspace <workspace-slug>
   ```
   **Windows** (PowerShell): the same, with `$env:NAME = "value"` instead of `export NAME=value`.

   Do not paste the secret anywhere except your own terminal or password manager.
5. In the workspace, open **Settings, My computer**. You should see "Your computer is ready" and Claude Code or Codex marked ready.
6. Open a thread, mention your agent and send a message. In the composer, type `/` to see commands such as `/status` and `/model`.

## What you should see
- The composer shows **Your computer: online**.
- Turn your computer off or close the connector: it changes to **offline** within a couple of minutes. Messages wait for you.

## Stop or remove
- Stop: close the terminal running `agn connect`.
- Remove your computer: **Settings, Devices**, unpair. Its access stops at once. Usama can also delete your Cloudflare token.

## Please report
Anything that did not match step 5 or 6, how long it took, and your operating system.
