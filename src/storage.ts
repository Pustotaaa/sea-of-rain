import { openDB, type DBSchema } from 'idb';

interface WorldDatabase extends DBSchema { worlds: { key: string; value: unknown } }
let database: ReturnType<typeof openDB<WorldDatabase>> | undefined;
function db() {
  return database ??= openDB<WorldDatabase>('archipelago-open-sea', 1, {
    upgrade(database) { if (!database.objectStoreNames.contains('worlds')) database.createObjectStore('worlds'); },
    terminated() { database = undefined; },
  }).catch(error => { database = undefined; throw error; });
}
type Checkpoint = { format: 'archipelago-checkpoint'; revision: number; snapshot: unknown };
const checkpointKey = (slot: string) => `archipelago-world:${slot}`;
function isCheckpoint(value: unknown): value is Checkpoint {
  if (!value || typeof value !== 'object') return false;
  const checkpoint = value as Checkpoint;
  return checkpoint.format === 'archipelago-checkpoint' && Number.isSafeInteger(checkpoint.revision) && 'snapshot' in checkpoint;
}

let revision = 0;
let writeQueue = Promise.resolve();
export async function loadWorld<T>(slot = 'sandbox'): Promise<T | undefined> {
  let local: Checkpoint | undefined;
  try {
    const raw = localStorage.getItem(checkpointKey(slot));
    const parsed: unknown = raw === null ? undefined : JSON.parse(raw);
    if (isCheckpoint(parsed)) local = parsed;
  } catch { /* IndexedDB may still be available. */ }
  let stored: unknown;
  try { stored = await (await db()).get('worlds', slot); }
  catch (error) { if (!local) throw error; }
  const indexed = isCheckpoint(stored) ? stored : undefined;
  const latest = local && (!indexed || local.revision >= indexed.revision) ? local : indexed;
  if (!latest) return stored as T | undefined;
  revision = Math.max(revision, latest.revision);
  return latest.snapshot === null ? undefined : latest.snapshot as T;
}

function writeCheckpoint(snapshot: unknown, slot: string) {
  revision = Math.max(Date.now(), revision + 1);
  const checkpoint: Checkpoint = { format: 'archipelago-checkpoint', revision, snapshot: structuredClone(snapshot) };
  let written = false;
  // The document can be unloaded before an IndexedDB transaction commits.
  try {
    localStorage.setItem(checkpointKey(slot), JSON.stringify(checkpoint));
    written = true;
  } catch { /* Fall back to the IndexedDB transaction. */ }
  const operation = writeQueue.then(async () => {
    const tx = (await db()).transaction('worlds', 'readwrite');
    const previous = await tx.store.get(slot);
    if (!isCheckpoint(previous) || previous.revision <= checkpoint.revision) await tx.store.put(checkpoint, slot);
    await tx.done;
  });
  writeQueue = operation.catch(() => {});
  return written ? Promise.resolve() : operation;
}

export const storeWorld = (snapshot: unknown, slot = 'sandbox') => writeCheckpoint(snapshot, slot);
export const deleteWorld = (slot = 'sandbox') => writeCheckpoint(null, slot);
