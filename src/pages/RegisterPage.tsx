import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { createUserWithEmailAndPassword, deleteUser, updateProfile } from 'firebase/auth';
import { ArrowRight, Building2, CheckCircle2, Eye, EyeOff, Info, MapPin, UserRound } from 'lucide-react';
import { AuthLayout } from '@/components/AuthLayout';
import { Button } from '@/components/ui/Button';
import { Alert, Field, FullscreenLoader, Spinner } from '@/components/ui/primitives';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/context/LanguageContext';
import { useToast } from '@/context/ToastContext';
import { usePublicCatalog } from '@/hooks/useCatalog';
import { api } from '@/lib/api';
import { auth } from '@/lib/firebase';
import { cn, getErrorMessage } from '@/lib/utils';
import {
  authErrorMessage,
  isCustomerCode,
  isEmail,
  isMobile,
  passwordIssues,
  validateRequired,
} from '@/lib/validation';

type Errors = Record<string, string>;

export default function RegisterPage() {
  const { status, user, profile, homePath, refreshProfile } = useAuth();
  const { locale } = useI18n();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const completing = status === 'incomplete';
  const completeHint = params.get('complete') === '1' || completing;
  const { projects, loading: catalogLoading, error: catalogError, reload } = usePublicCatalog(true);

  const [form, setForm] = useState({
    fullName: profile?.fullName ?? user?.displayName ?? '',
    mobile: profile?.mobile ?? '',
    customerCode: profile?.customerCode ?? '',
    projectId: profile?.projectId ?? '',
    blockId: profile?.blockId ?? '',
    flatNumber: profile?.flatNumber ?? '',
    email: user?.email ?? '',
    password: '',
    confirmPassword: '',
  });
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [recoveryNote, setRecoveryNote] = useState(false);

  // Signed-in users with a profile should not sit on the registration screen.
  useEffect(() => {
    if (status === 'signed_in') navigate(homePath, { replace: true });
  }, [status, homePath, navigate]);

  // When the project list loads, preselect if only one exists.
  useEffect(() => {
    if (!form.projectId && projects.length === 1) {
      setForm((prev) => ({ ...prev, projectId: projects[0].id }));
    }
  }, [projects, form.projectId]);

  const selectedProject = useMemo(
    () => projects.find((project) => project.id === form.projectId) ?? null,
    [projects, form.projectId],
  );
  const blocks = selectedProject?.blocks ?? [];

  // Keep block valid when project changes.
  useEffect(() => {
    if (form.blockId && selectedProject && !selectedProject.blocks.some((block) => block.id === form.blockId)) {
      setForm((prev) => ({ ...prev, blockId: selectedProject.blocks.length === 1 ? selectedProject.blocks[0].id : '' }));
    }
    if (form.projectId && selectedProject && selectedProject.blocks.length === 1 && !form.blockId) {
      setForm((prev) => ({ ...prev, blockId: selectedProject.blocks[0].id }));
    }
  }, [selectedProject, form.blockId, form.projectId]);

  if (status === 'loading') return <FullscreenLoader label="Checking your account…" />;

  const setField = (key: keyof typeof form, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key] && !prev.form) return prev;
      const next = { ...prev };
      delete next[key];
      delete next.form;
      return next;
    });
  };

  const validate = (): Errors => {
    const next: Errors = {};
    const nameErr = validateRequired(form.fullName, 'Full name', 2, 80);
    if (nameErr) next.fullName = nameErr;
    if (!isMobile(form.mobile)) next.mobile = 'Enter a valid mobile number (8–17 digits, optional + and spaces).';
    if (!isCustomerCode(form.customerCode)) {
      next.customerCode = 'Use 2–30 letters, numbers, hyphens or slashes (e.g. BMP-C001).';
    }
    if (!form.projectId) next.projectId = 'Select your residential project.';
    if (!form.blockId) next.blockId = 'Select your block or tower.';
    const flatErr = validateRequired(form.flatNumber, 'Flat / unit number', 1, 20);
    if (flatErr) next.flatNumber = flatErr;
    if (!completing) {
      if (!isEmail(form.email)) next.email = 'Enter a valid email address.';
      const pw = passwordIssues(form.password, locale);
      if (pw.length > 0) next.password = `Password needs ${pw.join(', ')}.`;
      if (form.confirmPassword !== form.password) next.confirmPassword = 'Passwords do not match.';
    }
    return next;
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const next = validate();
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSubmitting(true);
    try {
      const payload = {
        fullName: form.fullName.trim(),
        mobile: form.mobile.trim(),
        customerCode: form.customerCode.trim().toUpperCase(),
        projectId: form.projectId,
        blockId: form.blockId,
        flatNumber: form.flatNumber.trim(),
      };

      if (completing) {
        await api.registerCustomer(payload);
      } else {
        let createdUid: string | null = null;
        try {
          const cred = await createUserWithEmailAndPassword(auth, form.email.trim(), form.password);
          createdUid = cred.user.uid;
          await updateProfile(cred.user, { displayName: payload.fullName }).catch(() => undefined);
        } catch (error) {
          setErrors({ form: authErrorMessage((error as { code?: string })?.code ?? '', locale) });
          return;
        }
        try {
          await api.registerCustomer(payload);
        } catch (error) {
          // If the profile could not be created, clean up the just-created login
          // when possible. If cleanup fails, keep the session so the resident
          // can finish using the "complete registration" form.
          const current = auth.currentUser;
          if (current && current.uid === createdUid) {
            const cleaned = await deleteUser(current)
              .then(() => true)
              .catch(() => false);
            if (!cleaned) {
              setRecoveryNote(true);
            } else {
              await auth.signOut().catch(() => undefined);
            }
          }
          setErrors({ form: getErrorMessage(error, 'Registration could not be completed.') });
          return;
        }
      }

      const nextProfile = await refreshProfile();
      if (nextProfile) {
        toast.success('Welcome to BMP', `Your resident profile is ready, ${nextProfile.fullName.split(' ')[0]}.`);
        navigate('/portal', { replace: true });
      } else {
        setRecoveryNote(true);
        setErrors({ form: 'Your sign-in exists, but the profile could not be loaded yet. Please try submitting once more.' });
      }
    } catch (error) {
      setErrors({ form: getErrorMessage(error, 'Registration could not be completed. Please try again.') });
    } finally {
      setSubmitting(false);
    }
  };

  const pwIssues = passwordIssues(form.password, locale);

  return (
    <AuthLayout
      wide
      title={completing ? 'Finish setting up your profile' : 'Create your resident profile'}
      subtitle={
        completing
          ? `Your sign-in${user?.email ? ` (${user.email})` : ''} exists, but we still need a few details before you can explore parking.`
          : 'Register with your project, block and flat number. New accounts always start as Customers — privileged roles are only assigned by the society office.'
      }
      footer={
        completing ? (
          <span>
            Wrong account?{' '}
            <Link to="/login" className="font-semibold text-brand-700 underline-offset-4 hover:underline">
              Sign in with a different email
            </Link>
          </span>
        ) : (
          <>
            Already registered?{' '}
            <Link to="/login" className="font-semibold text-brand-700 underline-offset-4 hover:underline">
              Sign in instead
            </Link>
          </>
        )
      }
    >
      {completeHint && !completing ? (
        <Alert tone="info" className="mb-5">
          Your session has no resident profile yet. Complete the form below to finish setting up your account.
        </Alert>
      ) : null}

      {errors.form ? (
        <Alert tone="error" className="mb-5" title="We couldn’t complete registration">
          {errors.form}
          {recoveryNote ? ' Reload this page and submit the form again — your sign-in will be reused.' : ''}
        </Alert>
      ) : null}

      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor="reg-name" error={errors.fullName} required>
            <div className="relative">
              <UserRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" aria-hidden />
              <input
                id="reg-name"
                value={form.fullName}
                onChange={(e) => setField('fullName', e.target.value)}
                className="field-input pl-10"
                placeholder="e.g. Kavya Reddy"
                autoComplete="name"
                disabled={submitting}
              />
            </div>
          </Field>
          <Field label="Mobile number" htmlFor="reg-mobile" error={errors.mobile} required>
            <input
              id="reg-mobile"
              type="tel"
              value={form.mobile}
              onChange={(e) => setField('mobile', e.target.value)}
              className="field-input"
              placeholder="+91 98765 43210"
              autoComplete="tel"
              disabled={submitting}
            />
          </Field>
        </div>

        <Field
          label="Customer ID / CRM reference"
          htmlFor="reg-code"
          error={errors.customerCode}
          hint="Your society may give you a reference such as BMP-C001. Use letters, numbers, hyphens or slashes."
          required
        >
          <input
            id="reg-code"
            value={form.customerCode}
            onChange={(e) => setField('customerCode', e.target.value.toUpperCase())}
            className="field-input font-mono uppercase"
            placeholder="BMP-C001"
            disabled={submitting}
          />
        </Field>

        <div className="rounded-lg border border-ink/8 bg-paper/50 p-4">
          <div className="mb-3 flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-ink shadow-sm">
              <Building2 className="h-3.5 w-3.5" aria-hidden />
            </span>
            <p className="text-[13px] font-bold text-ink">Where do you park?</p>
          </div>

          {catalogError ? (
            <Alert tone="warning" className="mb-3" action={<Button size="sm" variant="outline" onClick={() => void reload()}>Retry</Button>}>
              Could not load projects: {catalogError}
            </Alert>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Residential project" htmlFor="reg-project" error={errors.projectId} required>
              <select
                id="reg-project"
                value={form.projectId}
                onChange={(e) => setField('projectId', e.target.value)}
                className="field-select"
                disabled={submitting || catalogLoading}
              >
                <option value="">{catalogLoading ? 'Loading projects…' : 'Select project'}</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name} · {project.city || project.code}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Block / tower" htmlFor="reg-block" error={errors.blockId} required>
              <select
                id="reg-block"
                value={form.blockId}
                onChange={(e) => setField('blockId', e.target.value)}
                className="field-select"
                disabled={submitting || !selectedProject || blocks.length === 0}
              >
                <option value="">{selectedProject ? 'Select block' : 'Choose a project first'}</option>
                {blocks.map((block) => (
                  <option key={block.id} value={block.id}>
                    {block.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="mt-4">
            <Field label="Flat / unit number" htmlFor="reg-flat" error={errors.flatNumber} required>
              <div className="relative">
                <MapPin className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" aria-hidden />
                <input
                  id="reg-flat"
                  value={form.flatNumber}
                  onChange={(e) => setField('flatNumber', e.target.value)}
                  className="field-input pl-10"
                  placeholder="e.g. B-1204"
                  disabled={submitting}
                />
              </div>
            </Field>
          </div>

          {projects.length === 0 && !catalogLoading && !catalogError ? (
            <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-sun-800">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              No residential projects are listed yet. Ask your society office to add your project, or{' '}
              <Link to="/#contact" className="font-semibold underline underline-offset-2">
                contact us
              </Link>
              .
            </p>
          ) : null}
        </div>

        {!completing ? (
          <>
            <Field label="Email address" htmlFor="reg-email" error={errors.email} required>
              <input
                id="reg-email"
                type="email"
                value={form.email}
                onChange={(e) => setField('email', e.target.value)}
                className="field-input"
                placeholder="you@example.com"
                autoComplete="email"
                disabled={submitting}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Password" htmlFor="reg-password" error={errors.password} required>
                <div className="relative">
                  <input
                    id="reg-password"
                    type={showPassword ? 'text' : 'password'}
                    value={form.password}
                    onChange={(e) => setField('password', e.target.value)}
                    className="field-input pr-11"
                    placeholder="At least 8 characters"
                    autoComplete="new-password"
                    disabled={submitting}
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-ink-400 transition hover:bg-paper hover:text-ink"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </Field>
              <Field label="Confirm password" htmlFor="reg-confirm" error={errors.confirmPassword} required>
                <input
                  id="reg-confirm"
                  type={showPassword ? 'text' : 'password'}
                  value={form.confirmPassword}
                  onChange={(e) => setField('confirmPassword', e.target.value)}
                  className="field-input"
                  placeholder="Repeat your password"
                  autoComplete="new-password"
                  disabled={submitting}
                />
              </Field>
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 rounded-md bg-paper px-3.5 py-2.5">
              {[
                { label: '8+ characters', ok: form.password.length >= 8 },
                { label: 'A letter', ok: /[A-Za-z]/.test(form.password) },
                { label: 'A number', ok: /[0-9]/.test(form.password) },
              ].map((item) => (
                <span
                  key={item.label}
                  className={cn(
                    'inline-flex items-center gap-1.5 text-[11.5px] font-semibold',
                    item.ok ? 'text-leaf-700' : form.password.length > 0 ? 'text-sun-700' : 'text-ink-400',
                  )}
                >
                  {item.ok ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> : <span className="h-1.5 w-1.5 rounded-sm bg-current" aria-hidden />}
                  {item.label}
                </span>
              ))}
              {pwIssues.length === 0 ? <span className="sr-only">Password meets requirements</span> : null}
            </div>
          </>
        ) : (
          <div className="flex items-center gap-2.5 rounded-md border border-ink/8 bg-paper/60 px-4 py-3 text-[13px] text-ink-500">
            <Spinner className="h-4 w-4" />
            Signing in as <span className="font-semibold text-ink">{user?.email ?? 'your account'}</span>. This profile will be created
            with the Customer role.
          </div>
        )}

        <Button type="submit" size="lg" loading={submitting} className="w-full" rightIcon={<ArrowRight className="h-4 w-4" />}>
          {completing ? 'Complete registration' : 'Create my resident profile'}
        </Button>
        <p className="text-center text-[12px] leading-relaxed text-ink-400">
          By registering you agree to use BMP solely for lawful parking requests within your registered society. Every new
          account is created with the Customer (Viewer) role and cannot self-assign privileges.
        </p>
      </form>
    </AuthLayout>
  );
}
