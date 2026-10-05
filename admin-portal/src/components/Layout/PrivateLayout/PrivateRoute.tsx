//@ts-nocheck
import { FC, ReactNode } from "react";
import { useSelector } from "react-redux";
import { Navigate } from "react-router";

interface PrivateRouteProps {
  children?: ReactNode;
}

const PrivateRoute: FC<PrivateRouteProps> = ({ children }) => {
  const { user } = useSelector((state) => state?.user);

  if (user?.access_token || user?.token || user?.result?.token || user?.data?.result?.token) {
    const orgUuid = localStorage.getItem("organisation_uuid");
    if (!orgUuid && window.location.pathname !== "/organisations" && !window.location.pathname.startsWith("/organisations/") && !window.location.pathname.startsWith("/upsert-organisation-setting")) {
      return <Navigate to="/organisations" replace />;
    }
    return <>{children}</>;
  }
  return <Navigate to="/" />;
};

export default PrivateRoute;
