import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Clock,
  Inbox,
  Mail,
  MessageSquare,
  Phone,
  Reply,
  RotateCcw,
  Search,
  Send,
  UserRound,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Dialog';
import { Alert, EmptyState, ListSkeleton, PageHeader, StatCard } from '@/components/ui/primitives';
import { useToast } from '@/context/ToastContext';
import { useContactMessages } from '@/hooks/useAdminData';
import { api } from '@/lib/api';
import { cn, formatDateTime, formatRelative, getErrorMessage } from '@/lib/utils';
import type { ContactMessageDoc } from '@/types';

type StatusFilter = 'all' | 'new' | 'resolved';

export function MessagesView({ scope }: { scope: 'admin' | 'developer' }) {
  const toast = useToast();
  const { messages, loading, error } = useContactMessages(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [replyOpen, setReplyOpen] = useState(false);
  const [replySubject, setReplySubject] = useState('');
  const [replyBody, setReplyBody] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);
  const [replyResult, setReplyResult] = useState<{ ok: boolean; message: string } | null>(null);

  const selected = selectedId ? (messages.find((m) => m.id === selectedId) ?? null) : null;

  const stats = useMemo(() => {
    const fresh = messages.filter((m) => m.status === 'new').length;
    const resolved = messages.length - fresh;
    return { total: messages.length, fresh, resolved };
  }, [messages]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return messages.filter((m) => {
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      if (needle) {
        const hay = `${m.name} ${m.email} ${m.phone} ${m.subject} ${m.message}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [messages, search, statusFilter]);

  const filtersActive = search.trim() !== '' || statusFilter !== 'all';
  const resetFilters = () => {
    setSearch('');
    setStatusFilter('all');
  };

  useEffect(() => {
    setReplyOpen(false);
    setReplySubject('');
    setReplyBody('');
    setReplyResult(null);
  }, [selectedId]);

  const sendReply = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    setReplyBusy(true);
    setReplyResult(null);
    try {
      const res = await api.replyToContactMessage({
        messageId: selected.id,
        subject: replySubject.trim() || undefined,
        body: replyBody.trim(),
      });
      setReplyResult({ ok: res.sent, message: res.message });
      if (res.sent) {
        toast.success('Reply sent', res.message);
        setReplyBody('');
      } else {
        toast.error('Reply not delivered', res.error ?? res.message);
      }
    } catch (err) {
      const message = getErrorMessage(err, 'Could not send the reply.');
      setReplyResult({ ok: false, message });
      toast.error('Reply failed', message);
    } finally {
      setReplyBusy(false);
    }
  };

  const setStatus = async (message: ContactMessageDoc, status: 'new' | 'resolved') => {
    setBusyId(message.id);
    try {
      const res = await api.updateContactMessage({ messageId: message.id, status });
      toast.success(status === 'resolved' ? 'Message resolved' : 'Message re-opened', res.message);
    } catch (err) {
      toast.error('Could not update the message', getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={scope === 'developer' ? 'Developer console' : 'Admin console'}
        title="Messages"
        description="Enquiries submitted from the public landing page contact form. Reply by email and mark each conversation as resolved once handled."
      />

      {error ? (
        <Alert tone="error" title="Could not load contact messages">
          {error}
        </Alert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="All enquiries" value={stats.total} hint="From the public website form" icon={<Inbox />} tone="sky" loading={loading} />
        <StatCard label="Awaiting response" value={stats.fresh} hint="New and not yet resolved" icon={<Clock />} tone="sun" loading={loading} />
        <StatCard label="Resolved" value={stats.resolved} hint="Handled by the office team" icon={<CheckCircle2 />} tone="leaf" loading={loading} />
      </div>

      <section className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-ink/8 bg-paper/35 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" aria-hidden />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, subject or message…"
              aria-label="Search messages"
              className="h-10 w-full rounded-xl border border-ink/10 bg-white pl-9 pr-3 text-[13px] text-ink placeholder:text-ink-300 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-ink/10 bg-white p-0.5" role="group" aria-label="Filter by status">
              {(
                [
                  { value: 'all' as const, label: 'All' },
                  { value: 'new' as const, label: `New${stats.fresh > 0 ? ` (${stats.fresh})` : ''}` },
                  { value: 'resolved' as const, label: 'Resolved' },
                ]
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setStatusFilter(opt.value)}
                  aria-pressed={statusFilter === opt.value}
                  className={cn(
                    'rounded-lg px-3 py-1.5 text-[12.5px] font-semibold transition',
                    statusFilter === opt.value ? 'bg-ink text-white' : 'text-ink-500 hover:bg-paper hover:text-ink',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {filtersActive ? (
              <Button variant="ghost" size="sm" onClick={resetFilters}>
                Clear
              </Button>
            ) : null}
          </div>
        </div>

        {loading && messages.length === 0 ? (
          <div className="p-5">
            <ListSkeleton rows={5} />
          </div>
        ) : messages.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={<MessageSquare className="h-5.5 w-5.5" />}
              title="No enquiries yet"
              description="When visitors submit the contact form on the landing page, their message will land here for the office team to follow up."
            />
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-semibold text-ink">No messages match these filters</p>
            <p className="mt-1 text-sm text-ink-400">Try a different search term or switch the status filter.</p>
            <button type="button" className="mt-4 text-sm font-semibold text-brand-700 underline-offset-4 hover:underline" onClick={resetFilters}>
              Reset filters
            </button>
          </div>
        ) : (
          <>
            <ul className="divide-y divide-ink/6">
              {filtered.map((message) => (
                <li key={message.id}>
                  <div className="flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-paper/30 sm:flex-row sm:items-start sm:justify-between sm:px-5">
                    <button type="button" onClick={() => setSelectedId(message.id)} className="min-w-0 flex-1 text-left">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold leading-none',
                            message.status === 'new'
                              ? 'border-sky-ink-200 bg-sky-ink-50 text-sky-ink-800'
                              : 'border-leaf-200 bg-leaf-50 text-leaf-800',
                          )}
                        >
                          <span className={cn('h-1.5 w-1.5 rounded-full', message.status === 'new' ? 'bg-sky-ink-500' : 'bg-leaf-500')} aria-hidden />
                          {message.status === 'new' ? 'New' : 'Resolved'}
                        </span>
                        <span className="text-[13.5px] font-bold text-ink">{message.subject}</span>
                      </div>
                      <p className="mt-1.5 line-clamp-2 max-w-3xl text-[13px] leading-relaxed text-ink-500">{message.message}</p>
                      <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-ink-400">
                        <span className="inline-flex items-center gap-1 font-semibold text-ink-600">
                          <UserRound className="h-3.5 w-3.5" aria-hidden /> {message.name}
                        </span>
                        <span aria-hidden>·</span>
                        <span>{message.email}</span>
                        {message.phone ? (
                          <>
                            <span aria-hidden>·</span>
                            <span>{message.phone}</span>
                          </>
                        ) : null}
                        <span aria-hidden>·</span>
                        <span title={formatDateTime(message.createdAt)}>{formatRelative(message.createdAt)}</span>
                      </p>
                    </button>
                    <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
                      <Button
                        size="sm"
                        variant="outline"
                        leftIcon={<Reply className="h-3.5 w-3.5" />}
                        onClick={() => {
                          window.location.href = `mailto:${message.email}?subject=${encodeURIComponent(`Re: ${message.subject} — BMP`)}`;
                        }}
                      >
                        Reply
                      </Button>
                      {message.status === 'new' ? (
                        <Button
                          size="sm"
                          variant="dark"
                          loading={busyId === message.id}
                          leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                          onClick={() => void setStatus(message, 'resolved')}
                        >
                          Mark resolved
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={busyId === message.id}
                          leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                          onClick={() => void setStatus(message, 'new')}
                        >
                          Re-open
                        </Button>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink/8 bg-paper/30 px-5 py-3 text-[12px] text-ink-400">
              <span>
                Showing <span className="font-semibold text-ink-600">{filtered.length}</span> of {messages.length} message{messages.length === 1 ? '' : 's'}
              </span>
              <span>Newest enquiries first</span>
            </div>
          </>
        )}
      </section>

      <Modal
        open={Boolean(selected)}
        onOpenChange={(next) => {
          if (!next) setSelectedId(null);
        }}
        title={selected ? selected.subject : 'Enquiry'}
        description={selected ? `Received ${formatDateTime(selected.createdAt)}` : undefined}
        size="lg"
        footer={
          selected ? (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  setReplySubject(`Re: ${selected.subject}`);
                  setReplyOpen(true);
                }}
                leftIcon={<Reply className="h-4 w-4" />}
              >
                Reply by email
              </Button>
              {selected.status === 'new' ? (
                <Button
                  variant="primary"
                  loading={busyId === selected.id}
                  leftIcon={<CheckCircle2 className="h-4 w-4" />}
                  onClick={() => void setStatus(selected, 'resolved')}
                >
                  Mark resolved
                </Button>
              ) : (
                <Button
                  variant="primary"
                  loading={busyId === selected.id}
                  leftIcon={<RotateCcw className="h-4 w-4" />}
                  onClick={() => void setStatus(selected, 'new')}
                >
                  Re-open enquiry
                </Button>
              )}
            </>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-4">
            {replyOpen ? (
              <form onSubmit={(event) => void sendReply(event)} className="rounded-2xl border border-brand-200 bg-brand-50/40 p-4">
                <p className="text-[13px] font-bold text-ink">Reply to {selected.email}</p>
                <p className="mt-0.5 text-[11.5px] text-ink-400">
                  Sent by the BMP backend to the address recorded on this enquiry.
                </p>
                <label className="field-label mt-3" htmlFor="reply-subject">Subject</label>
                <input id="reply-subject" className="field-input" value={replySubject} onChange={(event) => setReplySubject(event.target.value)} maxLength={120} />
                <label className="field-label mt-3" htmlFor="reply-body">Message</label>
                <textarea id="reply-body" rows={5} className="field-textarea" value={replyBody} onChange={(event) => setReplyBody(event.target.value)} maxLength={3000} placeholder="Write your reply to the resident…" />
                {replyResult ? (
                  <div className="mt-2">
                    <Alert tone={replyResult.ok ? 'success' : 'error'}>{replyResult.message}</Alert>
                  </div>
                ) : null}
                <div className="mt-3 flex justify-end gap-2">
                  <Button type="button" variant="ghost" onClick={() => setReplyOpen(false)}>Cancel</Button>
                  <Button type="submit" loading={replyBusy} disabled={replyBody.trim().length < 2} leftIcon={<Send className="h-4 w-4" />}>
                    Send reply
                  </Button>
                </div>
              </form>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold leading-none',
                  selected.status === 'new'
                    ? 'border-sky-ink-200 bg-sky-ink-50 text-sky-ink-800'
                    : 'border-leaf-200 bg-leaf-50 text-leaf-800',
                )}
              >
                <span className={cn('h-1.5 w-1.5 rounded-full', selected.status === 'new' ? 'bg-sky-ink-500' : 'bg-leaf-500')} aria-hidden />
                {selected.status === 'new' ? 'New — awaiting response' : 'Resolved'}
              </span>
              {selected.status === 'resolved' && selected.resolvedAt ? (
                <span className="text-[12px] text-ink-400">
                  Resolved {formatDateTime(selected.resolvedAt)}
                  {selected.resolvedByName ? ` by ${selected.resolvedByName}` : ''}
                </span>
              ) : null}
            </div>

            <div className="grid gap-3 rounded-2xl border border-ink/8 bg-paper/40 p-4 sm:grid-cols-2">
              <div className="flex items-start gap-2.5">
                <UserRound className="mt-0.5 h-4 w-4 shrink-0 text-ink-400" aria-hidden />
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink-400">From</p>
                  <p className="truncate text-[13.5px] font-bold text-ink">{selected.name}</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Mail className="mt-0.5 h-4 w-4 shrink-0 text-ink-400" aria-hidden />
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink-400">Email</p>
                  <a href={`mailto:${selected.email}`} className="block truncate text-[13px] font-semibold text-brand-700 hover:underline">
                    {selected.email}
                  </a>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Phone className="mt-0.5 h-4 w-4 shrink-0 text-ink-400" aria-hidden />
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink-400">Phone</p>
                  <p className="text-[13px] font-semibold text-ink">{selected.phone || 'Not provided'}</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-ink-400" aria-hidden />
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink-400">Source</p>
                  <p className="text-[13px] font-semibold capitalize text-ink">{selected.source.replace(/_/g, ' ')}</p>
                </div>
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-400">Message</p>
              <div className="whitespace-pre-wrap rounded-2xl border border-ink/8 bg-white p-4 text-[13.5px] leading-relaxed text-ink-700">
                {selected.message}
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
