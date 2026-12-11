import { create } from "zustand";

/** Lets code outside the Cloud sidebar (e.g. renaming a cloud file from
 *  its editor header) tell the Cloud list to reload. */
export const useCloudListEvents = create<{ version: number }>(() => ({ version: 0 }));

export function notifyCloudListChanged() {
  useCloudListEvents.setState((s) => ({ version: s.version + 1 }));
}
