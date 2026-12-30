"use client";

import { useEffect, useState } from "react";

/** Whether this browser can open folders (Chrome and Edge on a computer).
 *  Known only after the page has loaded, so it's false until then. */
export function useFolderSupport(): boolean {
  const [supported, setSupported] = useState(false);
  useEffect(() => setSupported("showDirectoryPicker" in window), []);
  return supported;
}
