"use client";

import { useState } from "react";
import { initialsFor } from "@/lib/collab/colors";

interface AvatarProps {
  name: string;
  avatarUrl?: string | null;
  color: string;
  size?: number;
  title?: string;
}

/** A person's avatar with a ring in their collaboration colour. */
export function Avatar({ name, avatarUrl, color, size = 22, title }: AvatarProps) {
  // A photo that fails to load shows the initials instead of a broken image.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  return (
    <span
      role="img"
      aria-label={title ?? name}
      data-tip={title ?? name}
      className="relative inline-flex shrink-0 items-center justify-center rounded-full bg-paper dark:bg-paperDark text-[10px] font-semibold text-ink dark:text-inkDark overflow-hidden"
      style={{ width: size, height: size, boxShadow: `0 0 0 2px ${color}` }}
    >
      {avatarUrl && failedUrl !== avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={avatarUrl}
          alt=""
          className="h-full w-full object-cover"
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(avatarUrl)}
        />
      ) : (
        initialsFor(name)
      )}
    </span>
  );
}
