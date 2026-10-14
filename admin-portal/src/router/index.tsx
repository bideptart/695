import { createBrowserRouter, Outlet } from "react-router";
import {
  Billing,
  Login,
  PageNotFound,
  Plans,
  Rates,
  PrivateLayout,
  PrivateRoute,
  PublicRoute,
  DIDNumber,
  CallHistory,
  SMSHistory,
} from "@/components";
import PublicLayout from "@/components/Layout/PublicLayout";
import Carrier from "@/components/Carrier";
import AddOns from "@/components/AddOns";
import SmppGateway from "@/components/SmppGateway";
import CallDetails from "@/components/Rates/CallDetails";
import RateLayout from "@/components/Rates/RateLayout";
import UserInfoLayout from "@/components/UserInfo/Layout";
import {
  UserInfoDashboard,
  UserInfoMembers,
  UserInfoProfile,
  UserInfoDIDBilling,
  UserInfoMeetings,
  UserInfoPlanBilling,
  UserInfoPlanDetails,
  UserInfoSettings,
  UserInfoTopUpBilling,
  UserInfoVirtualNumber,
  UserInfoCalls,
  UserInfoSite,
} from "@/components/UserInfo/Screens";
import Company from "@/components/Company";
import Dashboard from "@/components/Dashboard";
import CompanyPlanDetails from "@/components/CompanyPlanDetails";
import CompanyMeetings from "@/components/CompanyMeetings";
import DIDPackage from "@/components/DIDNumber/DIDPackageList";
import DIDInventory from "@/components/DIDInventory";
/* Fax lines: every fax line on the platform, read-only (components/FaxLines). */
import FaxLines from "@/components/FaxLines";
import PaymentModes from "@/components/PaymentModes";
import DIDCountry from "@/components/DIDCountry";
import CustomPlanRequest from "@/components/CustomPlanRequest";
import AiStatistics from "@/components/AiStatistics";
import DncPage from "@/components/DNC";
import OrganisationListing from "@/components/organisations";
import AddOrganisationDrawer from "@/components/organisations/addOrganisation";
import CompanySMSLogs from "@/components/UserInfo/Screens/SMS";
import OrganisationListingActions from "@/components/organisations/organisationActions";
import Alerts from "@/components/Alerts";
import AlertRules from "@/components/Alerts/AlertRules";
import AlertRecipients from "@/components/Alerts/AlertRecipients";
import AlertsRouteError from "@/components/Alerts/AlertsRouteError";
import MasterOtp from "@/components/MasterOtp";
import Notifications from "@/components/Notifications";

export const router = createBrowserRouter([
  {
    path: "/",
    element: (
      <PublicRoute>
        <PublicLayout />
      </PublicRoute>
    ),
    children: [{ index: true, element: <Login /> }],
  },
  {
    path: "/",
    element: (
      <PrivateRoute>
        <PrivateLayout />
      </PrivateRoute>
    ),
    children: [
      {
        path: "/smpp-gateway",
        element: <SmppGateway />,
      },
      {
        path: "/rates",
        element: <RateLayout />,
        children: [
          {
            index: true,
            element: <Rates />,
          },
          {
            path: "call-details/:uuid",
            element: <CallDetails />,
          },
        ],
      },

      {
        path: "/custom-plan-request",
        element: <CustomPlanRequest />,

      },
      {
        path: "/ai-management",
        element: <AiStatistics />,
      },
      {
        path: "/notifications",
        element: <Notifications />,
      },
      {
        path: "/dnc",
        element: <DncPage />,

      },

      {
        path: "/billing",
        element: <Billing />,
      },
      {
        path: "/company-meetings",
        element: <CompanyMeetings />,
      },
      {
        path: "/plans",
        element: <Plans />,
      },
      {
        path: "/add-ons",
        element: <AddOns />,
      },
      {
        path: "/carrier",
        element: <Carrier />,
      },
      {
        path: "/did-numbers",
        element: <DIDNumber />,
      },
      {
        path: "/did-inventory",
        element: <DIDInventory />,
      },
      {
        path: "/fax-lines",
        element: <FaxLines />,
      },
      /* Settings › Payment mode (Stripe): which companies pay in test, which in live. */
      {
        path: "/payment-modes",
        element: <PaymentModes />,
      },
      {
        path: "/did-package-list",
        element: <DIDPackage />,
      },
      {
        path: "/did-country",
        element: <DIDCountry />,
      },
      {
        path: "/companies",
        element: <Company />,
      },
      {
        path: "/dashboard",
        element: <Dashboard />,
      },
      {
        path: "/sms-history",
        element: <SMSHistory />,
      },
      {
        path: "/call-history",
        element: <CallHistory />,
      },
      {
        path: "/master-otp",
        element: <MasterOtp />,
      },
      {
        path: "/alerts",
        element: <Alerts />,
        errorElement: <AlertsRouteError />,
      },
      {
        path: "/rules",
        element: <AlertRules />,
        errorElement: <AlertsRouteError />,
      },
      {
        path: "/alert-recipients",
        element: <AlertRecipients />,
        errorElement: <AlertsRouteError />,
      },
      {
        path: "/company-plan-details/:id",
        element: <CompanyPlanDetails />,
      },
    ],
  },
  {
    path: "/",
    element: (
      <PrivateRoute>
        <Outlet />
      </PrivateRoute>
    ),
    children: [
      {
        path: "company-info/:id",
        element: <UserInfoLayout />,
        children: [
          {
            path: "dashboard",
            element: <UserInfoDashboard />,
          },
          {
            path: "profile",
            element: <UserInfoProfile />,
          },
          {
            path: "members",
            element: <UserInfoMembers />,
          },
          {
            path: "virtual-number",
            element: <UserInfoVirtualNumber />,
          },
          {
            path: "plan-details",
            element: <UserInfoPlanDetails />,
          },
          {
            path: "calls",
            element: <UserInfoCalls />,
          },
          {
            path: "sms",
            element: <CompanySMSLogs />,
          },
          {
            path: "meetings",
            element: <UserInfoMeetings />,
          },
          {
            path: "top-up-billing",
            element: <UserInfoTopUpBilling />,
          },
          {
            path: "did-billing",
            element: <UserInfoDIDBilling />,
          },
          {
            path: "plan-billing",
            element: <UserInfoPlanBilling />,
          },
          {
            path: "site",
            element: <UserInfoSite />,
          },
          {
            path: "settings",
            element: <UserInfoSettings />,
          },
        ],
      },
      {
        path: "/organisations",
        children: [
          {
            index: true,
            element: <OrganisationListing />,
          },

        ],
      },
      {
        path: "/upsert-organisation-setting",
        children: [
          {
            index: true,
            element: <OrganisationListingActions />,
          },
          {
            path: "add",
            element: <AddOrganisationDrawer />,
          },
        ],
      },
    ],
  },

  {
    path: "*",
    element: <PageNotFound />,
  },
]);
