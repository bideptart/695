# Trimmed from Floatchat-web-app's app/models/custom_filter.rb.
# `account_id` -> `company_uuid`, `user_id` -> `user_uuid`.
class CustomFilter < ApplicationRecord
  self.table_name = "custom_filters"

  MAX_CUSTOM_FILTERS_PER_USER = 50

  enum filter_type: { conversation: 0, contact: 1, report: 2 }

  validates :name, presence: true
  validates :company_uuid, presence: true
  validates :user_uuid, presence: true
  validates :query, presence: true
  validate :validate_number_of_filters, on: :create

  private

  def validate_number_of_filters
    return if CustomFilter.where(company_uuid: company_uuid, user_uuid: user_uuid).count < MAX_CUSTOM_FILTERS_PER_USER

    errors.add(:base, "You have reached the maximum number of custom filters allowed")
  end
end
