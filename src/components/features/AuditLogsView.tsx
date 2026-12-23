import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  History,
  Search,
  ShieldCheck,
  Activity,
  Users,
  Filter,
} from 'lucide-react';
import { RolePill } from '@/components/StatusPills';
import { Button } from '@/components/ui/Button';
import { Alert, EmptyState, ListSkeleton, PageHeader, StatCard } from '@/components/ui/primitives';
import { useAuditLogs } from '@/hooks/useAdminData';
import { ROLE_META } from '@/lib/constants';
import { cn, downloadBlob, formatDateTime, formatRelative, tsToMillis } from '@/lib/utils';
import type { AuditLogDoc, Role } from '@/types';

function actionTone(action: string): string {
  if (/reject|revok|delete|disable|error|fail/i.test(action)) return 'border-red-200 bg-red-50 text-red-700';
  if (/approve|allocat|created|import|resolve|generated/i.test(action)) return 'border-leaf-200 bg-leaf-50 text-leaf-800';
  if (/update|override|reassign|expire|status|role|permission/i.test(action)) return 'border-sun-200 bg-sun-50 text-sun-800';
  if (/lock|submit|contact|login|logout/i.test(action)) return 'border-sky-ink-200 bg-sky-ink-50 text-sky-ink-800';
  return 'border-ink/10 bg-paper text-ink-600';
}

function actionLabel(action: string): string {
  return action
    .split(/[._]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function csvEscape(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  return `"${str.replace(/"/g, '""')}"`;
}

export function AuditLogsView({ scope }: { scope: 'admin' | 'developer' }) {
  const { logs, loading, error, hasMore, loadingMore, loadMore } = useAuditLogs(true, 500);

  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState<'all' | Role>('all');
  const [entityFilter, setEntityFilter] = useState('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(100);

  const options = useMemo(() => {
    const actions = new Set<string>();
    const entities = new Set<string>();
    const roles = new Set<string>();
    for (const log of logs) {
      if (log.action) actions.add(log.action);
      if (log.entityType) entities.add(log.entityType);
      if (log.actorRole) roles.add(log.actorRole);
    }
    return {
      actions: [...actions].sort(),
      entities: [...entities].sort(),
      roles: [...roles].sort(),
    };
  }, [logs]);

  const stats = useMemo(() => {
    const now = Date.now();
    const dayAgo = now - 24 * 60 * 60 * 1000;
    const last24h = logs.filter((l) => (tsToMillis(l.createdAt) ?? 0) >= dayAgo).length;
    const actors = new Set(logs.map((l) => l.actorId)).size;
    return { total: logs.length, last24h, actors };
  }, [logs]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return logs.filter((log) => {
      if (actionFilter !== 'all' && log.action !== actionFilter) return false;
      if (roleFilter !== 'all' && log.actorRole !== roleFilter) return false;
      if (entityFilter !== 'all' && log.entityType !== entityFilter) return false;
      if (needle) {
        const hay = `${log.actorName} ${log.actorRole} ${log.action} ${log.entityType} ${log.entityId} ${log.summary} ${log.actorId}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [logs, search, actionFilter, roleFilter, entityFilter]);

  const filtersActive = search.trim() !== '' || actionFilter !== 'all' || roleFilter !== 'all' || entityFilter !== 'all';
  const resetFilters = () => {
    setSearch('');
    setActionFilter('all');
    setRoleFilter('all');
    setEntityFilter('all');
    setVisibleCount(100);
  };

  const visible = filtered.slice(0, visibleCount);

  const exportCsv = () => {
    const header = ['Timestamp', 'Actor', 'Actor role', 'Actor ID', 'Action', 'Entity type', 'Entity ID', 'Summary', 'Metadata'];
    const rows = filtered.map((log) => [
      formatDateTime(log.createdAt),
      log.actorName,
      log.actorRole,
      log.actorId,
      log.action,
      log.entityType,
      log.entityId,
      log.summary,
      log.metadata ? JSON.stringify(log.metadata) : '',
    ]);
    const csv = [header, ...rows].map((row) => row.map(csvEscape).join(',')).join('\n');
    downloadBlob(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }), `bmp-audit-log-${new Date().toISOString().slice(0, 10)}.csv`);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={scope === 'developer' ? 'Developer console' : 'Admin console'}
        title="Audit logs"
        description="An append-only trail of every privileged action: catalog and inventory edits, booking decisions, allocations, letters, role changes, settings and contact messages. Newest activity first."
        actions={
          <Button variant="outline" leftIcon={<Download className="h-4 w-4" />} onClick={exportCsv} disabled={filtered.length === 0}>
            Export CSV
          </Button>
        }
      />

      {error ? (
        <Alert tone="error" title="Could not load audit logs">
          {error}
        </Alert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Entries loaded" value={stats.total} hint="Newest page live · older pages on demand" icon={<History />} tone="sky" loading={loading} />
        <StatCard label="Activity in last 24h" value={stats.last24h} hint="All privileged operations" icon={<Activity />} tone="leaf" loading={loading} />
        <StatCard label="Distinct actors" value={stats.actors} hint="Residents, staff and system" icon={<Users />} tone="sun" loading={loading} />
      </div>

      <section className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-ink/8 bg-paper/35 px-4 py-4 lg:flex-row lg:items-center lg:justify-between lg:px-5">
          <div className="relative w-full lg:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" aria-hidden />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setVisibleCount(100);
              }}
              placeholder="Search actor, summary, entity or ID…"
              aria-label="Search audit logs"
              className="h-10 w-full rounded-md border border-ink/10 bg-white pl-9 pr-3 text-[13px] text-ink placeholder:text-ink-300 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'all' | Role)}
              aria-label="Filter by actor role"
              className="field-select h-10 w-auto min-w-[132px] text-[13px]"
            >
              <option value="all">All actors</option>
              {options.roles.map((r) => (
                <option key={r} value={r}>
                  {ROLE_META[r as Role]?.title ?? (r === 'system' ? 'System' : r === 'public' ? 'Public' : r)}
                </option>
              ))}
            </select>
            <select
              value={entityFilter}
              onChange={(e) => {
                setEntityFilter(e.target.value);
                setVisibleCount(100);
              }}
              aria-label="Filter by entity type"
              className="field-select h-10 w-auto min-w-[140px] text-[13px]"
            >
              <option value="all">All entities</option>
              {options.entities.map((ent) => (
                <option key={ent} value={ent}>
                  {actionLabel(ent)}
                </option>
              ))}
            </select>
            <select
              value={actionFilter}
              onChange={(e) => {
                setActionFilter(e.target.value);
                setVisibleCount(100);
              }}
              aria-label="Filter by action"
              className="field-select h-10 w-auto max-w-[220px] text-[13px]"
            >
              <option value="all">All actions</option>
              {options.actions.map((action) => (
                <option key={action} value={action}>
                  {actionLabel(action)}
                </option>
              ))}
            </select>
            {filtersActive ? (
              <Button variant="ghost" size="sm" onClick={resetFilters} leftIcon={<Filter className="h-3.5 w-3.5" />}>
                Clear
              </Button>
            ) : null}
          </div>
        </div>

        {loading && logs.length === 0 ? (
          <div className="p-5">
            <ListSkeleton rows={6} />
          </div>
        ) : logs.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={<History className="h-5.5 w-5.5" />}
              title="No audit activity yet"
              description="Privileged actions will appear here automatically: catalog and inventory edits, booking decisions, allocation letters, role changes and settings updates."
            />
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-semibold text-ink">No log entries match these filters</p>
            <p className="mt-1 text-sm text-ink-400">Try a different search term, actor role, entity or action.</p>
            <button type="button" className="mt-4 text-sm font-semibold text-brand-700 underline-offset-4 hover:underline" onClick={resetFilters}>
              Reset filters
            </button>
          </div>
        ) : (
          <>
            <ul className="divide-y divide-ink/6">
              {visible.map((log) => (
                <LogRow key={log.id} log={log} expanded={expandedId === log.id} onToggle={() => setExpandedId((cur) => (cur === log.id ? null : log.id))} />
              ))}
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ink/8 bg-paper/30 px-5 py-3.5 text-[12px] text-ink-400">
              <span>
                Showing <span className="font-semibold text-ink-600">{visible.length}</span> of {filtered.length} matching entries
                {filtered.length !== logs.length ? ` (${logs.length} loaded)` : ''}
              </span>
              {visible.length < filtered.length ? (
                <Button variant="outline" size="sm" onClick={() => setVisibleCount((n) => n + 150)}>
                  Load more entries
                </Button>
              ) : hasMore ? (
                <Button variant="outline" size="sm" loading={loadingMore} onClick={() => void loadMore()}>
                  Load older entries
                </Button>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> Append-only — entries cannot be edited or deleted
                </span>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function LogRow({ log, expanded, onToggle }: { log: AuditLogDoc; expanded: boolean; onToggle: () => void }) {
  const metaEntries = log.metadata ? Object.entries(log.metadata).filter(([, v]) => v !== undefined && v !== null && v !== '') : [];
  const roleMeta = ROLE_META[log.actorRole as Role];
  const Chevron = expanded ? ChevronDown : ChevronRight;

  return (
    <li className={cn('transition-colors', expanded ? 'bg-paper/40' : 'hover:bg-paper/25')}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="flex w-full items-start gap-3 px-4 py-3.5 text-left sm:px-5"
      >
        <Chevron className={cn('mt-0.5 h-4 w-4 shrink-0 text-ink-300 transition-transform', expanded && 'text-ink-500')} aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <span className={cn('inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-bold leading-tight', actionTone(log.action))}>
              {log.action}
            </span>
            <span className="text-[13px] font-bold text-ink">{log.actorName}</span>
            {roleMeta ? (
              <RolePill role={log.actorRole as Role} />
            ) : (
              <span className="rounded-md border border-ink/10 bg-paper px-2 py-0.5 text-[10.5px] font-semibold capitalize text-ink-500">{log.actorRole}</span>
            )}
            <span className="text-[11.5px] text-ink-300" title={formatDateTime(log.createdAt)}>
              {formatRelative(log.createdAt)}
            </span>
          </div>
          <p className="mt-1.5 text-[13px] leading-relaxed text-ink-600">{log.summary}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-ink-400">
            <span className="capitalize">{actionLabel(log.entityType)}</span>
            <span aria-hidden>·</span>
            <span className="font-mono text-[11px]">{log.entityId}</span>
            <span aria-hidden>·</span>
            <span>{formatDateTime(log.createdAt)}</span>
          </p>
        </div>
      </button>

      {expanded ? (
        <div className="px-4 pb-4 pl-11 sm:px-5 sm:pl-12">
          <div className="rounded-md border border-ink/8 bg-white p-4">
            <dl className="grid gap-x-6 gap-y-2 text-[12px] sm:grid-cols-2">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-400">Log ID</dt>
                <dd className="truncate font-mono text-[11.5px] font-semibold text-ink-600">{log.id}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-400">Actor ID</dt>
                <dd className="truncate font-mono text-[11.5px] font-semibold text-ink-600">{log.actorId}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-400">Entity</dt>
                <dd className="font-semibold capitalize text-ink-600">
                  {actionLabel(log.entityType)} · <span className="font-mono text-[11.5px]">{log.entityId}</span>
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-400">Recorded at</dt>
                <dd className="font-semibold text-ink-600">{formatDateTime(log.createdAt)}</dd>
              </div>
              {log.projectId ? (
                <div className="flex justify-between gap-3 sm:col-span-2">
                  <dt className="text-ink-400">Project</dt>
                  <dd className="truncate font-mono text-[11.5px] font-semibold text-ink-600">{log.projectId}</dd>
                </div>
              ) : null}
              {log.ip ? (
                <div className="flex justify-between gap-3 sm:col-span-2">
                  <dt className="text-ink-400">Source IP</dt>
                  <dd className="font-mono text-[11.5px] font-semibold text-ink-600">{log.ip}</dd>
                </div>
              ) : null}
            </dl>

            {metaEntries.length > 0 ? (
              <div className="mt-3.5 border-t border-ink/8 pt-3.5">
                <p className="mb-2 text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-400">Metadata</p>
                <dl className="grid gap-x-6 gap-y-1.5 text-[12px] sm:grid-cols-2">
                  {metaEntries.map(([key, value]) => (
                    <div key={key} className="flex min-w-0 justify-between gap-3 rounded-lg bg-paper/60 px-2.5 py-1.5">
                      <dt className="shrink-0 font-mono text-[11px] text-ink-400">{key}</dt>
                      <dd className="min-w-0 break-words text-right font-semibold text-ink-600">
                        {typeof value === 'object' ? JSON.stringify(value) : String(value)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            ) : (
              <p className="mt-3.5 border-t border-ink/8 pt-3 text-[12px] text-ink-400">No extra metadata was recorded for this action.</p>
            )}
          </div>
        </div>
      ) : null}
    </li>
  );
}
