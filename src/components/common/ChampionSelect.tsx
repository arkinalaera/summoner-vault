import { useState } from "react";
import { ChevronsUpDown, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "../ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "../ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../ui/popover";
import { getChampions, getChampionIconUrl } from "@/lib/ddragon";

interface ChampionSelectProps {
  value: number | null;
  onValueChange: (value: number | null) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

export function ChampionSelect({
  value,
  onValueChange,
  placeholder = "Select champion...",
  disabled = false,
  className,
}: ChampionSelectProps) {
  const [open, setOpen] = useState(false);
  const champions = getChampions();

  const selectedChampion = value
    ? champions.find((c) => c.id === value)
    : null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn("w-[160px] justify-between", className)}
        >
          <span className="flex items-center gap-2 truncate">
            {selectedChampion && (
              <img
                src={getChampionIconUrl(selectedChampion.key)}
                alt={selectedChampion.name}
                className="w-4 h-4 rounded"
              />
            )}
            {selectedChampion ? selectedChampion.name : placeholder}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[200px] p-0">
        <Command>
          <CommandInput placeholder="Search champion..." />
          <CommandList>
            <CommandEmpty>No champion found.</CommandEmpty>
            <CommandGroup>
              {/* None option */}
              <CommandItem
                value="none"
                onSelect={() => {
                  onValueChange(null);
                  setOpen(false);
                }}
              >
                <X className={cn(
                  "mr-2 h-4 w-4",
                  value === null ? "opacity-100" : "opacity-0"
                )} />
                None
              </CommandItem>
              {/* Champion list */}
              {champions.map((champion) => (
                <CommandItem
                  key={champion.id}
                  value={champion.name}
                  onSelect={() => {
                    onValueChange(champion.id);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex items-center gap-2",
                    value === champion.id && "bg-accent"
                  )}
                >
                  <img
                    src={getChampionIconUrl(champion.key)}
                    alt={champion.name}
                    className="w-5 h-5 rounded"
                  />
                  {champion.name}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
