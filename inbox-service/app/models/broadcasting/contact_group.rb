# Ported from Floatchat-web-app's app/models/broadcasting/contact_group.rb.
# `account_id` -> `company_uuid`. WhatsApp campaigns use manual_numbers today
# (no contact_group_id on bc_whatsapp_campaigns yet); RCS keeps the
# contact_group association.
module Broadcasting
  class ContactGroup < ApplicationRecord
    self.table_name = "bc_contact_groups"

    has_many :members, class_name: "Broadcasting::ContactGroupMember", dependent: :destroy
    has_many :rcs_campaigns, class_name: "Broadcasting::RcsCampaign"

    validates :company_uuid, presence: true
    validates :name, presence: true, length: { maximum: 150 }
    validates :name, uniqueness: { scope: :company_uuid, case_sensitive: false }

    after_save :refresh_contact_count

    def refresh_contact_count
      update_column(:contact_count, members.count) # rubocop:disable Rails/SkipsModelValidations
    end

    def phone_numbers
      members.where.not(phone: [nil, ""]).pluck(:phone)
    end
  end
end
