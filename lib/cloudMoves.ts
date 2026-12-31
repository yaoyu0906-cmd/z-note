/**
 * Renaming or moving a synced item also renames its cloud copy, a moment
 * later. Those cloud renames run one after another (moving a file away and
 * back quickly must not cross), and a save that touches the same path
 * waits for them: before that, it would write to the wrong cloud file.
 */

interface Place {
  workspaceId: string;
  path: string;
}

const waiting = new Set<{ places: Place[]; done: Promise<void> }>();
let last: Promise<void> = Promise.resolve();

const overlap = (a: string, b: string) => a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);

export function queueCloudMove(places: Place[], run: () => Promise<void>): void {
  const done = last.then(run).catch((err) => console.error("Couldn't rename the cloud copy.", err));
  last = done;
  const entry = { places, done };
  waiting.add(entry);
  void done.then(() => waiting.delete(entry));
}

/** Resolves once no cloud rename asked for so far touches this path. */
export async function cloudMovesDone(workspaceId: string, path: string): Promise<void> {
  const touching = [...waiting].filter((w) => w.places.some((p) => p.workspaceId === workspaceId && overlap(p.path, path)));
  await Promise.all(touching.map((w) => w.done));
}
