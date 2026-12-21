import { db, Timestamp } from './firebase';
import type { Role } from './config';

export interface ActorLike {
  uid: string;
  name: string;
  role: Role | 'system' | 'public';
}

export interface AuditInput {
  actor: ActorLike;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  projectId?: string | null;
  metadata?: Record<string, unknown>;
  /** Extra request context (IP / user-agent) for security-sensitive actions. */
  request?: { rawRequest?: { ip?: string; headers?: Record<string, unknown> } };
}

/** Removes undefined values and Firestore sentinels so metadata is plain JSON. */
function cleanMetadata(value: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!value) return {};
  try {
    const json = JSON.stringify(value, (_key, val) => (val === undefined ? null : val));
    const parsed = JSON.parse(json) as Record<string, unknown>;
    return parsed ?? {};
  } catch {
    return {};
  }
}

export function buildAuditEntry(input: AuditInput): Record<string, unknown> {
  const entry: Record<string, unknown> = {
    actorId: input.actor.uid,
    actorName: input.actor.name,
    actorRole: input.actor.role,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    summary: input.summary,
    metadata: cleanMetadata(input.metadata),
    createdAt: Timestamp.now(),
  };
  if (input.projectId) entry.projectId = input.projectId;
  const ip = input.request?.rawRequest?.ip;
  if (ip) entry.ip = ip;
  return entry;
}

/** Creates a new audit log document reference (write inside a batch/tx). */
export function newAuditRef() {
  return db.collection('auditLogs').doc();
}

/** Writes an audit entry immediately (outside of transactions). */
export async function writeAudit(input: AuditInput): Promise<void> {
  await newAuditRef().set(buildAuditEntry(input));
}
