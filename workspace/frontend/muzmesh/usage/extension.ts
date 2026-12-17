import { Gauge } from 'lucide-react';
import type { MuzmeshExtension } from '../registry';
import { lazyView } from '../lazy';
import {
  UsageAgentProfileWidget, UsageComposerWidget, UsageDirectoryWidget, UsageSidebarWidget,
} from './usage-compact-widget';

/**
 * AI usage and model monitoring. Server: app/muzmesh/usage (tables
 * muzmesh_usage_*, migration 110). Connector: src/muzmesh/usage. Every number
 * carries its source; nothing is estimated as provider-reported.
 */
export const usageExtension: MuzmeshExtension = {
  id: 'usage',
  views: [{ id: 'usage', label: { 'en-US': 'Usage', 'zh-CN': '用量' }, icon: Gauge, component: lazyView(() => import('./usage-view').then(m => m.UsageView)) }],
  slots: {
    composer: UsageComposerWidget,
    'nav-rail-footer': UsageSidebarWidget,
    'agent-usage': UsageAgentProfileWidget,
    'agent-directory': UsageDirectoryWidget,
  },
};
