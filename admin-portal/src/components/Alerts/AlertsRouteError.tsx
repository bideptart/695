import { AlertTriangle, RefreshCw } from "lucide-react";
import { Link, isRouteErrorResponse, useRouteError } from "react-router";
import { getErrorMessage } from "./utils";

const AlertsRouteError = () => {
  const error = useRouteError();
  const message = isRouteErrorResponse(error)
    ? error.statusText || "The security workspace could not be opened."
    : getErrorMessage(error, "The security workspace could not be opened.");

  return (
    <div className="h-full w-full overflow-y-auto p-5">
      <div
        role="alert"
        className="mx-auto mt-8 max-w-2xl rounded-2xl border border-red-100 bg-white p-6 shadow-sm"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red" />
          <div>
            <h1 className="!text-lg font-semibold text-secondary">
              Security workspace unavailable
            </h1>
            <p className="mt-1 text-grey-700">{message}</p>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-2 rounded-lg border border-primary bg-primary px-3 py-2 text-sm font-semibold text-white hover:bg-primary/90"
          >
            <RefreshCw className="h-4 w-4" />
            Try again
          </button>
          <Link
            to="/alerts"
            className="rounded-lg border border-grey-400 bg-white px-3 py-2 text-sm font-semibold text-grey-900 hover:border-primary hover:text-primary"
          >
            Security Alerts
          </Link>
          <Link
            to="/rules"
            className="rounded-lg border border-grey-400 bg-white px-3 py-2 text-sm font-semibold text-grey-900 hover:border-primary hover:text-primary"
          >
            Security Rules
          </Link>
          <Link
            to="/alert-recipients"
            className="rounded-lg border border-grey-400 bg-white px-3 py-2 text-sm font-semibold text-grey-900 hover:border-primary hover:text-primary"
          >
            Alert Recipients
          </Link>
        </div>
      </div>
    </div>
  );
};

export default AlertsRouteError;
