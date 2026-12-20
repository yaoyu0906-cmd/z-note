/**
 * One live subscription per key, shared by everyone listening to that key.
 *
 * Why: the Supabase client is a single shared instance, and its
 * `channel(topic)` hands back the SAME channel when a topic is asked for
 * twice. With one note open in both split panes, the second pane's
 * `.on(...)` on that already-joined channel throws, and either pane's
 * `removeChannel` would cut the other off. So the channel is opened once,
 * events go to every listener, and it closes when the last one leaves.
 */
export function createSharedSubscriptions<T>(
  open: (key: string, dispatch: (value: T) => void) => () => void
) {
  const entries = new Map<string, { listeners: Set<(value: T) => void>; close: () => void }>();

  function subscribe(key: string, listener: (value: T) => void): () => void {
    let entry = entries.get(key);
    if (!entry) {
      const listeners = new Set<(value: T) => void>();
      const close = open(key, (value) => {
        for (const l of [...listeners]) l(value);
      });
      entry = { listeners, close };
      entries.set(key, entry);
    }
    const mine = entry;
    // Wrapped so the same function subscribed twice still counts twice.
    const wrapped = (value: T) => listener(value);
    mine.listeners.add(wrapped);
    let done = false;
    return () => {
      if (done) return;
      done = true;
      mine.listeners.delete(wrapped);
      if (mine.listeners.size === 0 && entries.get(key) === mine) {
        entries.delete(key);
        mine.close();
      }
    };
  }

  return { subscribe };
}
