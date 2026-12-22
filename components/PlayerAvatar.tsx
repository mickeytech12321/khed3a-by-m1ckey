"use client";

import { useState } from "react";
import {
  avatarBadgeClass,
  avatarInitial,
  profilePortraitUrl,
} from "@/lib/avatars";

/**
 * A player's shared profile picture: the cartoon portrait chosen on the
 * central accounts page when the seed names one, otherwise the legacy
 * badge colour with the name's initial (also the fallback if the image
 * fails to load). Decorative — the name next to it carries the meaning.
 * Khed3a shape: rounded-xl like the lobby's old initial tile.
 */
export function PlayerAvatar({
  name,
  seed,
  className = "h-9 w-9 text-sm",
}: {
  name: string;
  seed?: string | null;
  className?: string;
}) {
  const [failedSeed, setFailedSeed] = useState<string | null>(null);
  const url = profilePortraitUrl(seed);
  if (url && failedSeed !== seed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt=""
        aria-hidden
        width={72}
        height={72}
        loading="lazy"
        data-avatar-seed={seed ?? ""}
        data-avatar-kind="portrait"
        onError={() => setFailedSeed(seed ?? "")}
        className={`${className} shrink-0 rounded-xl border border-white/15 object-cover`}
      />
    );
  }
  return (
    <span
      aria-hidden
      data-avatar-seed={seed ?? ""}
      data-avatar-kind="fallback"
      className={`${className} ${avatarBadgeClass(seed)} flex shrink-0 items-center justify-center rounded-xl border border-white/15 font-black text-white`}
    >
      {avatarInitial(name)}
    </span>
  );
}
