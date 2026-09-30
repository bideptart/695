import type { ChatNavLabelItem, ChatNavTeamItem } from '@/interfaces/chat-nav-interface';

/**
 * Display-name lookups for the `team`/`labels` ids on a Conversation
 * (interfaces/conversation-interface.ts) — both are always ids (a Team's
 * numeric id as a string; a Label's numeric id as a string, once wired to
 * inbox-api — see hooks/messenger/use-chat-nav.ts / lib/messenger/inbox-mappers.ts),
 * never a display string, so the actual name always comes from the real
 * teams/labels list (the same one the Chat nav's Teams/Labels sections
 * render from) rather than a hardcoded map. Both take that list as an
 * argument for exactly that reason — see contact-panel.tsx/message-thread.tsx,
 * which now receive `teams`/`labels` as props (from useChatNav()) instead
 * of importing mock data directly.
 */
export const teamLabel = (team: string | null, teams: ChatNavTeamItem[]): string | null => {
  if (!team) return null;
  return teams.find((t) => t.id === team)?.name ?? team;
};

export const labelDisplay = (label: string, labels: ChatNavLabelItem[]): string => {
  const match = labels.find((l) => l.id === label);
  if (match) return match.name;
  return label.charAt(0).toUpperCase() + label.slice(1);
};

/** The Contact panel's "Team" assignment select derives its options
 * straight from the real teams list now — no separate TEAM_OPTIONS
 * constant needed (contact-panel.tsx maps `teams` directly). */

