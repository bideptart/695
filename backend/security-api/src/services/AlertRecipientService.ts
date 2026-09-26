import secret from "@/config/secret";
import AlertRecipient from "@/models/AlertRecipientModel";

export interface SecurityAlertRecipient {
  uuid?: string | null;
  name: string;
  email?: string | null;
  phone?: string | null;
  is_active?: boolean;
  updated_by?: string | null;
  created_at?: string | Date | null;
  updated_at?: string | Date | null;
}

const DEFAULT_ALERT_RECIPIENTS: SecurityAlertRecipient[] = [
  {
    name: "Info Callmama",
    email: "Info@callmama.com",
    phone: "+919930055248",
  },
  {
    name: "account callmama",
    email: "accounts@callmama.com",
    phone: "+919819062334",
  },
  {
    name: "Tasueef ashher",
    email: "tauseef.ashher@capanicus.com",
    phone: "+919988002989",
  },
  {
    name: "aman ullah",
    email: "amanullah@capanicus.com",
    phone: "+919041418585",
  },
];

export class AlertRecipientService {
  public static async list(): Promise<SecurityAlertRecipient[]> {
    await this.ensureSeeded();

    const recipients = await AlertRecipient.find({ is_active: true })
      .sort({ name: 1, email: 1, phone: 1 })
      .lean();

    return recipients.map((recipient: any) => ({
      uuid: recipient.uuid,
      name: recipient.name,
      email: this.normalizeValue(recipient.email),
      phone: this.normalizeValue(recipient.phone),
      is_active: Boolean(recipient.is_active),
      updated_by: recipient.updated_by || null,
      created_at: recipient.created_at || null,
      updated_at: recipient.updated_at || null,
    }));
  }

  public static async save(
    recipients: SecurityAlertRecipient[] = [],
    actorUuid?: string | null,
  ): Promise<SecurityAlertRecipient[]> {
    await this.ensureSeeded();

    const normalizedRecipients = recipients.map((recipient) => {
      const normalizedName = this.normalizeValue(recipient?.name) || "Security Team";
      const normalizedEmail = this.normalizeValue(recipient?.email);
      const normalizedPhone = this.normalizeValue(recipient?.phone);

      if (!normalizedEmail && !normalizedPhone) {
        throw new Error(
          `Recipient "${normalizedName}" must include at least an email or phone`,
        );
      }

      return {
        uuid: this.normalizeValue(recipient?.uuid),
        name: normalizedName,
        email: normalizedEmail,
        phone: normalizedPhone,
      };
    });

    await AlertRecipient.updateMany({}, { $set: { is_active: false } });

    for (const recipient of normalizedRecipients) {
      const filter = recipient.uuid
        ? { uuid: recipient.uuid }
        : recipient.email
          ? { email: recipient.email }
          : { phone: recipient.phone };

      await AlertRecipient.findOneAndUpdate(
        filter,
        {
          $set: {
            name: recipient.name,
            email: recipient.email,
            phone: recipient.phone,
            is_active: true,
            updated_by: actorUuid || null,
          },
        },
        {
          upsert: true,
          new: true,
          setDefaultsOnInsert: true,
        },
      );
    }

    return this.list();
  }

  public static getSeedRecipients(): SecurityAlertRecipient[] {
    const configuredRecipients = this.parseConfiguredRecipients(
      secret.SECURITY_ALERT_RECIPIENTS_JSON,
    );

    return configuredRecipients.length > 0
      ? configuredRecipients
      : DEFAULT_ALERT_RECIPIENTS;
  }

  private static parseConfiguredRecipients(
    rawValue: string | undefined,
  ): SecurityAlertRecipient[] {
    if (!rawValue?.trim()) {
      return [];
    }

    try {
      const parsedValue = JSON.parse(rawValue);
      if (!Array.isArray(parsedValue)) {
        return [];
      }

      return parsedValue
        .map((recipient) => ({
          name: this.normalizeValue(recipient?.name) || "Security Team",
          email: this.normalizeValue(recipient?.email),
          phone: this.normalizeValue(recipient?.phone),
        }))
        .filter((recipient) => recipient.email || recipient.phone);
    } catch (error) {
      console.error(
        "[AlertRecipientService] Failed to parse SECURITY_ALERT_RECIPIENTS_JSON:",
        error,
      );
      return [];
    }
  }

  private static async ensureSeeded() {
    const existingCount = await AlertRecipient.countDocuments();
    if (existingCount > 0) {
      return;
    }

    const recipients = this.getSeedRecipients()
      .map((recipient) => ({
        name: this.normalizeValue(recipient.name) || "Security Team",
        email: this.normalizeValue(recipient.email),
        phone: this.normalizeValue(recipient.phone),
        is_active: true,
        updated_by: "system_seed",
      }))
      .filter((recipient) => recipient.email || recipient.phone);

    if (!recipients.length) {
      return;
    }

    await AlertRecipient.insertMany(recipients, { ordered: true });
  }

  private static normalizeValue(value: any): string | null {
    if (typeof value !== "string") {
      return null;
    }

    const normalized = value.trim();
    return normalized ? normalized : null;
  }
}
