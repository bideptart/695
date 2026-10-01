# Ported from Floatchat-web-app's app/models/broadcasting/contact_group_member.rb.
# `account_id` -> `company_uuid`.
module Broadcasting
  class ContactGroupMember < ApplicationRecord
    self.table_name = "bc_contact_group_members"

    belongs_to :contact_group, class_name: "Broadcasting::ContactGroup"

    validates :company_uuid, presence: true
    validates :contact_group_id, presence: true
    validate :phone_or_email_present

    def full_name
      [first_name, last_name].compact.join(" ")
    end

    private

    def phone_or_email_present
      errors.add(:base, "Phone or email is required") if phone.blank? && email.blank?
    end
  end
end
