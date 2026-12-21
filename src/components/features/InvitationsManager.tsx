import { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import * as XLSX from 'xlsx';
import {
  Copy,
  FileUp,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Dialog';
import { Alert, Badge, EmptyState, Field, PageHeader } from '@/components/ui/primitives';
import { useToast } from '@/context/ToastContext';
import { useStaffCatalog } from '@/hooks/useCatalog';
import { api } from '@/lib/api';
import { db } from '@/lib/firebase';
import { BHK_OPTIONS } from '@/lib/eligibility';
import { cn, formatDateTime, getErrorMessage, sortBy, tsToMillis } from '@/lib/utils';
import type { BasementDoc, BlockDoc, CustomerInvitation, InvitationStatus, ProjectDoc } from '@/types';

const STATUS_META: Record<InvitationStatus, { label: string; className: string }> = {
  draft: { label: 'Draft', className: 'border-ink/15 bg-paper text-ink-500' },
  sent: { label: 'Sent', className: 'border-sky-ink-200 bg-sky-ink-50 text-sky-ink-800' },
  opened: { label: 'Opened', className: 'border-indigo-200 bg-indigo-50 text-indigo-800' },
  activated: { label: 'Activated', className: 'border-leaf-200 bg-leaf-50 text-leaf-800' },
  booking_submitted: { label: 'Booking submitted', className: 'border-brand-200 bg-brand-50 text-brand-800' },
  completed: { label: 'Completed', className: 'border-leaf-300 bg-leaf-100 text-leaf-900' },
  expired: { label: 'Expired', className: 'border-sun-200 bg-sun-50 text-sun-800' },
  revoked: { label: 'Revoked', className: 'border-red-200 bg-red-50 text-red-700' },
};

const STATUS_FILTERS: InvitationStatus[] = ['draft', 'sent', 'opened', 'activated', 'booking_submitted', 'completed', 'expired', 'revoked'];

interface CreateForm {
  customerName: string;
  email: string;
  mobile: string;
  customerCode: string;
  projectId: string;
  blockId: string;
  flatNumber: string;
  basementIds: string[];
  bhkType: string;
  maxEntitlement: string;
  notes: string;
}

const EMPTY_FORM: CreateForm = {
  customerName: '',
  email: '',
  mobile: '',
  customerCode: '',
  projectId: '',
  blockId: '',
  flatNumber: '',
  basementIds: [],
  bhkType: '',
  maxEntitlement: '',
  notes: '',
};

function invitationCsv(rows: CustomerInvitation[]): string {
  const header = [
    'Customer ID',
    'Customer name',
    'Email',
    'Mobile',
    'Project',
    'Block',
    'Flat',
    'BHK',
    'Max entitlement',
    'Status',
    'Created',
    'Expires',
    'Booking',
  ];
  const escape = (value: string) => `"${value.replace(/"/g, '""')}"`;
  return [
    header.join(','),
    ...rows.map((row) =>
      [
        row.customerCode,
        row.customerName,
        row.email,
        row.mobile,
        row.projectName,
        row.blockName,
        row.flatNumber,
        row.bhkType ?? '',
        String(row.maxEntitlement),
        STATUS_META[row.status]?.label ?? row.status,
        formatDateTime(row.createdAt),
        formatDateTime(row.expiresAt),
        row.bookingId ?? '',
      ]
        .map(escape)
        .join(','),
    ),
  ].join('\r\n');
}

function downloadText(fileName: string, text: string, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function InvitationsManager() {
  const toast = useToast();
  const { projects, blocks, basements, loading: catalogLoading } = useStaffCatalog(true);
  const [invitations, setInvitations] = useState<CustomerInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | InvitationStatus>('all');

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState<CreateForm>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [result, setResult] = useState<{ inviteUrl: string; customerCode: string; warning: string | null; title: string } | null>(null);

  const [pendingAction, setPendingAction] = useState<{ type: 'resend' | 'revoke'; invitation: CustomerInvitation } | null>(null);
  const [acting, setActing] = useState(false);
  const [details, setDetails] = useState<CustomerInvitation | null>(null);

  const [importOpen, setImportOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importReport, setImportReport] = useState<{ added: number; failed: { row: number; message: string }[] } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const q = query(collection(db, 'customerInvitations'), orderBy('createdAt', 'desc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setInvitations(sortBy(snap.docs.map((doc) => ({ ...(doc.data() as CustomerInvitation), id: doc.id })), (row) => tsToMillis(row.createdAt) ?? 0, 'desc'));
        setLoadError(null);
        setLoading(false);
      },
      (error) => {
        setLoadError(error.message);
        setLoading(false);
      },
    );
    return unsub;
  }, []);

  const projectOptions = useMemo(() => projects.filter((p) => p.status === 'active'), [projects]);
  const blockOptions = useMemo(
    () => blocks.filter((b) => b.projectId === form.projectId && b.status === 'active'),
    [blocks, form.projectId],
  );
  const basementOptions = useMemo(
    () => basements.filter((b) => b.blockId === form.blockId && b.status === 'active').sort((a, b) => a.level - b.level),
    [basements, form.blockId],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invitations.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (!q) return true;
      return [row.customerName, row.email, row.customerCode, row.projectName, row.blockName, row.flatNumber, row.mobile]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [invitations, search, statusFilter]);

  const openCreate = () => {
    const project = projectOptions[0];
    const block = project ? blocks.find((b) => b.projectId === project.id && b.status === 'active') : undefined;
    setForm({
      ...EMPTY_FORM,
      projectId: project?.id ?? '',
      blockId: block?.id ?? '',
    });
    setFormError(null);
    setCreateOpen(true);
  };

  const create = async () => {
    setCreating(true);
    setFormError(null);
    try {
      const res = await api.createCustomerInvitation({
        customerName: form.customerName.trim(),
        email: form.email.trim(),
        mobile: form.mobile.trim(),
        ...(form.customerCode.trim() ? { customerCode: form.customerCode.trim() } : {}),
        projectId: form.projectId,
        blockId: form.blockId,
        flatNumber: form.flatNumber.trim(),
        basementIds: form.basementIds,
        ...(form.bhkType ? { bhkType: form.bhkType } : {}),
        ...(form.maxEntitlement.trim() ? { maxEntitlement: Number(form.maxEntitlement) } : {}),
        notes: form.notes.trim(),
      });
      setResult({ inviteUrl: res.inviteUrl, customerCode: res.customerCode, warning: res.warning, title: 'Invitation generated' });
      setCreateOpen(false);
      toast.success('Invitation generated', res.message);
    } catch (error) {
      setFormError(getErrorMessage(error, 'Could not create the invitation.'));
    } finally {
      setCreating(false);
    }
  };

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Link copied', 'Share it securely with the customer.');
    } catch {
      toast.error('Could not copy', 'Select and copy the link manually.');
    }
  };

  const act = async () => {
    if (!pendingAction) return;
    setActing(true);
    try {
      if (pendingAction.type === 'resend') {
        const res = await api.resendCustomerInvitation({ invitationId: pendingAction.invitation.id });
        setResult({ inviteUrl: res.inviteUrl, customerCode: pendingAction.invitation.customerCode, warning: res.warning, title: 'New invitation link' });
        toast.success('Invitation resent', res.message);
      } else {
        const res = await api.revokeCustomerInvitation({
          invitationId: pendingAction.invitation.id,
          reason: 'Revoked from the invitation dashboard',
        });
        toast.success('Invitation revoked', res.message);
      }
      setPendingAction(null);
    } catch (error) {
      toast.error('Action failed', getErrorMessage(error));
    } finally {
      setActing(false);
    }
  };

  const importRows = async (file: File) => {
    setImporting(true);
    setImportReport(null);
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, string>>(sheet, { defval: '' });
      const failures: { row: number; message: string }[] = [];
      let added = 0;
      for (let index = 0; index < rows.length; index += 1) {
        const row = rows[index];
        const get = (key: string) => String(row[key] ?? row[key.toLowerCase()] ?? '').trim();
        const project = projectOptions.find((p) => p.code.toLowerCase() === get('Project Code').toLowerCase() || p.name.toLowerCase() === get('Project').toLowerCase());
        const block = project
          ? blocks.find((b) => b.projectId === project.id && (b.code.toLowerCase() === get('Block Code').toLowerCase() || b.name.toLowerCase() === get('Block').toLowerCase()))
          : undefined;
        const basementIds = get('Basement Codes')
          ? get('Basement Codes')
              .split(/[,;]/)
              .map((code) => code.trim().toLowerCase())
              .filter(Boolean)
              .map((code) => basements.find((b) => b.blockId === block?.id && (b.code.toLowerCase() === code || b.name.toLowerCase() === code))?.id)
              .filter((id): id is string => Boolean(id))
          : [];
        if (!project || !block) {
          failures.push({ row: index + 2, message: 'Project or block not found' });
          continue;
        }
        try {
          await api.createCustomerInvitation({
            customerName: get('Full Name') || get('Name'),
            email: get('Email'),
            mobile: get('Mobile'),
            ...(get('Customer ID') ? { customerCode: get('Customer ID') } : {}),
            projectId: project.id,
            blockId: block.id,
            flatNumber: get('Flat'),
            basementIds,
            ...(get('BHK') ? { bhkType: get('BHK') } : {}),
            ...(get('Max Entitlement') ? { maxEntitlement: Number(get('Max Entitlement')) } : {}),
          });
          added += 1;
        } catch (error) {
          failures.push({ row: index + 2, message: getErrorMessage(error) });
        }
      }
      setImportReport({ added, failed: failures });
      toast.success('Import finished', `${added} invitation(s) created${failures.length ? `, ${failures.length} failed` : ''}.`);
    } catch (error) {
      toast.error('Could not read the file', getErrorMessage(error));
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Admin console"
        title="Customer invitations"
        description="Invite residents by email with a single-use secure link. The customer activates their own account; you never send a password."
        actions={
          <>
            <Button variant="outline" leftIcon={<FileUp className="h-4 w-4" />} onClick={() => setImportOpen(true)}>
              Bulk import
            </Button>
            <Button variant="outline" leftIcon={<Mail className="h-4 w-4" />} onClick={() => downloadText(`bmp-invitations-${new Date().toISOString().slice(0, 10)}.csv`, invitationCsv(filtered))} disabled={filtered.length === 0}>
              Export CSV
            </Button>
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
              Generate invitation
            </Button>
          </>
        }
      />

      {loadError ? (
        <div className="mb-4">
          <Alert tone="error" title="Could not load invitations">
            {loadError}
          </Alert>
        </div>
      ) : null}

      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by name, email, customer ID, project, block or flat…"
            aria-label="Search invitations"
            className="field-input pl-9"
          />
        </div>
        <select
          className="field-select sm:w-56"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value as 'all' | InvitationStatus)}
          aria-label="Filter by status"
        >
          <option value="all">All statuses</option>
          {STATUS_FILTERS.map((status) => (
            <option key={status} value={status}>
              {STATUS_META[status].label}
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-hidden rounded-2xl border border-ink/8 bg-white">
        {loading ? (
          <p className="px-5 py-12 text-center text-sm text-ink-400">Loading invitations…</p>
        ) : filtered.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={<Users className="h-5 w-5" />}
              title={invitations.length === 0 ? 'No invitations yet' : 'No matches'}
              description={
                invitations.length === 0
                  ? 'Generate an invitation for a resident and they will receive a secure activation link by email.'
                  : 'Try a different search or status filter.'
              }
              action={
                invitations.length === 0 ? (
                  <Button size="sm" onClick={openCreate}>
                    Generate the first invitation
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-[12.5px]">
              <thead className="border-b border-ink/8 bg-paper/30 text-[11px] font-bold uppercase tracking-[0.08em] text-ink-400">
                <tr>
                  <th className="px-5 py-3">Customer</th>
                  <th className="px-4 py-3">Customer ID</th>
                  <th className="px-4 py-3">Residence</th>
                  <th className="px-4 py-3">BHK / max</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Created / expires</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.id} className="border-b border-ink/6 last:border-0 hover:bg-paper/40">
                    <td className="px-5 py-3">
                      <p className="font-bold text-ink">{row.customerName}</p>
                      <p className="text-[11.5px] text-ink-400">{row.email}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11.5px] text-ink-600">{row.customerCode}</td>
                    <td className="px-4 py-3 text-ink-500">
                      <p>{row.projectName}</p>
                      <p className="text-[11.5px] text-ink-400">
                        {row.blockName} · Flat {row.flatNumber}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-ink-500">
                      {row.bhkType ?? '—'} <span className="text-ink-300">/</span> {row.maxEntitlement}
                    </td>
                    <td className="px-4 py-3">
                      <Badge className={STATUS_META[row.status]?.className}>{STATUS_META[row.status]?.label ?? row.status}</Badge>
                    </td>
                    <td className="px-4 py-3 text-[11.5px] text-ink-400">
                      <p>{formatDateTime(row.createdAt)}</p>
                      <p>expires {formatDateTime(row.expiresAt)}</p>
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex justify-end gap-1.5">
                        <Button size="sm" variant="ghost" onClick={() => setDetails(row)}>
                          Details
                        </Button>
                        {!['activated', 'completed', 'revoked'].includes(row.status) ? (
                          <>
                            <Button size="sm" variant="outline" onClick={() => setPendingAction({ type: 'resend', invitation: row })}>
                              Resend
                            </Button>
                            <Button size="sm" variant="ghost" className="text-red-600" onClick={() => setPendingAction({ type: 'revoke', invitation: row })}>
                              Revoke
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create invitation */}
      <Modal
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="Generate customer invitation"
        description="The customer receives a single-use activation link. Project, block, flat, BHK and entitlement are locked to what you enter here."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button loading={creating} leftIcon={<Send className="h-4 w-4" />} onClick={() => void create()}>
              Generate & send invitation
            </Button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Customer full name" htmlFor="inv-name" required>
            <input id="inv-name" className="field-input" value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} placeholder="e.g. Rahul Sharma" />
          </Field>
          <Field label="Email address" htmlFor="inv-email" required>
            <input id="inv-email" type="email" className="field-input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="resident@example.com" />
          </Field>
          <Field label="Mobile number" htmlFor="inv-mobile" required>
            <input id="inv-mobile" className="field-input" value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} placeholder="+91 98765 43210" />
          </Field>
          <Field label="Customer ID (optional)" htmlFor="inv-code" hint="Leave blank to auto-generate BMP-C-0001">
            <input id="inv-code" className="field-input font-mono uppercase" value={form.customerCode} onChange={(e) => setForm({ ...form, customerCode: e.target.value.toUpperCase() })} placeholder="BMP-C-0042" />
          </Field>
          <Field label="Project" htmlFor="inv-project" required>
            <select
              id="inv-project"
              className="field-select"
              value={form.projectId}
              onChange={(e) => {
                const project = projectOptions.find((p) => p.id === e.target.value);
                const block = blocks.find((b) => b.projectId === project?.id && b.status === 'active');
                setForm({ ...form, projectId: e.target.value, blockId: block?.id ?? '', basementIds: [] });
              }}
            >
              <option value="">{catalogLoading ? 'Loading…' : 'Select a project'}</option>
              {projectOptions.map((project: ProjectDoc) => (
                <option key={project.id} value={project.id}>
                  {project.name} ({project.code})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Block" htmlFor="inv-block" required>
            <select
              id="inv-block"
              className="field-select"
              value={form.blockId}
              onChange={(e) => setForm({ ...form, blockId: e.target.value, basementIds: [] })}
            >
              <option value="">Select a block</option>
              {blockOptions.map((block: BlockDoc) => (
                <option key={block.id} value={block.id}>
                  {block.name} ({block.code})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Flat / unit number" htmlFor="inv-flat" required>
            <input id="inv-flat" className="field-input" value={form.flatNumber} onChange={(e) => setForm({ ...form, flatNumber: e.target.value })} placeholder="A-1204" />
          </Field>
          <Field label="Apartment configuration" htmlFor="inv-bhk">
            <select id="inv-bhk" className="field-select" value={form.bhkType} onChange={(e) => setForm({ ...form, bhkType: e.target.value })}>
              <option value="">Not set</option>
              {BHK_OPTIONS.map((bhk) => (
                <option key={bhk} value={bhk}>
                  {bhk}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Maximum entitlement override" htmlFor="inv-max" hint="Optional. Defaults to the project BHK policy.">
            <input id="inv-max" type="number" min={0} max={10} className="field-input" value={form.maxEntitlement} onChange={(e) => setForm({ ...form, maxEntitlement: e.target.value })} placeholder="e.g. 3" />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Eligible basements" htmlFor="inv-basements" hint="Leave empty to allow the whole block.">
              <div id="inv-basements" className="flex flex-wrap gap-1.5 rounded-xl border border-ink/12 bg-white p-2.5">
                {basementOptions.length === 0 ? (
                  <span className="text-[12px] text-ink-300">Select a block first.</span>
                ) : (
                  basementOptions.map((basement: BasementDoc) => {
                    const checked = form.basementIds.includes(basement.id);
                    return (
                      <label key={basement.id} className={cn('inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 text-[11.5px] font-semibold', checked ? 'border-brand-300 bg-brand-50 text-brand-900' : 'border-ink/10 text-ink-400')}>
                        <input
                          type="checkbox"
                          className="h-3.5 w-3.5 accent-[#0e9fa1]"
                          checked={checked}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              basementIds: e.target.checked
                                ? [...form.basementIds, basement.id]
                                : form.basementIds.filter((id) => id !== basement.id),
                            })
                          }
                        />
                        {basement.name}
                      </label>
                    );
                  })
                )}
              </div>
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field label="Notes (optional)" htmlFor="inv-notes">
              <textarea id="inv-notes" rows={2} className="field-textarea" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Internal note for this invitation" />
            </Field>
          </div>
          {formError ? (
            <div className="sm:col-span-2">
              <Alert tone="error" title="Invitation not created">
                {formError}
              </Alert>
            </div>
          ) : null}
        </div>
      </Modal>

      {/* Secure link result */}
      <Modal
        open={Boolean(result)}
        onOpenChange={(open) => {
          if (!open) setResult(null);
        }}
        title={result?.title ?? 'Invitation link'}
        description="This link is shown once and is single-use. Share it only with the customer."
        footer={
          <>
            <Button variant="ghost" onClick={() => setResult(null)}>
              Done
            </Button>
            <Button leftIcon={<Copy className="h-4 w-4" />} onClick={() => result && void copy(result.inviteUrl)}>
              Copy link
            </Button>
          </>
        }
      >
        {result ? (
          <div className="space-y-3">
            {result.warning ? (
              <Alert tone="warning" title="Email not delivered">
                {result.warning}
              </Alert>
            ) : (
              <Alert tone="success" title="Invitation email sent">
                {result.customerCode} can activate their account from the email.
              </Alert>
            )}
            <div className="break-all rounded-xl border border-ink/10 bg-paper p-3 font-mono text-[12px] text-ink-600">{result.inviteUrl}</div>
          </div>
        ) : null}
      </Modal>

      {/* Resend / revoke confirmation */}
      <ConfirmDialog
        open={Boolean(pendingAction)}
        onOpenChange={(open) => {
          if (!open) setPendingAction(null);
        }}
        title={
          pendingAction?.type === 'resend'
            ? `Generate a new link for ${pendingAction.invitation.customerName}?`
            : `Revoke the invitation for ${pendingAction?.invitation.customerName ?? ''}?`
        }
        description={
          pendingAction?.type === 'resend'
            ? 'The previous link becomes invalid immediately and a fresh single-use link is emailed.'
            : 'The invitation link will stop working. The customer can still be invited again later.'
        }
        confirmLabel={pendingAction?.type === 'resend' ? 'Resend invitation' : 'Revoke invitation'}
        tone={pendingAction?.type === 'revoke' ? 'danger' : 'primary'}
        loading={acting}
        onConfirm={() => void act()}
      />

      {/* Details */}
      <Modal
        open={Boolean(details)}
        onOpenChange={(open) => {
          if (!open) setDetails(null);
        }}
        title={details ? `${details.customerName} · ${details.customerCode}` : 'Invitation'}
        size="lg"
        footer={
          <Button variant="ghost" onClick={() => setDetails(null)}>
            Close
          </Button>
        }
      >
        {details ? (
          <div className="space-y-4">
            <div className="grid gap-x-4 gap-y-2 text-[12.5px] sm:grid-cols-2">
              {[
                ['Email', details.email],
                ['Mobile', details.mobile],
                ['Project', details.projectName],
                ['Block', details.blockName],
                ['Flat', details.flatNumber],
                ['BHK', details.bhkType ?? 'Not set'],
                ['Max entitlement', String(details.maxEntitlement)],
                ['Eligible basements', details.basementNames.join(', ') || 'All'],
                ['Status', STATUS_META[details.status]?.label ?? details.status],
                ['Created by', details.createdByName],
                ['Created', formatDateTime(details.createdAt)],
                ['Expires', formatDateTime(details.expiresAt)],
                ['Activated', details.activatedAt ? formatDateTime(details.activatedAt) : 'Not yet'],
                ['Customer account', details.userId ?? 'Not created'],
              ].map(([label, value]) => (
                <div key={label}>
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-ink-300">{label}</p>
                  <p className="font-semibold text-ink-700">{value}</p>
                </div>
              ))}
            </div>
            {details.notes ? <p className="rounded-xl bg-paper p-3 text-[12.5px] text-ink-500">{details.notes}</p> : null}
            <div>
              <p className="mb-1 text-[12px] font-bold text-ink">Email delivery history</p>
              {details.emailLogs.length === 0 ? (
                <p className="text-[12px] text-ink-300">No emails recorded yet.</p>
              ) : (
                <ul className="space-y-1.5">
                  {details.emailLogs.map((log, index) => (
                    <li key={index} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-ink/8 px-3 py-2 text-[11.5px]">
                      <span className="font-mono text-ink-500">{formatDateTime(log.at)}</span>
                      <span className="text-ink-400">{log.to}</span>
                      <Badge className={log.status === 'sent' ? 'border-leaf-200 bg-leaf-50 text-leaf-800' : 'border-red-200 bg-red-50 text-red-700'}>
                        {log.status} · {log.provider}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Bulk import */}
      <Modal
        open={importOpen}
        onOpenChange={setImportOpen}
        title="Bulk import invitations"
        description="Upload an Excel or CSV file. Required columns: Full Name, Email, Mobile, Project Code, Block Code, Flat. Optional: Customer ID, Basement Codes, BHK, Max Entitlement."
        footer={
          <>
            <Button variant="ghost" onClick={() => setImportOpen(false)}>
              Close
            </Button>
            <Button loading={importing} leftIcon={<FileUp className="h-4 w-4" />} onClick={() => fileRef.current?.click()}>
              Choose file & import
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void importRows(file);
            }}
          />
          <div className="rounded-xl border border-dashed border-ink/15 bg-paper/60 p-5 text-center text-[12.5px] text-ink-400">
            <FileUp className="mx-auto mb-2 h-6 w-6 text-ink-300" />
            CSV or Excel, first sheet. Each valid row creates and emails one invitation.
          </div>
          {importReport ? (
            <div className="space-y-2">
              <Alert tone={importReport.failed.length ? 'warning' : 'success'} title="Import finished">
                {importReport.added} invitation(s) created{importReport.failed.length ? `, ${importReport.failed.length} row(s) failed.` : '.'}
              </Alert>
              {importReport.failed.length ? (
                <ul className="max-h-40 space-y-1 overflow-y-auto text-[11.5px] text-red-700">
                  {importReport.failed.map((failure) => (
                    <li key={failure.row}>
                      Row {failure.row}: {failure.message}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>
      </Modal>

      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-ink/8 bg-white p-4 text-[12px] text-ink-400">
        <RefreshCw className="h-4 w-4 text-brand-600" />
        Invitation links are single-use, hashed at rest and expire automatically. Resending creates a new link.
        <Trash2 className="ml-2 h-4 w-4 text-ink-300" />
        Revoked links stop working immediately.
      </div>
    </div>
  );
}
