import OtpCountry from "@/models/OtpCountryModel";

const DEFAULT_ALLOWED_COUNTRIES = new Set(["US", "IN", "GB"]);

const normalizeAlpha2Code = (value: unknown): string | null => {
  if (typeof value !== "string") {
    return null;
  }

  const normalized = value.trim().toUpperCase();
  if (!normalized) {
    return null;
  }

  if (normalized === "UK") {
    return "GB";
  }

  return normalized;
};

const serializeCountry = (row: any) => {
  if (!row) {
    return row;
  }

  const { _id, ...rest } = row;
  return rest;
};

const listProjection = {
  _id: 0,
  uuid: 1,
  source_id: 1,
  countrycode: 1,
  alpha2code: 1,
  countryprefix: 1,
  currency: 1,
  countryname: 1,
  otp_allowed: 1,
  updated_by: 1,
  created_at: 1,
  updated_at: 1,
};

export class OtpCountryRepository {
  public static async bootstrap(requestData: any): Promise<object> {
    const totalItems = await OtpCountry.countDocuments({});
    if (totalItems > 0) {
      return {
        seeded: false,
        totalItems,
        rows: await this.list(),
      };
    }

    const sourceCountries = Array.isArray(requestData?.countries)
      ? requestData.countries
      : [];
    if (!sourceCountries.length) {
      throw new Error("No countries supplied for OTP country bootstrap");
    }

    const dedupedCountries = new Map<string, any>();
    for (const country of sourceCountries) {
      const alpha2code = normalizeAlpha2Code(country?.alpha2code);
      if (!alpha2code) {
        continue;
      }

      dedupedCountries.set(alpha2code, {
        source_id:
          typeof country?.source_id === "number" ? country.source_id : null,
        countrycode:
          typeof country?.countrycode === "string"
            ? country.countrycode.trim() || null
            : null,
        alpha2code,
        countryprefix:
          country?.countryprefix == null
            ? null
            : String(country.countryprefix).trim() || null,
        currency:
          typeof country?.currency === "string"
            ? country.currency.trim() || null
            : null,
        countryname:
          typeof country?.countryname === "string"
            ? country.countryname.trim() || null
            : null,
        otp_allowed: DEFAULT_ALLOWED_COUNTRIES.has(alpha2code),
        updated_by:
          typeof requestData?.actor_uuid === "string" &&
          requestData.actor_uuid.trim()
            ? requestData.actor_uuid.trim()
            : "system",
      });
    }

    const operations = Array.from(dedupedCountries.values()).map((country) => ({
      updateOne: {
        filter: { alpha2code: country.alpha2code },
        update: {
          $setOnInsert: country,
        },
        upsert: true,
      },
    }));

    if (!operations.length) {
      throw new Error("No valid OTP countries available for bootstrap");
    }

    await OtpCountry.bulkWrite(operations, { ordered: false });

    const rows = await this.list();
    return {
      seeded: true,
      totalItems: rows.length,
      rows,
    };
  }

  public static async list(): Promise<any[]> {
    const rows = await OtpCountry.find({}, listProjection)
      .sort({ countryname: 1, alpha2code: 1 })
      .lean();

    return rows.map(serializeCountry);
  }

  public static async save(requestData: any, actorUuid?: string): Promise<any[]> {
    const countries = Array.isArray(requestData?.countries)
      ? requestData.countries
      : [];
    if (!countries.length) {
      throw new Error("At least one OTP country update is required");
    }

    const normalizedUpdates = new Map<
      string,
      { alpha2code: string; otp_allowed: boolean }
    >();

    for (const country of countries) {
      const alpha2code = normalizeAlpha2Code(country?.alpha2code);
      if (!alpha2code) {
        throw new Error("Invalid OTP country code");
      }

      normalizedUpdates.set(alpha2code, {
        alpha2code,
        otp_allowed: Boolean(country?.otp_allowed),
      });
    }

    for (const update of normalizedUpdates.values()) {
      const updatedRow = await OtpCountry.findOneAndUpdate(
        { alpha2code: update.alpha2code },
        {
          $set: {
            otp_allowed: update.otp_allowed,
            updated_by: actorUuid || null,
          },
        },
        {
          new: true,
        },
      ).lean();

      if (!updatedRow) {
        throw new Error(`OTP country ${update.alpha2code} not found`);
      }
    }

    return this.list();
  }

  public static async check(requestData: any): Promise<object> {
    const country = normalizeAlpha2Code(requestData?.country);
    if (!country) {
      throw new Error("Country is required");
    }

    const row = await OtpCountry.findOne(
      { alpha2code: country },
      listProjection,
    ).lean();

    if (!row || !row.otp_allowed) {
      return {
        allowed: false,
        country,
        countryname: row?.countryname || null,
        message: "OTP service is not available for this country",
      };
    }

    return {
      allowed: true,
      country,
      countryname: row.countryname || null,
      message: null,
    };
  }
}
