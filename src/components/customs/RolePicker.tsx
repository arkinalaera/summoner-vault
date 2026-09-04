import type { Role } from "@/types/stats";
import { ROLE_ABBREVIATION } from "@/lib/customs";
import { cn } from "@/lib/utils";

const ROLES = Object.keys(ROLE_ABBREVIATION) as Exclude<Role, "UNKNOWN">[];

interface RolePickerProps {
  value: Role[];
  onChange: (roles: Role[]) => void;
  className?: string;
  disabled?: boolean;
}

/**
 * The roles a player is happy to take. Selecting none is a meaningful answer — it marks
 * the player as fill, and the balancer then hands them whatever is left over.
 */
export function RolePicker({ value, onChange, className, disabled }: RolePickerProps) {
  const toggle = (role: Role) => {
    onChange(value.includes(role) ? value.filter((r) => r !== role) : [...value, role]);
  };

  return (
    <div className={cn("flex items-center gap-1", className)} role="group" aria-label="Preferred roles">
      {ROLES.map((role) => {
        const active = value.includes(role);
        return (
          <button
            key={role}
            type="button"
            disabled={disabled}
            onClick={() => toggle(role)}
            aria-pressed={active}
            title={active ? `${role} selected` : `Add ${role}`}
            className={cn(
              "h-7 rounded-md border px-1.5 text-[10px] font-semibold tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40",
              active
                ? "border-primary/40 bg-primary/15 text-primary"
                : "border-border bg-background/40 text-muted-foreground hover:border-border hover:text-foreground",
            )}
          >
            {ROLE_ABBREVIATION[role]}
          </button>
        );
      })}
      {value.length === 0 && <span className="ml-1 text-[10px] text-muted-foreground">fill</span>}
    </div>
  );
}
