/** Slash commands: shapes returned by /v1/muzmesh/commands (server: app/muzmesh/commands). */
export interface CommandSpec {
  name: string;
  description?: string | null;
  argumentHint?: string | null;
  aliases?: string[] | null;
  supported?: boolean | null;
  destructive: boolean;
  source?: string | null;
}

export interface CommandCatalog {
  canRun: boolean;
  reason?: string;
  message?: string;
  runtime?: string | null;
  stale?: boolean;
  agentOnline?: boolean;
  commands: CommandSpec[];
}

export interface RunResult { requestId: string; command: string; status: string }

export type CommandOutcome =
  | { state: 'pending'; ageMs: number; timedOut: boolean }
  | { state: 'done'; status: string; kind?: string | null; message?: string | null; data?: unknown };
