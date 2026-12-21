import { useCallback, useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { api } from '@/lib/api';
import { db } from '@/lib/firebase';
import { getErrorMessage, sortBy, tsToMillis } from '@/lib/utils';
import type {
  BasementDoc,
  BlockDoc,
  ProjectDoc,
  PublicCatalogProject,
} from '@/types';

// ── Public catalog (unauthenticated callable, cached per page load) ─────────

let publicCatalogCache: PublicCatalogProject[] | null = null;
let publicCatalogPromise: Promise<PublicCatalogProject[]> | null = null;

export function usePublicCatalog(enabled = true) {
  const [projects, setProjects] = useState<PublicCatalogProject[]>(publicCatalogCache ?? []);
  const [loading, setLoading] = useState(!publicCatalogCache && enabled);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (force = false) => {
    setLoading(true);
    setError(null);
    try {
      if (force) publicCatalogCache = null;
      if (!publicCatalogCache) {
        publicCatalogPromise ??= api.getPublicCatalog();
        publicCatalogCache = await publicCatalogPromise;
        publicCatalogPromise = null;
      }
      setProjects(publicCatalogCache);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load residential projects.'));
      publicCatalogPromise = null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    if (publicCatalogCache) {
      setProjects(publicCatalogCache);
      setLoading(false);
      return;
    }
    void load();
  }, [enabled, load]);

  return { projects, loading, error, reload: () => load(true) };
}

// ── Staff live catalog ───────────────────────────────────────────────────────

export interface CatalogData {
  projects: ProjectDoc[];
  blocks: BlockDoc[];
  basements: BasementDoc[];
  loading: boolean;
  error: string | null;
}

export function useStaffCatalog(enabled: boolean): CatalogData {
  const [projects, setProjects] = useState<ProjectDoc[]>([]);
  const [blocks, setBlocks] = useState<BlockDoc[]>([]);
  const [basements, setBasements] = useState<BasementDoc[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    let ready = 0;
    const done = () => {
      ready += 1;
      if (ready >= 3) setLoading(false);
    };
    const onError = (err: Error) => {
      setError(err.message);
      setLoading(false);
    };
    const unsubProjects = onSnapshot(
      collection(db, 'projects'),
      (snap) => {
        setProjects(
          sortBy(
            snap.docs.map((d) => ({ ...(d.data() as ProjectDoc), id: d.id })),
            (p) => p.name.toLowerCase(),
            'asc',
          ),
        );
        setError(null);
        done();
      },
      onError,
    );
    const unsubBlocks = onSnapshot(
      collection(db, 'blocks'),
      (snap) => {
        setBlocks(
          sortBy(
            snap.docs.map((d) => ({ ...(d.data() as BlockDoc), id: d.id })),
            (b) => b.name.toLowerCase(),
            'asc',
          ),
        );
        done();
      },
      onError,
    );
    const unsubBasements = onSnapshot(
      collection(db, 'basements'),
      (snap) => {
        setBasements(
          sortBy(
            snap.docs.map((d) => ({ ...(d.data() as BasementDoc), id: d.id })),
            (b) => {
              const ms = tsToMillis(b.updatedAt) ?? 0;
              return -b.level * 1_000_000_000_000 + ms;
            },
            'desc',
          ),
        );
        done();
      },
      onError,
    );
    return () => {
      unsubProjects();
      unsubBlocks();
      unsubBasements();
    };
  }, [enabled]);

  return { projects, blocks, basements, loading, error };
}
