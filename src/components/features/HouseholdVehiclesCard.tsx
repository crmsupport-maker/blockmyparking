import { useState, type FormEvent } from 'react';
import { CarFront, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/primitives';
import { useToast } from '@/context/ToastContext';
import { useAuth } from '@/context/AuthContext';
import { useMyVehicles } from '@/hooks/useVehicles';
import { api } from '@/lib/api';
import { getErrorMessage } from '@/lib/utils';
import { MAX_VEHICLES_PER_HOUSEHOLD } from '@/lib/vehicleConstants';
import type { VehicleDoc } from '@/types';

const VEHICLE_TYPES: { value: VehicleDoc['vehicleType']; label: string }[] = [
  { value: 'car', label: 'Car' },
  { value: 'suv', label: 'SUV / Large car' },
  { value: 'ev', label: 'Electric vehicle' },
  { value: 'two_wheeler', label: 'Two-wheeler' },
];

/**
 * Household vehicles card: residents register their vehicles here. The
 * backend derives the document id from the plate, so duplicates are refused
 * atomically. Extra vehicles can raise entitlement only when the society
 * configures it - and a bay still always requires an approved request.
 */
export function HouseholdVehiclesCard() {
  const { profile } = useAuth();
  const toast = useToast();
  const { vehicles, loading, error } = useMyVehicles(profile?.uid, true);
  const [registration, setRegistration] = useState('');
  const [vehicleType, setVehicleType] = useState<VehicleDoc['vehicleType']>('car');
  const [model, setModel] = useState('');
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const atLimit = vehicles.length >= MAX_VEHICLES_PER_HOUSEHOLD;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const res = await api.saveMyVehicle({ registrationNumber: registration, vehicleType, model: model.trim() || undefined });
      toast.success('Vehicle saved', res.message);
      setRegistration('');
      setModel('');
      setVehicleType('car');
    } catch (err) {
      const message = getErrorMessage(err, 'Could not save this vehicle.');
      setFormError(message);
      toast.error('Vehicle not saved', message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (vehicleId: string) => {
    setRemovingId(vehicleId);
    try {
      const res = await api.deleteMyVehicle({ vehicleId });
      toast.success('Vehicle removed', res.message);
    } catch (err) {
      toast.error('Could not remove the vehicle', getErrorMessage(err));
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <section className="card p-5 sm:p-6" aria-label="Household vehicles">
      <div className="flex items-center gap-2">
        <CarFront className="h-4.5 w-4.5 text-brand-600" aria-hidden />
        <h2 className="font-display text-[18px] font-bold tracking-tight text-ink">Household vehicles</h2>
        <span className="ml-auto text-xs font-medium text-slate-500">
          {vehicles.length} / {MAX_VEHICLES_PER_HOUSEHOLD} registered
        </span>
      </div>
      <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-400">
        Register the vehicles in your household. Additional vehicles can increase your eligible parking only when the
        society configures it, and every bay still requires an approved request.
      </p>

      {error ? (
        <p className="mt-3 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800" role="alert">
          Vehicles could not be loaded: {error}
        </p>
      ) : null}

      <ul className="mt-4 divide-y divide-slate-100 rounded-md border border-slate-200">
        {loading ? (
          <li className="px-4 py-3 text-xs text-slate-500">Loading vehicles…</li>
        ) : vehicles.length === 0 ? (
          <li className="px-4 py-3 text-xs text-slate-500">No vehicles registered yet.</li>
        ) : (
          vehicles.map((vehicle) => (
            <li key={vehicle.id} className="flex items-center gap-3 px-4 py-2.5">
              <span className="font-mono text-[12.5px] font-semibold text-slate-900 tabular-nums">{vehicle.registrationNumber}</span>
              <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10.5px] font-medium capitalize text-slate-600">
                {VEHICLE_TYPES.find((t) => t.value === vehicle.vehicleType)?.label ?? vehicle.vehicleType}
              </span>
              {vehicle.model ? <span className="truncate text-xs text-slate-500">{vehicle.model}</span> : null}
              <button
                type="button"
                onClick={() => void remove(vehicle.id)}
                disabled={removingId === vehicle.id}
                className="ml-auto rounded-md p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-red-600 disabled:opacity-50"
                aria-label={`Remove vehicle ${vehicle.registrationNumber}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))
        )}
      </ul>

      {atLimit ? (
        <p className="mt-3 text-xs text-slate-500">Maximum vehicles registered. Remove one to add another.</p>
      ) : (
        <form onSubmit={(e) => void submit(e)} noValidate className="mt-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Registration number" htmlFor="vehicle-registration" required>
              <input
                id="vehicle-registration"
                className="field-input"
                value={registration}
                onChange={(e) => setRegistration(e.target.value.toUpperCase())}
                placeholder="e.g. KA 01 AB 1234"
                autoComplete="off"
                disabled={saving}
              />
            </Field>
            <Field label="Vehicle type" htmlFor="vehicle-type" required>
              <select
                id="vehicle-type"
                className="field-select"
                value={vehicleType}
                onChange={(e) => setVehicleType(e.target.value as VehicleDoc['vehicleType'])}
                disabled={saving}
              >
                {VEHICLE_TYPES.map((type) => (
                  <option key={type.value} value={type.value}>
                    {type.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Model (optional)" htmlFor="vehicle-model">
              <input
                id="vehicle-model"
                className="field-input"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="e.g. Hyundai Creta"
                disabled={saving}
              />
            </Field>
          </div>
          {formError ? <p className="text-xs font-medium text-red-600" role="alert">{formError}</p> : null}
          <Button type="submit" size="sm" loading={saving} leftIcon={<Plus className="h-3.5 w-3.5" />}>
            Register vehicle
          </Button>
        </form>
      )}
    </section>
  );
}
