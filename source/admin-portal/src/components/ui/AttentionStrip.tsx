/* The things somebody should do something about.
 *
 * Every other panel on this page describes what has already happened. This one
 * is the only part an operator can act on today: seventeen plans lapse this
 * month, six already have, two companies have not settled. Those numbers were
 * in the data all along and were not on any screen.
 *
 * Each tile navigates into the Companies list, because a number you cannot act
 * on is trivia. The colour is the severity, not decoration - amber is a
 * deadline, red is a failure, grey is neutral.
 */

import { useNavigate } from "react-router";
import type { LucideIcon } from "lucide-react";
import { Reveal } from "./Motion";
import { count } from "../../lib/format";

export interface AttentionItem {
    label: string;
    value: number;
    icon: LucideIcon;
    /** "urgent" red, "warn" amber, "good" green, "calm" slate. */
    severity: "urgent" | "warn" | "good" | "calm";
    hint: string;
    to?: string;
}

const SKIN: Record<AttentionItem["severity"], { wrap: string; chip: string }> = {
    urgent: {
        wrap: "border-red-100 bg-gradient-to-br from-[#fef2f2] to-white hover:border-red-200",
        chip: "bg-red-100 text-red",
    },
    warn: {
        wrap: "border-[#fde9c8] bg-gradient-to-br from-[#fffaf0] to-white hover:border-[#fbd89a]",
        chip: "bg-[#fdf0d5] text-[#a86a12]",
    },
    good: {
        wrap: "border-green-600 bg-gradient-to-br from-green-500 to-white hover:border-green-300",
        chip: "bg-green-500 text-green-900",
    },
    calm: {
        wrap: "border-hairline bg-gradient-to-br from-grey-100 to-white hover:border-grey-400",
        chip: "bg-grey-100 text-grey-800",
    },
};

const AttentionStrip = ({ items }: { items: AttentionItem[] }) => {
    const navigate = useNavigate();

    return (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {items.map((item, index) => {
                const skin = SKIN[item.severity];
                const Icon = item.icon;
                /* A count of zero is good news, so it stops shouting: no tint,
                   no colour, just the fact. Leaving it red would train people to
                   ignore the colour. */
                const quiet = item.value === 0;
                const wrap = quiet ? SKIN.calm.wrap : skin.wrap;
                const chip = quiet ? SKIN.calm.chip : skin.chip;

                return (
                    <Reveal key={item.label} delay={index * 55}>
                        <button
                            type="button"
                            onClick={() => item.to && navigate(item.to)}
                            className={`mcm-lift flex h-full w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors ${wrap} ${item.to ? "cursor-pointer" : "cursor-default"}`}
                        >
                            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${chip}`}>
                                <Icon className="h-[18px] w-[18px]" />
                            </span>
                            <span className="min-w-0">
                                <span className="block text-lg font-semibold leading-tight text-secondary tabular-nums">
                                    {count(item.value)}
                                </span>
                                <span className="block truncate text-[12px] font-medium text-grey-800">
                                    {item.label}
                                </span>
                                <span className="block truncate text-[11px] text-grey-600">{item.hint}</span>
                            </span>
                        </button>
                    </Reveal>
                );
            })}
        </div>
    );
};

export default AttentionStrip;
