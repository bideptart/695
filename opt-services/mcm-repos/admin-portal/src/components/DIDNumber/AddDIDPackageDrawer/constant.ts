export const billingPeriods = [
    {
      key: "monthly_cost",
      label: "Monthly",
      duration: 1,
      suffix: "/mo",
      placeholder: "Enter Monthly Discounted Cost",
      watchKey: "watchMonthlyDiscount",
      costKey: "monthlyCost"
    },
    {
      key: "quarterly_cost", 
      label: "Quarterly",
      duration: 3,
      suffix: "/3mo",
      placeholder: "Enter Quarterly Discounted Cost",
      watchKey: "watchQuarterlyDiscount",
      costKey: "cost3Month"
    },
    {
      key: "six_month_cost",
      label: "Six Month", 
      duration: 6,
      suffix: "/6mo",
      placeholder: "Enter Six Month Discounted Cost",
      watchKey: "watchSixMonthDiscount",
      costKey: "cost6Month"
    },
    {
      key: "yearly_cost",
      label: "Yearly",
      duration: 12,
      suffix: "/yr", 
      placeholder: "Enter Yearly Discounted Cost",
      watchKey: "watchYearlyDiscount",
      costKey: "yearlyCost"
    }
  ];

  export const initialPackageValues = {
    packages_type: {},
    gst: "",
    card_proccessing_fees: "",
    did_country: {
      label: "",
      value: "",
    },
    monthly_cost: {
      original_price: 0,
      discount_price: 0,
      discount: 0,
      type: "MONTHLY",
      discount_enabled: false,
    },
    quarterly_cost: {
      original_price: 0,
      discount_price: 0,
      discount: 0,
      type: "QUARTERLY",
      discount_enabled: false,
    },
    six_month_cost: {
      original_price: 0,
      discount_price: 0,
      discount: 0,
      type: "SIX_MONTH",
      discount_enabled: false,
    },
    yearly_cost: {
      original_price: 0,
      discount_price: 0,
      discount: 0,
      type: "YEARLY",
      discount_enabled: false,
    },
  };