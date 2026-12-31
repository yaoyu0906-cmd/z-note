import { collabApi } from "@/lib/collab/api";
import { liveSession } from "@/lib/collab/liveClaims";
import { loadStoredBase, saveStoredBase } from "@/lib/collab/session";
import { contentHash, getSyncBase } from "@/lib/syncBase";

/**
 * Uploads a file that's shared with other people when no live session is
 * doing it (live editing couldn't start, or a [[link]] was updated in a
 * file that isn't open). Only writes over the text this device last saw:
 * if someone else has changed it since, nothing is written and this
 * throws. Opening the file then merges both.
 * Resolves to false when there's no cloud copy at this path yet.
 */
export async function pushSharedCopy(userId: string, cloudKey: string, path: string, content: string): Promise<boolean> {
  const row = await collabApi.lookup(cloudKey, path);
  if (!row || row.is_folder) return false;
  if (liveSession(row.id)) return true; // the open editor saves it
  const file = await collabApi.getFile(row.id);
  if (file.content === content) return true;
  const seen =
    loadStoredBase(row.id)?.content === file.content || getSyncBase(userId, cloudKey, path) === contentHash(file.content);
  if (!seen) throw new Error("Someone else changed this shared file. Open it to bring both versions together.");
  const result = await collabApi.write(row.id, file.version, content);
  if (!result.ok) throw new Error("Someone else just changed this shared file. Open it to bring both versions together.");
  saveStoredBase(row.id, result.version, content);
  return true;
}
