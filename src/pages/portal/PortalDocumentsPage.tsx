import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Download, FileCheck2, FileText, FolderOpen, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { EmptyState, ListSkeleton, PageHeader } from '@/components/ui/primitives';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useMyDocuments } from '@/hooks/useDocuments';
import { downloadDocumentFile } from '@/lib/documents';
import { cn, formatBytes, formatDateTime, getErrorMessage } from '@/lib/utils';
import type { DocumentDoc } from '@/types';
import { DocumentStatusPill } from './BookingDetailPage';

type Filter = 'all' | 'allotment_letter' | 'customer_document';

export default function PortalDocumentsPage() {
  const { profile } = useAuth();
  const { documents, loading, error } = useMyDocuments(profile?.uid, true);
  const [filter, setFilter] = useState<Filter>('all');
  const [downloading, setDownloading] = useState<string | null>(null);
  const toast = useToast();
  const navigate = useNavigate();

  const letters = useMemo(() => documents.filter((d) => d.type === 'allotment_letter'), [documents]);
  const uploads = useMemo(() => documents.filter((d) => d.type === 'customer_document'), [documents]);
  const visible = useMemo(() => {
    if (filter === 'all') return documents;
    return documents.filter((d) => d.type === filter);
  }, [documents, filter]);

  const handleDownload = async (doc: DocumentDoc) => {
    setDownloading(doc.id);
    try {
      await downloadDocumentFile(doc.id);
      toast.success('Download started', doc.fileName);
    } catch (err) {
      toast.error('Download failed', getErrorMessage(err));
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Document vault"
        title="My documents"
        description="Your private allotment letters and documents shared by the society office. Files are delivered securely and never exposed publicly."
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card flex items-center gap-4 p-5">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
            <FileCheck2 className="h-5 w-5" aria-hidden />
          </span>
          <div>
            <p className="font-display text-[24px] font-extrabold leading-none text-ink">{letters.filter((d) => d.status === 'active').length}</p>
            <p className="mt-1 text-[12.5px] font-medium text-ink-400">Active allotment letters</p>
          </div>
        </div>
        <div className="card flex items-center gap-4 p-5">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-ink-50 text-sky-ink-700">
            <FolderOpen className="h-5 w-5" aria-hidden />
          </span>
          <div>
            <p className="font-display text-[24px] font-extrabold leading-none text-ink">{uploads.length}</p>
            <p className="mt-1 text-[12.5px] font-medium text-ink-400">Documents shared with you</p>
          </div>
        </div>
        <div className="card flex items-center gap-4 p-5">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-leaf-50 text-leaf-700">
            <ShieldCheck className="h-5 w-5" aria-hidden />
          </span>
          <div>
            <p className="text-[13px] font-bold text-ink">Private & access-checked</p>
            <p className="mt-0.5 text-[12px] leading-relaxed text-ink-400">Only you and authorised society staff can retrieve these files.</p>
          </div>
        </div>
      </div>

      <div className="no-scrollbar flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-xl bg-ink/[0.05] p-1">
        {(
          [
            { key: 'all', label: `All (${documents.length})` },
            { key: 'allotment_letter', label: `Allotment letters (${letters.length})` },
            { key: 'customer_document', label: `Shared documents (${uploads.length})` },
          ] as { key: Filter; label: string }[]
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilter(tab.key)}
            className={cn(
              'inline-flex h-8.5 shrink-0 items-center rounded-lg px-3.5 text-[13px] font-semibold transition',
              filter === tab.key ? 'bg-white text-ink shadow-sm' : 'text-ink-500 hover:text-ink',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">Could not load documents: {error}</div>
      ) : null}

      {loading ? (
        <ListSkeleton rows={3} />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-5.5 w-5.5" />}
          title={documents.length === 0 ? 'Your document vault is empty' : 'Nothing in this category yet'}
          description={
            documents.length === 0
              ? 'Once the society office approves one of your booking requests, your PDF allotment letter will appear here automatically.'
              : 'Switch tabs to see your other documents.'
          }
          action={
            documents.length === 0 ? (
              <Button variant="outline" onClick={() => navigate('/portal/bookings')}>
                View my requests
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {visible.map((doc) => {
            const isLetter = doc.type === 'allotment_letter';
            return (
              <article key={doc.id} className={cn('card flex flex-col p-5', doc.status !== 'active' && 'bg-paper/40')}>
                <div className="flex items-start justify-between gap-3">
                  <span
                    className={cn(
                      'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl',
                      isLetter ? 'bg-brand-50 text-brand-700' : 'bg-sky-ink-50 text-sky-ink-700',
                    )}
                  >
                    {isLetter ? <FileCheck2 className="h-5 w-5" aria-hidden /> : <FileText className="h-5 w-5" aria-hidden />}
                  </span>
                  <div className="flex flex-wrap justify-end gap-1.5">
                    <span className="inline-flex items-center rounded-full border border-ink/10 bg-white px-2.5 py-1 text-[11px] font-semibold leading-none text-ink-500">
                      {isLetter ? 'Allotment letter' : 'Shared document'}
                    </span>
                    <DocumentStatusPill status={doc.status} />
                  </div>
                </div>

                <h3 className="mt-4 text-[15.5px] font-bold leading-snug text-ink">
                  {doc.label || (isLetter ? `Parking allotment letter${doc.parkingNumber ? ` — ${doc.parkingNumber}` : ''}` : doc.fileName)}
                </h3>
                {isLetter && doc.label ? (
                  <p className="mt-0.5 text-[12.5px] text-ink-500">
                    Parking {doc.parkingNumber ?? '—'} {doc.projectName ? `· ${doc.projectName}` : ''}
                  </p>
                ) : null}

                <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2.5 text-[12px]">
                  <div>
                    <dt className="font-semibold uppercase tracking-wider text-ink-300">Reference</dt>
                    <dd className="mt-0.5 break-all font-mono text-[11px] font-medium text-ink-600">{doc.docRef}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold uppercase tracking-wider text-ink-300">Version</dt>
                    <dd className="mt-0.5 font-medium text-ink-600">v{doc.version}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold uppercase tracking-wider text-ink-300">Generated</dt>
                    <dd className="mt-0.5 font-medium text-ink-600">{formatDateTime(doc.generatedAt)}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold uppercase tracking-wider text-ink-300">File</dt>
                    <dd className="mt-0.5 truncate font-medium text-ink-600" title={doc.fileName}>
                      {doc.mimeType === 'application/pdf' ? 'PDF' : doc.mimeType.split('/')[1]?.toUpperCase() ?? 'File'} · {formatBytes(doc.size)}
                    </dd>
                  </div>
                </dl>

                {doc.status === 'revoked' && doc.revokedReason ? (
                  <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[12px] leading-relaxed text-red-700">
                    Revoked: {doc.revokedReason}
                  </p>
                ) : null}
                {doc.status === 'superseded' ? (
                  <p className="mt-3 rounded-lg bg-sun-50 px-3 py-2 text-[12px] leading-relaxed text-sun-800">
                    This version was replaced by a newer allotment letter. Download the active version for current records.
                  </p>
                ) : null}

                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-ink/8 pt-4">
                  <span className="text-[11.5px] text-ink-400">
                    {doc.generatedBy === 'system' ? 'Generated automatically' : 'Issued by the society office'}
                  </span>
                  <div className="flex items-center gap-2">
                    {doc.bookingId ? (
                      <Link
                        to={`/portal/bookings/${doc.bookingId}`}
                        className="text-[12.5px] font-semibold text-ink-500 underline-offset-4 hover:text-ink hover:underline"
                      >
                        View request
                      </Link>
                    ) : null}
                    <Button
                      size="sm"
                      variant={doc.status === 'active' ? 'primary' : 'outline'}
                      loading={downloading === doc.id}
                      onClick={() => void handleDownload(doc)}
                      leftIcon={<Download className="h-3.5 w-3.5" />}
                    >
                      Download
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
