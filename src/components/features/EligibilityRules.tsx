import { useEffect, useMemo, useState } from 'react';
import { CarFront, Save, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Alert, Badge, EmptyState, Field, PageHeader } from '@/components/ui/primitives';
import { useToast } from '@/context/ToastContext';
import { useStaffCatalog } from '@/hooks/useCatalog';
import { api } from '@/lib/api';
import { BHK_OPTIONS, DEFAULT_BHK_ENTITLEMENTS, normalizeBhk } from '@/lib/eligibility';
import { getErrorMessage, tsToMillis } from '@/lib/utils';

function policyFrom(project: { parkingPolicy?: { bhkEntitlements: Record<string, number>; updatedByName?: string; updatedAt?: unknown } | null } | undefined) {
  const configured = project?.parkingPolicy?.bhkEntitlements;
  const base = configured && Object.keys(configured).length > 0 ? configured : DEFAULT_BHK_ENTITLEMENTS;
  const out: Record<string, number> = {};
  for (const bhk of BHK_OPTIONS) out[bhk] = base[bhk] ?? 0;
  return out;
}

export function EligibilityRules() {
  const toast = useToast();
  const { projects, loading } = useStaffCatalog(true);
  const [projectId, setProjectId] = useState('');
  const [values, setValues] = useState<Record<string, number>>(policyFrom(undefined));
  const [baseline, setBaseline] = useState<Record<string, number>>(policyFrom(undefined));
  const [saving, setSaving] = useState(false);

  const project = useMemo(() => projects.find((entry) => entry.id === projectId), [projects, projectId]);

  useEffect(() => {
    if (!projectId && projects.length > 0) setProjectId(projects[0].id);
  }, [projects, projectId]);

  useEffect(() => {
    const next = policyFrom(project);
    setValues(next);
    setBaseline(next);
  }, [project]);

  const dirty = BHK_OPTIONS.some((bhk) => (values[bhk] ?? 0) !== (baseline[bhk] ?? 0));
  const totalEntitlement = BHK_OPTIONS.reduce((sum, bhk) => sum + (values[bhk] ?? 0), 0);

  const save = async () => {
    if (!projectId) return;
    setSaving(true);
    try {
      const bhkEntitlements = Object.fromEntries(
        Object.entries(values)
          .filter(([key, value]) => normalizeBhk(key) && value >= 0)
          .map(([key, value]) => [key, value]),
      );
      const res = await api.saveParkingPolicy({ projectId, bhkEntitlements });
      toast.success('Eligibility policy saved', res.message);
      setBaseline(values);
    } catch (error) {
      toast.error('Could not save eligibility policy', getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Parking eligibility rules"
        description="Set the maximum number of parking spaces each apartment configuration (BHK) may hold, per project. The booking engine enforces these values on the server."
        actions={<Badge className="border-brand-200 bg-brand-50 text-brand-800">BHK entitlement engine</Badge>}
      />

      {loading ? (
        <div className="rounded-2xl border border-ink/8 bg-white p-8 text-center text-sm text-ink-400">Loading projects…</div>
      ) : projects.length === 0 ? (
        <EmptyState
          icon={<CarFront className="h-5 w-5" />}
          title="No projects yet"
          description="Create a project, block and basement first, then configure its BHK parking entitlement."
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
          <div className="rounded-2xl border border-ink/8 bg-white p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Residential project" htmlFor="elig-project" required>
                <select id="elig-project" className="field-select" value={projectId} onChange={(event) => setProjectId(event.target.value)}>
                  {projects.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name} ({entry.code})
                    </option>
                  ))}
                </select>
              </Field>
              <div className="flex items-end">
                <p className="text-[12px] leading-relaxed text-ink-400">
                  Unconfigured projects fall back to the default policy (1 BHK 1 · 2 BHK 1 · 3 BHK 2 · 4 BHK 2 · 5 BHK 3).
                </p>
              </div>
            </div>

            <div className="mt-5 overflow-hidden rounded-xl border border-ink/8">
              <div className="grid grid-cols-[1fr_140px] bg-paper px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-ink-400">
                <span>Apartment configuration</span>
                <span>Max parking spaces</span>
              </div>
              {BHK_OPTIONS.map((bhk, index) => (
                <div key={bhk} className={`grid grid-cols-[1fr_140px] items-center px-4 py-2.5 ${index > 0 ? 'border-t border-ink/8' : ''}`}>
                  <label htmlFor={`bhk-${bhk.replace(' ', '-')}`} className="text-[13px] font-semibold text-ink">
                    {bhk}
                  </label>
                  <input
                    id={`bhk-${bhk.replace(' ', '-')}`}
                    type="number"
                    min={0}
                    max={10}
                    className="field-input h-9 w-24 text-center"
                    value={values[bhk] ?? 0}
                    onChange={(event) =>
                      setValues((prev) => ({ ...prev, [bhk]: Math.max(0, Math.min(10, Number(event.target.value) || 0)) }))
                    }
                  />
                </div>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[12px] text-ink-400">
                {dirty ? 'Unsaved changes.' : 'All changes saved.'} Total entitlement across configurations: {totalEntitlement}.
              </p>
              <div className="flex gap-2">
                <Button variant="ghost" disabled={!dirty} onClick={() => setValues(baseline)}>
                  Reset
                </Button>
                <Button leftIcon={<Save className="h-4 w-4" />} loading={saving} disabled={!dirty} onClick={() => void save()}>
                  Save policy
                </Button>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <Alert tone="info" title="How entitlement is enforced">
              A customer's remaining entitlement = maximum for their BHK − allocated bays − pending requests. The backend
              re-checks this inside the booking transaction, so concurrent requests cannot exceed it.
            </Alert>
            {project?.parkingPolicy ? (
              <div className="rounded-2xl border border-ink/8 bg-white p-4 text-[12px] leading-relaxed text-ink-400">
                <p className="font-bold text-ink">Project policy on record</p>
                <p className="mt-1">
                  Updated by {project.parkingPolicy.updatedByName ?? 'a staff member'}
                  {project.parkingPolicy.updatedAt ? ` on ${new Date(tsToMillis(project.parkingPolicy.updatedAt) ?? 0).toLocaleString('en-IN')}` : ''}.
                </p>
              </div>
            ) : (
              <div className="flex items-start gap-2 rounded-2xl border border-sun-200 bg-sun-50 p-4 text-[12px] leading-relaxed text-sun-800">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                This project has no custom policy yet. Saving will create one.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
