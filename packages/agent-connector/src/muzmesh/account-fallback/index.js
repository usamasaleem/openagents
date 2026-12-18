'use strict';

/**
 * Automatic account fallback for Claude Code and Codex (Muzmesh).
 *
 * Opt-in per agent: MUZMESH_FALLBACK_ACCOUNTS in the agent's env lists the
 * config folders of other signed-in accounts (CLAUDE_CONFIG_DIR folders for
 * Claude, CODEX_HOME folders for Codex), separated by commas, newlines or the
 * path delimiter. When a turn stops at a usage limit, the message runs again
 * on the next account and the thread is told. The agent's own account is used
 * again once its limit has reset. Unset, nothing here changes anything.
 *
 * Only usage limits switch accounts. Sign-in failures, ordinary 429s and
 * other errors are reported as before.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const ENV_NAME = 'MUZMESH_FALLBACK_ACCOUNTS';
const DEFAULT_COOLDOWN_MS = 60 * 60 * 1000;
const MAX_COOLDOWN_MS = 8 * 24 * 60 * 60 * 1000;

const PROVIDERS = {
  claude: {
    name: 'Claude',
    dirVar: 'CLAUDE_CONFIG_DIR',
    defaultDir: '.claude',
    // These outrank the config folder, so the agent's own would follow along.
    drop: ['CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'],
    // An API endpoint or cloud provider has no accounts to switch between.
    disabledBy: ['ANTHROPIC_BASE_URL', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX'],
    limit: /usage limit|hit your (?:[\w-]+ )?limit|\blimit reached\b|reached your [^.\n]{0,30}\blimit\b|out of (?:extra )?usage/i,
  },
  codex: {
    name: 'Codex',
    dirVar: 'CODEX_HOME',
    defaultDir: '.codex',
    drop: ['OPENAI_API_KEY', 'CODEX_API_KEY'],
    disabledBy: ['OPENAI_BASE_URL'],
    limit: /usage[ _]limit|insufficient_quota|exceeded your current quota|quota exceeded|out of credits/i,
  },
};

const RETRY_NOTE = '[The previous attempt at the message below was cut off by a usage limit. '
  + 'Some of its steps may already be done: check before repeating them.]';

/** account key -> time it can be tried again. Shared by every agent here. */
const cooling = new Map();

const expand = (dir) => path.resolve(dir.replace(/^~(?=$|[\\/])/, os.homedir()));

/**
 * The agent's own account followed by its fallbacks, or [] when there is
 * nothing to fall back to.
 */
function accountsFor(provider, env, log = () => {}) {
  const spec = PROVIDERS[provider];
  const raw = String(env[ENV_NAME] || process.env[ENV_NAME] || '').trim();
  if (!raw || spec.disabledBy.some((name) => env[name])) return [];
  const own = expand(env[spec.dirVar] || path.join(os.homedir(), spec.defaultDir));
  const seen = new Set([own]);
  const accounts = [{ key: `${provider}:${own}`, dir: own, primary: true, label: 'its main account' }];
  for (const entry of raw.split(new RegExp(`[,\\n${path.delimiter}]`))) {
    if (!entry.trim()) continue;
    const dir = expand(entry.trim());
    if (seen.has(dir)) continue;
    seen.add(dir);
    if (!fs.existsSync(dir)) { log(`Fallback account folder not found: ${dir}`); continue; }
    // No email or folder name in the label: it is posted to the thread.
    accounts.push({ key: `${provider}:${dir}`, dir, primary: false, label: `backup account ${accounts.length}` });
  }
  return accounts.length > 1 ? accounts : [];
}

const available = (account, now = Date.now()) => (cooling.get(account.key) || 0) <= now;

/** When the limit lifts, from the CLI's own words or its rate limit event. */
function resetTime(text, resetsAt, now = Date.now()) {
  let at = Number(resetsAt) || 0;
  if (!at) at = Number((/limit reached\|(\d{9,})/i.exec(text) || [])[1]) || 0;
  if (at && at < 1e12) at *= 1000;
  if (!at) {
    const wait = /(?:try again|resets?) in ((?:\s*(?:and )?\d+\s*(?:days?|hours?|minutes?|seconds?)\b,?)+)/i.exec(text);
    if (wait) {
      const ms = { d: 86400000, h: 3600000, m: 60000, s: 1000 };
      for (const [, n, unit] of wait[1].matchAll(/(\d+)\s*([dhms])/gi)) at += Number(n) * ms[unit.toLowerCase()];
      at += now;
    }
  }
  return at > now && at - now <= MAX_COOLDOWN_MS ? at : now + DEFAULT_COOLDOWN_MS;
}

function accountEnv(provider, env, account) {
  if (!account || account.primary) return env;
  const spec = PROVIDERS[provider];
  const out = { ...env, [spec.dirVar]: account.dir };
  for (const name of spec.drop) delete out[name];
  return out;
}

/**
 * Call from a turn's failure path. True means "say nothing, this message is
 * about to run again on another account".
 */
function noteLimit(adapter, channel, provider, text, { resetsAt = null, canRetry = true } = {}) {
  const turn = adapter._accountTurns && adapter._accountTurns[channel];
  if (!turn || !PROVIDERS[provider].limit.test(text || '')) return false;
  cooling.set(turn.account.key, resetTime(text, resetsAt));
  adapter._log(`Usage limit on ${turn.account.label} in ${channel}`);
  const next = turn.accounts.find((a) => available(a));
  if (!canRetry || !next) return false;
  turn.retry = next;
  return true;
}

/**
 * A CLI conversation lives in its account's folder. An account that cannot see
 * the channel's conversation keeps one of its own, so that switching never
 * makes the other account's look stale and get thrown away.
 */
async function withOwnSession(adapter, channel, account, map, shares, run) {
  if (account.primary || shares(account, map[channel])) return run();
  const store = (adapter._accountSessions = adapter._accountSessions || {});
  const mine = (store[account.key] = store[account.key] || {});
  const had = Object.prototype.hasOwnProperty.call(map, channel);
  const theirs = map[channel];
  if (mine[channel]) map[channel] = mine[channel]; else delete map[channel];
  try {
    return await run();
  } finally {
    mine[channel] = map[channel];
    if (had) map[channel] = theirs; else delete map[channel];
    adapter._saveSessions();
  }
}

/** Run one message, moving to the next account each time a limit stops it. */
async function runWithFallback(adapter, msg, { provider, handle, sessions, shares, preferred }) {
  const channel = msg.sessionId || adapter.channelName;
  const env = adapter.agentEnv || process.env;
  // A guest's turn never spends the owner's other accounts.
  const accounts = adapter._effectiveMode(channel) === 'guest'
    ? [] : accountsFor(provider, env, (line) => adapter._log(line));
  if (!accounts.length) return handle(msg);

  adapter._accountTurns = adapter._accountTurns || {};
  const generation = adapter._stopGenerationFor(channel);
  // All cooling: use the main account, so its own error is what gets shown.
  const chosen = chosenEmail(adapter);
  const picked = chosen && accounts.find((a) => (a.email || (a.email = accountEmail(provider, a.dir))) === chosen && available(a));
  let account = (preferred && preferred(channel, accounts))
    || picked
    || accounts.find((a) => available(a)) || accounts[0];
  let current = msg;
  try {
    for (let tries = 0; tries < accounts.length; tries++) {
      const turn = { account, accounts, retry: null };
      account.email = account.email || accountEmail(provider, account.dir);
      adapter._accountTurns[channel] = turn;
      recordAccount(adapter, account, provider, accounts);
      await withOwnSession(adapter, channel, account, sessions(), shares, () => handle(current));
      if (!turn.retry) return undefined;
      if (adapter._stopGenerationFor(channel) !== generation || adapter.wasStopRequested()) return undefined;
      try {
        await adapter.sendStatus(channel, `${PROVIDERS[provider].name} hit the usage limit on `
          + `${account.label}. Continuing on ${turn.retry.label}.`);
      } catch {}
      account = turn.retry;
      if (!msg.runtimeCommand) {
        current = {
          ...msg,
          originalContent: msg.originalContent ?? msg.content,
          content: `${RETRY_NOTE}\n\n${msg.content || ''}`,
        };
      }
    }
  } finally {
    delete adapter._accountTurns[channel];
  }
  return undefined;
}

const turnAccount = (adapter, channel) => adapter._accountTurns?.[channel]?.account || null;

/** Whether this account's folder can resume the given Claude conversation. */
function claudeSessionVisible(account, id) {
  if (!id) return false;
  try {
    const projects = path.join(account.dir, 'projects');
    return fs.readdirSync(projects).some((p) => fs.existsSync(path.join(projects, p, `${id}.jsonl`)));
  } catch {
    return false;
  }
}

/** Keep the reset time the CLI reports beside the error text. */
function watchRateLimit(pp) {
  let buffer = '';
  pp.proc.stdout?.on('data', (chunk) => {
    const lines = (buffer + chunk).split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      if (!line.includes('rate_limit_event')) continue;
      try {
        const info = JSON.parse(line).rate_limit_info || {};
        if (info.status === 'rejected') pp.limitResetsAt = info.resetsAt || null;
      } catch {}
    }
  });
}

function installClaude(ClaudeAdapter) {
  const proto = ClaudeAdapter.prototype;
  const { _handleMessage, _spawnPersistentProc, _postTurnOutcome } = proto;

  proto._handleMessage = function handleWithFallback(msg) {
    return runWithFallback(this, msg, {
      provider: 'claude',
      handle: async (m) => {
        const channel = m.sessionId || this.channelName;
        const account = turnAccount(this, channel);
        const live = this._persistentProcs[channel];
        // A running process is signed in to the account it started with.
        if (account && live?.alive && (live.accountKey || account.key) !== account.key) {
          await this._killPersistentProc(channel);
        }
        return _handleMessage.call(this, m);
      },
      sessions: () => this._channelSessions,
      shares: claudeSessionVisible,
      // Switching kills the process, and its background work with it.
      preferred: (channel, accounts) => {
        const live = this._persistentProcs[channel];
        return live?.alive && live.backgroundTasks > 0
          ? accounts.find((a) => a.key === live.accountKey) : null;
      },
    });
  };

  proto._spawnPersistentProc = function spawnOnAccount(channel, cmd, cleanEnv, forkSourceId) {
    const account = turnAccount(this, channel);
    const pp = _spawnPersistentProc.call(this, channel, cmd, accountEnv('claude', cleanEnv, account), forkSourceId);
    if (account) {
      pp.accountKey = account.key;
      pp.fallbackAccount = !account.primary;
      watchRateLimit(pp);
    }
    return pp;
  };

  proto._postTurnOutcome = async function outcomeWithFallback(pp, channel, finalResponse) {
    const answered = finalResponse && !ClaudeAdapter._isOnlyError(finalResponse, pp.lastErrorText);
    // With part of an answer already written, post it; the next message switches.
    if (pp.lastErrorText && noteLimit(this, channel, 'claude', pp.lastErrorText, {
      resetsAt: pp.limitResetsAt, canRetry: !answered,
    })) return { reset: true }; // reset: no todo nudge for the cut-off turn
    return _postTurnOutcome.call(this, pp, channel, finalResponse);
  };
}

function installCodex(CodexAdapter) {
  const proto = CodexAdapter.prototype;
  const { _handleMessage, _spawnCodex, _sendRunFailure } = proto;

  proto._handleMessage = function handleWithFallback(msg) {
    // Direct API mode and custom providers have no accounts to switch.
    if (!this._useCliMode || this._customProvider) return _handleMessage.call(this, msg);
    return runWithFallback(this, msg, {
      provider: 'codex',
      handle: (m) => _handleMessage.call(this, m),
      sessions: () => this._channelThreads,
      // Codex cannot replay one account's reasoning on another.
      shares: () => false,
    });
  };

  proto._spawnCodex = function spawnOnAccount(cmd, env, channel, prompt) {
    return _spawnCodex.call(this, cmd, accountEnv('codex', env, turnAccount(this, channel)), channel, prompt);
  };

  proto._sendRunFailure = async function failureWithFallback(channel, result, opts = {}) {
    const text = `${result.errorMessage || ''}\n${result.stderr || ''}`;
    if (noteLimit(this, channel, 'codex', text, { canRetry: !opts.partial })) return undefined;
    return _sendRunFailure.call(this, channel, result, opts);
  };
}

/**
 * True when a failed health check is just the agent's own account at its usage
 * limit and a fallback account will take the message: such an agent is fine.
 */
function limitIsCovered(type, env) {
  const provider = type === 'claude' ? 'claude' : type === 'codex' ? 'codex' : null;
  if (!provider || !env) return false;
  try { return accountsFor(provider, env).length > 1; } catch { return false; }
}

/** The sign-in email of an account folder (display only; no token is read out). */
function accountEmail(provider, dir) {
  const clean = (v) => { const e = typeof v === 'string' ? v.trim().toLowerCase() : ''; return /^[^\s@]{1,64}@[^\s@]{1,190}$/.test(e) ? e : ''; };
  const read = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
  if (provider === 'codex') {
    const auth = read(path.join(dir, 'auth.json'));
    try {
      const claims = JSON.parse(Buffer.from(String(auth?.tokens?.id_token || '').split('.')[1], 'base64url').toString('utf8'));
      return clean(claims.email);
    } catch { return ''; }
  }
  const files = [path.join(dir, '.claude.json')];
  if (path.basename(dir) === '.claude') files.push(path.join(path.dirname(dir), '.claude.json'));
  for (const file of files) {
    const email = clean(read(file)?.oauthAccount?.emailAddress);
    if (email) return email;
  }
  return '';
}

/** Note which account an agent is answering on, for its settings panel (same folder as the lessons). */
function recordAccount(adapter, account, provider = 'claude', all = []) {
  try {
    const dir = process.env.MUZMESH_LESSONS_DIR || path.join(os.homedir(), 'MuzMesh', 'lessons');
    const file = path.join(dir, `accounts-${adapter.workspaceId}.json`);
    let agents = {};
    try { agents = JSON.parse(fs.readFileSync(file, 'utf8')).agents || {}; } catch {}
    const short = account.label.replace(/^its /, '').replace(/ account/, '');
    const before = agents[adapter.agentName];
    const now = new Date().toISOString();
    const email = accountEmail(provider, account.dir);
    const options = all.map((a) => ({ email: a.email || accountEmail(provider, a.dir), label: a.label.replace(/^its /, '').replace(/ account/, '') })).filter((o) => o.email);
    agents[adapter.agentName] = { account: short, email, options, primary: !!account.primary, since: before && before.account === short && before.email === email ? before.since : now, at: now };
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify({ agents }), { mode: 0o600 });
    fs.renameSync(temp, file);
  } catch {
    // The panel is a convenience; never fail a turn over it.
  }
}

/** The account a person chose for this agent in its settings (an email), or '' for automatic. */
function chosenEmail(adapter) {
  try {
    const dir = process.env.MUZMESH_LESSONS_DIR || path.join(os.homedir(), 'MuzMesh', 'lessons');
    const row = JSON.parse(fs.readFileSync(path.join(dir, `account-choice-${adapter.workspaceId}.json`), 'utf8')).agents || {};
    return String(row[adapter.agentName] || '').toLowerCase();
  } catch { return ''; }
}

/** At start-up, before any reply: an agent with backups is on its own account until a limit moves it. */
function announceAccount(adapter) {
  const name = String(adapter.constructor && adapter.constructor.name || '').toLowerCase();
  const provider = name.includes('claude') ? 'claude' : name.includes('codex') ? 'codex' : null;
  if (!provider) return;
  const accounts = accountsFor(provider, adapter.agentEnv || process.env);
  if (!accounts.length) return;
  const dir = process.env.MUZMESH_LESSONS_DIR || path.join(os.homedir(), 'MuzMesh', 'lessons');
  try {
    const known = JSON.parse(fs.readFileSync(path.join(dir, `accounts-${adapter.workspaceId}.json`), 'utf8')).agents || {};
    if (known[adapter.agentName] && known[adapter.agentName].options) return;
  } catch {}
  recordAccount(adapter, accounts[0], provider, accounts);
}

/** The account a turn is running on, for the reply's badge. Empty unless fallback is set up. */
function currentAccountLabel(adapter, channel) {
  const turn = adapter._accountTurns?.[channel]?.account;
  if (turn && turn.email) return turn.email;
  const label = turn?.label || '';
  return label.replace(/^its /, '').replace(/ account/, '');
}

module.exports = {
  currentAccountLabel, accountEmail, announceAccount,
  limitIsCovered, installClaude, installCodex, accountsFor, resetTime, _cooling: cooling };
