import { useEffect, useState, type FormEvent } from 'react';
import { Building2, CheckCircle2, Mail, MapPin, Phone, Save, ShieldCheck, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Alert, Field, PageHeader } from '@/components/ui/primitives';
import { RolePill } from '@/components/StatusPills';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { formatDateTime, getErrorMessage } from '@/lib/utils';
import { isMobile, validateRequired } from '@/lib/validation';

export default function ProfilePage() {
  const { profile, refreshProfile } = useAuth();
  const toast = useToast();
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [flatNumber, setFlatNumber] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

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

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="My account"
        title="My profile"
        description="Keep your contact details and flat number accurate — the society office uses them for allotment letters and updates."
      />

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
            <Field label="Full name" htmlFor="profile-name" error={errors.fullName} required>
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
              <Field label="Mobile number" htmlFor="profile-mobile" error={errors.mobile} required>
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
              <Field label="Flat / unit number" htmlFor="profile-flat" error={errors.flatNumber} required>
                <input
                  id="profile-flat"
                  value={flatNumber}
                  onChange={(e) => setFlatNumber(e.target.value)}
                  className="field-input"
                  disabled={saving}
                />
              </Field>
            </div>

            <div className="rounded-xl bg-paper px-4 py-3 text-[12.5px] leading-relaxed text-ink-500">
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
            <dl className="divide-y divide-ink/6 px-5">
              <ReadOnlyRow icon={<Mail />} label="Email address" value={profile.email} />
              <ReadOnlyRow icon={<ShieldCheck />} label="Customer ID" value={profile.customerCode ?? 'Not assigned'} mono />
              <ReadOnlyRow icon={<Building2 />} label="Project" value={profile.projectName ?? '—'} />
              <ReadOnlyRow icon={<Building2 />} label="Block / tower" value={profile.blockName ?? '—'} />
              <ReadOnlyRow icon={<MapPin />} label="Flat / unit" value={profile.flatNumber ?? '—'} />
              <ReadOnlyRow icon={<CheckCircle2 />} label="Registered on" value={formatDateTime(profile.createdAt)} />
            </dl>
          </section>

          <div className="rounded-2xl border border-brand-100 bg-brand-50/70 p-4 text-[12.5px] leading-relaxed text-ink-600">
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
        <dt className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-300">{label}</dt>
        <dd className={`mt-0.5 truncate text-[13px] font-semibold text-ink ${mono ? 'font-mono text-[12px]' : ''}`}>{value}</dd>
      </div>
    </div>
  );
}
