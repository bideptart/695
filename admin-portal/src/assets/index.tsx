import * as Icons from "./Icons";

export const iconMap = {
  Chevron: Icons.Chevron,
  SMSOutgoing: Icons.SMSOutgoing,
  SMSIncoming: Icons.SMSIncoming,
  Letter: Icons.Letter,
  PhoneIcon: Icons.PhoneIcon,
  FaPhone: Icons.FaPhone,
  CallOutgoing: Icons.CallOutgoing,
  CallIncoming: Icons.CallIncoming,
  CallCancel: Icons.CallCancel,
  ImPhoneHangUp: Icons.ImPhoneHangUp,
  RiChatVoiceLine: Icons.RiChatVoiceLine,
  Minus: Icons.Minus,
  CloseIcon: Icons.CloseIcon,
  NoticeLine: Icons.NoticeLine,
  SearchLine: Icons.SearchLine,
  NotFound: Icons.NotFound,
  MenuDots: Icons.MenuDots,
  RatesIcon: Icons.RatesIcon,
  BillingIcon: Icons.BillingIcon,
  PlanIcon: Icons.PlanIcon,
  User: Icons.User,
  Refresh: Icons.Refresh,
  AddIcon: Icons.AddIcon,
  TrashBin: Icons.TrashBin,
  ExcelIcon: Icons.ExcelIcon,
  FilterLine: Icons.FilterLine,
  Pen: Icons.Pen,
  RateCard: Icons.RateCard,
  PlanCard: Icons.PlanCard,
  ReportsCard: Icons.ReportsCard,
  XIcon: Icons.XIcon,
  DoneIcon: Icons.DoneIcon,
  CustomersIcon: Icons.CustomersIcon,
  EyeLine: Icons.EyeLine,
  EyeLineOff: Icons.EyeLineOff,
  DollarSign: Icons.DollarSign,
  FileIcon: Icons.FileIcon,
  UsersGroup: Icons.UsersGroup,
  CarrierIcon: Icons.CarrierIcon,
  DownloadIcon: Icons.DownloadIcon,
  PhoneCalling: Icons.PhoneCalling,
  Grid: Icons.Grid,
  VoicemailLineIcon: Icons.VoicemailLineIcon,
  DepartmentIcon: Icons.DepartmentIcon,
  CallQueue: Icons.CallQueue,
  Play: Icons.Play,
  PlayLine: Icons.PlayLine,
  PlayCircle: Icons.PlayCircle,
  PauseCircle: Icons.PauseCircle,
  Website: Icons.Website,
  Email: Icons.Email,
} as const;

type IconName = keyof typeof iconMap;
export const Icon = ({
  name,
  className,
}: {
  name: IconName;
  className?: string;
}) => {
  const IconComponent = iconMap[name];
  return IconComponent ? <IconComponent className={className} /> : null;
};
