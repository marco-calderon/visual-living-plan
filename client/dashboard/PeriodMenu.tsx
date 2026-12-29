import { CalendarDays, ChevronDown } from "lucide-react";
import type { DashboardRange } from "../../src/dashboard.ts";
import { DASHBOARD_RANGES, plansText } from "../../src/dashboardFormat.ts";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "../ui/dropdown-menu.tsx";

/** The time filter beside the view buttons. General, Detailed, and the activity numbers all follow it. */
export function PeriodMenu({
  range,
  counts,
  onChange,
}: {
  range: DashboardRange;
  /** Plans in each period. Null while they load. */
  counts: Record<DashboardRange, number> | null;
  onChange: (range: DashboardRange) => void;
}) {
  const label = DASHBOARD_RANGES.find((item) => item.id === range)?.label;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="dash-period" aria-label={`Period: ${label}`}>
        <CalendarDays aria-hidden="true" />
        <span>{label}</span>
        <ChevronDown aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="dash-project-menu dash-period-menu" align="start">
        <DropdownMenuRadioGroup value={range} onValueChange={(next) => onChange(next as DashboardRange)}>
          {DASHBOARD_RANGES.map((item) => (
            <DropdownMenuRadioItem key={item.id} value={item.id} closeOnClick>
              {item.label}
              {counts ? (
                <>
                  <span className="dash-period-count" aria-hidden="true">
                    {counts[item.id]}
                  </span>
                  <span className="dash-sr">{plansText(counts[item.id])}</span>
                </>
              ) : null}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
