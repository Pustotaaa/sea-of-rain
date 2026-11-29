import { afterEach, expect, test, vi } from 'vitest';
import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { deleteWorld, loadWorld, storeWorld } from '../src/storage.ts';

afterEach(() => vi.unstubAllGlobals());

function mockLocalStorage() {
  const entries = new Map<string, string>();
  const storage = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => { entries.set(key, value); }),
  };
  vi.stubGlobal('localStorage', storage);
  return { entries, storage };
}

test('writes the latest snapshot before yielding on page exit', async () => {
  const { entries } = mockLocalStorage();
  const first = storeWorld({ elapsed: 10, blocks: 31 }, 'page-exit');
  const last = storeWorld({ elapsed: 12, blocks: 32 }, 'page-exit');
  const saved = entries.get('archipelago-world:page-exit');
  expect(JSON.parse(saved!).snapshot).toEqual({ elapsed: 12, blocks: 32 });
  await Promise.all([first, last]);
  await expect(loadWorld('page-exit')).resolves.toEqual({ elapsed: 12, blocks: 32 });
});

test('restores the newer IndexedDB snapshot when the synchronous write fails', async () => {
  const { storage } = mockLocalStorage();
  await storeWorld({ elapsed: 10 }, 'quota');
  storage.setItem.mockImplementation(() => { throw new DOMException('Storage is full', 'QuotaExceededError'); });
  await storeWorld({ elapsed: 12 }, 'quota');
  await expect(loadWorld('quota')).resolves.toEqual({ elapsed: 12 });
});

test('reads legacy snapshots and prevents a reset from resurrecting one', async () => {
  const { entries } = mockLocalStorage();
  const database = await openDB('archipelago-open-sea', 1, {
    upgrade(db) { db.createObjectStore('worlds'); },
  });
  const legacy = { version: 2, elapsed: 45 };
  await database.put('worlds', legacy, 'legacy');
  database.close();
  await expect(loadWorld('legacy')).resolves.toEqual(legacy);

  const reset = deleteWorld('legacy');
  const saved = entries.get('archipelago-world:legacy');
  expect(JSON.parse(saved!).snapshot).toBeNull();
  await reset;
  await expect(loadWorld('legacy')).resolves.toBeUndefined();
});
