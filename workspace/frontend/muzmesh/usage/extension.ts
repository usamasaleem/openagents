import { Gauge } from 'lucide-react';
import type { MuzmeshExtension } from '../registry';
import { UsageView } from './usage-view';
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
  views: [{ id: 'usage', label: { 'en-US': 'Usage', 'zh-CN': '用量' }, icon: Gauge, component: UsageView }],
  slots: {
    composer: UsageComposerWidget,
    'nav-rail-footer': UsageSidebarWidget,
    'agent-usage': UsageAgentProfileWidget,
    'agent-directory': UsageDirectoryWidget,
  },
};
