import { isRouteErrorResponse, useRouteError } from 'react-router-dom';
import { useEffect } from 'react';
import MetaLogo from '@/assets/images/Error-404.svg';
import { Button } from '@/components/ui/button';
import { routeErrorSummary } from '@/lib/route-error-summary';

/* The router's own error, when this page is a route's errorElement; nothing
   when it is used as an ordinary page (Access Denied, Page Not Found). */
const useOptionalRouteError = (): unknown => {
  try {
    return useRouteError();
  } catch {
    return undefined;
  }
};

const ErrorPage = ({ text = '' }: { text: string }) => {
  const error = useOptionalRouteError();
  const hasError = error !== undefined && error !== null;
  const summary = hasError ? routeErrorSummary(error, isRouteErrorResponse(error)) : '';

  /* The whole error, with its stack, goes to the console only, so the next
     occurrence can be diagnosed from the browser without showing it on screen. */
  useEffect(() => {
    if (hasError) console.error('[route error]', error);
  }, [error, hasError]);

  return (
    <div className="w-screen min-h-screen bg-white ">
      <div className="w-full h-full min-h-screen flex flex-col items-center justify-center gap-3  bg-white ">
        <img src={MetaLogo} alt="Meta logo" className="w-full max-w-56" />
        <div className="flex items-center justify-center text-2xl font-bold text-gray-700">
          {text}
        </div>
        {summary ? (
          <div
            className="max-w-[min(90vw,40rem)] break-words px-4 text-center text-sm font-normal text-gray-500"
            data-route-error
          >
            {summary}
          </div>
        ) : null}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {hasError ? (
            <Button variant={'outline'} onClick={() => window.location.reload()}>
              Reload page
            </Button>
          ) : null}
          <Button variant={'outline'} onClick={() => (window.location.href = '/')}>
            Go To Homepage
          </Button>
        </div>
      </div>
    </div>
  );
};

export default ErrorPage;
