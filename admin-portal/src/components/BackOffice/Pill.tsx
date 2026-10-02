/* A state, as a word with a dot. Colour here means state and nothing else:
   green is live / on the shelf / active, amber is held or waiting, slate is
   sold or ended, red is failed or gone. The word always carries the meaning;
   the colour only repeats it. */
import type { ReactNode } from "react";

export type PillTone = "green" | "amber" | "slate" | "red" | "blue";

const TONE: Record<PillTone, { box: string; dot: string }> = {
  green: { box: "bg-[#e7f4ef] text-[#0b6b4c]", dot: "bg-[#12805c]" },
  amber: { box: "bg-[#fbf3e2] text-[#8a5f0b]", dot: "bg-[#b07d18]" },
  slate: { box: "bg-[#eef1f5] text-[#475467]", dot: "bg-[#64748b]" },
  red: { box: "bg-[#fbeaea] text-[#9c1f15]", dot: "bg-[#b42318]" },
  blue: { box: "bg-[#eaf2ff] text-[#1f4f9c]", dot: "bg-[#2b6fd6]" },
};

/** `dense`: no taller than a line of small text, for a pill that sits on a line under something else. */
export const Pill = ({ tone, children, title, dense = false }: { tone: PillTone; children: ReactNode; title?: string; dense?: boolean }) => (
  <span
    title={title}
    className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2 text-[12px] font-semibold leading-4 ${dense ? "py-0" : "py-0.5"} ${TONE[tone].box}`}
  >
    <i aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${TONE[tone].dot}`} />
    <span className="min-w-0 truncate">{children}</span>
  </span>
);
