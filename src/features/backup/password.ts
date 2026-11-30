import { LIMITS } from '@/lib/limits';

export function passwordProblem(p: string): string | null {
  if (p.length === 0) return 'Type a password.';
  if (p.length < LIMITS.backupPasswordMin) return `Use at least ${LIMITS.backupPasswordMin} characters.`;
  if (p.trim().length === 0) return 'Use letters or numbers, not only spaces.';
  return new Set(p).size < 3 ? 'Too easy to guess. Use different characters.' : null;
}
export const repeatProblem = (p: string, again: string): string | null => (p === again ? null : 'The two passwords are not the same.');
