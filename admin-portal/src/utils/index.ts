import { twMerge } from "tailwind-merge";
import moment from "moment";
import { clsx, type ClassValue } from "clsx";
import { showErrorToast } from "@/Widgets/Toaster";
import conf from "@/conf";
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const formatDate = (date: any) => {
  if (!date) return "";
  return moment(date).format("YYYY-MM-DD");
};

export const MAX_FILE_SIZE = 2 * 1024 * 1024;

export const validateFileSize = (
  FILE_SIZE: number = MAX_FILE_SIZE,
  file: File
) => {
  if (file?.size > FILE_SIZE) {
    showErrorToast(
      `File size should be less than ${FILE_SIZE / 1024 / 1024} MB`
    );
    return false;
  }
  return true;
};

export const convertDateFormateApis = (timeString: string, format = null) => {
  return moment
    .utc(timeString)
    .local()
    .format(format ?? "MMM DD");
};
export const capitalizeFirstLetter = (text: string): string => {
  if (!text) return "";
  return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
};

export const MEDIA_URL = `${conf.VITE_API_BASE_URL}/api/media`;
export const downloadAudio = (fileName: any, companyUuid: string) => {
  if (!fileName) {
    console.warn("No audio file available.");
    return;
  }
  const recordingSrcUrl = fileName
    ? `${MEDIA_URL}/${companyUuid}/recording/${fileName}`
    : "";

  const anchor = document.createElement("a");
  anchor.href = recordingSrcUrl;
  anchor.download = fileName || "audio";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
};

export const PAYMENT_METHODS = [
  { label: "Account Balance", value: "Account Balance" },
  { label: "Credit Card", value: "Credit Card" },
  { label: "Paypal", value: "Paypal" },
  { label: "Cash", value: "Cash" },
  { label: "Voucher", value: "Voucher" },
  { label: "Free DID", value: "FreeDID" },
  { label: "Gift", value: "Gift" },
];

export const SecondsTohhmmss = (totalSeconds: number) => {
  let hours = Math.floor(totalSeconds / 3600);
  let minutes = Math.floor((totalSeconds - hours * 3600) / 60);
  let seconds = totalSeconds - hours * 3600 - minutes * 60;
  seconds = Math.round(seconds * 100) / 100;
  let result = hours === 0 ? "" : hours < 10 ? "0" + hours + ":" : hours + ":";
  result += minutes < 10 ? "0" + minutes : minutes;
  result += ":" + (seconds < 10 ? "0" + seconds : seconds);
  return result;
};

export const MinutesTohhmmss = (value: number | string) => {
  const totalMinutes = Number(value);
  if (isNaN(totalMinutes)) return "--";
  const totalSeconds = totalMinutes * 60;
  let hours = Math.floor(totalSeconds / 3600);
  let minutes = Math.floor((totalSeconds - hours * 3600) / 60);
  let seconds = totalSeconds - hours * 3600 - minutes * 60;
  seconds = Math.round(seconds * 100) / 100;
  
  let result = hours < 10 ? "0" + hours + ":" : hours + ":";
  result += minutes < 10 ? "0" + minutes : minutes;
  result += ":" + (seconds < 10 ? "0" + seconds : seconds);
  return result;
};
