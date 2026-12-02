"use client";

import { useState } from "react";

import { cn } from "@/lib/cn";
import { getInitials } from "@/lib/initials";

type UserAvatarProps = {
  avatarUrl?: string | null;
  className?: string;
  name: string;
  size?: "lg" | "md" | "sm" | "xl";
};

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps["size"]>, string> = {
  lg: "size-12 text-sm",
  md: "size-9 text-xs",
  sm: "size-7 text-[0.68rem]",
  xl: "size-20 text-xl",
};

export function UserAvatar({
  avatarUrl,
  className,
  name,
  size = "md",
}: UserAvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(avatarUrl && avatarUrl !== failedSrc);
  const initials = getInitials(name, { max: 2 }) || "US";

  if (showImage && avatarUrl) {
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        alt={`Foto de ${name}`}
        className={cn(
          "shrink-0 rounded-full border border-(--border) object-cover",
          SIZE_CLASSES[size],
          className,
        )}
        onError={() => setFailedSrc(avatarUrl)}
        src={avatarUrl}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-(--accent-softer) font-extrabold text-(--accent-ink) ring-1 ring-(--accent)/20",
        SIZE_CLASSES[size],
        className,
      )}
    >
      {initials}
    </span>
  );
}
