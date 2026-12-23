import { useEffect, useState, type FormEvent } from 'react';
import { Building2, CheckCircle2, Mail, MapPin, Phone, Save, ShieldCheck, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Alert, Field, PageHeader } from '@/components/ui/primitives';
import { HouseholdVehiclesCard } from '@/components/features/HouseholdVehiclesCard';
import { DeviceNotificationsCard } from '@/components/features/DeviceNotificationsCard';
import { LanguageCard } from '@/components/features/LanguageCard';
import { RolePill } from '@/components/StatusPills';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/context/LanguageContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { formatDateTime, getErrorMessage } from '@/lib/utils';
import { isMobile, validateRequired } from '@/lib/validation';

export default function ProfilePage() {
  const { profile, refreshProfile } = useAuth();
  const { t } = useI18n();
  const toast = useToast();
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [flatNumber, setFlatNumber] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Communication email preferences
  const [newEmail, setNewEmail] = useState('');
  const [confirmEmail, setConfirmEmail] = useState('');
  const [emailSaving, setEmailSaving] = useState(false);
  const [emailMessage, setEmailMessage] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    setFullName(profile.fullName);
    setMobile(profile.mobile);
    setFlatNumber(profile.flatNumber ?? '');
  }, [profile]);

  if (!profile) return null;

  const dirty = fullName.trim() !== profile.fullName || mobile.trim() !== profile.mobile || flatNumber.trim() !== (profile.flatNumber ?? '');

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    const nameErr = validateRequired(fullName, 'Full name', 2, 80);
    if (nameErr) next.fullName = nameErr;
    if (!isMobile(mobile)) next.mobile = 'Enter a valid mobile number.';
    const flatErr = validateRequired(flatNumber, 'Flat / unit number', 1, 20);
    if (flatErr) next.flatNumber = flatErr;
    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    try {
      const res = await api.updateMyProfile({
        fullName: fullName.trim(),
        mobile: mobile.trim(),
        flatNumber: flatNumber.trim(),
      });
      await refreshProfile();
      toast.success('Profile updated', res.message);
    } catch (err) {
      setFormError(getErrorMessage(err, 'Could not update your profile.'));
    } finally {
      setSaving(false);
    }
  };

  const preferredEmail = profile.preferredEmail ?? profile.email;
  const pendingEmail = profile.emailChange?.pendingEmail ?? null;

  const requestEmailChange = async (event: FormEvent) => {
    event.preventDefault();
    setEmailError(null);
    setEmailMessage(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(newEmail.trim())) {
      setEmailError('Enter a valid email address.');
      return;
    }
    if (newEmail.trim().toLowerCase() !== confirmEmail.trim().toLowerCase()) {
      setEmailError('The two email addresses do not match.');
      return;
    }
    setEmailSaving(true);
    try {
      const res = await api.requestEmailChange({ newEmail: newEmail.trim() });
      setEmailMessage(res.message);
      if (res.warning) setEmailError(res.warning);
      setNewEmail('');
      setConfirmEmail('');
      await refreshProfile();
    } catch (err) {
      setEmailError(getErrorMessage(err, 'Could not request the email change.'));
    } finally {
      setEmailSaving(false);
    }
  };

  const cancelEmailChange = async () => {
    setEmailSaving(true);
    try {
      const res = await api.cancelEmailChange();
      setEmailMessage(res.message);
      await refreshProfile();
    } catch (err) {
      setEmailError(getErrorMessage(err));
    } finally {
      setEmailSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="My account"
        title="My profile"
        description="Keep your contact details and flat number accurate — the society office uses them for allotment letters and updates."
      />

      <HouseholdVehiclesCard />

      <div className="grid gap-5 lg:grid-cols-2">
        <LanguageCard />
        <DeviceNotificationsCard />
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
        <section className="card p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <UserRound className="h-4.5 w-4.5 text-brand-600" aria-hidden />
            <h2 className="font-display text-[18px] font-bold tracking-tight text-ink">Editable details</h2>
          </div>
          <form onSubmit={(e) => void handleSubmit(e)} noValidate className="mt-5 space-y-4">
            {formError ? (
              <Alert tone="error" title="Profile not saved">
                {formError}
              </Alert>
            ) : null}
            <Field label={t('profile.fullName')} htmlFor="profile-name" error={errors.fullName} required>
              <input
                id="profile-name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="field-input"
                autoComplete="name"
                disabled={saving}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('profile.mobile')} htmlFor="profile-mobile" error={errors.mobile} required>
                <div className="relative">
                  <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" aria-hidden />
                  <input
                    id="profile-mobile"
                    type="tel"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    className="field-input pl-10"
                    autoComplete="tel"
                    disabled={saving}
                  />
                </div>
              </Field>
              <Field label={t('profile.flat')} htmlFor="profile-flat" error={errors.flatNumber} required>
                <input
                  id="profile-flat"
                  value={flatNumber}
                  onChange={(e) => setFlatNumber(e.target.value)}
                  className="field-input"
                  disabled={saving}
                />
              </Field>
            </div>

            <div className="rounded-md bg-paper px-4 py-3 text-[12.5px] leading-relaxed text-ink-500">
              Need to change your registered project, block or customer ID? Contact your society office — only staff can update those fields.
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <p className="text-[12px] text-ink-400">
                {dirty ? 'You have unsaved changes.' : 'Your details are up to date.'}
              </p>
              <Button type="submit" loading={saving} disabled={!dirty} leftIcon={<Save className="h-4 w-4" />}>
                Save changes
              </Button>
            </div>
          </form>
        </section>

        <section className="card p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <Mail className="h-4.5 w-4.5 text-brand-600" aria-hidden />
            <h2 className="font-display text-[18px] font-bold tracking-tight text-ink">Email preferences</h2>
          </div>
          <p className="mt-1 text-[12.5px] leading-relaxed text-ink-400">
            Your login email is used to sign in. The communication email receives booking and allotment updates once verified.
          </p>

          <dl className="mt-4 grid gap-2 rounded-md bg-paper px-4 py-3 text-[12.5px] sm:grid-cols-2">
            <div>
              <dt className="text-[10.5px] font-bold uppercase tracking-wider text-ink-300">Registered login email</dt>
              <dd className="font-semibold text-ink-700">{profile.email}</dd>
            </div>
            <div>
              <dt className="text-[10.5px] font-bold uppercase tracking-wider text-ink-300">Communication email</dt>
              <dd className="font-semibold text-ink-700">
                {preferredEmail}{' '}
                {profile.preferredEmail ? <span className="text-leaf-700">(verified)</span> : <span className="text-ink-300">(uses login email)</span>}
              </dd>
            </div>
          </dl>

          {emailMessage ? (
            <div className="mt-3">
              <Alert tone="success" title="Email preferences">
                {emailMessage}
              </Alert>
            </div>
          ) : null}
          {emailError ? (
            <div className="mt-3">
              <Alert tone="warning" title="Email preferences">
                {emailError}
              </Alert>
            </div>
          ) : null}

          {pendingEmail ? (
            <div className="mt-4 rounded-md border border-sun-200 bg-sun-50 p-4 text-[12.5px] text-sun-800">
              <p className="font-bold">Verification pending for {pendingEmail}</p>
              <p className="mt-1 leading-relaxed">
                Check the inbox of that address and click the verification link. Until then, {preferredEmail} stays active.
              </p>
              <Button className="mt-3" size="sm" variant="outline" loading={emailSaving} onClick={() => void cancelEmailChange()}>
                Cancel pending change
              </Button>
            </div>
          ) : (
            <form className="mt-4 space-y-3" onSubmit={(event) => void requestEmailChange(event)}>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="New communication email" htmlFor="email-new">
                  <input
                    id="email-new"
                    type="email"
                    className="field-input"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="new@example.com"
                    autoComplete="email"
                  />
                </Field>
                <Field label="Confirm new email" htmlFor="email-confirm">
                  <input
                    id="email-confirm"
                    type="email"
                    className="field-input"
                    value={confirmEmail}
                    onChange={(e) => setConfirmEmail(e.target.value)}
                    placeholder="new@example.com"
                    autoComplete="email"
                  />
                </Field>
              </div>
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11.5px] text-ink-400">Your Customer ID never changes.</p>
                <Button type="submit" size="sm" loading={emailSaving} disabled={!newEmail || !confirmEmail}>
                  Save email preferences
                </Button>
              </div>
            </form>
          )}
        </section>

        <aside className="space-y-5">
          <section className="card overflow-hidden">
            <div className="relative bg-ink px-5 py-5 text-white">
              <div className="pointer-events-none absolute -right-12 -top-16 h-40 w-40 rounded-full bg-brand-600/30 blur-2xl" aria-hidden />
              <div className="relative flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-display text-[19px] font-bold tracking-tight text-white">{profile.fullName}</p>
                  <p className="mt-0.5 truncate text-[12.5px] text-white/55">{profile.email}</p>
                </div>
                <RolePill role={profile.role} />
              </div>
            </div>
            <div className="divide-y divide-ink/6 px-5">
              <ReadOnlyRow icon={<Mail />} label="Email address" value={profile.email} />
              <ReadOnlyRow icon={<ShieldCheck />} label="Customer ID" value={profile.customerCode ?? 'Not assigned'} mono />
              <ReadOnlyRow icon={<Building2 />} label="Project" value={profile.projectName ?? '—'} />
              <ReadOnlyRow icon={<Building2 />} label="Block / tower" value={profile.blockName ?? '—'} />
              <ReadOnlyRow icon={<MapPin />} label="Flat / unit" value={profile.flatNumber ?? '—'} />
              <ReadOnlyRow icon={<Building2 />} label="Apartment configuration" value={profile.bhkType ?? 'Not set'} />
              <ReadOnlyRow icon={<CheckCircle2 />} label="Registered on" value={formatDateTime(profile.createdAt)} />
            </div>
          </section>

          <div className="rounded-lg border border-brand-100 bg-brand-50/70 p-4 text-[12.5px] leading-relaxed text-ink-600">
            <p className="font-bold text-ink">Why can’t I edit my project or block?</p>
            <p className="mt-1">
              Parking availability is tied to your registered block. Keeping these fields office-controlled prevents accidental requests in
              the wrong block or another resident’s tower.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}

function ReadOnlyRow({ icon, label, value, mono }: { icon: React.ReactElement; label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-center gap-3 py-3.5">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-paper text-ink-400 [&>svg]:h-3.5 [&>svg]:w-3.5">{icon}</span>
      <div className="min-w-0 flex-1">
        <span className="block text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-300">{label}</span>
        <span className={`mt-0.5 block truncate text-[13px] font-semibold text-ink ${mono ? 'font-mono text-[12px]' : ''}`}>{value}</span>
      </div>
    </div>
  );
}
