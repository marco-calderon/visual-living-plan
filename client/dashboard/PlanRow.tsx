import { ChevronDown } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { agentSeenAgo } from "../../src/agentPresence.ts";
import { lastUsedAt, openQuestions } from "../../src/dashboard.ts";
import { durationPhrase, formatDuration, formatWhen, outcomeLabel, phasesText, planPlace, planSummary, usedAgo } from "../../src/dashboardFormat.ts";
import type { ProgressPlan } from "../../src/planSteps.ts";
import { loadDiagrams, PlanDiagram } from "../progress/lazyDiagrams.tsx";
import { planHref } from "../progress/planHref.ts";
import { PlanQuestions, PlanRing } from "../progress/PlanName.tsx";
import { StepLine } from "../progress/PlanStepLine.tsx";
import { stepsDone } from "../progress/stepLine.ts";
import { PlanRowActions } from "./PlanRowActions.tsx";

/** An open row's quiet lines. A title that is cut in the row is whole here. */
function Summary({ plan, title, local }: { plan: ProgressPlan; title: string; local: boolean }) {
  const place = planPlace(plan);
  const summary = planSummary(plan, {
    agentSeen: agentSeenAgo(plan.agentSeenAt),
    verdict: outcomeLabel(plan.outcome),
    started: formatWhen(plan.startedAt),
    duration: durationPhrase(plan.status, formatDuration(plan.durationMs)),
    // On the hosted app the step slot names the published version.
    version: (!local && !plan.executionActive && plan.executionStep) || "",
    ...place,
  });
  return (
    <div className="dash-summary">
      {title ? <p className="dash-full-title">{title}</p> : null}
      <div className="dash-quiet">
        {summary.lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
        {summary.place ? <p className="dash-place">{summary.place}</p> : null}
      </div>
    </div>
  );
}

/**
 * One plan: its name, and its steps as a line of icons. The title opens the plan. A click anywhere
 * else on the row, or its chevron, opens its diagram, its details, and its actions in place. The
 * contents stay until a closing row has shrunk.
 */
export function PlanRow({
  plan,
  now,
  open,
  selected,
  onClick,
  offline,
  local,
  measuring,
  deleteText,
  onDelete,
  onMove,
}: {
  plan: ProgressPlan & { historyUrl?: string };
  now: number;
  open: boolean;
  /** Null while no selection is on. */
  selected: boolean | null;
  onClick: (event: MouseEvent<HTMLLIElement>) => void;
  offline: boolean;
  local: boolean;
  /** Some plans are read for the first time, so steps that are missing can still arrive. */
  measuring: boolean;
  deleteText: string;
  onDelete: () => Promise<boolean>;
  onMove: () => void;
}) {
  const steps = plan.steps?.nodes.length ? plan.steps : null;
  const title = plan.title || "Untitled plan";
  // A finished plan has no page to open, so its name is plain text.
  const openUrl = planHref(plan);
  const foldId = `dash-plan-${plan.id}`;
  const fold = useRef<HTMLDivElement>(null);
  const [filled, setFilled] = useState(open);
  if (open && !filled) setFilled(true);

  /** Drops the contents of a closed row once it no longer moves. With reduced motion that is at once. */
  function endFold() {
    if (!open && fold.current?.getAnimations().length === 0) setFilled(false);
  }
  useLayoutEffect(endFold, [open]);

  const name = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const text = name.current?.firstElementChild;
    if (open && text) setCut(text.scrollHeight > text.clientHeight + 1);
  }, [open, title]);

  // Only a changed plan draws its line and its diagram again.
  const line = useMemo(
    () => (steps ? <StepLine plan={plan} steps={steps} /> : <p className="progress-none">{plan.steps ? "This plan has no steps." : measuring ? "The steps are not read yet." : "The steps of this plan are not saved."}</p>),
    [plan, steps, measuring],
  );

  return (
    <li
      className="dash-row"
      data-plan={plan.id}
      data-selected={selected ? "" : undefined}
      data-asking={openQuestions(plan) > 0 ? "" : undefined}
      data-open={open ? "" : filled ? "closing" : undefined}
      onClick={onClick}
      onPointerEnter={() => void loadDiagrams().catch(() => undefined)}
    >
      <div className="dash-row-head">
        <div className="dash-row-name">
          {selected === null ? (
            <PlanRing plan={plan} />
          ) : (
            <span className="dash-check">
              {/* The row's click changes it, also the one a press of Space sends. */}
              <input type="checkbox" checked={selected} readOnly aria-label={`Select ${title}`} />
            </span>
          )}
          <span className="dash-row-title" ref={name} title={title}>
            {openUrl && selected === null ? <a href={openUrl}>{title}</a> : <span>{title}</span>}
          </span>
          <p>
            <PlanQuestions plan={plan} />
            <span className="progress-meta dash-row-when">
              {steps ? `${stepsDone(steps)} of ${steps.nodes.length}` : phasesText(plan)} · {usedAgo(lastUsedAt(plan, now), now)}
            </span>
          </p>
        </div>
        {line}
        <button type="button" className="dash-chevron" aria-label={`Details for ${title}`} aria-expanded={open} aria-controls={foldId}>
          <ChevronDown />
        </button>
      </div>
      <div className="dash-row-fold" id={foldId} ref={fold} onTransitionEnd={endFold} onTransitionCancel={endFold}>
        <div className="dash-row-clip">
          {filled ? (
            <div className="dash-row-body">
              {steps ? (
                <div inert={!open}>
                  <PlanDiagram plan={plan} steps={steps} />
                </div>
              ) : null}
              <div className="dash-row-foot">
                <Summary plan={plan} title={cut ? title : ""} local={local} />
                <PlanRowActions
                  openUrl={openUrl}
                  title={title}
                  offline={offline}
                  planId={plan.id}
                  showVersions={Boolean(plan.id && plan.historyUrl)}
                  deleteText={deleteText}
                  onDelete={onDelete}
                  onMove={onMove}
                  inert={!open}
                />
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </li>
  );
}
