import { projectsExtension } from './project-work/meta';
import { projectDemo } from './project-demo/meta';
import { developmentExtension } from './development/meta';
import { businessExtension } from './business/meta';
import { websitesExtension } from './websites/meta';
import { companyExtension } from './company/meta';
import { homeExtension } from './home/meta';
import { floorExtension } from './floor/meta';
import { botsExtension } from './bots/meta';
import { promisesExtension } from './promises/meta';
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
  promisesExtension,
  projectsExtension,
  ...(process.env.NODE_ENV === 'development' ? [projectDemo] : []),
  botsExtension,
  floorExtension,
  aboutExtension,
  reasoningEffortExtension,
  usageExtension,
  companyExtension,
  businessExtension,
  websitesExtension,
  developmentExtension,
  executionExtension,
  collabExtension,
  artifactsExtension,
  jobsExtension,
  accountsExtension,
  employeesExtension,
  opsExtension,
];
