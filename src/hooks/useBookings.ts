import { useEffect, useState } from 'react';
import { collection, doc, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { tsToMillis } from '@/lib/utils';
import type { BookingDoc } from '@/types';

const bySubmittedDesc = (a: BookingDoc, b: BookingDoc) =>
  (tsToMillis(b.submittedAt) ?? 0) - (tsToMillis(a.submittedAt) ?? 0);

/** Customer-facing: only the signed-in resident's own booking requests. */
export function useMyBookings(uid: string | null | undefined, enabled = true) {
  const [bookings, setBookings] = useState<BookingDoc[]>([]);
  const [loading, setLoading] = useState(Boolean(enabled && uid));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || !uid) {
      setBookings([]);
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    const q = query(collection(db, 'bookings'), where('userId', '==', uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setBookings(snap.docs.map((d) => ({ ...(d.data() as BookingDoc), id: d.id })).sort(bySubmittedDesc));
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

  return { bookings, loading, error };
}

/** Single booking live document (customer owner or staff, per rules). */
export function useBooking(bookingId: string | null | undefined) {
  const [booking, setBooking] = useState<BookingDoc | null>(null);
  const [loading, setLoading] = useState(Boolean(bookingId));
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!bookingId) {
      setBooking(null);
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    setNotFound(false);
    const unsub = onSnapshot(
      doc(db, 'bookings', bookingId),
      (snap) => {
        if (!snap.exists()) {
          setBooking(null);
          setNotFound(true);
        } else {
          setBooking({ ...(snap.data() as BookingDoc), id: snap.id });
          setNotFound(false);
        }
        setError(null);
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      },
    );
    return unsub;
  }, [bookingId]);

  return { booking, loading, error, notFound };
}

/** Staff-facing: live queue of recent booking requests (all residents). */
export function useAllBookings(enabled: boolean) {
  const [bookings, setBookings] = useState<BookingDoc[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setBookings([]);
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    const q = query(collection(db, 'bookings'), orderBy('submittedAt', 'desc'), limit(600));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setBookings(snap.docs.map((d) => ({ ...(d.data() as BookingDoc), id: d.id })));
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

  return { bookings, loading, error };
}
