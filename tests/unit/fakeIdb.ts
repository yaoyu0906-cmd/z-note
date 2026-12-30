/** Test-only stand-in for the few IndexedDB calls Z-Note makes. What's put
 *  in survives as long as the test wants, like a real browser across reloads. */
type Row = Record<string, unknown>;

export const failPuts = { on: false };

export function installFakeIndexedDb() {
  const stores = new Map<string, Map<string, Row>>();
  const later = (fn: () => void) => setTimeout(fn, 0);
  const request = (result: unknown) => {
    const req = { result, error: null, onsuccess: null as null | (() => void), onerror: null as null | (() => void) };
    later(() => req.onsuccess?.());
    return req;
  };
  const db = {
    createObjectStore: (name: string) => void stores.set(name, new Map()),
    close: () => {},
    transaction(name: string) {
      const rows = stores.get(name)!;
      const tx = { error: null as unknown, oncomplete: null as null | (() => void), onerror: null as null | (() => void), onabort: null as null | (() => void) };
      later(() => later(() => (tx.error ? tx.onerror?.() : tx.oncomplete?.())));
      return Object.assign(tx, {
        objectStore: () => ({
          put(value: Row) {
            if (failPuts.on) tx.error = new Error("no space");
            else rows.set(value.id as string, structuredClone(value));
            return request(undefined);
          },
          delete(id: string) {
            rows.delete(id);
            return request(undefined);
          },
          getAll: () => request([...rows.values()].map((r) => structuredClone(r))),
        }),
      });
    },
  };
  (globalThis as unknown as { indexedDB: unknown }).indexedDB = {
    open() {
      const req = { result: db, error: null, onupgradeneeded: null as null | (() => void), onsuccess: null as null | (() => void), onerror: null };
      later(() => {
        if (stores.size === 0) req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  };
  return { clear: () => stores.forEach((s) => s.clear()) };
}
