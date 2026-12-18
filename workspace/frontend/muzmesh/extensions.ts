import { developmentExtension } from './development/meta';
import { teamExtension } from './team/meta';
import { businessExtension } from './business/meta';
import { homeExtension } from './home/meta';
import type { MuzmeshExtension } from './registry';
import { aboutExtension } from './about/extension';
import { reasoningEffortExtension } from './reasoning-effort/extension';
import { usageExtension } from './usage/extension';
import { executionExtension } from './execution/extension';
import { collabExtension } from './collab/extension';
import { artifactsExtension } from './artifacts/extension';
import { employeesExtension } from './employees/extension';
import { opsExtension } from './ops/extension';
import { jobsExtension } from './jobs/extension';
import { accountsExtension } from './accounts/extension';

/** Enabled Muzmesh extensions, in nav and settings order. */
export const EXTENSIONS: MuzmeshExtension[] = [
  homeExtension,
  aboutExtension,
  reasoningEffortExtension,
  usageExtension,
  teamExtension,
  businessExtension,
  developmentExtension,
  executionExtension,
  collabExtension,
  artifactsExtension,
  jobsExtension,
  accountsExtension,
  employeesExtension,
  opsExtension,
];
