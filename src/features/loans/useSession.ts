import { useState } from 'react';

/** Goes up each time a sheet opens. As a key it gives every opening a fresh form and a fresh row id. */
export function useSession(open: boolean): number {
  const [was, setWas] = useState(open);
  const [n, setN] = useState(0);
  if (was !== open) { setWas(open); if (open) setN(n + 1); }
  return n;
}
