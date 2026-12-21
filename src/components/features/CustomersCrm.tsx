import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CalendarDays,
  Download,
  FileCheck2,
  FileText,
  FolderOpen,
  Lock,
  Mail,
  Phone,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  UserRound,
  UserX,
  Users,
} from 'lucide-react';
import { BookingStatusPill, RolePill } from '@/components/StatusPills';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Dialog';
import {
  Alert,
  Avatar,
  EmptyState,
  Field,
  ListSkeleton,
  PageHeader,
  StatCard,
} from '@/components/ui/primitives';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useSettings } from '@/hooks/useAdminData';
import { useAllBookings } from '@/hooks/useBookings';
import { useStaffCatalog } from '@/hooks/useCatalog';
import { useUserDocuments } from '@/hooks/useDocuments';
import { useCustomers } from '@/hooks/useUsers';
import { api } from '@/lib/api';
import { downloadDocumentFile } from '@/lib/documents';
import { BHK_OPTIONS, computeEntitlement } from '@/lib/eligibility';
import {
  ALLOWED_UPLOAD_MIME,
  MAX_UPLOAD_BYTES,
  cn,
  fileToBase64,
  formatBytes,
  formatDateTime,
  getErrorMessage,
} from '@/lib/utils';
import { isCustomerCode, isMobile } from '@/lib/validation';
import type { BlockDoc, DocumentDoc, ProjectDoc, UserDoc } from '@/types';

type CustomerAction = 'disable' | 'enable' | 'delete';
type StatusFilter = 'all' | 'active' | 'disabled';

export function CustomerStatusPill({ status }: { status: UserDoc['status'] }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11.5px] font-semibold leading-none',
        status === 'active'
          ? 'border-leaf-200 bg-leaf-50 text-leaf-800'
          : 'border-red-200 bg-red-50 text-red-700',
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', status === 'active' ? 'bg-leaf-500' : 'bg-red-500')} aria-hidden />
      {status === 'active' ? 'Active' : 'Disabled'}
    </span>
  );
}

export function DocumentStatusBadge({ status }: { status: DocumentDoc['status'] }) {
  const styles: Record<DocumentDoc['status'], string> = {
    active: 'border-leaf-200 bg-leaf-50 text-leaf-800',
    superseded: 'border-sun-200 bg-sun-50 text-sun-800',
    revoked: 'border-red-200 bg-red-50 text-red-700',
  };
  const labels: Record<DocumentDoc['status'], string> = {
    active: 'Active',
    superseded: 'Superseded',
    revoked: 'Revoked',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide leading-none',
        styles[status],
      )}
    >
      {labels[status]}
    </span>
  );
}

export function CustomersCrm({ scope }: { scope: 'admin' | 'editor' }) {
  const { role, hasPerm } = useAuth();
  const { settings } = useSettings(true);
  const { customers, loading, error } = useCustomers(true);
  const { projects, blocks } = useStaffCatalog(true);
  const toast = useToast();

  const canEditProfile = hasPerm('users.manageCustomers');
  const canChangeStatus = role === 'admin' || role === 'developer';
  const canDelete = role === 'admin' || role === 'developer';
  const uploadsEnabledBySetting = role !== 'editor' || settings.permissions.editorCanUploadDocuments;
  const canUploadDocs = hasPerm('documents.upload') && uploadsEnabledBySetting;

  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<{ type: CustomerAction; customer: UserDoc } | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const selectedCustomer = selectedCustomerId ? customers.find((c) => c.uid === selectedCustomerId) ?? null : null;

  useEffect(() => {
    if (selectedCustomerId && !selectedCustomer && !loading) setSelectedCustomerId(null);
  }, [selectedCustomerId, selectedCustomer, loading]);

  const stats = useMemo(() => {
    const active = customers.filter((c) => c.status === 'active').length;
    const disabled = customers.length - active;
    const activeRequests = customers.reduce((sum, c) => sum + (c.activeBookingCount ?? 0), 0);
    return { total: customers.length, active, disabled, activeRequests };
  }, [customers]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (projectFilter !== 'all' && c.projectId !== projectFilter) return false;
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (needle) {
        const hay = `${c.fullName} ${c.email} ${c.mobile} ${c.customerCode ?? ''} ${c.flatNumber ?? ''} ${c.blockName ?? ''}`
          .toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [customers, search, projectFilter, statusFilter]);

  const filtersActive = search.trim() !== '' || projectFilter !== 'all' || statusFilter !== 'all';

  const requestAction = (type: CustomerAction, customer: UserDoc) => {
    setActionReason('');
    setPendingAction({ type, customer });
  };

  const handleConfirmAction = async () => {
    if (!pendingAction) return;
    const { type, customer } = pendingAction;
    setActionBusy(true);
    try {
      if (type === 'delete') {
        const res = await api.deleteUser({ userId: customer.uid });
        toast.success('Customer account deleted', res.message);
        setPendingAction(null);
        setSelectedCustomerId(null);
      } else if (type === 'disable') {
        const reason = actionReason.trim();
        const res = await api.updateUser({
          userId: customer.uid,
          status: 'disabled',
          ...(reason ? { reason } : {}),
        });
        toast.success('Customer account disabled', res.message);
        setPendingAction(null);
      } else {
        const res = await api.updateUser({ userId: customer.uid, status: 'active' });
        toast.success('Customer account re-enabled', res.message);
        setPendingAction(null);
      }
    } catch (err) {
      toast.error('Action could not be completed', getErrorMessage(err));
    } finally {
      setActionBusy(false);
    }
  };

  const actionCopy: Record<CustomerAction, { title: string; description: string; confirm: string; tone: 'danger' | 'success' }> = {
    disable: {
      title: pendingAction ? `Disable ${pendingAction.customer.fullName}’s account?` : 'Disable customer account',
      description:
        'The resident will be signed out and blocked from signing in until an Admin or Developer re-enables the account. Their booking history and documents are kept.',
      confirm: 'Disable account',
      tone: 'danger',
    },
    enable: {
      title: pendingAction ? `Re-enable ${pendingAction.customer.fullName}’s account?` : 'Re-enable customer account',
      description: 'The resident will be able to sign in to the portal again with their existing password and see their requests and documents.',
      confirm: 'Re-enable account',
      tone: 'success',
    },
    delete: {
      title: pendingAction ? `Delete ${pendingAction.customer.fullName}’s account?` : 'Delete customer account',
      description:
        'This permanently removes the resident’s sign-in account and profile. Customers with active booking or allocation records cannot be deleted — cancel or resolve those first.',
      confirm: 'Delete permanently',
      tone: 'danger',
    },
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={scope === 'editor' ? 'Editor workspace' : 'Residents & CRM'}
        title="Customers"
        description="Every resident registered to a project. Update contact details, correct project or block assignments, share documents and manage account access."
      />

      {error ? (
        <Alert tone="error" title="Could not load customers">
          {error}
        </Alert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Registered customers" value={stats.total} hint="Resident accounts across all projects" icon={<Users />} tone="sky" loading={loading} />
        <StatCard label="Active accounts" value={stats.active} hint="Residents who can sign in right now" icon={<UserCheck />} tone="leaf" loading={loading} />
        <StatCard label="Disabled accounts" value={stats.disabled} hint="Access blocked by staff" icon={<UserX />} tone="rose" loading={loading} />
        <StatCard label="Active parking requests" value={stats.activeRequests} hint="Submitted or under review, awaiting a decision" icon={<FolderOpen />} tone="sun" loading={loading} />
      </div>

      <section className="card overflow-hidden">
        {/* Toolbar */}
        <div className="flex flex-col gap-3 border-b border-ink/8 bg-paper/35 px-4 py-4 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" aria-hidden />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, mobile, customer ID or flat…"
              aria-label="Search customers"
              className="h-10 w-full rounded-xl border border-ink/10 bg-white pl-9 pr-3 text-[13px] text-ink placeholder:text-ink-300 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              aria-label="Filter by project"
              className="field-select h-10 w-auto min-w-[160px] text-[13px]"
            >
              <option value="all">All projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              aria-label="Filter by account status"
              className="field-select h-10 w-auto min-w-[136px] text-[13px]"
            >
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="disabled">Disabled</option>
            </select>
            {filtersActive ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearch('');
                  setProjectFilter('all');
                  setStatusFilter('all');
                }}
              >
                Clear filters
              </Button>
            ) : null}
          </div>
        </div>

        {loading && customers.length === 0 ? (
          <div className="p-5">
            <ListSkeleton rows={5} />
          </div>
        ) : customers.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={<Users className="h-5.5 w-5.5" />}
              title="No customers have registered yet"
              description="Residents who complete registration from the sign-up page will appear here automatically. Share your project’s registration link to get started."
            />
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-semibold text-ink">No customers match these filters</p>
            <p className="mt-1 text-sm text-ink-400">Try a different search term or clear the project and status filters.</p>
            <button
              type="button"
              className="mt-4 text-sm font-semibold text-brand-700 underline-offset-4 hover:underline"
              onClick={() => {
                setSearch('');
                setProjectFilter('all');
                setStatusFilter('all');
              }}
            >
              Reset filters
            </button>
          </div>
        ) : (
          <>
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full min-w-[980px] text-left text-[13px]">
                <thead className="border-b border-ink/8 bg-paper/30 text-[11px] font-bold uppercase tracking-[0.08em] text-ink-400">
                  <tr>
                    <th className="px-5 py-3">Customer</th>
                    <th className="px-4 py-3">Customer ID</th>
                    <th className="px-4 py-3">Contact</th>
                    <th className="px-4 py-3">Residence</th>
                    <th className="px-4 py-3">Requests</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink/6">
                  {filtered.map((customer) => (
                    <tr key={customer.uid} className="bg-white/60 transition-colors hover:bg-paper/45">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <Avatar name={customer.fullName} tone={customer.status === 'active' ? 'brand' : 'soft'} className="h-9 w-9" />
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => setSelectedCustomerId(customer.uid)}
                              className="block max-w-[210px] truncate text-left text-[13.5px] font-bold text-ink underline-offset-4 hover:text-brand-700 hover:underline"
                            >
                              {customer.fullName}
                            </button>
                            <p className="max-w-[210px] truncate text-[12px] text-ink-400">{customer.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[12px] font-semibold text-ink-500">{customer.customerCode ?? '—'}</td>
                      <td className="px-4 py-3.5">
                        <p className="font-mono text-[12px] text-ink-600">{customer.mobile}</p>
                        <p className="mt-0.5 text-[11.5px] text-ink-400">Joined {formatDateTime(customer.createdAt, false)}</p>
                      </td>
                      <td className="max-w-[220px] px-4 py-3.5">
                        <p className="truncate text-[12.5px] font-semibold text-ink">{customer.projectName ?? 'Not assigned'}</p>
                        <p className="truncate text-[11.5px] text-ink-400">
                          {[customer.blockName, customer.flatNumber ? `Flat ${customer.flatNumber}` : null].filter(Boolean).join(' · ') || '—'}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        {(customer.activeBookingCount ?? 0) > 0 ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-ink-200 bg-sky-ink-50 px-2.5 py-1 text-[11.5px] font-semibold text-sky-ink-800">
                            {customer.activeBookingCount} active
                          </span>
                        ) : (
                          <span className="text-[12px] text-ink-300">None</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <CustomerStatusPill status={customer.status} />
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <Button size="sm" variant="outline" onClick={() => setSelectedCustomerId(customer.uid)} leftIcon={<UserRound className="h-3.5 w-3.5" />}>
                          Manage
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink/8 bg-paper/30 px-5 py-3 text-[12px] text-ink-400">
              <span>
                Showing <span className="font-semibold text-ink-600">{filtered.length}</span> of {customers.length} customers
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> Customer data is only visible to staff accounts
              </span>
            </div>
          </>
        )}
      </section>

      {/* Detail modal */}
      {selectedCustomer ? (
        <CustomerDetailModal
          key={selectedCustomer.uid}
          customer={selectedCustomer}
          scope={scope}
          projects={projects}
          blocks={blocks}
          canEditProfile={canEditProfile}
          canChangeStatus={canChangeStatus}
          canDelete={canDelete}
          canUploadDocs={canUploadDocs}
          uploadsSwitchedOff={role === 'editor' && !uploadsEnabledBySetting}
          onClose={() => setSelectedCustomerId(null)}
          onRequestAction={(type) => requestAction(type, selectedCustomer)}
          onSaved={(title, message) => toast.success(title, message)}
        />
      ) : null}

      {/* Confirm action (status / delete) */}
      <ConfirmDialog
        open={Boolean(pendingAction)}
        onOpenChange={(next) => {
          if (!actionBusy && !next) setPendingAction(null);
        }}
        title={pendingAction ? actionCopy[pendingAction.type].title : ''}
        description={pendingAction ? actionCopy[pendingAction.type].description : undefined}
        confirmLabel={pendingAction ? actionCopy[pendingAction.type].confirm : 'Confirm'}
        tone={pendingAction ? actionCopy[pendingAction.type].tone : 'primary'}
        loading={actionBusy}
        onConfirm={() => void handleConfirmAction()}
      >
        {pendingAction ? (
          <div className="space-y-3">
            <dl className="space-y-2 rounded-xl border border-ink/8 bg-paper/50 p-3.5 text-[12.5px]">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-400">Customer</dt>
                <dd className="text-right font-semibold text-ink">
                  {pendingAction.customer.fullName}
                  <span className="block text-[11.5px] font-normal text-ink-400">{pendingAction.customer.email}</span>
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-400">Active requests</dt>
                <dd className="font-semibold text-ink">{pendingAction.customer.activeBookingCount ?? 0}</dd>
              </div>
              {pendingAction.type === 'delete' && (pendingAction.customer.activeBookingCount ?? 0) > 0 ? (
                <p className="rounded-lg bg-red-50 px-3 py-2 text-[12px] leading-relaxed text-red-700">
                  This customer still has active requests. The server will refuse deletion until they are approved, rejected or cancelled.
                </p>
              ) : null}
            </dl>
            {pendingAction.type === 'disable' ? (
              <Field label="Reason for disabling" htmlFor="disable-reason" hint="Optional, up to 200 characters. Stored on the profile and shown in the audit log.">
                <textarea
                  id="disable-reason"
                  value={actionReason}
                  onChange={(e) => setActionReason(e.target.value)}
                  className="field-textarea min-h-[76px]"
                  placeholder="e.g. Duplicate registration — correct account issued"
                  maxLength={200}
                  disabled={actionBusy}
                />
              </Field>
            ) : null}
          </div>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}

// ── Customer detail modal ────────────────────────────────────────────────────

interface CustomerDetailModalProps {
  customer: UserDoc;
  scope: 'admin' | 'editor';
  projects: ProjectDoc[];
  blocks: BlockDoc[];
  canEditProfile: boolean;
  canChangeStatus: boolean;
  canDelete: boolean;
  canUploadDocs: boolean;
  uploadsSwitchedOff: boolean;
  onClose: () => void;
  onRequestAction: (type: CustomerAction) => void;
  onSaved: (title: string, message: string) => void;
}

function CustomerDetailModal({
  customer,
  scope,
  projects,
  blocks,
  canEditProfile,
  canChangeStatus,
  canDelete,
  canUploadDocs,
  uploadsSwitchedOff,
  onClose,
  onRequestAction,
  onSaved,
}: CustomerDetailModalProps) {
  const toast = useToast();
  const { documents, loading: docsLoading } = useUserDocuments(customer.uid);
  const { bookings, loading: bookingsLoading } = useAllBookings(true);

  // ── Profile form ──────────────────────────────────────────────────────────
  const [fullName, setFullName] = useState(customer.fullName);
  const [mobile, setMobile] = useState(customer.mobile);
  const [customerCode, setCustomerCode] = useState(customer.customerCode ?? '');
  const [flatNumber, setFlatNumber] = useState(customer.flatNumber ?? '');
  const [bhkType, setBhkType] = useState(customer.bhkType ?? '');
  const [projectId, setProjectId] = useState(customer.projectId ?? '');
  const [blockId, setBlockId] = useState(customer.blockId ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // ── Upload form ───────────────────────────────────────────────────────────
  const [docLabel, setDocLabel] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadInputKey, setUploadInputKey] = useState(0);

  const projectBlocks = useMemo(() => blocks.filter((b) => b.projectId === projectId), [blocks, projectId]);

  const cleanCode = customerCode.trim().toUpperCase();
  const cleanName = fullName.trim();
  const cleanMobile = mobile.trim();
  const cleanFlat = flatNumber.trim();
  const orgChanged = projectId !== (customer.projectId ?? '') || blockId !== (customer.blockId ?? '');
  const dirty =
    cleanName !== customer.fullName ||
    cleanMobile !== customer.mobile ||
    cleanCode !== (customer.customerCode ?? '') ||
    cleanFlat !== (customer.flatNumber ?? '') ||
    bhkType !== (customer.bhkType ?? '') ||
    orgChanged;

  const currentProject = projects.find((entry) => entry.id === (projectId || customer.projectId));
  const entitlement = computeEntitlement(
    {
      bhkType: bhkType || null,
      allocatedSlotCount: customer.allocatedSlotCount,
      activeBookingCount: customer.activeBookingCount,
    },
    currentProject?.parkingPolicy?.bhkEntitlements ?? null,
  );

  const customerBookings = useMemo(
    () => bookings.filter((b) => b.userId === customer.uid),
    [bookings, customer.uid],
  );

  const handleProjectChange = (nextProjectId: string) => {
    setProjectId(nextProjectId);
    const nextBlocks = blocks.filter((b) => b.projectId === nextProjectId && b.status === 'active');
    setBlockId(nextBlocks[0]?.id ?? '');
  };

  const handleProfileSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canEditProfile || !dirty) return;
    const next: Record<string, string> = {};
    if (cleanName.length < 2 || cleanName.length > 80) next.fullName = 'Full name must be 2–80 characters.';
    if (!isMobile(cleanMobile)) next.mobile = 'Enter a valid mobile number with country code if applicable.';
    if (cleanCode && !isCustomerCode(cleanCode)) {
      next.customerCode = 'Customer ID may use letters, numbers, hyphens or slashes (2–30 characters).';
    }
    if (cleanFlat.length > 20) next.flatNumber = 'Flat / unit number must be 20 characters or fewer.';
    if (orgChanged && (!projectId || !blockId)) next.blockId = 'Choose both a project and a block.';
    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    try {
      const payload: Record<string, unknown> = { userId: customer.uid };
      if (cleanName !== customer.fullName) payload.fullName = cleanName;
      if (cleanMobile !== customer.mobile) payload.mobile = cleanMobile;
      if (cleanCode !== (customer.customerCode ?? '')) payload.customerCode = cleanCode || null;
      if (cleanFlat !== (customer.flatNumber ?? '')) payload.flatNumber = cleanFlat || null;
      if (bhkType !== (customer.bhkType ?? '')) payload.bhkType = bhkType || null;
      if (orgChanged) {
        payload.projectId = projectId;
        payload.blockId = blockId;
      }
      const res = await api.updateUser(payload);
      onSaved('Customer updated', res.message);
    } catch (err) {
      const message = getErrorMessage(err, 'Could not update this customer.');
      setFormError(message);
      toast.error('Customer not updated', message);
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = async (doc: DocumentDoc) => {
    setDownloadingId(doc.id);
    try {
      await downloadDocumentFile(doc.id);
      toast.success('Download started', doc.fileName);
    } catch (err) {
      toast.error('Download failed', getErrorMessage(err));
    } finally {
      setDownloadingId(null);
    }
  };

  const handleUpload = async (event: FormEvent) => {
    event.preventDefault();
    if (!canUploadDocs) return;
    setUploadError(null);
    const label = docLabel.trim();
    if (label.length < 2 || label.length > 80) {
      setUploadError('Give the document a short label (2–80 characters), e.g. “KYC — Aadhaar” or “Possession letter”.');
      return;
    }
    if (!docFile) {
      setUploadError('Choose a PDF or image file to upload.');
      return;
    }
    if (!ALLOWED_UPLOAD_MIME.includes(docFile.type)) {
      setUploadError('Only PDF, JPG, PNG or WEBP files can be uploaded.');
      return;
    }
    if (docFile.size === 0) {
      setUploadError('The selected file is empty.');
      return;
    }
    if (docFile.size > MAX_UPLOAD_BYTES) {
      setUploadError(`The file must be ${formatBytes(MAX_UPLOAD_BYTES)} or smaller.`);
      return;
    }
    setUploading(true);
    try {
      const base64 = await fileToBase64(docFile);
      const res = await api.uploadCustomerDocument({
        userId: customer.uid,
        label,
        fileName: docFile.name,
        contentType: docFile.type,
        base64,
      });
      toast.success('Document shared', res.message);
      setDocLabel('');
      setDocFile(null);
      setUploadInputKey((k) => k + 1);
    } catch (err) {
      const message = getErrorMessage(err, 'Could not upload the document.');
      setUploadError(message);
      toast.error('Upload failed', message);
    } finally {
      setUploading(false);
    }
  };

  const activeBlocks = projectBlocks.filter((b) => b.status === 'active' || b.id === customer.blockId);

  return (
    <Modal
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={customer.fullName}
      description={
        <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>{customer.email}</span>
          <span className="text-ink-300">·</span>
          <span className="font-mono text-[11.5px]">{customer.customerCode ?? 'No customer ID'}</span>
        </span>
      }
      size="2xl"
      footer={
        <Button variant="dark" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-5">
        {/* Header strip */}
        <div className="flex flex-col gap-3 rounded-2xl border border-ink/8 bg-paper/45 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar name={customer.fullName} tone={customer.status === 'active' ? 'brand' : 'soft'} className="h-12 w-12 rounded-2xl text-sm" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-[15px] font-bold text-ink">{customer.fullName}</p>
                <RolePill role={customer.role} />
                <CustomerStatusPill status={customer.status} />
              </div>
              <p className="mt-1 text-[12.5px] text-ink-400">
                {customer.projectName ? `${customer.projectName}${customer.blockName ? ` · ${customer.blockName}` : ''}${customer.flatNumber ? ` · Flat ${customer.flatNumber}` : ''}` : 'No project assigned yet'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-ink/10 bg-white px-3 py-1.5 text-[11.5px] font-semibold text-ink-500">
              <CalendarDays className="h-3.5 w-3.5" aria-hidden /> Joined {formatDateTime(customer.createdAt, false)}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-ink/10 bg-white px-3 py-1.5 text-[11.5px] font-semibold text-ink-500">
              <FolderOpen className="h-3.5 w-3.5" aria-hidden /> {customer.activeBookingCount ?? 0} active request{(customer.activeBookingCount ?? 0) === 1 ? '' : 's'}
            </span>
          </div>
        </div>

        {customer.status === 'disabled' ? (
          <Alert tone="warning" title="This account is disabled">
            {customer.disabledReason ? `Reason: ${customer.disabledReason}. ` : ''}The resident cannot sign in until an Admin or Developer re-enables the account.
          </Alert>
        ) : null}

        <div className="grid gap-5 lg:grid-cols-[1.08fr_0.92fr]">
          {/* Profile form */}
          <section className="rounded-2xl border border-ink/8 bg-white p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <UserRound className="h-4.5 w-4.5 text-brand-600" aria-hidden />
              <h3 className="font-display text-[16px] font-bold tracking-tight text-ink">Customer profile</h3>
              {!canEditProfile ? (
                <span className="ml-auto inline-flex items-center gap-1 text-[11.5px] font-semibold text-ink-400">
                  <Lock className="h-3.5 w-3.5" aria-hidden /> Read-only
                </span>
              ) : null}
            </div>
            <form onSubmit={(e) => void handleProfileSubmit(e)} noValidate className="mt-4 space-y-3.5">
              {formError ? (
                <Alert tone="error" title="Profile not saved">
                  {formError}
                </Alert>
              ) : null}
              <div className="grid gap-3.5 sm:grid-cols-2">
                <Field label="Full name" htmlFor="cust-name" error={errors.fullName} required>
                  <input
                    id="cust-name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="field-input h-10 text-[13.5px]"
                    disabled={!canEditProfile || saving}
                    autoComplete="off"
                  />
                </Field>
                <Field label="Customer ID / CRM code" htmlFor="cust-code" error={errors.customerCode} hint="Letters, numbers, - or /">
                  <input
                    id="cust-code"
                    value={customerCode}
                    onChange={(e) => setCustomerCode(e.target.value.toUpperCase())}
                    className="field-input h-10 font-mono text-[13px] uppercase"
                    placeholder="e.g. BMP-C-0042"
                    maxLength={30}
                    disabled={!canEditProfile || saving}
                    autoComplete="off"
                  />
                </Field>
                <Field label="Mobile number" htmlFor="cust-mobile" error={errors.mobile} required>
                  <input
                    id="cust-mobile"
                    type="tel"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    className="field-input h-10 text-[13.5px]"
                    disabled={!canEditProfile || saving}
                    autoComplete="off"
                  />
                </Field>
                <Field label="Flat / unit number" htmlFor="cust-flat" error={errors.flatNumber}>
                  <input
                    id="cust-flat"
                    value={flatNumber}
                    onChange={(e) => setFlatNumber(e.target.value)}
                    className="field-input h-10 text-[13.5px]"
                    placeholder="e.g. B-1204"
                    maxLength={20}
                    disabled={!canEditProfile || saving}
                    autoComplete="off"
                  />
                </Field>
                <Field
                  label="Apartment configuration (BHK)"
                  htmlFor="cust-bhk"
                  hint={`Max ${entitlement.max ?? '—'} · allocated ${entitlement.allocated} · pending ${entitlement.pending} · remaining ${entitlement.remaining ?? '—'}`}
                >
                  <select
                    id="cust-bhk"
                    value={bhkType}
                    onChange={(e) => setBhkType(e.target.value)}
                    className="field-select h-10 text-[13.5px]"
                    disabled={!canEditProfile || saving}
                  >
                    <option value="">Not set</option>
                    {BHK_OPTIONS.map((bhk) => (
                      <option key={bhk} value={bhk}>
                        {bhk}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Project" htmlFor="cust-project" error={errors.projectId}>
                  <select
                    id="cust-project"
                    value={projectId}
                    onChange={(e) => handleProjectChange(e.target.value)}
                    className="field-select h-10 text-[13.5px]"
                    disabled={!canEditProfile || saving}
                  >
                    <option value="">Not assigned</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id} disabled={p.status !== 'active' && p.id !== customer.projectId}>
                        {p.name} ({p.code}){p.status !== 'active' ? ' · inactive' : ''}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Block / tower" htmlFor="cust-block" error={errors.blockId}>
                  <select
                    id="cust-block"
                    value={blockId}
                    onChange={(e) => setBlockId(e.target.value)}
                    className="field-select h-10 text-[13.5px]"
                    disabled={!canEditProfile || saving || !projectId}
                  >
                    <option value="">Select block…</option>
                    {activeBlocks.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.code})
                      </option>
                    ))}
                  </select>
                </Field>
              </div>

              <div className="flex flex-col gap-2 rounded-xl bg-paper px-3.5 py-2.5 text-[12px] leading-relaxed text-ink-500 sm:flex-row sm:items-center sm:justify-between">
                <span>
                  <Mail className="mr-1 inline h-3.5 w-3.5 -translate-y-px text-ink-400" aria-hidden />
                  {customer.email}
                  <span className="mx-1.5 text-ink-300">·</span>
                  <Phone className="mr-1 inline h-3.5 w-3.5 -translate-y-px text-ink-400" aria-hidden />
                  Sign-in email cannot be changed here.
                </span>
              </div>

              {canEditProfile ? (
                <div className="flex items-center justify-between gap-3 pt-0.5">
                  <p className="text-[12px] text-ink-400">{dirty ? 'You have unsaved changes.' : 'All changes saved.'}</p>
                  <Button type="submit" size="sm" loading={saving} disabled={!dirty} leftIcon={<Save className="h-3.5 w-3.5" />}>
                    Save changes
                  </Button>
                </div>
              ) : (
                <p className="text-[12px] text-ink-400">You do not have permission to edit customer profiles.</p>
              )}
            </form>
          </section>

          {/* Right column: access + upload */}
          <div className="space-y-5">
            <section className="rounded-2xl border border-ink/8 bg-white p-4 sm:p-5">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4.5 w-4.5 text-sky-ink-700" aria-hidden />
                <h3 className="font-display text-[16px] font-bold tracking-tight text-ink">Account access</h3>
              </div>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-400">
                Disabling blocks sign-in immediately while keeping the resident’s records intact. Deleting removes the account permanently and
                is only possible when there are no active requests.
              </p>
              {canChangeStatus || canDelete ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  {canChangeStatus && customer.status === 'active' ? (
                    <Button size="sm" variant="outline" onClick={() => onRequestAction('disable')} leftIcon={<UserX className="h-3.5 w-3.5" />}>
                      Disable account
                    </Button>
                  ) : null}
                  {canChangeStatus && customer.status === 'disabled' ? (
                    <Button size="sm" variant="success" onClick={() => onRequestAction('enable')} leftIcon={<UserCheck className="h-3.5 w-3.5" />}>
                      Re-enable account
                    </Button>
                  ) : null}
                  {canDelete ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-red-600 hover:bg-red-50 hover:text-red-700"
                      onClick={() => onRequestAction('delete')}
                      leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                    >
                      Delete account
                    </Button>
                  ) : null}
                </div>
              ) : (
                <p className="mt-3 inline-flex items-center gap-1.5 text-[12px] font-medium text-ink-400">
                  <Lock className="h-3.5 w-3.5" aria-hidden /> Account access changes are limited to Admins and Developers.
                </p>
              )}
            </section>

            <section className="rounded-2xl border border-ink/8 bg-white p-4 sm:p-5">
              <div className="flex items-center gap-2">
                <Upload className="h-4.5 w-4.5 text-brand-600" aria-hidden />
                <h3 className="font-display text-[16px] font-bold tracking-tight text-ink">Share a document</h3>
              </div>
              {canUploadDocs ? (
                <form onSubmit={(e) => void handleUpload(e)} noValidate className="mt-3.5 space-y-3">
                  {uploadError ? (
                    <Alert tone="error" title="Document not uploaded">
                      {uploadError}
                    </Alert>
                  ) : null}
                  <Field label="Document label" htmlFor="cust-doc-label" required>
                    <input
                      id="cust-doc-label"
                      value={docLabel}
                      onChange={(e) => setDocLabel(e.target.value)}
                      className="field-input h-10 text-[13.5px]"
                      placeholder="e.g. KYC — Aadhaar, Possession letter"
                      maxLength={80}
                      disabled={uploading}
                      autoComplete="off"
                    />
                  </Field>
                  <Field label="File" htmlFor="cust-doc-file" hint={`PDF, JPG, PNG or WEBP · up to ${formatBytes(MAX_UPLOAD_BYTES)}`}>
                    <input
                      key={uploadInputKey}
                      id="cust-doc-file"
                      type="file"
                      accept={ALLOWED_UPLOAD_MIME.join(',')}
                      onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
                      className="block w-full rounded-xl border border-ink/12 bg-white px-3 py-2 text-[12px] text-ink-500 file:mr-3 file:rounded-lg file:border-0 file:bg-ink file:px-3 file:py-1.5 file:text-[12px] file:font-semibold file:text-white hover:file:bg-ink-700"
                      disabled={uploading}
                    />
                  </Field>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11.5px] text-ink-400">Stored privately and shared straight to the resident’s document vault.</p>
                    <Button type="submit" size="sm" loading={uploading} leftIcon={<Upload className="h-3.5 w-3.5" />}>
                      Upload &amp; share
                    </Button>
                  </div>
                </form>
              ) : (
                <p className="mt-2 text-[12.5px] leading-relaxed text-ink-400">
                  {uploadsSwitchedOff
                    ? 'Document uploads have been switched off for Editor accounts by the Developer. An Admin or Developer can upload files for this customer.'
                    : 'You do not have permission to upload documents for customers.'}
                </p>
              )}
            </section>
          </div>
        </div>

        {/* Documents */}
        <section className="rounded-2xl border border-ink/8 bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FileText className="h-4.5 w-4.5 text-ink-500" aria-hidden />
              <h3 className="font-display text-[16px] font-bold tracking-tight text-ink">Documents &amp; letters</h3>
            </div>
            <span className="rounded-full bg-paper px-2.5 py-1 font-mono text-[11px] font-semibold text-ink-500">{documents.length} files</span>
          </div>
          {docsLoading && documents.length === 0 ? (
            <div className="mt-3 space-y-2">
              <div className="h-12 animate-pulse rounded-xl bg-paper" />
              <div className="h-12 animate-pulse rounded-xl bg-paper" />
            </div>
          ) : documents.length === 0 ? (
            <p className="mt-3 rounded-xl border border-dashed border-ink/12 bg-paper/40 px-4 py-5 text-center text-[12.5px] text-ink-400">
              No documents yet. Allotment letters appear here automatically once a request is approved and the letter is generated.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-ink/6 rounded-xl border border-ink/8">
              {documents.map((doc) => {
                const isLetter = doc.type === 'allotment_letter';
                return (
                  <li key={doc.id} className="flex flex-col gap-2 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-start gap-3">
                      <span
                        className={cn(
                          'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                          isLetter ? 'bg-brand-50 text-brand-700' : 'bg-sky-ink-50 text-sky-ink-700',
                        )}
                      >
                        {isLetter ? <FileCheck2 className="h-4 w-4" aria-hidden /> : <FileText className="h-4 w-4" aria-hidden />}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-[13px] font-bold text-ink">
                            {isLetter ? doc.label || `Allotment letter${doc.parkingNumber ? ` — ${doc.parkingNumber}` : ''}` : doc.label || doc.fileName}
                          </p>
                          <DocumentStatusBadge status={doc.status} />
                          {isLetter ? (
                            <span className="rounded-full border border-ink/10 bg-paper px-2 py-0.5 text-[10.5px] font-semibold text-ink-500">v{doc.version}</span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate text-[11.5px] text-ink-400">
                          <span className="font-mono">{doc.docRef}</span> · {formatDateTime(doc.generatedAt)} · {formatBytes(doc.size)}
                        </p>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant={doc.status === 'active' ? 'outline' : 'ghost'}
                      loading={downloadingId === doc.id}
                      onClick={() => void handleDownload(doc)}
                      leftIcon={<Download className="h-3.5 w-3.5" />}
                      className="self-start sm:self-auto"
                    >
                      Download
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Bookings */}
        <section className="rounded-2xl border border-ink/8 bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FolderOpen className="h-4.5 w-4.5 text-ink-500" aria-hidden />
              <h3 className="font-display text-[16px] font-bold tracking-tight text-ink">Parking requests</h3>
            </div>
            <span className="text-[12px] text-ink-400">
              {customerBookings.length} total · {bookingsLoading ? 'syncing…' : 'most recent first'}
            </span>
          </div>
          {customerBookings.length === 0 ? (
            <p className="mt-3 rounded-xl border border-dashed border-ink/12 bg-paper/40 px-4 py-5 text-center text-[12.5px] text-ink-400">
              {bookingsLoading ? 'Loading requests…' : 'This resident has not submitted any parking requests yet.'}
            </p>
          ) : (
            <ul className="mt-3 grid gap-2.5 md:grid-cols-2">
              {customerBookings.slice(0, 6).map((booking) => (
                <li key={booking.id} className="rounded-xl border border-ink/8 bg-paper/30 px-3.5 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-[12px] font-bold text-ink">{booking.bookingRef}</p>
                      <p className="mt-0.5 truncate text-[12.5px] font-semibold text-ink-600">
                        Parking {booking.parkingNumber} · {booking.blockName}
                      </p>
                    </div>
                    <BookingStatusPill status={booking.status} />
                  </div>
                  <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-ink-400">
                    <span className="inline-flex items-center gap-1">
                      <CalendarDays className="h-3 w-3" aria-hidden /> {formatDateTime(booking.submittedAt)}
                    </span>
                    {booking.documentRef ? (
                      <span className="inline-flex items-center gap-1 font-mono text-[10.5px]">
                        <FileCheck2 className="h-3 w-3" aria-hidden /> {booking.documentRef}
                      </span>
                    ) : null}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {customerBookings.length > 6 ? (
            <p className="mt-3 text-[12px] text-ink-400">
              Showing the 6 most recent requests. Open the Booking requests queue{scope === 'admin' ? '' : ' under Editor workspace'} for the full
              history and actions.
            </p>
          ) : null}
        </section>
      </div>
    </Modal>
  );
}

// ── Small shared helpers for other staff pages ──────────────────────────────

export function CustomerLocationCell({ customer }: { customer: UserDoc }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-[12.5px] font-semibold text-ink">{customer.projectName ?? 'Not assigned'}</p>
      <p className="truncate text-[11.5px] text-ink-400">
        {[customer.blockName, customer.flatNumber ? `Flat ${customer.flatNumber}` : null].filter(Boolean).join(' · ') || '—'}
      </p>
    </div>
  );
}

export function useCustomerLabel(customer: UserDoc | null | undefined): string {
  if (!customer) return 'Customer';
  return `${customer.fullName}${customer.customerCode ? ` (${customer.customerCode})` : ''}`;
}

