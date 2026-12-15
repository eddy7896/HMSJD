import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * True when this module is the script Node was started with. Compares file URLs after resolving
 * symlinks, so paths with spaces (percent-encoded in URLs) and linked paths still match.
 */
export function isMainModule(importMetaUrl: string, argv1: string | undefined): boolean {
  if (!argv1) return false;
  let path = argv1;
  try {
    path = realpathSync(argv1);
  } catch {
    // A path that does not exist cannot be this module; compare as given.
  }
  return pathToFileURL(path).href === importMetaUrl;
}
