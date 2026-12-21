import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { sortBy, tsToMillis } from '@/lib/utils';
import type { Role, UserDoc } from '@/types';

function mapUsers(docs: { id: string; data: () => unknown }[]): UserDoc[] {
  return sortBy(
    docs.map((d) => ({ ...(d.data() as UserDoc), uid: d.id })),
    (u) => tsToMillis(u.createdAt) ?? 0,
    'desc',
  );
}

/** Customers (role = viewer). Staff-only per security rules. */
export function useCustomers(enabled: boolean) {
  const [customers, setCustomers] = useState<UserDoc[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setCustomers([]);
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    const q = query(collection(db, 'users'), where('role', '==', 'viewer'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setCustomers(mapUsers(snap.docs));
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

  return { customers, loading, error };
}

/** Staff accounts with one of the given roles. */
export function useUsersByRoles(roles: Role[], enabled: boolean) {
  const rolesKey = roles.join(',');
  const [users, setUsers] = useState<UserDoc[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || roles.length === 0) {
      setUsers([]);
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    const q = query(collection(db, 'users'), where('role', 'in', roles));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setUsers(mapUsers(snap.docs));
        setError(null);
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      },
    );
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rolesKey, enabled]);

  return { users, loading, error };
}

/** Developer-facing: every account in the system. */
export function useAllUsers(enabled: boolean) {
  const [users, setUsers] = useState<UserDoc[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setUsers([]);
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    const unsub = onSnapshot(
      collection(db, 'users'),
      (snap) => {
        setUsers(mapUsers(snap.docs));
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

  return { users, loading, error };
}
