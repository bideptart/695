//@ts-nocheck
import { FC, ReactNode } from "react";
import { useSelector } from "react-redux";
import { Navigate } from "react-router";

interface PublicRouteProps {
  children: ReactNode;
}

const PublicRoute: FC<PublicRouteProps> = ({ children }) => {
  const { user } = useSelector((state) => state?.user);
 
  if (user?.access_token || user?.token || user?.result?.token || user?.data?.result?.token) {
    const orgUuid = localStorage.getItem("organisation_uuid");
    return <Navigate to={orgUuid ? "/dashboard" : "/organisations"} />;
  }
  return <div>{children}</div>;
};

export default PublicRoute;
