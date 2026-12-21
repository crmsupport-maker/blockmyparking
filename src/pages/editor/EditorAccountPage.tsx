import { CheckCircle2, Lock, Mail, Phone, ShieldCheck, UserRound } from 'lucide-react';
import { RolePill } from '@/components/StatusPills';
import { Alert, Avatar, PageHeader } from '@/components/ui/primitives';
import { useAuth } from '@/context/AuthContext';
import { useSettings } from '@/hooks/useAdminData';
import { formatDateTime } from '@/lib/utils';

export default function EditorAccountPage() {
  const { profile } = useAuth();
  const { settings } = useSettings(true);

  if (!profile) return null;
  const perms = settings.permissions;
  const abilities = [
    { label: 'Review booking requests', on: perms.editorCanReviewBookings },
    { label: 'Manage parking inventory', on: perms.editorCanManageInventory },
    { label: 'Upload customer documents', on: perms.editorCanUploadDocuments },
    { label: 'View reports', on: perms.editorCanViewReports },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="My account"
        title="My profile"
        description="Your Editor account details and the workspace permissions currently enabled by the Developer."
      />

      <div className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
        <section className="card overflow-hidden">
          <div className="flex items-center gap-4 border-b border-ink/8 bg-paper/35 px-5 py-5 sm:px-6">
            <Avatar name={profile.fullName} tone="ink" className="h-14 w-14 rounded-2xl text-base" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate font-display text-[20px] font-bold tracking-tight text-ink">{profile.fullName}</h2>
                <RolePill role={profile.role} />
              </div>
              <p className="mt-0.5 truncate text-[13px] text-ink-400">{profile.email}</p>
            </div>
          </div>
          <dl className="divide-y divide-ink/6 text-[13px]">
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 sm:px-6">
              <dt className="flex items-center gap-2 text-ink-400">
                <UserRound className="h-4 w-4" aria-hidden /> Full name
              </dt>
              <dd className="font-semibold text-ink">{profile.fullName}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 sm:px-6">
              <dt className="flex items-center gap-2 text-ink-400">
                <Mail className="h-4 w-4" aria-hidden /> Work email
              </dt>
              <dd className="truncate font-semibold text-ink">{profile.email}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 sm:px-6">
              <dt className="flex items-center gap-2 text-ink-400">
                <Phone className="h-4 w-4" aria-hidden /> Mobile number
              </dt>
              <dd className="font-mono text-[12.5px] font-semibold text-ink">{profile.mobile}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 sm:px-6">
              <dt className="flex items-center gap-2 text-ink-400">
                <ShieldCheck className="h-4 w-4" aria-hidden /> Account status
              </dt>
              <dd>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-leaf-200 bg-leaf-50 px-2.5 py-1 text-[11.5px] font-semibold leading-none text-leaf-800">
                  <span className="h-1.5 w-1.5 rounded-full bg-leaf-500" aria-hidden /> Active
                </span>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 sm:px-6">
              <dt className="text-ink-400">Account created</dt>
              <dd className="font-semibold text-ink">{formatDateTime(profile.createdAt)}</dd>
            </div>
          </dl>
          <div className="border-t border-ink/8 bg-paper/35 px-5 py-4 sm:px-6">
            <Alert tone="info" title="Need to change your details?">
              Editor profiles are maintained by an Admin or Developer. Ask them to update your name, mobile number or role from the Team /
              Users &amp; roles screen. Use “Forgot password” on the sign-in page to reset your password.
            </Alert>
          </div>
        </section>

        <section className="card overflow-hidden">
          <div className="border-b border-ink/8 bg-paper/35 px-5 py-4 sm:px-6">
            <h2 className="font-display text-[17px] font-bold tracking-tight text-ink">Workspace permissions</h2>
            <p className="mt-0.5 text-[12.5px] text-ink-400">Live switches set by the Developer under Editor permissions.</p>
          </div>
          <ul className="divide-y divide-ink/6">
            {abilities.map((item) => (
              <li key={item.label} className="flex items-center justify-between gap-3 px-5 py-3.5 sm:px-6">
                <span className="text-[13px] font-semibold text-ink">{item.label}</span>
                <span
                  className={
                    item.on
                      ? 'inline-flex items-center gap-1.5 rounded-full border border-leaf-200 bg-leaf-50 px-2.5 py-1 text-[11px] font-semibold leading-none text-leaf-800'
                      : 'inline-flex items-center gap-1.5 rounded-full border border-ink/10 bg-paper px-2.5 py-1 text-[11px] font-semibold leading-none text-ink-500'
                  }
                >
                  {item.on ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> : <Lock className="h-3 w-3" aria-hidden />}
                  {item.on ? 'Enabled' : 'Disabled'}
                </span>
              </li>
            ))}
          </ul>
          <div className="border-t border-ink/8 bg-paper/35 px-5 py-4 text-[12px] leading-relaxed text-ink-500 sm:px-6">
            Approvals, rejections, allocation changes, deletion, overrides, exports and settings always remain with Admins and Developers regardless of
            these switches.
          </div>
        </section>
      </div>
    </div>
  );
}
