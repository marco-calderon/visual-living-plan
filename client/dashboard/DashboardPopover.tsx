import { useRef, type ReactNode } from "react";
import { placePopover } from "../../src/dashboardRows.ts";

/** An icon button and the native popover it opens. The browser closes it and returns focus. */
export function DashboardPopover({
  id,
  label,
  icon,
  className,
  marked = false,
  fixed = false,
  children,
}: {
  id: string;
  label: string;
  icon: ReactNode;
  className?: string;
  /** Shows a dot on the button. */
  marked?: boolean;
  /** The button stays put while the page scrolls. */
  fixed?: boolean;
  children: ReactNode;
}) {
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={button}
        type="button"
        className="dash-icon-btn"
        aria-label={label}
        title={label}
        data-on={marked ? "" : undefined}
        popoverTarget={id}
      >
        {icon}
      </button>
      <div
        id={id}
        popover="auto"
        role="group"
        aria-label={label}
        className={["dash-pop", className].filter(Boolean).join(" ")}
        onBeforeToggle={(event) => {
          if (event.newState === "open" && button.current) placePopover(button.current, event.currentTarget, fixed);
        }}
      >
        {children}
      </div>
    </>
  );
}
