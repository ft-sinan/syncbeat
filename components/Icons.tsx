import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { size?: number };

const base = (size = 18) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.7,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
});

export const IconPlay = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} fill="currentColor" stroke="none">
    <path d="M8 5.6c0-.8.9-1.2 1.5-.8l8 6.4c.5.4.5 1.2 0 1.6l-8 6.4c-.6.4-1.5 0-1.5-.8V5.6Z" />
  </svg>
);

export const IconPause = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} fill="currentColor" stroke="none">
    <rect x="7" y="5.5" width="3.4" height="13" rx="1.3" />
    <rect x="13.6" y="5.5" width="3.4" height="13" rx="1.3" />
  </svg>
);

export const IconPrev = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M18.5 6.4v11.2L9 12l9.5-5.6Z" fill="currentColor" stroke="none" />
    <path d="M6 5.5v13" strokeWidth="1.9" />
  </svg>
);

export const IconNext = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M5.5 6.4v11.2L15 12 5.5 6.4Z" fill="currentColor" stroke="none" />
    <path d="M18 5.5v13" strokeWidth="1.9" />
  </svg>
);

export const IconVolume = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M4 9.5h3L12 5.5v13L7 14.5H4v-5Z" />
    <path d="M16 9.2a4 4 0 0 1 0 5.6M18.6 6.8a7.4 7.4 0 0 1 0 10.4" />
  </svg>
);

export const IconMute = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M4 9.5h3L12 5.5v13L7 14.5H4v-5Z" />
    <path d="M16.5 10l4 4M20.5 10l-4 4" />
  </svg>
);

export const IconSpeaker = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <rect x="5.5" y="3.5" width="13" height="17" rx="2.4" />
    <circle cx="12" cy="15" r="3.2" />
    <circle cx="12" cy="7.6" r="1.2" fill="currentColor" stroke="none" />
  </svg>
);

export const IconUpload = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M12 16.5V4.5M7.5 9 12 4.5 16.5 9" />
    <path d="M4 15.5v3A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5v-3" />
  </svg>
);

export const IconTrash = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M4.5 7h15M9.5 7V5.2A1.2 1.2 0 0 1 10.7 4h2.6a1.2 1.2 0 0 1 1.2 1.2V7" />
    <path d="M6.5 7l.8 11.4A1.6 1.6 0 0 0 8.9 20h6.2a1.6 1.6 0 0 0 1.6-1.6L17.5 7" />
    <path d="M10.5 11v5M13.5 11v5" />
  </svg>
);

export const IconPlus = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);

export const IconSearch = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <circle cx="10.8" cy="10.8" r="6.3" />
    <path d="M15.6 15.6 20.5 20.5" />
  </svg>
);

export const IconX = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

export const IconCheck = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M4.5 12.5 9.5 17.5 19.5 6.5" />
  </svg>
);

export const IconClock = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <circle cx="12" cy="12" r="8.2" />
    <path d="M12 7.2V12l3.2 2" />
  </svg>
);

export const IconWifi = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M4 9.4a12 12 0 0 1 16 0M7.2 12.8a7.4 7.4 0 0 1 9.6 0M10.2 16.1a2.9 2.9 0 0 1 3.6 0" />
    <circle cx="12" cy="19" r="1" fill="currentColor" stroke="none" />
  </svg>
);

export const IconDisc = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="2.4" />
  </svg>
);

export const IconCopy = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
    <path d="M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
  </svg>
);

export const IconArrowRight = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M5 12h13M13 6.5 18.5 12 13 17.5" />
  </svg>
);

export const IconRefresh = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
    <path d="M19.5 4.5V9H15" />
  </svg>
);

export const IconQueue = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M4 7h11M4 12h11M4 17h7" />
    <path d="M18 10v8M18 10l2.5-.8" />
  </svg>
);

export const IconBolt = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M13.5 3 5 13.5h5.5L10 21l8.5-10.5H13L13.5 3Z" />
  </svg>
);
