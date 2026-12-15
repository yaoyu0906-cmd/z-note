"use client";

import { useCallback } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { closeDeletedTabs } from "@/lib/closeDeletedTabs";

/** Signs out after closing the tabs that need an account: your cloud
 *  files and notes shared with you. Left open, they'd turn into error
 *  messages ("Something went wrong…") the moment the account goes away. */
export function useSignOut() {
  const router = useRouter();
  const pathname = usePathname();
  const signOut = useAuthStore((s) => s.signOut);
  return useCallback(async () => {
    closeDeletedTabs((id) => id.startsWith("cloud::") || id.startsWith("collab::"), pathname, router.push);
    await signOut();
  }, [pathname, router, signOut]);
}
