import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { tsToMillis } from '@/lib/utils';
import type { DocumentDoc } from '@/types';

const byCreatedDesc = (a: { createdAt?: unknown; generatedAt?: unknown }, b: { createdAt?: unknown; generatedAt?: unknown }) =>
  (tsToMillis(b.generatedAt) ?? tsToMillis(b.createdAt) ?? 0) - (tsToMillis(a.generatedAt) ?? tsToMillis(a.createdAt) ?? 0);

/** Customer-facing: documents owned by the signed-in resident. */
export function useMyDocuments(uid: string | null | undefined, enabled = true) {
  const [documents, setDocuments] = useState<DocumentDoc[]>([]);
  const [loading, setLoading] = useState(Boolean(enabled && uid));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || !uid) {
      setDocuments([]);
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    const q = query(collection(db, 'documents'), where('userId', '==', uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setDocuments(snap.docs.map((d) => ({ ...(d.data() as DocumentDoc), id: d.id })).sort(byCreatedDesc));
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

  return { documents, loading, error };
}

/** Staff-facing: documents belonging to one customer (drawer/personal view). */
export function useUserDocuments(userId: string | null | undefined) {
  const [documents, setDocuments] = useState<DocumentDoc[]>([]);
  const [loading, setLoading] = useState(Boolean(userId));

  useEffect(() => {
    if (!userId) {
      setDocuments([]);
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    const q = query(collection(db, 'documents'), where('userId', '==', userId));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setDocuments(snap.docs.map((d) => ({ ...(d.data() as DocumentDoc), id: d.id })).sort(byCreatedDesc));
        setLoading(false);
      },
      () => setLoading(false),
    );
    return unsub;
  }, [userId]);

  return { documents, loading };
}

/** Staff-facing: recent documents across all customers. */
export function useAllDocuments(enabled: boolean) {
  const [documents, setDocuments] = useState<DocumentDoc[]>([]);
  const [loading, setLoading] = useState(enabled);

  useEffect(() => {
    if (!enabled) {
      setDocuments([]);
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    const q = query(collection(db, 'documents'), orderBy('generatedAt', 'desc'), limit(500));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setDocuments(snap.docs.map((d) => ({ ...(d.data() as DocumentDoc), id: d.id })));
        setLoading(false);
      },
      () => setLoading(false),
    );
    return unsub;
  }, [enabled]);

  return { documents, loading };
}
