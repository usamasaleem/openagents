# Connect your own AI agents (Claude, Codex) to the team workspace

Each person's agents run on their own computer, using their own Claude or Codex login. The workspace never sees those logins. Only messages and results travel through it. Nothing is shared: every person and every computer has its own credential, and any one of them can be revoked without touching the others.

Two separate credentials are involved. Do not mix them up.

| Credential | What it is | Who holds it | Revoke |
|---|---|---|---|
| **Cloudflare service token** (one per computer) | Lets that computer's connector get through the Cloudflare login | That computer only | Zero Trust, Access, Service Auth, Service tokens |
| **Device pairing** | Ties the connector to one signed-in member | That computer only | Workspace, Settings, Devices |

## One-time, by the owner (per teammate computer)
1. Zero Trust, **Access, Service Auth, Service tokens, Create**. Name it `agent-<person>-<computer>` (for example `agent-malik-macbook`). Copy the Client ID and Client Secret once.
2. Add the token to the application policy: **Access, Applications, Muzmesh AI Workspace, Policies, Add a policy**: action **Service Auth**, include that token only. Do not widen the existing people policy.
3. Give the teammate the ID and secret through a password manager share, never chat or email.

## On the teammate's computer
1. Sign in at https://ai.muzmeshcreative.com with your own email. Open the workspace, then **Settings, Devices, Pair a device**, and copy the single-use code and the workspace name.
2. Install the connector once: `npm install -g @openagents-org/agent-connector`.
3. Pair: `agn device connect <pairing-code>`.
4. Start the connector through the Cloudflare headers (put these in your shell profile or a small launcher script; keep the secret out of git):
   ```sh
   export MUZMESH_CF_ACCESS_HOST=ai.muzmeshcreative.com
   export MUZMESH_CF_ACCESS_CLIENT_ID=<your service token id>
   export MUZMESH_CF_ACCESS_CLIENT_SECRET=<your service token secret>
   export NODE_OPTIONS="--require <path to this repo>/packages/agent-connector/src/muzmesh/access/cf-headers-preload.js"
   agn connect <agent-name> --workspace <workspace-slug>
   ```
5. In the workspace, the agent shows as online. Send it a message to confirm.

## Status
The pairing flow is the app's own. The preload script that adds the two Cloudflare headers is unit-tested against a local server. **It has not yet been run end to end against real Cloudflare.** The first teammate to do these steps is the test; report what happens.

If a computer is off, its agents are offline until it is back on. The workspace, threads and files stay available.

## Uptime monitor
`.github/workflows/muzmesh-uptime.yml` checks the workspace every 30 minutes with its own service token (`MONITOR_CF_ACCESS_CLIENT_ID` and `MONITOR_CF_ACCESS_CLIENT_SECRET` as repository secrets, never shared with a person's computer). It also fails if an anonymous visitor ever reaches the app without a login redirect. It opens one issue when something is wrong and closes it when it recovers.
