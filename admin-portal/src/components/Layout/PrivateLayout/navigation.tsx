//@ts-nocheck
import { BadgeDollarSign, CreditCard, BellRing, Boxes, Building2, ClipboardList, FileText, Globe2, KeyRound, LayoutDashboard, MessageSquareText, Network, Package, PhoneCall, PhoneForwarded, ShieldAlert, ShieldCheck, Video, WalletCards } from "lucide-react";
import { Printer as FaxLinesIcon } from "lucide-react";

export const PRIVATE_NAV_SECTIONS = [
  {
    title: "Overview",
    items: [
      {
        label: "Dashboard",
        to: "/dashboard",
        icon: LayoutDashboard,
        matchPrefixes: ["/dashboard"],
      },
    ],
  },
  {
    title: "Management",
    items: [
      {
        label: "Companies",
        to: "/companies",
        icon: Building2,
        matchPrefixes: ["/companies"],
      },
      {
        label: "Plans",
        to: "/plans",
        icon: ClipboardList,
        matchPrefixes: ["/plans", "/company-plan-details"],
      },
      {
        label: "Add-ons",
        to: "/add-ons",
        icon: Package,
        matchPrefixes: ["/add-ons"],
      },
      {
        label: "DID Numbers",
        to: "/did-numbers",
        icon: PhoneForwarded,
        matchPrefixes: ["/did-numbers"],
      },
      {
        label: "Number Stock",
        to: "/did-inventory",
        icon: Boxes,
        matchPrefixes: ["/did-inventory"],
      },
      /* Fax lines sits with the other number screens. `permission` is the key
         the screen asks under (components/BackOffice/access.ts); the sidebar
         does not filter on it yet. */
      {
        label: "Fax Lines",
        to: "/fax-lines",
        icon: FaxLinesIcon,
        matchPrefixes: ["/fax-lines"],
        permission: "fax.view",
      },
      {
        label: "DID Cost",
        to: "/did-package-list",
        icon: WalletCards,
        matchPrefixes: ["/did-package-list"],
      },
      {
        label: "DID Country",
        to: "/did-country",
        icon: Globe2,
        matchPrefixes: ["/did-country"],
      },
      {
        label: "Custom Plan Request",
        to: "/custom-plan-request",
        icon: FileText,
        matchPrefixes: ["/custom-plan-request"],
      },
      {
        label: "AI Management",
        to: "/ai-management",
        icon: FileText,
        matchPrefixes: ["/ai-management"],
      },
      {
        label: "Notifications",
        to: "/notifications",
        icon: BellRing,
        matchPrefixes: ["/notifications"],
      },
    ],
  },
  {
    title: "Reports",
    items: [
      {
        label: "Call Analytics",
        to: "/call-history",
        icon: PhoneCall,
        matchPrefixes: ["/call-history"],
      },
      {
        label: "Video Meetings",
        to: "/company-meetings",
        icon: Video,
        matchPrefixes: ["/company-meetings"],
      },
      {
        label: "SMS Analytics",
        to: "/sms-history",
        icon: MessageSquareText,
        matchPrefixes: ["/sms-history"],
      },
    ],
  },
  {
    title: "Financials",
    items: [
      {
        label: "Payments",
        to: "/billing",
        icon: BadgeDollarSign,
        matchPrefixes: ["/billing"],
      },
    ],
  },
  {
    title: "Security",
    items: [
      {
        label: "Alerts",
        to: "/alerts",
        icon: ShieldAlert,
        matchPrefixes: ["/alerts", "/rules", "/alert-recipients"],
      },
      {
        label: "Master OTP",
        to: "/master-otp",
        icon: KeyRound,
        matchPrefixes: ["/master-otp"],
      },
    ],
  },
  {
    title: "Settings",
    items: [
      // {
      //   label: "Carrier",
      //   to: "/carrier",
      //   icon: Network,
      //   matchPrefixes: ["/carrier"],
      // },
      {
        label: "Payment mode (Stripe)",
        to: "/payment-modes",
        icon: CreditCard,
        matchPrefixes: ["/payment-modes"],
      },
      {
        label: "SMPP Gateways",
        to: "/smpp-gateway",
        icon: Network,
        matchPrefixes: ["/smpp-gateway"],
      },
      {
        label: "SMS Compliance",
        to: "/sms-compliance",
        icon: ShieldCheck,
        matchPrefixes: ["/sms-compliance"],
      },
      {
        label: "RCS Compliance",
        to: "/rcs-compliance",
        icon: ShieldCheck,
        matchPrefixes: ["/rcs-compliance"],
      },
      {
        label: "Rate Cards",
        to: "/rates",
        icon: FileText,
        matchPrefixes: ["/rates"],
      },
      // {
      //   label: "DNC",
      //   to: "/dnc",
      //   icon: ShieldCheck,
      //   matchPrefixes: ["/dnc"],
      // },
    ],
  },
];

const PAGE_TITLES = [
  { prefix: "/rates/call-details", title: "Rate Card Details" },
  { prefix: "/company-plan-details", title: "Plan Details" },
  { prefix: "/dashboard", title: "Dashboard" },
  { prefix: "/companies", title: "Companies" },
  { prefix: "/plans", title: "Plans" },
  { prefix: "/add-ons", title: "Add-ons" },
  { prefix: "/did-numbers", title: "DID Numbers" },
  { prefix: "/did-inventory", title: "Number Stock" },
  { prefix: "/fax-lines", title: "Fax Lines" },
  { prefix: "/payment-modes", title: "Payment mode (Stripe)" },
  { prefix: "/did-package-list", title: "DID Cost" },
  { prefix: "/did-country", title: "DID Country" },
  { prefix: "/custom-plan-request", title: "Custom Plan Request" },
  { prefix: "/ai-management", title: "AI Management" },
  { prefix: "/notifications", title: "Notifications" },
  { prefix: "/call-history", title: "Call Analytics" },
  { prefix: "/company-meetings", title: "Video Meetings" },
  { prefix: "/sms-history", title: "SMS Analytics" },
  { prefix: "/billing", title: "Payments" },
  { prefix: "/alerts", title: "Security Alerts" },
  { prefix: "/rules", title: "Security Rules" },
  { prefix: "/alert-recipients", title: "Alert Recipients" },
  { prefix: "/master-otp", title: "Master OTP & access" },
  { prefix: "/carrier", title: "Carrier" },
  { prefix: "/smpp-gateway", title: "SMPP Gateways" },
  { prefix: "/sms-compliance", title: "SMS Compliance" },
  { prefix: "/rcs-compliance", title: "RCS Compliance" },
  { prefix: "/rates", title: "Rate Cards" },
  { prefix: "/dnc", title: "DNC" },
];

export const isPrivateNavItemActive = (pathname, item) => {
  return item?.matchPrefixes?.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
};

export const getPrivatePageTitle = (pathname) => {
  const matchedPage = PAGE_TITLES.find(
    (page) => pathname === page.prefix || pathname.startsWith(`${page.prefix}/`),
  );

  return matchedPage?.title || "Dashboard";
};
