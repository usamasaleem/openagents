/**
 * Lets extension widgets open an extension view without importing the layout
 * module (upstream tests mock it). LayoutProvider registers its `openView`
 * here; outside a workspace layout this is a no-op.
 */
import { viewModeFor, type ExtensionViewMode } from './registry';

type Opener = (mode: ExtensionViewMode) => void;
let opener: Opener | null = null;

export function setExtensionNavigator(fn: Opener): () => void {
  opener = fn;
  return () => { if (opener === fn) opener = null; };
}

export function openExtensionView(id: string): boolean {
  if (!opener) return false;
  opener(viewModeFor(id));
  return true;
}
