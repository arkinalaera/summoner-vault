import { cn } from "@/lib/utils";

const PALETTE = [
  "bg-primary/15 text-primary border-primary/30",
  "bg-brass/15 text-brass border-brass/30",
  "bg-tier-master/15 text-tier-master border-tier-master/30",
  "bg-tier-emerald/15 text-tier-emerald border-tier-emerald/30",
  "bg-info/15 text-info border-info/30",
  "bg-tier-grandmaster/15 text-tier-grandmaster border-tier-grandmaster/30",
];

function hash(value: string): number {
  let h = 0;
  for (let i = 0; i < value.length; i++) h = (h * 31 + value.charCodeAt(i)) >>> 0;
  return h;
}

export function tagColorClass(tag: string): string {
  return PALETTE[hash(tag.toLowerCase()) % PALETTE.length];
}

interface TagBadgeProps {
  tag: string;
  className?: string;
  onRemove?: () => void;
}

export function TagBadge({ tag, className, onRemove }: TagBadgeProps) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium leading-none", tagColorClass(tag), className)}>
      {tag}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="-mr-0.5 rounded px-0.5 opacity-70 hover:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          aria-label={`Remove tag ${tag}`}
        >
          ×
        </button>
      )}
    </span>
  );
}
