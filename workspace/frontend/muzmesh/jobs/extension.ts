import type { MuzmeshExtension } from '../registry';
import { JobCard } from './job-card';

export const jobsExtension: MuzmeshExtension = {
  id: 'jobs',
  slots: { 'agent-settings': JobCard },
};
