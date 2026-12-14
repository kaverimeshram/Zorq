import type { AgentKind } from "@/types/domain";

type AvatarProps = { className?: string; title?: string };

function Svg({ className, title, children }: AvatarProps & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      {children}
    </svg>
  );
}

export function ZorqMark({ animated, ...props }: AvatarProps & { animated?: boolean }) {
  return (
    <Svg {...props}>
      <path
        d="M12 12H50L14 52H52"
        fill="none"
        stroke="var(--color-ember)"
        strokeWidth="11"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        className="k-check"
        d="m42 34 4.5 4.5L56 29"
        fill="none"
        stroke="#287650"
        strokeWidth="5.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {animated && (
        <g fill="var(--color-ink)">
          <rect className="eye" x="20" y="8.5" width="4" height="7" rx="2" />
          <rect className="eye" x="30" y="8.5" width="4" height="7" rx="2" />
        </g>
      )}
    </Svg>
  );
}

function Scout(props: AvatarProps) {
  return (
    <Svg {...props}>
      <path d="M32 6c14 0 24 10 24 24v26H8V30C8 16 18 6 32 6z" fill="var(--color-scout)" />
      <circle cx="46" cy="14" r="9" fill="none" stroke="var(--color-ink)" strokeWidth="4" />
      <path d="M52 20l6 6" stroke="var(--color-ink)" strokeWidth="4" strokeLinecap="round" />
      <rect x="22" y="26" width="5" height="10" rx="2.5" fill="var(--color-ink)" />
      <rect x="35" y="26" width="5" height="10" rx="2.5" fill="var(--color-ink)" />
    </Svg>
  );
}

function Analyst(props: AvatarProps) {
  return (
    <Svg {...props}>
      <rect x="8" y="10" width="48" height="46" rx="14" fill="var(--color-analyst)" />
      <rect x="16" y="22" width="13" height="10" rx="4" fill="none" stroke="#fff" strokeWidth="3" />
      <rect x="35" y="22" width="13" height="10" rx="4" fill="none" stroke="#fff" strokeWidth="3" />
      <path d="M29 27h6" stroke="#fff" strokeWidth="3" />
      <rect x="20" y="25" width="4" height="6" rx="2" fill="var(--color-ink)" />
      <rect x="39" y="25" width="4" height="6" rx="2" fill="var(--color-ink)" />
      <path d="M24 44h16" stroke="var(--color-ink)" strokeWidth="3" strokeLinecap="round" />
    </Svg>
  );
}

function Risk(props: AvatarProps) {
  return (
    <Svg {...props}>
      <path d="M32 6l24 8v18c0 14-10 22-24 26C18 54 8 46 8 32V14z" fill="var(--color-risk)" />
      <path d="M20 24l8 4M44 24l-8 4" stroke="var(--color-ink)" strokeWidth="3.5" strokeLinecap="round" />
      <rect x="23" y="30" width="5" height="8" rx="2.5" fill="var(--color-ink)" />
      <rect x="36" y="30" width="5" height="8" rx="2.5" fill="var(--color-ink)" />
      <path
        d="M26 46q6-4 12 0"
        stroke="var(--color-ink)"
        strokeWidth="3"
        fill="none"
        strokeLinecap="round"
      />
    </Svg>
  );
}

function Treasurer(props: AvatarProps) {
  return (
    <Svg {...props}>
      <circle cx="32" cy="34" r="24" fill="var(--color-treasurer)" />
      <circle
        cx="32"
        cy="34"
        r="18"
        fill="none"
        stroke="#d48a00"
        strokeWidth="2.5"
        strokeDasharray="3 4"
      />
      <path d="M20 10l6 8 6-10 6 10 6-8-2 12H22z" fill="var(--color-ink)" />
      <rect x="24" y="30" width="5" height="9" rx="2.5" fill="var(--color-ink)" />
      <rect x="35" y="30" width="5" height="9" rx="2.5" fill="var(--color-ink)" />
    </Svg>
  );
}

const AVATARS: Record<AgentKind, (props: AvatarProps) => React.ReactElement> = {
  scout: Scout,
  analyst: Analyst,
  risk: Risk,
  treasurer: Treasurer,
};

export function AgentAvatar({ kind, ...props }: AvatarProps & { kind: AgentKind }) {
  const Avatar = AVATARS[kind];
  return <Avatar {...props} />;
}
