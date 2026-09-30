import MetaLogo from '@/assets/images/Error-404.svg';
import { Button } from '@/components/ui/button';
const ErrorPage = ({ text = '' }: { text: string }) => {
  return (
    <div className="w-screen min-h-screen bg-white dark:bg-card ">
      {/* <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2  bg-white dark:bg-card "> */}
      <div className="w-full h-full min-h-screen flex flex-col items-center justify-center gap-3  bg-white dark:bg-card ">
        <img src={MetaLogo} alt="Meta logo" className="w-full max-w-56" />
        <div className="flex items-center justify-center text-2xl font-bold text-gray-700 dark:text-foreground">
          {text}
        </div>
        {/* <div className="flex items-center justify-center text-md font-normal text-gray-500 dark:text-muted-foreground">{text}</div> */}
        <Button variant={'outline'} onClick={() => (window.location.href = '/')}>
          Go To Homepage
        </Button>
      </div>
    </div>
  );
};

export default ErrorPage;
