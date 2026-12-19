import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

/**
 * A full-page extension view loaded on first open, so its code stays out of
 * the workspace's main bundle. Views mount only once visited (ExtensionViews),
 * so nothing is fetched for pages a person never opens.
 */
export function lazyView(load: () => Promise<ComponentType>): ComponentType {
  return dynamic(load, { ssr: false, loading: () => null });
}
