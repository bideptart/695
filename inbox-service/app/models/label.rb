# Trimmed from Floatchat-web-app's app/models/label.rb. `account_id` ->
# `company_uuid`. Chatwoot backs Labels with the `acts-as-taggable-on` gem
# for the actual conversation<->label association; inbox-api uses a plain
# `conversation_labels` join table instead (plan §3) to avoid pulling in a
# generic tagging gem for one use case, while still keeping
# `cached_label_list` on Conversation as the fast-read denormalization
# Chatwoot itself relies on.
class Label < ApplicationRecord
  self.table_name = "labels"

  validates :title,
            presence: true,
            uniqueness: { scope: :company_uuid },
            format: { with: /\A[a-z0-9_-]+\z/, message: "can only contain lowercase letters, numbers, underscores and hyphens" }

  before_validation { self.title = title.downcase if title.present? }
  default_scope { order(:title) }

  has_many :conversation_labels, dependent: :destroy
  has_many :conversations, through: :conversation_labels
end
