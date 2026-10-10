import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { NoticeLine } from '@/assets/icons';

const ErrorTooltip = ({ text }: any) => {
  return (
    <Tooltip>
      <TooltipTrigger className="flex items-center cursor-pointer">
        <NoticeLine className="w-3.5 h-3.5 text-red-500 cursor-pointer" />
      </TooltipTrigger>
      {/* The app's dark info tip, at a readable width and above the icon. It
          ran as one line off to the right - a registered e-mail's warning was
          wider than the form. */}
      <TooltipContent side="top" className="mcm-infotip">
        {text}
      </TooltipContent>
    </Tooltip>
  );
};

export default ErrorTooltip;
