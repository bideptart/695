//@ts-nocheck
import moment from "moment";

export const DateFilterTypes = [
  { label: "Today", value: "Today" },
  { label: "Yesterday", value: "Yesterday" },
  { label: "Last 7 Days", value: "Last 7 Days" },
  { label: "Last 30 Days", value: "Last 30 Days" },
  { label: "This Month", value: "This Month" },
  { label: "Last Month", value: "Last Month" },
  { label: "Date Range", value: "Custom" },
  { label: "Date/Time", value: "Custom Date/Time" },
];
export const dropdownInitialVal = {
  value: {
    from: moment(moment().format("YYYY-MM-DD") + " 00:00", "YYYY-MM-DD HH:mm")
      .utc()
      .format("YYYY-MM-DD HH:mm"),
    to: moment(moment().format("YYYY-MM-DD") + " 23:59", "YYYY-MM-DD HH:mm")
      .utc()
      .format("YYYY-MM-DD HH:mm"),
  },
  date_type: "Today",
  dateOptions: DateFilterTypes,
};

export const downloadCSV = (result) => {
  if (!result.length) return;
  const titleCase = (str) => {
    let splitStr = str.toLowerCase().split(" ");
    for (let i = 0; i < splitStr.length; i++) {
      splitStr[i] =
        splitStr[i].charAt(0).toUpperCase() + splitStr[i].substring(1);
    }
    return splitStr.join(" ");
  };
  const downloadFile = ({ data, fileName, fileType }) => {
    const blob = new Blob([data], { type: fileType });
    const a = document.createElement("a");
    a.download = fileName;
    a.href = window.URL.createObjectURL(blob);
    const clickEvt = new MouseEvent("click", {
      view: window,
      bubbles: true,
      cancelable: true,
    });
    a.dispatchEvent(clickEvt);
    a.remove();
  };
  let headers = [
    Object.keys(result[0])
      .join(",")
      .replaceAll("_", " ")
      ?.split(",")
      ?.map((ele) => titleCase(ele))
      .join(","),
  ];
  let dataCSV = result.reduce((acc, data) => {
    acc.push([Object.values(data)].join(","));
    return acc;
  }, []);
  downloadFile({
    data: [...headers, ...dataCSV].join("\n"),
    fileName: "custom-file.csv",
    fileType: "text/csv",
  });
};

export const typeOptions = [
  {
    id: "1",
    label: "National",
    value: "national",
  },
  {
    id: "2",
    label: "Local",
    value: "local",
  },
  {
    id: "3",
    label: "Toll Free",
    value: "toll free",
  },
  {
    id: "4",
    label: "Non Geographic",
    value: "non geographic",
  },
  {
    id: "5",
    label: "Personal",
    value: "personal",
  },
  {
    id: "6",
    label: "Mobile",
    value: "mobile",
  },
];

export const DID_PACKAGE_TYPE = [
  // {
  //   id: "1",
  //   label: "Normal DID",
  //   value: "NORMAL_DID",
  // },
  // {
  //   id: "2",
  //   label: "USA Spacial Offers DID",
  //   value: "USA_SPACIAL_OFFERS_DID",
  // },
  // {
  //   id: "3",
  //   label: "Social Media DID",
  //   value: "SOCIAL_MEDIA_DID",
  // },
  // {
  //   id: "4",
  //   label: "Mobile DID",
  //   value: "MOBILE_DID",
  // },
  {
    id: "5",
    label: "Local ",
    value: "LOCAL_DID",
  },
  {
    id: "6",
    label: "Tollfree ",
    value: "TOLLFREE_DID",
  },
  // {
  //   id: "7",
  //   label: "All DID",
  //   value: "ALL_DID",
  // },
];

export const DID_TYPE = [
  {
    id: "1",
    label: "Mobile",
    value: "M",
  },
  {
    id: "2",
    label: "Local",
    value: "L",
  },
  {
    id: "3",
    label: "Toll Free",
    value: "T",
  },
];
export const options = [
  {
    id: "1",
    label: "Yes",
    value: "yes",
  },
  {
    id: "2",
    label: "No",
    value: "no",
  },
];
