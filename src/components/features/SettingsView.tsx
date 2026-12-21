import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
  Bell,
  Building2,
  CalendarClock,
  CheckCircle2,
  Lock,
  Mail,
  Play,
  RefreshCw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  UserCog,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Switch, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/controls';
import { Alert, Field, PageHeader, Spinner } from '@/components/ui/primitives';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useSettings } from '@/hooks/useAdminData';
import { api } from '@/lib/api';
import { cn, formatDateTime, getErrorMessage } from '@/lib/utils';
import {
  isEmail,
  LETTER_PREFIX_RE,
  validateRequired,
  type FieldErrors,
} from '@/lib/validation';
import type {
  AllSettings,
  BookingSettings,
  EmailProvider,
  GeneralSettings,
  NotificationSettings,
  PermissionSettings,
  SettingsSection,
  SweepResult,
} from '@/types';

type SectionKey = 'general' | 'booking' | 'notifications' | 'permissions';

const SECTION_TABS: { key: SectionKey; label: string; icon: typeof Building2 }[] = [
  { key: 'general', label: 'General & letter', icon: Building2 },
  { key: 'booking', label: 'Booking rules', icon: CalendarClock },
  { key: 'notifications', label: 'Notifications', icon: Bell },
  { key: 'permissions', label: 'Editor permissions', icon: UserCog },
];

function shallowEqual<T extends object>(a: T, b: T): boolean {
  const keysA = Object.keys(a) as (keyof T)[];
  const keysB = Object.keys(b) as (keyof T)[];
  if (keysA.length !== keysB.length) return false;
  return keysA.every((key) => a[key] === b[key]);
}

function sectionKey<T extends object>(value: T): string {
  return JSON.stringify(value);
}

/** Keeps local form state in sync with live server values (only when values actually change). */
function useSyncedForm<T extends object>(serverValue: T): [T, React.Dispatch<React.SetStateAction<T>>, boolean] {
  const key = sectionKey(serverValue);
  const [form, setForm] = useState<T>(serverValue);
  useEffect(() => {
    setForm(JSON.parse(key) as T);
  }, [key]);
  const dirty = useMemo(() => !shallowEqual(form, serverValue), [form, serverValue]);
  return [form, setForm, dirty];
}

export function SettingsView({ scope }: { scope: 'admin' | 'developer' }) {
  const { hasPerm } = useAuth();
  const { settings, loaded, error } = useSettings(true);

  const canGeneral = hasPerm('settings.general');
  const canBookingLimited = hasPerm('settings.booking.limited');
  const canBookingFull = hasPerm('settings.booking');
  const canNotifications = hasPerm('settings.notifications');
  const canPermissions = hasPerm('settings.permissions');

  const tabLocked: Record<SectionKey, boolean> = {
    general: !canGeneral,
    booking: !canBookingLimited && !canBookingFull,
    notifications: !canNotifications,
    permissions: !canPermissions,
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={scope === 'developer' ? 'Developer console' : 'Admin console'}
        title="System settings"
        description={
          scope === 'developer'
            ? 'Full control over society details, allotment letter numbering, booking engine rules, email delivery and what Editors are allowed to do.'
            : 'Manage society and allotment letter details, notification delivery, the request-expiry slice of booking rules and review Editor permissions. Controls marked with a lock are Developer-only.'
        }
      />

      {error ? (
        <Alert tone="error" title="Settings could not be synchronised">
          {error}
        </Alert>
      ) : null}

      {!loaded ? (
        <div className="card flex items-center justify-center gap-3 p-12 text-sm text-ink-400">
          <Spinner /> Loading live settings…
        </div>
      ) : (
        <Tabs defaultValue="general" className="space-y-5">
          <TabsList className="w-full justify-start sm:w-auto">
            {SECTION_TABS.map((tab) => {
              const Icon = tab.icon;
              const locked = tabLocked[tab.key];
              return (
                <TabsTrigger key={tab.key} value={tab.key} className="gap-1.5">
                  <Icon className="h-4 w-4" aria-hidden />
                  {tab.label}
                  {locked ? <Lock className="h-3 w-3 text-ink-300" aria-label="Developer only" /> : null}
                </TabsTrigger>
              );
            })}
          </TabsList>

          <TabsContent value="general">
            <SectionShell
              icon={<Building2 className="h-4.5 w-4.5" />}
              title="Society & allotment letter details"
              description="These values appear on the platform, in allotment letters and as the signature block on generated PDFs."
            >
              {canGeneral ? (
                <GeneralForm settings={settings} scope={scope} />
              ) : (
                <ReadOnlyNotice>Only Admins and Developers can change society and letter settings.</ReadOnlyNotice>
              )}
            </SectionShell>
          </TabsContent>

          <TabsContent value="booking">
            <SectionShell
              icon={<CalendarClock className="h-4.5 w-4.5" />}
              title="Booking & hold rules"
              description="How long residents can hold a bay before requesting it, how long the office has to review a request and how many active requests a resident may keep."
            >
              {canBookingLimited || canBookingFull ? (
                <BookingForm settings={settings} canEditAll={canBookingFull} scope={scope} />
              ) : (
                <ReadOnlyNotice>Only Admins and Developers can change booking rules.</ReadOnlyNotice>
              )}
            </SectionShell>
            {scope === 'admin' && canBookingLimited && !canBookingFull ? (
              <div className="mt-4">
                <Alert tone="info" title="Developer-only controls">
                  As an Admin you can adjust the pending-request expiry window and customer cancellation. Hold duration, the per-customer active
                  request limit and automatic expiry are controlled by a Developer.
                </Alert>
              </div>
            ) : null}
            <MaintenanceCard canRun={hasPerm('maintenance.run')} />
          </TabsContent>

          <TabsContent value="notifications">
            <SectionShell
              icon={<Bell className="h-4.5 w-4.5" />}
              title="Notifications & email delivery"
              description="Control which lifecycle events notify residents and how outgoing email is delivered. In-app notifications are always written to each resident’s bell."
            >
              {canNotifications ? (
                <NotificationsForm settings={settings} scope={scope} />
              ) : (
                <ReadOnlyNotice>Only Admins and Developers can change notification settings.</ReadOnlyNotice>
              )}
            </SectionShell>
          </TabsContent>

          <TabsContent value="permissions">
            <SectionShell
              icon={<UserCog className="h-4.5 w-4.5" />}
              title="Editor permissions"
              description="Fine-grained switches that cap what Editor accounts can do. Server-side checks enforce these toggles on every callable, not just in the UI."
            >
              {canPermissions ? (
                <PermissionsForm settings={settings} />
              ) : (
                <PermissionsReadOnly permissions={settings.permissions} />
              )}
            </SectionShell>
            {!canPermissions ? (
              <div className="mt-4">
                <Alert tone="info" title="Developer-only section" action={<Lock className="h-4 w-4 text-sky-ink-700" aria-hidden />}>
                  Editor permissions can only be changed by a Developer. You can review the current switches above.
                </Alert>
              </div>
            ) : null}
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

// ── Layout helpers ───────────────────────────────────────────────────────────

function SectionShell({
  icon,
  title,
  description,
  children,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="card overflow-hidden">
      <div className="flex items-start gap-3.5 border-b border-ink/8 bg-paper/35 px-5 py-4 sm:px-6">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-brand-700 shadow-sm ring-1 ring-ink/8">
          {icon}
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-[18px] font-bold tracking-tight text-ink">{title}</h2>
          <p className="mt-0.5 max-w-2xl text-[12.5px] leading-relaxed text-ink-400">{description}</p>
        </div>
      </div>
      <div className="px-5 py-5 sm:px-6 sm:py-6">{children}</div>
    </section>
  );
}

function ReadOnlyNotice({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-ink/8 bg-paper/50 px-4 py-3 text-[13px] leading-relaxed text-ink-500">
      <Lock className="mt-0.5 h-4 w-4 shrink-0 text-ink-400" aria-hidden />
      <span>{children}</span>
    </div>
  );
}

function SaveBar({
  dirty,
  saving,
  readOnly,
  readOnlyLabel,
  onReset,
  formId,
  savedAt,
}: {
  dirty: boolean;
  saving: boolean;
  readOnly?: boolean;
  readOnlyLabel?: string;
  onReset: () => void;
  formId: string;
  savedAt: number | null;
}) {
  return (
    <div className="mt-6 flex flex-col gap-3 border-t border-ink/8 pt-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-h-[20px] text-[12.5px] text-ink-400">
        {readOnly ? (
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Lock className="h-3.5 w-3.5" aria-hidden /> {readOnlyLabel ?? 'Read-only for your role'}
          </span>
        ) : savedAt && !dirty ? (
          <span className="inline-flex items-center gap-1.5 font-medium text-leaf-700">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Saved and live · {formatDateTime(savedAt)}
          </span>
        ) : dirty ? (
          <span className="font-medium text-sun-700">You have unsaved changes.</span>
        ) : (
          'All changes are saved.'
        )}
      </div>
      {!readOnly ? (
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={onReset} disabled={!dirty || saving}>
            Discard
          </Button>
          <Button type="submit" form={formId} variant="primary" size="sm" loading={saving} disabled={!dirty} leftIcon={<Save className="h-3.5 w-3.5" />}>
            Save changes
          </Button>
        </div>
      ) : null}
    </div>
  );
}

// ── General ──────────────────────────────────────────────────────────────────

function GeneralForm({ settings, scope }: { settings: AllSettings; scope: 'admin' | 'developer' }) {
  const toast = useToast();
  const [form, setForm, dirty] = useSyncedForm<GeneralSettings>(settings.general);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const set = <K extends keyof GeneralSettings>(key: K, value: GeneralSettings[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const next: FieldErrors = {};
    const orgErr = validateRequired(form.orgName, 'Organisation name', 2, 80);
    if (orgErr) next.orgName = orgErr;
    if (!isEmail(form.supportEmail)) next.supportEmail = 'Enter a valid support email address.';
    if (form.supportPhone.trim().length > 24) next.supportPhone = 'Support phone must be 24 characters or fewer.';
    const sigNameErr = validateRequired(form.signatoryName, 'Signatory name', 2, 80);
    if (sigNameErr) next.signatoryName = sigNameErr;
    const sigTitleErr = validateRequired(form.signatoryTitle, 'Signatory title', 2, 80);
    if (sigTitleErr) next.signatoryTitle = sigTitleErr;
    const prefix = form.letterPrefix.trim().toUpperCase();
    if (!prefix) next.letterPrefix = 'Letter reference prefix is required.';
    else if (!LETTER_PREFIX_RE.test(prefix)) next.letterPrefix = 'Use 2–24 uppercase letters, numbers, slashes, hyphens or underscores.';
    const termsErr = validateRequired(form.termsAndConditions, 'Terms & conditions', 20, 4000);
    if (termsErr) next.termsAndConditions = termsErr;
    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    try {
      const res = await api.saveSystemSettings({
        section: 'general',
        values: { ...form, orgName: form.orgName.trim(), supportEmail: form.supportEmail.trim().toLowerCase(), supportPhone: form.supportPhone.trim(), signatoryName: form.signatoryName.trim(), signatoryTitle: form.signatoryTitle.trim(), letterPrefix: prefix, termsAndConditions: form.termsAndConditions.trim() },
      });
      setSavedAt(Date.now());
      toast.success('General settings saved', res.message);
    } catch (err) {
      const message = getErrorMessage(err, 'Could not save general settings.');
      setFormError(message);
      toast.error('Settings not saved', message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form id="settings-general-form" onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-5">
      {formError ? (
        <Alert tone="error" title="Settings not saved">
          {formError}
        </Alert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Society / organisation name" htmlFor="set-org-name" error={errors.orgName} required>
          <input id="set-org-name" value={form.orgName} onChange={(e) => set('orgName', e.target.value)} className="field-input" maxLength={80} disabled={saving} />
        </Field>
        <Field label="Support email" htmlFor="set-support-email" error={errors.supportEmail} hint="Shown to residents on letters and in the portal." required>
          <input id="set-support-email" type="email" value={form.supportEmail} onChange={(e) => set('supportEmail', e.target.value)} className="field-input" maxLength={120} disabled={saving} />
        </Field>
        <Field label="Support phone" htmlFor="set-support-phone" error={errors.supportPhone}>
          <input id="set-support-phone" type="tel" value={form.supportPhone} onChange={(e) => set('supportPhone', e.target.value)} className="field-input" maxLength={24} disabled={saving} />
        </Field>
        <Field
          label="Allotment letter reference prefix"
          htmlFor="set-letter-prefix"
          error={errors.letterPrefix}
          hint="Used on every letter as PREFIX/PROJECT/YEAR/SEQUENCE/VERSION."
          required
        >
          <input
            id="set-letter-prefix"
            value={form.letterPrefix}
            onChange={(e) => set('letterPrefix', e.target.value.toUpperCase())}
            className="field-input font-mono uppercase"
            maxLength={24}
            disabled={saving}
          />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Authorised signatory name" htmlFor="set-signatory-name" error={errors.signatoryName} hint="Printed at the bottom of generated allotment letters." required>
          <input id="set-signatory-name" value={form.signatoryName} onChange={(e) => set('signatoryName', e.target.value)} className="field-input" maxLength={80} disabled={saving} />
        </Field>
        <Field label="Signatory designation" htmlFor="set-signatory-title" error={errors.signatoryTitle} required>
          <input id="set-signatory-title" value={form.signatoryTitle} onChange={(e) => set('signatoryTitle', e.target.value)} className="field-input" maxLength={80} disabled={saving} />
        </Field>
      </div>

      <Field
        label="Allotment terms & conditions"
        htmlFor="set-terms"
        error={errors.termsAndConditions}
        hint="Printed on the allotment letter and shown on the request form. 20–4,000 characters."
        required
      >
        <textarea
          id="set-terms"
          value={form.termsAndConditions}
          onChange={(e) => set('termsAndConditions', e.target.value)}
          className="field-textarea min-h-[120px]"
          maxLength={4000}
          rows={5}
          disabled={saving}
        />
      </Field>

      <p className="flex items-start gap-2 rounded-xl bg-paper px-3.5 py-2.5 text-[12px] leading-relaxed text-ink-500">
        <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600" aria-hidden />
        Letter PDFs already generated are immutable. New settings apply to letters generated after saving{scope === 'developer' ? ' — including your own future changes.' : '.'}
      </p>

      <SaveBar
        dirty={dirty}
        saving={saving}
        savedAt={savedAt}
        onReset={() => {
          setForm(settings.general);
          setErrors({});
          setFormError(null);
        }}
        formId="settings-general-form"
      />
    </form>
  );
}

// ── Booking ──────────────────────────────────────────────────────────────────

function BookingForm({ settings, canEditAll, scope }: { settings: AllSettings; canEditAll: boolean; scope: 'admin' | 'developer' }) {
  const toast = useToast();
  const [form, setForm, dirty] = useSyncedForm<BookingSettings>(settings.booking);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const set = <K extends keyof BookingSettings>(key: K, value: BookingSettings[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const next: FieldErrors = {};
    const lock = Number(form.lockDurationMinutes);
    const pending = Number(form.pendingExpiryHours);
    const maxActive = Number(form.maxActiveRequestsPerUser);
    if (canEditAll) {
      if (!Number.isInteger(lock) || lock < 1 || lock > 60) next.lockDurationMinutes = 'Hold duration must be a whole number between 1 and 60 minutes.';
      if (!Number.isInteger(maxActive) || maxActive < 1 || maxActive > 5) next.maxActiveRequestsPerUser = 'Active request limit must be a whole number between 1 and 5.';
    }
    if (!Number.isInteger(pending) || pending < 1 || pending > 168) next.pendingExpiryHours = 'Pending expiry must be a whole number between 1 and 168 hours.';
    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    try {
      const values: BookingSettings = {
        ...form,
        lockDurationMinutes: lock,
        pendingExpiryHours: pending,
        maxActiveRequestsPerUser: maxActive,
      };
      const res = await api.saveSystemSettings({ section: 'booking', values });
      setSavedAt(Date.now());
      toast.success('Booking rules saved', res.message);
    } catch (err) {
      const message = getErrorMessage(err, 'Could not save booking rules.');
      setFormError(message);
      toast.error('Settings not saved', message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form id="settings-booking-form" onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-5">
      {formError ? (
        <Alert tone="error" title="Settings not saved">
          {formError}
        </Alert>
      ) : null}

      {!canEditAll ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-sun-200 bg-sun-50 px-4 py-3 text-[12.5px] leading-relaxed text-sun-800">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            <span className="font-bold">Limited Admin access.</span> You can change the pending request expiry and customer cancellation
            switch below. Hold duration, the active request limit and automatic expiry are locked by the Developer.
          </span>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Temporary hold duration (minutes)"
          htmlFor="set-lock-duration"
          error={errors.lockDurationMinutes}
          hint={canEditAll ? 'How long a resident keeps a bay locked while completing their request (1–60).' : 'Developer-only control.'}
          required
        >
          <input
            id="set-lock-duration"
            type="number"
            inputMode="numeric"
            min={1}
            max={60}
            value={form.lockDurationMinutes}
            onChange={(e) => set('lockDurationMinutes', e.target.value === '' ? 0 : Number(e.target.value))}
            className={cn('field-input font-mono', !canEditAll && 'cursor-not-allowed bg-paper text-ink-400')}
            disabled={saving || !canEditAll}
          />
        </Field>
        <Field
          label="Pending request expiry (hours)"
          htmlFor="set-pending-expiry"
          error={errors.pendingExpiryHours}
          hint="Unreviewed requests expire automatically after this many hours and release the bay (1–168)."
          required
        >
          <input
            id="set-pending-expiry"
            type="number"
            inputMode="numeric"
            min={1}
            max={168}
            value={form.pendingExpiryHours}
            onChange={(e) => set('pendingExpiryHours', e.target.value === '' ? 0 : Number(e.target.value))}
            className="field-input font-mono"
            disabled={saving}
          />
        </Field>
        <Field
          label="Maximum active requests per customer"
          htmlFor="set-max-active"
          error={errors.maxActiveRequestsPerUser}
          hint={canEditAll ? 'Includes submitted, under-review and approved-pending-letter requests (1–5).' : 'Developer-only control.'}
          required
        >
          <input
            id="set-max-active"
            type="number"
            inputMode="numeric"
            min={1}
            max={5}
            value={form.maxActiveRequestsPerUser}
            onChange={(e) => set('maxActiveRequestsPerUser', e.target.value === '' ? 0 : Number(e.target.value))}
            className={cn('field-input font-mono', !canEditAll && 'cursor-not-allowed bg-paper text-ink-400')}
            disabled={saving || !canEditAll}
          />
        </Field>
        <div className="space-y-3 rounded-2xl border border-ink/8 bg-paper/40 p-4">
          <ToggleRow
            id="set-allow-cancel"
            label="Allow residents to cancel pending requests"
            description="Residents can withdraw submitted / under-review requests from the portal, releasing the bay immediately."
            checked={form.allowCustomerCancelPending}
            onChange={(v) => set('allowCustomerCancelPending', v)}
            disabled={saving}
          />
          <ToggleRow
            id="set-auto-expire"
            label="Automatic expiry sweep"
            description={
              canEditAll
                ? 'Expired holds and unreviewed requests are released automatically by the scheduled sweep.'
                : 'Developer-only control. The scheduled sweep releases expired holds and unreviewed requests.'
            }
            checked={form.autoExpireEnabled}
            onChange={(v) => set('autoExpireEnabled', v)}
            disabled={saving || !canEditAll}
            locked={!canEditAll}
          />
        </div>
      </div>

      <p className="flex items-start gap-2 rounded-xl bg-paper px-3.5 py-2.5 text-[12px] leading-relaxed text-ink-500">
        <RefreshCw className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" aria-hidden />
        Changes apply to new holds and requests immediately. Existing holds keep the expiry they were created with
        {scope === 'developer' ? '; the next scheduled sweep enforces the new pending window.' : '.'}
      </p>

      <SaveBar
        dirty={dirty}
        saving={saving}
        savedAt={savedAt}
        onReset={() => {
          setForm(settings.booking);
          setErrors({});
          setFormError(null);
        }}
        formId="settings-booking-form"
      />
    </form>
  );
}

// ── Notifications ────────────────────────────────────────────────────────────

const PROVIDER_META: Record<EmailProvider, { label: string; blurb: string; env: string | null }> = {
  console: {
    label: 'Console (development)',
    blurb: 'Emails are formatted and recorded on the notification document but not sent — ideal for local development and the emulator.',
    env: null,
  },
  resend: {
    label: 'Resend',
    blurb: 'Transactional email via Resend. The sender address must be verified in your Resend account.',
    env: 'RESEND_API_KEY',
  },
  sendgrid: {
    label: 'SendGrid',
    blurb: 'Transactional email via Twilio SendGrid. The sender address must be a verified sender identity.',
    env: 'SENDGRID_API_KEY',
  },
};

function NotificationsForm({ settings, scope }: { settings: AllSettings; scope: 'admin' | 'developer' }) {
  const toast = useToast();
  const [form, setForm, dirty] = useSyncedForm<NotificationSettings>(settings.notifications);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [testTo, setTestTo] = useState('patelhet.0507@gmail.com');
  const [testSending, setTestSending] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; detail: string | null } | null>(null);

  const set = <K extends keyof NotificationSettings>(key: K, value: NotificationSettings[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const next: FieldErrors = {};
    if (!isEmail(form.emailFrom)) next.emailFrom = 'Enter a valid sender email address.';
    const fromNameErr = validateRequired(form.emailFromName, 'Sender name', 2, 80);
    if (fromNameErr) next.emailFromName = fromNameErr;
    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    try {
      const res = await api.saveSystemSettings({
        section: 'notifications',
        values: { ...form, emailFrom: form.emailFrom.trim().toLowerCase(), emailFromName: form.emailFromName.trim() },
      });
      setSavedAt(Date.now());
      toast.success('Notification settings saved', res.message);
    } catch (err) {
      const message = getErrorMessage(err, 'Could not save notification settings.');
      setFormError(message);
      toast.error('Settings not saved', message);
    } finally {
      setSaving(false);
    }
  };

  const provider = PROVIDER_META[form.emailProvider];

  const sendTest = async () => {
    setTestSending(true);
    setTestResult(null);
    try {
      const res = await api.sendTestEmail({ to: testTo.trim() });
      setTestResult({
        ok: res.delivered,
        message: res.message,
        detail: res.error ?? (res.id ? `Message id: ${res.id}` : `Provider: ${res.provider}`),
      });
      if (res.delivered) toast.success('Test email sent', res.message);
      else toast.error('Test email not delivered', res.error ?? res.message);
    } catch (err) {
      const message = getErrorMessage(err, 'Could not send the test email.');
      setTestResult({ ok: false, message, detail: null });
      toast.error('Test email failed', message);
    } finally {
      setTestSending(false);
    }
  };

  return (
    <form id="settings-notifications-form" onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-5">
      {formError ? (
        <Alert tone="error" title="Settings not saved">
          {formError}
        </Alert>
      ) : null}

      <div className="space-y-2.5">
        <p className="field-label">Email provider</p>
        <div className="grid gap-2.5 md:grid-cols-3">
          {(Object.keys(PROVIDER_META) as EmailProvider[]).map((key) => {
            const meta = PROVIDER_META[key];
            const selected = form.emailProvider === key;
            return (
              <label
                key={key}
                className={cn(
                  'flex cursor-pointer items-start gap-2.5 rounded-xl border p-3.5 transition',
                  selected ? 'border-brand-300 bg-brand-50/60 ring-2 ring-brand-500/15' : 'border-ink/10 bg-white hover:border-ink/20',
                )}
              >
                <input
                  type="radio"
                  name="email-provider"
                  value={key}
                  checked={selected}
                  onChange={() => set('emailProvider', key)}
                  className="mt-0.5 h-4 w-4 accent-brand-600"
                  disabled={saving}
                />
                <span className="min-w-0">
                  <span className="block text-[13px] font-bold text-ink">{meta.label}</span>
                  <span className="mt-0.5 block text-[11.5px] leading-relaxed text-ink-400">{meta.blurb}</span>
                </span>
              </label>
            );
          })}
        </div>
        {provider.env ? (
          <p className="flex items-start gap-2 rounded-xl border border-sky-ink-200 bg-sky-ink-50 px-3.5 py-2.5 text-[12px] leading-relaxed text-sky-ink-800">
            <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            <span>
              For live delivery, set <span className="font-mono font-bold">{provider.env}</span> in the Cloud Functions environment (and optionally{' '}
              <span className="font-mono font-bold">EMAIL_FROM</span> / <span className="font-mono font-bold">EMAIL_FROM_NAME</span>). Without the key, email
              attempts are recorded as failed while in-app notifications still deliver.
            </span>
          </p>
        ) : (
          <p className="flex items-start gap-2 rounded-xl bg-paper px-3.5 py-2.5 text-[12px] leading-relaxed text-ink-500">
            <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" aria-hidden />
            Console mode records the intended email on each notification without sending it. Choose Resend or SendGrid for production delivery.
          </p>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Sender email address" htmlFor="set-email-from" error={errors.emailFrom} hint="Must be verified with your email provider." required>
          <input id="set-email-from" type="email" value={form.emailFrom} onChange={(e) => set('emailFrom', e.target.value)} className="field-input" maxLength={120} disabled={saving} />
        </Field>
        <Field label="Sender display name" htmlFor="set-email-from-name" error={errors.emailFromName} required>
          <input id="set-email-from-name" value={form.emailFromName} onChange={(e) => set('emailFromName', e.target.value)} className="field-input" maxLength={80} disabled={saving} />
        </Field>
      </div>

      <div>
        <p className="field-label">Send an email alongside the in-app notification when…</p>
        <div className="mt-2 grid gap-2.5 sm:grid-cols-2">
          <ToggleCard
            id="set-notify-submit"
            label="A request is submitted"
            description="Confirms the hold and request reference to the resident."
            checked={form.notifyOnSubmit}
            onChange={(v) => set('notifyOnSubmit', v)}
            disabled={saving}
          />
          <ToggleCard
            id="set-notify-approve"
            label="A request is approved"
            description="Tells the resident their parking is approved and the letter is being issued."
            checked={form.notifyOnApprove}
            onChange={(v) => set('notifyOnApprove', v)}
            disabled={saving}
          />
          <ToggleCard
            id="set-notify-reject"
            label="A request is rejected"
            description="Shares the rejection reason so the resident can choose another bay."
            checked={form.notifyOnReject}
            onChange={(v) => set('notifyOnReject', v)}
            disabled={saving}
          />
          <ToggleCard
            id="set-notify-letter"
            label="An allotment letter is ready"
            description="Prompts the resident to sign in and download the PDF letter."
            checked={form.notifyOnLetter}
            onChange={(v) => set('notifyOnLetter', v)}
            disabled={saving}
          />
          <ToggleCard
            id="set-notify-expiry"
            label="A hold or request expires"
            description="Lets the resident know a bay was released and can be requested again."
            checked={form.notifyOnExpiry}
            onChange={(v) => set('notifyOnExpiry', v)}
            disabled={saving}
            className="sm:col-span-2"
          />
        </div>
      </div>

      <p className="flex items-start gap-2 rounded-xl bg-paper px-3.5 py-2.5 text-[12px] leading-relaxed text-ink-500">
        <Bell className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" aria-hidden />
        In-app notifications are always recorded for every event above; these switches only control whether an email copy is attempted
        {scope === 'developer' ? '. Delivery results are stored on each notification.' : '.'}
      </p>

      {scope === 'developer' ? (
        <div className="rounded-2xl border border-dashed border-brand-300 bg-brand-50/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-[13px] font-bold text-ink">
              <Mail className="h-4 w-4 text-brand-700" aria-hidden /> Send test email
            </p>
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-brand-700">Temporary diagnostic</span>
          </div>
          <p className="mt-1 text-[12px] leading-relaxed text-ink-500">
            Sends a real message through the configured mail service. SMTP credentials are never displayed.
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              id="test-email-to"
              type="email"
              className="field-input flex-1"
              value={testTo}
              onChange={(event) => setTestTo(event.target.value)}
              placeholder="recipient@example.com"
              aria-label="Test email recipient"
              disabled={testSending}
            />
            <Button type="button" variant="dark" loading={testSending} disabled={!testTo.trim()} onClick={() => void sendTest()}>
              Send test email
            </Button>
          </div>
          {testResult ? (
            <div className="mt-3">
              <Alert tone={testResult.ok ? 'success' : 'error'} title={testResult.ok ? 'Test email delivered' : 'Test email not delivered'}>
                <p>{testResult.message}</p>
                {testResult.detail ? <p className="mt-1 font-mono text-[11.5px] opacity-80">{testResult.detail}</p> : null}
              </Alert>
            </div>
          ) : null}
        </div>
      ) : null}

      <SaveBar
        dirty={dirty}
        saving={saving}
        savedAt={savedAt}
        onReset={() => {
          setForm(settings.notifications);
          setErrors({});
          setFormError(null);
        }}
        formId="settings-notifications-form"
      />
    </form>
  );
}

// ── Permissions (Developer only) ─────────────────────────────────────────────

const PERMISSION_META: { key: keyof PermissionSettings; label: string; description: string }[] = [
  {
    key: 'editorCanManageInventory',
    label: 'Editors can manage parking inventory',
    description: 'Add and edit bays individually from the Editor workspace. Bulk import, deletion and status overrides always remain Admin / Developer only.',
  },
  {
    key: 'editorCanReviewBookings',
    label: 'Editors can review booking requests',
    description: 'Open submitted requests for review and add review notes. Approving, rejecting, cancelling and reassigning always require an Admin or Developer.',
  },
  {
    key: 'editorCanUploadDocuments',
    label: 'Editors can upload customer documents',
    description: 'Share KYC, possession letters and other private files to a resident’s document vault.',
  },
  {
    key: 'editorCanViewReports',
    label: 'Editors can view reports',
    description: 'Show the Reports section (operational KPIs and availability trends) in the Editor workspace. Exporting workbooks stays Admin / Developer only.',
  },
];

function PermissionsForm({ settings }: { settings: AllSettings }) {
  const toast = useToast();
  const [form, setForm, dirty] = useSyncedForm<PermissionSettings>(settings.permissions);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const res = await api.saveSystemSettings({ section: 'permissions', values: form });
      setSavedAt(Date.now());
      toast.success('Editor permissions saved', res.message);
    } catch (err) {
      const message = getErrorMessage(err, 'Could not save Editor permissions.');
      setFormError(message);
      toast.error('Permissions not saved', message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form id="settings-permissions-form" onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-5">
      {formError ? (
        <Alert tone="error" title="Permissions not saved">
          {formError}
        </Alert>
      ) : null}

      <div className="space-y-2.5">
        {PERMISSION_META.map((perm) => (
          <ToggleCard
            key={perm.key}
            id={`set-${perm.key}`}
            label={perm.label}
            description={perm.description}
            checked={form[perm.key]}
            onChange={(v) => setForm((prev) => ({ ...prev, [perm.key]: v }))}
            disabled={saving}
          />
        ))}
      </div>

      <p className="flex items-start gap-2 rounded-xl bg-paper px-3.5 py-2.5 text-[12px] leading-relaxed text-ink-500">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" aria-hidden />
        These switches are enforced on the server as well as in the interface. Editors never gain approval, deletion, override, role-management or
        export rights — those remain with Admins and Developers.
      </p>

      <SaveBar
        dirty={dirty}
        saving={saving}
        savedAt={savedAt}
        onReset={() => {
          setForm(settings.permissions);
          setFormError(null);
        }}
        formId="settings-permissions-form"
      />
    </form>
  );
}

function PermissionsReadOnly({ permissions }: { permissions: PermissionSettings }) {
  return (
    <div className="space-y-2.5">
      {PERMISSION_META.map((perm) => (
        <div key={perm.key} className="flex items-start justify-between gap-4 rounded-2xl border border-ink/8 bg-paper/35 p-4">
          <div className="min-w-0">
            <p className="text-[13.5px] font-bold text-ink">{perm.label}</p>
            <p className="mt-0.5 text-[12px] leading-relaxed text-ink-400">{perm.description}</p>
          </div>
          <span
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold leading-none',
              permissions[perm.key] ? 'border-leaf-200 bg-leaf-50 text-leaf-800' : 'border-ink/10 bg-white text-ink-500',
            )}
          >
            <span className={cn('h-1.5 w-1.5 rounded-full', permissions[perm.key] ? 'bg-leaf-500' : 'bg-ink-300')} aria-hidden />
            {permissions[perm.key] ? 'Allowed' : 'Disabled'}
          </span>
        </div>
      ))}
      <div className="flex items-center justify-between gap-2 border-t border-ink/8 pt-4 text-[12.5px] text-ink-400">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <Lock className="h-3.5 w-3.5" aria-hidden /> Read-only — only a Developer can change Editor permissions.
        </span>
      </div>
    </div>
  );
}

// ── Maintenance sweep ────────────────────────────────────────────────────────

function MaintenanceCard({ canRun }: { canRun: boolean }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SweepResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!canRun) return null;

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.runExpirySweep();
      setResult(res);
      toast.success('Expiry sweep completed', res.message);
    } catch (err) {
      const message = getErrorMessage(err, 'The expiry sweep could not be started.');
      setError(message);
      toast.error('Expiry sweep failed', message);
    } finally {
      setBusy(false);
    }
  };

  const stats = result
    ? [
        { label: 'Expired holds', value: result.expiredLocks },
        { label: 'Expired requests', value: result.expiredBookings },
        { label: 'Letters attempted', value: result.lettersAttempted },
        { label: 'Letters recovered', value: result.lettersRecovered },
        { label: 'Errors', value: result.errors },
      ]
    : [];

  return (
    <section className="card mt-5 overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-ink/8 bg-paper/35 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-start gap-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-sun-700 shadow-sm ring-1 ring-ink/8">
            <SlidersHorizontal className="h-4.5 w-4.5" aria-hidden />
          </span>
          <div>
            <h2 className="font-display text-[17px] font-bold tracking-tight text-ink">Expiry &amp; recovery sweep</h2>
            <p className="mt-0.5 max-w-2xl text-[12.5px] leading-relaxed text-ink-400">
              Normally runs on a schedule. Trigger it manually to release expired holds and unreviewed requests immediately, and to retry
              allotment letters for approved bookings whose PDF was not generated yet.
            </p>
          </div>
        </div>
        <Button variant="dark" size="sm" loading={busy} onClick={() => void run()} leftIcon={<Play className="h-3.5 w-3.5" />} className="shrink-0">
          Run sweep now
        </Button>
      </div>
      <div className="px-5 py-4 sm:px-6">
        {error ? (
          <Alert tone="error" title="Sweep failed">
            {error}
          </Alert>
        ) : null}
        {result ? (
          <div className="space-y-3">
            <p className="text-[13px] font-semibold text-ink">{result.message}</p>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              {stats.map((item) => (
                <div key={item.label} className="rounded-xl border border-ink/8 bg-paper/40 px-3.5 py-2.5">
                  <p className="font-display text-[22px] font-extrabold leading-none text-ink">{item.value}</p>
                  <p className="mt-1 text-[11.5px] font-semibold text-ink-400">{item.label}</p>
                </div>
              ))}
            </div>
            <p className="text-[11.5px] text-ink-400">Run completed {formatDateTime(result.ranAt)}.</p>
          </div>
        ) : !error ? (
          <p className="text-[12.5px] text-ink-400">
            No sweep has been run from this screen yet. The scheduled function runs automatically in production once deployed.
          </p>
        ) : null}
      </div>
    </section>
  );
}

// ── Toggle building blocks ───────────────────────────────────────────────────

function ToggleRow({
  id,
  label,
  description,
  checked,
  onChange,
  disabled,
  locked = false,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  locked?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <label htmlFor={id} className={cn('flex items-center gap-1.5 text-[13px] font-bold', locked ? 'text-ink-500' : 'text-ink')}>
          {label}
          {locked ? <Lock className="h-3 w-3 text-ink-300" aria-hidden /> : null}
        </label>
        <p className="mt-0.5 text-[11.5px] leading-relaxed text-ink-400">{description}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} className="mt-0.5" />
    </div>
  );
}

function ToggleCard({
  id,
  label,
  description,
  checked,
  onChange,
  disabled,
  className,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex items-start justify-between gap-3 rounded-2xl border border-ink/8 bg-white p-4 transition',
        checked && 'border-brand-200 bg-brand-50/35',
        className,
      )}
    >
      <div className="min-w-0">
        <label htmlFor={id} className="block text-[13.5px] font-bold text-ink">
          {label}
        </label>
        <p className="mt-0.5 text-[12px] leading-relaxed text-ink-400">{description}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} className="mt-0.5" />
    </div>
  );
}

export type SettingSectionKey = SettingsSection;
