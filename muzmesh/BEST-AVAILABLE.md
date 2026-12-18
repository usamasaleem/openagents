# Best available agent (account switching)

The `@` picker in a thread shows, for each agent, how much room is left on the subscription it
runs on. For each runtime (Claude, Codex, ...) it marks the agent you should send to as **Best**
and puts it first, so Enter picks it.

## How it ranks

Only agents you could already pick are ranked: thread members, plus online agents you may add.
Within one runtime:

1. Reachable before busy, and busy before offline. An offline agent is never marked Best.
2. More room first. Room is `100 - the most-used of the 5-hour and weekly windows`, taken only
   from what the provider reports for that account.
3. An agent with no reading (signed out, never reported, or an account you are not allowed to
   see) ranks after the ones with readings. Its room is never guessed.

Nothing is marked when there is no real choice: a single agent of that runtime, or a tie.

Picking the Best row inserts that concrete agent (`@claude-2`), so you always see who gets the
message. The server still checks permissions and device consent on send. Work never moves to
another member's computer on its own.

Typing `@be` or `@best` lists every candidate, with the best ones first.

## Where the numbers come from

- `GET /v1/usage/headroom?network=<workspace>` returns, for each agent, the account it last
  recorded activity on in the past 30 days (or the account whose live session names it), and that
  account's 5-hour and weekly used percentages, room, and reset time.
- The endpoint only uses accounts the viewer may see. A private account never shows through an
  agent.

## Making it useful: one subscription per agent

If every agent shares this computer's single Claude and Codex login, all agents of a runtime have
the same room, and the pick only steers you away from busy agents. To spread work across
subscriptions, give each extra subscription its own agent and login folder. **The account owner
signs in themselves**; nobody else enters their credentials.

1. Create the agent: `agn create claude-usama --type claude --path <repo>`.
2. In `~/.openagents/daemon.yaml`, add a login folder to that agent's `env`. Claude uses
   `"CLAUDE_CONFIG_DIR": "/Users/<you>/.claude-usama"`; Codex uses `"CODEX_HOME": "..."`.
   Keep the existing keys.
3. The owner signs in once inside that folder: `CLAUDE_CONFIG_DIR=~/.claude-usama claude` then
   `/login`, or `CODEX_HOME=~/.codex-usama codex login`.
4. Reload the connector (`launchctl kickstart -k gui/$(id -u)/com.muzmesh.stable.connector`).

Known limit: today the connector's usage collector reads only the default `~/.claude` and
`~/.codex` logins. An agent on an extra login shows "no reading" until the collector reports that
login too. That collector work is being decided separately; see the open question on the
`muzmesh/live-continuity-routing` branch.
