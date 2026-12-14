export function Icon({ name }: { name: string }) {
  return (
    <svg aria-hidden="true">
      <use href={`#${name}`} />
    </svg>
  );
}
export function Symbols() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <defs>
        <symbol id="scout" viewBox="0 0 64 64">
          <path
            d="M32 8c13 0 22 9 22 22v24c0 3-2 4-5 4H15c-3 0-5-1-5-4V30C10 17 19 8 32 8z"
            fill="var(--scout)"
          />
          <path d="M32 9c-2-5 1-9 7-9-1 5-3 8-7 9z" fill="#2f8a4f" />
          <circle cx="48" cy="18" r="8" fill="#ffffff55" stroke="var(--ink)" strokeWidth="3.5" />
          <path d="M54 24l5 5" stroke="var(--ink)" strokeWidth="3.5" strokeLinecap="round" />
          <rect className="eye" x="22" y="27" width="5" height="10" rx="2.5" fill="var(--ink)" />
          <rect className="eye" x="34" y="27" width="5" height="10" rx="2.5" fill="var(--ink)" />
        </symbol>
        <symbol id="analyst" viewBox="0 0 64 64">
          <rect x="8" y="10" width="48" height="46" rx="16" fill="var(--analyst)" />
          <rect
            x="15"
            y="22"
            width="14"
            height="11"
            rx="5"
            fill="#ffffff30"
            stroke="#fff"
            strokeWidth="2.6"
          />
          <rect
            x="35"
            y="22"
            width="14"
            height="11"
            rx="5"
            fill="#ffffff30"
            stroke="#fff"
            strokeWidth="2.6"
          />
          <path d="M29 27h6" stroke="#fff" strokeWidth="2.6" />
          <rect className="eye" x="20" y="24" width="4" height="7" rx="2" fill="var(--ink)" />
          <rect className="eye" x="40" y="24" width="4" height="7" rx="2" fill="var(--ink)" />
          <path
            d="M26 44q6 3 12 0"
            stroke="var(--ink)"
            strokeWidth="2.6"
            fill="none"
            strokeLinecap="round"
          />
        </symbol>
        <symbol id="risk" viewBox="0 0 64 64">
          <path d="M32 6l24 8v18c0 14-10 22-24 26C18 54 8 46 8 32V14z" fill="var(--risk)" />
          <path d="M19 24l9 4M45 24l-9 4" stroke="var(--ink)" strokeWidth="3.5" strokeLinecap="round" />
          <rect className="eye" x="23" y="30" width="5" height="9" rx="2.5" fill="var(--ink)" />
          <rect className="eye" x="36" y="30" width="5" height="9" rx="2.5" fill="var(--ink)" />
        </symbol>
        <symbol id="treasurer" viewBox="0 0 64 64">
          <circle cx="32" cy="36" r="23" fill="var(--treasurer)" />
          <circle
            cx="32"
            cy="36"
            r="17"
            fill="none"
            stroke="#c98500"
            strokeWidth="2.4"
            strokeDasharray="3 4"
          />
          <path d="M21 13l5 7 6-9 6 9 5-7-2 11H23z" fill="var(--ink)" />
          <rect className="eye" x="24" y="31" width="5" height="10" rx="2.5" fill="var(--ink)" />
          <rect className="eye" x="35" y="31" width="5" height="10" rx="2.5" fill="var(--ink)" />
        </symbol>
        <symbol id="gate" viewBox="0 0 64 64">
          <path d="M20 26v-6a12 12 0 0124 0v6" fill="none" stroke="var(--ink)" strokeWidth="4.5" />
          <rect x="10" y="24" width="44" height="34" rx="12" fill="var(--gate)" />
          <rect className="eye" x="23" y="34" width="5" height="10" rx="2.5" fill="#fff" />
          <rect className="eye" x="36" y="34" width="5" height="10" rx="2.5" fill="#fff" />
        </symbol>
        <symbol id="chair" viewBox="0 0 64 64">
          <path
            d="M10 30c0-12 10-22 22-22s22 10 22 22v18c0 6-4 10-10 10H20c-6 0-10-4-10-10z"
            fill="var(--chair)"
          />
          <path
            d="M14 12l8 6 10-12 10 12 8-6-3 12H17z"
            fill="var(--treasurer)"
            stroke="var(--ink)"
            strokeWidth="2"
          />
          <rect className="eye" x="23" y="30" width="5" height="10" rx="2.5" fill="var(--ink)" />
          <rect className="eye" x="36" y="30" width="5" height="10" rx="2.5" fill="var(--ink)" />
        </symbol>
        <symbol id="signer" viewBox="0 0 64 64">
          <rect x="10" y="12" width="44" height="44" rx="22" fill="#d9a77b" />
          <path d="M40 6l10 10-14 14-8 2 2-8z" fill="var(--ink)" />
          <rect className="eye" x="23" y="30" width="5" height="10" rx="2.5" fill="var(--ink)" />
          <rect className="eye" x="36" y="30" width="5" height="10" rx="2.5" fill="var(--ink)" />
        </symbol>
        <symbol id="squads" viewBox="0 0 64 64">
          <path d="M32 6l22 13v26L32 58 10 45V19z" fill="var(--squads)" />
          <rect className="eye" x="23" y="27" width="5" height="10" rx="2.5" fill="var(--ink)" />
          <rect className="eye" x="36" y="27" width="5" height="10" rx="2.5" fill="var(--ink)" />
        </symbol>
        <symbol id="audit" viewBox="0 0 64 64">
          <path
            d="M8 16c8-4 16-4 24 2 8-6 16-6 24-2v38c-8-4-16-4-24 2-8-6-16-6-24-2z"
            fill="var(--audit)"
          />
          <path d="M32 18v38" stroke="#7a5233" strokeWidth="2.5" />
          <rect className="eye" x="18" y="28" width="5" height="9" rx="2.5" fill="var(--ink)" />
          <rect className="eye" x="41" y="28" width="5" height="9" rx="2.5" fill="var(--ink)" />
        </symbol>
        <symbol id="evid" viewBox="0 0 64 64">
          <path d="M18 52a14 14 0 01-2-28 16 16 0 0131-4 13 13 0 011 32z" fill="var(--evid)" />
          <rect className="eye" x="24" y="30" width="5" height="9" rx="2.5" fill="var(--ink)" />
          <rect className="eye" x="36" y="30" width="5" height="9" rx="2.5" fill="var(--ink)" />
        </symbol>
        <symbol id="devnet" viewBox="0 0 64 64">
          <path d="M32 4l7 17 18 1-14 11 5 18-16-10-16 10 5-18L7 22l18-1z" fill="#9d6bf2" />
          <rect className="eye" x="25" y="25" width="4.5" height="9" rx="2.25" fill="var(--ink)" />
          <rect className="eye" x="35" y="25" width="4.5" height="9" rx="2.25" fill="var(--ink)" />
        </symbol>
        <symbol id="hardhat" viewBox="0 0 64 64">
          <path d="M10 34c0-12 10-22 22-22s22 10 22 22v20c0 3-2 4-5 4H15c-3 0-5-1-5-4z" fill="#9fd3ae" />
          <path d="M8 26h48v5H8zM14 26a18 14 0 0136 0z" fill="var(--treasurer)" />
          <rect className="eye" x="23" y="36" width="5" height="9" rx="2.5" fill="var(--ink)" />
          <rect className="eye" x="36" y="36" width="5" height="9" rx="2.5" fill="var(--ink)" />
        </symbol>
      </defs>
    </svg>
  );
}
