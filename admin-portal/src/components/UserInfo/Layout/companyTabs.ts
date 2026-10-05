/* The pages of one company, with the names they have always had. */
import { Building2, FileText, Hash, LayoutDashboard, MessageSquareText, PhoneCall, UserRound, UsersRound, Video, WalletCards, type LucideIcon } from "lucide-react";

export const COMPANY_TABS: { path: string; label: string; icon: LucideIcon }[] = [
  { path: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { path: "profile", label: "Profile", icon: UserRound },
  { path: "members", label: "Users", icon: UsersRound },
  { path: "virtual-number", label: "Virtual Number", icon: Hash },
  { path: "plan-details", label: "Plan Details", icon: FileText },
  { path: "calls", label: "Calls", icon: PhoneCall },
  { path: "sms", label: "SMS", icon: MessageSquareText },
  { path: "meetings", label: "Video Meetings", icon: Video },
  { path: "top-up-billing", label: "Billing", icon: WalletCards },
  { path: "site", label: "Site", icon: Building2 },
];

/* Pages that are still reached by their address but are not on the tab bar. */
export const HIDDEN_TABS: Record<string, string> = { "did-billing": "Number billing", "plan-billing": "Plan billing", settings: "Settings" };

