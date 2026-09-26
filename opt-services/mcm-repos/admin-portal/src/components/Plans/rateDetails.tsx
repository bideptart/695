import { useMutation } from "@tanstack/react-query";
import { checkRates } from "./action";
import { useEffect, useRef, useState } from "react";
import CountryData from "../../data/country.json";

//@ts-nocheck
const RateDetails = ({ formInstance, countries, type, rateCardId }: { formInstance: any; countries: any[]; type: string | string[]; rateCardId: string | Record<string, string> }) => {
  const selectedCountries = (countries || [])
    .map((item) => {
      const selectedPrefix = item?.country_prefix ?? item?.value;
      const selectedLabel = item?.country_name ?? item?.label;
      const selectedAlpha2Code = item?.alpha2code ?? item?.iso_code;
      const normalizedPrefix = String(selectedPrefix ?? "");
      const normalizedLabel = String(selectedLabel ?? "").toLowerCase();
      const normalizedAlpha2Code = String(selectedAlpha2Code ?? "").toUpperCase();

      const matchedCountry = CountryData.find((country) => normalizedAlpha2Code && country?.alpha2code?.toUpperCase() === normalizedAlpha2Code) || CountryData.find((country) => String(country?.countryprefix) === normalizedPrefix && normalizedLabel && country?.countryname?.toLowerCase() === normalizedLabel) || CountryData.find((country) => String(country?.countryprefix) === normalizedPrefix) || CountryData.find((country) => country?.alpha2code?.toUpperCase() === normalizedPrefix.toUpperCase());

      if (!matchedCountry && !normalizedPrefix) return null;

      return {
        countryPrefix: matchedCountry?.countryprefix || normalizedPrefix,
        alpha2code: normalizedAlpha2Code || matchedCountry?.alpha2code,
      };
    })
    .filter(Boolean);

  // const countriesData = selectedCountries.map((item) => item?.countryPrefix);
  const alpha2Codes = selectedCountries.map((item) => item?.alpha2code).filter(Boolean);
  const [detailsData, setDetailsData] = useState<any[]>([]);
  const hasRequestedRates = useRef(false);
  const { watch } = formInstance;
  const creditAmount = watch("credits");
  const requestTypes = Array.isArray(type) ? type : [type];

  const { mutate, isPending, isSuccess, isError } = useMutation({
    mutationFn: (serviceTypes: string[]) =>
      Promise.all(
        serviceTypes.map(async (serviceType) => ({
          serviceType,
          response: await checkRates({
            ratecard_uuid: typeof rateCardId === "string" ? rateCardId : rateCardId?.[serviceType] || "",
            price: Number(creditAmount) || 0,
            type: serviceType,
            alpha2code: alpha2Codes,
          }),
        })),
      ),
    onSuccess: (responses) => {
      const mergedResults = responses.flatMap(({ response, serviceType }) =>
        (response?.data?.result || []).map((item) => ({
          ...item,
          _serviceType: serviceType,
        })),
      );

      setDetailsData(mergedResults);
    },
  });

  useEffect(() => {
    if (hasRequestedRates.current) return;

    hasRequestedRates.current = true;
    mutate(requestTypes);
  }, [mutate, requestTypes]);

  return (
    <div className="flex flex-col  gap-5">
      <p>Rates are calculated using the Free Credit amount entered in Plan Includes.</p>

      <div className="w-full flex justify-center flex-col items-center">
        {isPending ? (
          <div className="w-full rounded-lg border border-grey-300 bg-grey-100/60 px-4 py-8 text-center text-sm text-grey-700">
            Checking rates...
          </div>
        ) : detailsData?.length ? (
          <div className="mt-4 grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
            {detailsData.map((item, index) => {
              const serviceType = item?._serviceType || requestTypes[0];
              const perUnitValue =
                serviceType === "call"
                  ? item?.minutes_per_unit
                  : serviceType === "sms"
                    ? item?.sms_per_unit ?? item?.minutes_per_unit
                    : serviceType === "mms"
                      ? item?.mms_per_unit
                      : item?.fax_per_unit ?? item?.minutes_per_unit;
              const perUnit = Number(perUnitValue || 0);
              const unit =
                serviceType === "call"
                  ? perUnit === 1
                    ? "Minute"
                    : "Minutes"
                  : serviceType === "sms"
                    ? "SMS"
                    : serviceType === "mms"
                      ? "MMS"
                      : "FAX";

              return (
                <div
                  key={`${serviceType}-${item?.ratecard_uuid || "rate"}-${item?.alpha2code || "country"}-${item?.type || "type"}-${index}`}
                  className="flex min-h-16 items-center justify-between gap-4 rounded-lg border border-grey-300 bg-grey-100/60 px-4 py-3 transition-colors duration-150 hover:border-primary hover:bg-white"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-grey-900">
                      {item?.country_name || item?.alpha2code || "Unknown country"}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      {item?.type ? (
                        <span className="inline-flex rounded-full bg-grey-300 px-2 py-0.5 text-xs font-medium text-grey-700">
                          {item.type}
                        </span>
                      ) : null}
                      {item?.rate != null ? (
                        <span className="text-xs text-grey-700">
                          Rate: <span className="font-semibold text-grey-900">${item.rate}</span>
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-baseline gap-1 text-right">
                    <span className="text-lg font-semibold text-primary">{perUnit}</span>
                    <span className="text-sm text-grey-700">{unit}</span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : isSuccess ? (
          <div className="mt-4 w-full rounded-lg border border-grey-300 bg-grey-100/60 px-4 py-6 text-center text-sm text-grey-700">
            No rate data available
          </div>
        ) : isError ? (
          <div className="w-full rounded-lg border border-red-200 bg-red-50 px-4 py-6 text-center text-sm text-red-700">
            Unable to load rates
          </div>
        ) : null}
      </div>
    </div>
  );
};

export default RateDetails;
