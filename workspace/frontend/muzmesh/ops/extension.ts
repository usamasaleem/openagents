import { Activity } from 'lucide-react';
import type { MuzmeshExtension } from '../registry';
import { ErrorReporter } from './error-reporter';
import { OpsSettings } from './ops-settings';

/** Phase 15 operations: browser error reporting, activity metrics, message retention. */
export const opsExtension: MuzmeshExtension = {
  id: 'ops',
  slots: { 'nav-rail-footer': ErrorReporter },
  settings: [{
    slug: 'muzmesh-ops',
    label: { 'en-US': 'Operations', 'zh-CN': '运维' },
    icon: Activity,
    component: OpsSettings,
    group: 'workspace',
    access: 'admin',
  }],
};
