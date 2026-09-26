import { FC } from "react";
import { Outlet } from "react-router-dom";

const RateLayout: FC = () => {
  return (
    <div className="w-full bg-white flex overflow-y-auto h-full">
      <Outlet />
    </div>
  );
};

export default RateLayout;
