import { useState } from "react";
import { Check, ChevronDown, Funnel } from "lucide-react";
import type { DashboardRange } from "../../src/dashboard.ts";
import { DASHBOARD_RANGES, plansText, projectsText, type ProjectChoice } from "../../src/dashboardFormat.ts";
import { ProjectTile } from "./ProjectTile.tsx";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuGroupLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx";

/** The filter beside the view buttons: one period, and any number of projects. General, Detailed, and the activity numbers all follow it. */
export function FilterMenu({
  range,
  counts,
  onRange,
  projects,
  chosen,
  onProjects,
}: {
  range: DashboardRange;
  /** Plans in each period, in the chosen projects. Null while they load. */
  counts: Record<DashboardRange, number> | null;
  onRange: (range: DashboardRange) => void;
  /** Every project to choose from, with its plans in the chosen period. Empty when there is nothing to choose. */
  projects: Array<ProjectChoice & { plans: number }>;
  /** Keys of the chosen projects. Empty is all of them. */
  chosen: string[];
  onProjects: (keys: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [align, setAlign] = useState<"start" | "end">("start");
  function onOpenChange(next: boolean) {
    // The menu stays open while the button's words change, so it hangs from the edge that does not move.
    // Chosen as it opens and kept while it closes: another edge would move the menu as it fades out.
    if (next) setAlign(window.matchMedia("(min-width: 721px)").matches ? "end" : "start");
    setOpen(next);
  }
  const period = DASHBOARD_RANGES.find((item) => item.id === range)?.label;
  const names = projects.filter((project) => chosen.includes(project.key)).map((project) => project.name);
  const label = names.length > 0 ? `${period}, ${names.join(", ")}` : period;
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger className="dash-period" aria-label={`Filter: ${label}`} data-projects={names.length > 0 ? "" : undefined}>
        <Funnel aria-hidden="true" />
        <span className="dash-period-name">{period}</span>
        {names.length > 0 ? (
          <>
            <span className="dash-period-projects">{projectsText(names)}</span>
            <span className="dash-period-badge">{names.length}</span>
          </>
        ) : null}
        <ChevronDown aria-hidden="true" />
      </DropdownMenuTrigger>
      {/* A wide menu on a phone moves in from the screen's edge. It does not change to the other edge of
          the button, because that one moves with the button's words. */}
      <DropdownMenuContent className="dash-project-menu dash-period-menu" align={align} collisionAvoidance={{ align: "shift" }}>
        <DropdownMenuRadioGroup aria-label="Period" value={range} onValueChange={(next) => onRange(next as DashboardRange)}>
          {DASHBOARD_RANGES.map((item) => (
            <DropdownMenuRadioItem key={item.id} value={item.id} closeOnClick>
              {item.label}
              {counts ? <PlanCount plans={counts[item.id]} /> : null}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {projects.length > 0 ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuGroupLabel>Projects</DropdownMenuGroupLabel>
              <DropdownMenuCheckboxItem checked={names.length === 0} onCheckedChange={() => onProjects([])}>
                <span className="dash-period-check">{names.length === 0 ? <Check aria-hidden="true" /> : null}</span>
                <span className="dash-period-project">All projects</span>
              </DropdownMenuCheckboxItem>
              {projects.map((project) => {
                const on = chosen.includes(project.key);
                return (
                  <DropdownMenuCheckboxItem
                    key={project.key}
                    checked={on}
                    onCheckedChange={() => onProjects(on ? chosen.filter((key) => key !== project.key) : [...chosen, project.key])}
                  >
                    <span className="dash-period-check">{on ? <Check aria-hidden="true" /> : null}</span>
                    <ProjectTile project={project.key ? project.name : ""} />
                    <span className="dash-period-project" title={project.name}>
                      {project.name}
                    </span>
                    <PlanCount plans={project.plans} />
                  </DropdownMenuCheckboxItem>
                );
              })}
            </DropdownMenuGroup>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function PlanCount({ plans }: { plans: number }) {
  return (
    <>
      <span className="dash-period-count" aria-hidden="true">
        {plans}
      </span>
      <span className="dash-sr">{plansText(plans)}</span>
    </>
  );
}
