//@ts-nocheck
const CostDetails = ({ pricingDetails, type = "" }: any) => {


  const pricingObj =
    pricingDetails?.reduce((acc: any, item: any) => {
      const typeMap: any = {
        MONTHLY: "monthly",
        QUARTERLY: "quarter",
        SIX_MONTH: "sixMonth",
        YEARLY: "year",
      };

      const key = typeMap[item.type] || item.type?.toLowerCase();
      acc[key] = item;
      return acc;
    }, {});


  return (
    <div className="flex flex-col  gap-5">
      <div className="ml-36 flex gap-10 mb-2 items-center">
        <div className="text-lg">Monthly Cost</div>
        <div>${Number(pricingObj?.monthly?.original_price || 0).toFixed(2)}</div>
      </div>

      <div className="w-full flex justify-center flex-col items-center">
        <div className="grid grid-cols-2 gap-4">

          <div className="w-full">
            <div> Discount Details</div>
            <div className="bg-slate-200 rounded-md flex flex-col just p-2 mb-5">
              <div className="flex gap-10 justify-between">
                <div> Original Price</div>
                <div>${Number(pricingObj?.monthly?.original_price || 0).toFixed(2)}</div>
              </div>
              <div className="flex gap-10 justify-between">
                <div> Discount Price</div>
                <div>${Number(pricingObj?.monthly?.discount_price || 0).toFixed(2)}</div>
              </div>
              <div className="flex gap-10 justify-between">
                <div> Discount</div>
                <div>{pricingObj?.monthly?.discount || 0}%</div>
              </div>
            </div>
          </div>

          <div className="w-full">
            <div>Quarterly Discount Details</div>
            <div className="bg-slate-200 rounded-md flex flex-col just p-2 mb-5">
              <div className="flex gap-10 justify-between">
                <div> Original Price</div>
                <div>${Number(pricingObj?.quarter?.original_price || 0).toFixed(2)}</div>
              </div>
              <div className="flex gap-10 justify-between">
                <div> Discount Price</div>
                <div>${Number(pricingObj?.quarter?.discount_price || 0).toFixed(2)}</div>
              </div>
              <div className="flex gap-10 justify-between">
                <div> Discount</div>
                <div>{pricingObj?.quarter?.discount || 0}%</div>
              </div>
            </div>
          </div>

          <div className="w-full">
            <div>6 Monthly Discount Details</div>
            <div className="bg-slate-200 rounded-md flex flex-col just p-2 mb-5">
              <div className="flex gap-10 justify-between">
                <div> Original Price</div>
                <div>${Number(pricingObj?.sixMonth?.original_price || 0).toFixed(2)}</div>
              </div>
              <div className="flex gap-10 justify-between">
                <div> Discount Price</div>
                <div>${Number(pricingObj?.sixMonth?.discount_price || 0).toFixed(2)}</div>
              </div>
              <div className="flex gap-10 justify-between">
                <div> Discount</div>
                <div>{pricingObj?.sixMonth?.discount || 0}%</div>
              </div>
            </div>
          </div>

          <div className="w-full">
            <div>Yearly Discount Details</div>
            <div className="bg-slate-200 rounded-md flex flex-col just p-2 mb-5">
              <div className="flex gap-10 justify-between">
                <div> Original Price</div>
                <div>${Number(pricingObj?.year?.original_price || 0).toFixed(2)}</div>
              </div>
              <div className="flex gap-10 justify-between">
                <div> Discount Price</div>
                <div>${Number(pricingObj?.year?.discount_price || 0).toFixed(2)}</div>
              </div>
              <div className="flex gap-10 justify-between">
                <div> Discount</div>
                <div>{pricingObj?.year?.discount || 0}%</div>
              </div>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
};

export default CostDetails;
