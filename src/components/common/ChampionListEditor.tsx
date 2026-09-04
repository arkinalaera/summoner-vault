import { X } from "lucide-react";
import { ChampionSelect } from "@/components/common/ChampionSelect";
import { getChampionById, getChampionIconUrl } from "@/lib/ddragon";
import { cn } from "@/lib/utils";

interface ChampionListEditorProps {
  value: number[];
  onChange: (ids: number[]) => void;
  /** at most this many champions, in order of preference */
  max?: number;
  placeholder?: string;
  className?: string;
  "aria-label"?: string;
}

/**
 * An ordered list of champions: the first is tried first, the next ones are fallbacks when
 * it is banned, taken or not owned. Chips remove; the picker appends.
 */
export function ChampionListEditor({ value, onChange, max = 10, placeholder = "Add a champion…", className, "aria-label": ariaLabel }: ChampionListEditorProps) {
  const add = (id: number | null) => {
    if (!id || value.includes(id) || value.length >= max) return;
    onChange([...value, id]);
  };
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)} aria-label={ariaLabel}>
      {value.map((id, index) => {
        const champion = getChampionById(id);
        return (
          <span key={id} className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background/60 py-0.5 pl-1 pr-1.5 text-xs">
            <span className="text-[10px] text-muted-foreground tnum">{index + 1}</span>
            {champion ? <img src={getChampionIconUrl(champion.key)} alt="" className="h-5 w-5 rounded" loading="lazy" /> : <span className="h-5 w-5 rounded bg-elevated" aria-hidden />}
            <span className="max-w-[110px] truncate font-medium">{champion?.name ?? `#${id}`}</span>
            <button type="button" onClick={() => onChange(value.filter((x) => x !== id))} className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground" aria-label={`Remove ${champion?.name ?? id}`}>
              <X className="h-3 w-3" />
            </button>
          </span>
        );
      })}
      {value.length < max && <ChampionSelect value={null} onValueChange={add} placeholder={placeholder} className="h-8 w-[170px] text-xs" />}
    </div>
  );
}
