//@ts-nocheck
import { useNavigate } from "react-router";
import { useDispatch } from "react-redux";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { yupResolver } from "@hookform/resolvers/yup";
import { useMutation } from "@tanstack/react-query";
import { ILoginFormValueType, INTIAL_LOGIN_FORM_VALUES } from "./type";
import { loginFormSchema } from "./schema";
import { setUser } from "@/services/redux/userSlice";
import { login } from "./action";
import { EyeLine, EyeLineOff, Check } from "@/assets/Icons";
import { FullPageLoader, CommonButton, TextInput } from "@/components";
import Logo from "../../../public/assets/images/Logo.svg";
import Desktop from "../../../public/assets/images/Desktop.svg";
import { Turnstile, TurnstileHandle } from "@/hooks/use-turnstile";

/* Layout and copy mirror app.ucaas.in's login page (src/pages/login,
   centered card + "Enterprise Communication Solutions" feature panel)
   rather than this repo's original UI-kit boilerplate (a fake testimonial
   quote from "Aliah Lane, Founder, Layers.io"). This portal has no
   per-tenant org to read a logo/illustration from - it IS the platform -
   so the assets stay static rather than following mainSiteInfo like the
   customer app does.

   Those static assets are MyCountryMobile's. This repo builds one site,
   admin-unified.mycountrymobile.com - there is a single Vite mode and a
   single .env - so there is no ucaas.in build of it to share with; ucaas.in
   has its own frontend repo. An earlier pass here read the shared layout as
   shared branding and baked in ucaas.in's logo and its #FFF1E0 panel tint,
   which put another company's mark on our super-admin sign-in page. The
   panel now uses primary-600, the palest step of our own blue scale. */
const FEATURE_HIGHLIGHTS = [
  "Secure Communication",
  "Global Reach",
  "Scalable Solutions",
  "24/7 Support",
];

const isLocalhost = [
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
  "::1",
  "[::1]",
].includes(window.location.hostname);

const Login = () => {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const [showPassword, setShowPassword] = useState(false);
  const turnstileRef = useRef<TurnstileHandle>(null);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const canSubmit = isLocalhost || Boolean(captchaToken);

  const {
    handleSubmit,
    register,
    formState: { errors },
  } = useForm<ILoginFormValueType>({
    resolver: yupResolver(loginFormSchema),
    defaultValues: INTIAL_LOGIN_FORM_VALUES,
    mode: "all",
  });

  const { mutate, isPending } = useMutation({
    mutationFn: login,
    onSuccess: (data) => {
      
      dispatch(setUser(data?.data?.result  || data?.result||data));
    },
    onError: () => {
      setCaptchaToken(null);
      turnstileRef.current?.reset();
    },
  });

  const handleFormSubmit = (data: ILoginFormValueType) => {
    if (!canSubmit) return;

    const { remember_me, ...rest } = data;
    mutate({
      ...rest,
      ...(captchaToken ? { captchaToken } : {}),
    });
  };

  return (
    <div className="w-full h-full min-h-screen p-4 md:p-15 md:py-6 bg-gray-200/15 flex items-center justify-center">
      {isPending && <FullPageLoader />}
      <div className="w-full max-w-[min(92%,1560px)] flex sm:flex-row flex-col xs:h-full sm:h-auto md:h-full rounded-xl bg-white shadow-sm overflow-auto">
      <section className="w-full sm:w-1/2 flex items-center justify-center bg-white m-auto">
        <div className="container mx-auto p-8 md:p-10 max-w-full">
          {/* Same 480px column as the form below, so the mark and the fields
              share one left edge instead of drifting apart as the panel widens. */}
          <div className="h-8 w-full max-w-[480px] mx-auto">
            <img src={Logo} alt="Logo" className="h-full" />
          </div>

          <form
            className="pt-16 sm:min-h-[calc(100vh_-_6rem)] xs:min-h-0 flex flex-col justify-center items-center"
            // onSubmit={(e) => {
            //   e.preventDefault();
            //   navigate("/");
            // }}
            onSubmit={handleSubmit(handleFormSubmit)}
          >
            <div className="flex flex-col w-full max-w-[480px] gap-8">
              <div className="flex flex-col gap-3">
                <h1 className="text-4xl text-secondary font-semibold">
                  Log in to your account
                </h1>
                <h6 className="text-base text-grey-800 font-normal">
                  Welcome back! Please enter your details.
                </h6>
              </div>
              <div className="flex flex-col gap-6">
                <div className="flex flex-col gap-5">
                  <TextInput
                    placeholder="Enter Your Email"
                    label="Email"
                    type="email"
                    {...register("email")}
                    error={errors?.email?.message}
                  />
                  <TextInput
                    onClick={() => setShowPassword((prev) => !prev)}
                    IconPosition="right-3 top-3 "
                    Icon={showPassword ? <EyeLineOff /> : <EyeLine />}
                    placeholder="Enter Your Password"
                    label="Password"
                    type={showPassword ? "text" : "password"}
                    {...register("password")}
                    error={errors?.password?.message}
                  />
                </div>
                <div className="flex md:items-center sm:items-start justify-between md:flex-row xs:flex-col gap-3">
                  {/* <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      // {...register("remember_me")}
                      type="checkbox"
                      className="bg-white border-grey-400 focus:border-grey-400 rounded focus:ring-white checked:bg-primary checked:hover:bg-primary checked:focus:bg-primary"
                    />
                    <span className="text-grey-900 font-medium text-sm">
                      Remember for 30 days
                    </span>
                  </label>
                  <div
                    className="text-primary hover:text-primary/80 text-sm font-semibold cursor-pointer"
                    // onClick={() => navigate("/forgot-password")}
                  >
                    Forgot password
                  </div> */}
                </div>
                {!isLocalhost && (
                  <Turnstile
                    ref={turnstileRef}
                    action="login"
                    className="w-full"
                    onVerify={setCaptchaToken}
                    onExpire={() => setCaptchaToken(null)}
                    onError={() => setCaptchaToken(null)}
                  />
                )}

                {canSubmit && (
                  <CommonButton
                    btnType="submit"
                    submitText={`Sign in`}
                    bgColor="bg-primary"
                  />
                )}
              </div>

              {/* <p className="text-sm text-grey-800 font-normal text-center">
                Don’t have an account?
                <span
                  className="text-primary hover:text-primary/80 font-semibold cursor-pointer"
                  //   onClick={() => navigate("/pricing")}
                >
                  &nbsp;Sign up&nbsp;
                </span>
              </p> */}
            </div>
          </form>
        </div>
      </section>
      {/* right content */}
      <section className="w-full sm:w-1/2 overflow-hidden sm:block xs:hidden bg-primary-600">
        <div className="mx-auto pt-8 h-full flex flex-col gap-10 justify-between">
          <div className="flex flex-col gap-3 px-8">
            <h2 className="text-secondary font-bold text-base xl:text-2xl">
              Enterprise Communication Solutions
            </h2>
            <p className="text-grey-800 text-sm">
              Connect with your customers through our reliable and scalable
              communication platform.
            </p>
            <div className="grid grid-cols-2 gap-2 xl:gap-3">
              {FEATURE_HIGHLIGHTS.map((label) => (
                <div key={label} className="flex gap-2 items-center">
                  <span className="bg-green-500 text-white w-5 h-5 rounded-full p-1 flex items-center justify-center">
                    <Check />
                  </span>
                  <p className="text-secondary text-xs xxl:text-sm font-semibold">
                    {label}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="container ml-auto md:pl-24 sm:pl-8">
            <div className="flex justify-end">
              <div className="w-full">
                <img
                  src={Desktop}
                  alt="Desktop"
                  className="w-full rounded-br-xl rounded-tl-xl"
                />
              </div>
            </div>
          </div>
        </div>
      </section>
      {/* right content */}
      </div>
    </div>
  );
};

export default Login;
