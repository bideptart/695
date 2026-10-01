import MetaLogo from '@/assets/images/Error-404.svg';
import { Button } from '@/components/ui/button';
import { isRouteErrorResponse, useRouteError } from 'react-router-dom';

/* The router routes every render crash here, and the page used to show only
   "Error Occurred" - the actual error was invisible. In dev, say what threw. */
const describeRouteError = (error: unknown) => {
  if (isRouteErrorResponse(error)) return `${error.status} ${error.statusText}`;
  if (error instanceof Error) return `${error.message}\n\n${error.stack ?? ''}`;
  return error == null ? '' : String(error);
};

const ErrorPage = ({ text = '' }: { text: string }) => {
  const routeError = useRouteError();
  const devDetail = import.meta.env.DEV ? describeRouteError(routeError) : '';
  if (routeError) console.error('[route error]', routeError);
  return (
    <div className="w-screen min-h-screen bg-white ">
      {/* <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2  bg-white "> */}
      <div className="w-full h-full min-h-screen flex flex-col items-center justify-center gap-3  bg-white ">
        <img src={MetaLogo} alt="Meta logo" className="w-full max-w-56" />
        <div className="flex items-center justify-center text-2xl font-bold text-gray-700">
          {text}
        </div>
        {devDetail && (
          <pre className="max-w-3xl max-h-64 overflow-auto whitespace-pre-wrap rounded border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            {devDetail.slice(0, 2000)}
          </pre>
        )}
        <Button variant={'outline'} onClick={() => (window.location.href = '/')}>
          Go To Homepage
        </Button>
      </div>
    </div>
  );
};

export default ErrorPage;
