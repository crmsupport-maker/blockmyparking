import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import type { VehicleDoc } from '@/types';

/**
 * Live view of the signed-in resident's registered household vehicles
 * (rules allow owners to read only their own). Read-only: all mutations go
 * through the saveMyVehicle / deleteMyVehicle callables.
 */
export function useMyVehicles(uid: string | null | undefined, enabled = true) {
  const [vehicles, setVehicles] = useState<VehicleDoc[]>([]);
  const [loading, setLoading] = useState(Boolean(enabled && uid));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || !uid) {
      setVehicles([]);
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    const q = query(collection(db, 'vehicles'), where('userId', '==', uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setVehicles(
          snap.docs
            .map((doc) => ({ ...(doc.data() as VehicleDoc), id: doc.id }))
            .sort((a, b) => a.registrationNumber.localeCompare(b.registrationNumber)),
        );
        setError(null);
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      },
    );
    return unsub;
  }, [uid, enabled]);

  return { vehicles, loading, error };
}
