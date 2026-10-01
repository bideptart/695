class CannedResponse < ApplicationRecord
  validates :short_code, presence: true
  validates :content, presence: true
  validates :company_uuid, presence: true
  validates :short_code, uniqueness: { scope: :company_uuid, case_sensitive: false }

  scope :for_company, ->(uuid) { where(company_uuid: uuid) }
  scope :search, ->(query) {
    where("short_code ILIKE :q OR content ILIKE :q", q: "%#{sanitize_sql_like(query)}%")
  }
end
