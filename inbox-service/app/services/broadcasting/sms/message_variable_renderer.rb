# Renders {{token}} placeholders in SMS broadcast bodies.
# Tokens match the FE template picker (upsert-sms-template DYNAMIC_FIELDS).
# Missing values become empty strings — raw typed numbers have no profile.
module Broadcasting
  module Sms
    class MessageVariableRenderer
      TOKENS = %w[first_name last_name phone_number company_name].freeze

      def self.render(template, vars = {})
        body = template.to_s
        return body if body.blank?

        attrs = normalize(vars)
        body.gsub(/\{\{\s*(\w+)\s*\}\}/) do
          key = Regexp.last_match(1)
          attrs.key?(key) ? attrs[key].to_s : ""
        end
      end

      def self.normalize(vars)
        source = vars.respond_to?(:with_indifferent_access) ? vars.with_indifferent_access : vars
        {
          "first_name" => source[:first_name].presence || source[:firstName].presence || "",
          "last_name" => source[:last_name].presence || source[:lastName].presence || "",
          "phone_number" => source[:phone_number].presence || source[:phone].presence || "",
          "company_name" => source[:company_name].presence || source[:companyName].presence || ""
        }
      end
      private_class_method :normalize
    end
  end
end
