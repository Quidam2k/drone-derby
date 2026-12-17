import { useEffect } from 'react';
import { holdUpdates } from './swUpdate';

/** While `active`, a new build never reloads this screen (#8234): banner only. */
export function useUpdateHold(active: boolean): void {
  useEffect(() => (active ? holdUpdates() : undefined), [active]);
}
