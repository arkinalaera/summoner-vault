import { useState } from "react";
import { getChampionIconUrl } from "@/lib/ddragon";
import { cn } from "@/lib/utils";

interface ChampionIconProps {
  championKey?: string;
  name: string;
  size?: number;
  className?: string;
}

export function ChampionIcon({ championKey, name, size = 32, className }: ChampionIconProps) {
  const [failed, setFailed] = useState(false);
  const src = championKey ? getChampionIconUrl(championKey) : undefined;
  if (!src || failed) {
    return (
      <div
        className={cn("flex shrink-0 items-center justify-center rounded-md bg-elevated text-[10px] font-semibold uppercase text-muted-foreground", className)}
        style={{ width: size, height: size }}
        title={name}
        aria-label={name}
      >
        {name.slice(0, 2)}
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={name}
      title={name}
      width={size}
      height={size}
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn("shrink-0 rounded-md object-cover", className)}
      style={{ width: size, height: size }}
    />
  );
}
