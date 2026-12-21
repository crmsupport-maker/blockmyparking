import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { tsToMillis } from '@/lib/utils';
import type { SlotDoc } from '@/types';

const byPosition = (a: SlotDoc, b: SlotDoc) =>
  a.floorOrZone.localeCompare(b.floorOrZone) || a.row - b.row || a.col - b.col || a.parkingNumber.localeCompare(b.parkingNumber);

/** Customer-facing: active slots in the signed-in resident's project + block. */
export function useBlockSlots(projectId: string | null | undefined, blockId: string | null | undefined, enabled = true) {
  const [slots, setSlots] = useState<SlotDoc[]>([]);
  const [loading, setLoading] = useState(Boolean(enabled && projectId && blockId));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || !projectId || !blockId) {
      setSlots([]);
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    // The query includes `isActive == true` because Firestore rules only let
    // customers list active slots.
    const q = query(
      collection(db, 'parkingSlots'),
      where('projectId', '==', projectId),
      where('blockId', '==', blockId),
      where('isActive', '==', true),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setSlots(snap.docs.map((d) => ({ ...(d.data() as SlotDoc), id: d.id })).sort(byPosition));
        setError(null);
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      },
    );
    return unsub;
  }, [enabled, projectId, blockId]);

  return { slots, loading, error };
}

/** Staff-facing: live view of every parking slot (including deactivated ones). */
export function useAllSlots(enabled: boolean) {
  const [slots, setSlots] = useState<SlotDoc[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setSlots([]);
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    const unsub = onSnapshot(
      collection(db, 'parkingSlots'),
      (snap) => {
        setSlots(snap.docs.map((d) => ({ ...(d.data() as SlotDoc), id: d.id })).sort(byPosition));
        setError(null);
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      },
    );
    return unsub;
  }, [enabled]);

  return { slots, loading, error };
}

export function slotExpiryMs(slot: SlotDoc): number | null {
  return tsToMillis(slot.lockExpiresAt);
}
