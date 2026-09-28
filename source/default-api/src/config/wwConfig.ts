const normalizeBaseUrl = (value?: string) => {
  if (!value) return undefined;
  return value.replace(/\/+$/, "/");
};

export const DID_WW_URL: string | undefined = normalizeBaseUrl(process.env.DID_WW_URL);
export const DID_WW_KEY: string | undefined = process.env.DID_WW_KEY;
