import type { Role } from './config';

export interface BmpClaims {
  role: Role;
  status: 'active' | 'disabled';
  projectId?: string;
  blockId?: string;
}

/**
 * Custom claims mirror the authoritative Firestore profile. Viewers also carry
 * their project/block so Firestore rules can scope parking reads without
 * per-document lookups (which queries cannot do reliably).
 */
export function claimsForUser(user: {
  role: Role;
  status: 'active' | 'disabled';
  projectId?: string | null;
  blockId?: string | null;
}): BmpClaims {
  const claims: BmpClaims = { role: user.role, status: user.status };
  if (user.role === 'viewer') {
    claims.projectId = user.projectId ?? '';
    claims.blockId = user.blockId ?? '';
  }
  return claims;
}
