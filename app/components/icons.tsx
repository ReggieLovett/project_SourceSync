import type { ReactNode } from "react";

// One authored icon set: 24px grid, 1.6 stroke, square caps and mitred joins to
// match the square-cornered UI. Decorative; the buttons carry their own labels.

type IconProps = { size?: number };

function Icon({ size = 20, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function ChatIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 5h16v11H10.5L6 19.5V16H4z" />
    </Icon>
  );
}

/** A seal with a tick: the checker. */
export function CheckerIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="4" y="4" width="16" height="16" />
      <path d="M8.5 12.5l2.5 2.5 4.5-5" />
    </Icon>
  );
}

export function ImportIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 4v10M8 10.5l4 4 4-4M4 15v5h16v-5" />
    </Icon>
  );
}

/** Stacked sheets: many items at once. */
export function BatchIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="8" y="4" width="12" height="12" />
      <path d="M4.5 8v11.5H16" />
    </Icon>
  );
}

/** A clock face: past conversations and checks. */
export function HistoryIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 7.5V12l3 2" />
    </Icon>
  );
}

/**
 * A gauge: how much of the free plans is left. `fraction` (0 empty, 1 full) points
 * the needle; without it the needle rests at its usual three-quarters.
 */
export function LimitsIcon({ fraction, ...props }: IconProps & { fraction?: number | null }) {
  const f = fraction === null || fraction === undefined ? 0.72 : Math.min(Math.max(fraction, 0), 1);
  const angle = Math.PI * (1 - f);
  const x = (12 + 5.6 * Math.cos(angle)).toFixed(2);
  const y = (16.5 - 5.6 * Math.sin(angle)).toFixed(2);
  return (
    <Icon {...props}>
      <path d="M4.5 16.5a7.5 7.5 0 0 1 15 0M4 19.5h16" />
      <path d={`M12 16.5L${x} ${y}`} />
      <rect x="11.1" y="15.6" width="1.8" height="1.8" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
    </Icon>
  );
}

export function AttachIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 5.5v13M5.5 12h13" />
    </Icon>
  );
}

export function SendIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 19V5.5M6.5 11L12 5.5 17.5 11" />
    </Icon>
  );
}

export function StopIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="7.5" y="7.5" width="9" height="9" fill="currentColor" />
    </Icon>
  );
}
