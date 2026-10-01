# Renders {{token}} placeholders in RCS broadcast text (body_text, and
# rich_card/carousel title/description). Mirrors Broadcasting::Sms::
# MessageVariableRenderer field-for-field, plus `email` -- the one token
# SMS has no use for (no email column on bc_sms_recipients) but RCS's own
# Contacts picker now surfaces (see rcs-recipient-picker.tsx). Missing
# values become empty strings -- a raw typed number or a group member
# with no email on file has no profile to draw from.
module Broadcasting
  module Rcs
    class VariableRenderer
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
          "phone" => source[:phone].presence || source[:phone_number].presence || "",
          "phone_number" => source[:phone_number].presence || source[:phone].presence || "",
          "company_name" => source[:company_name].presence || source[:companyName].presence || "",
          "email" => source[:email].presence || "",
        }
      end
      private_class_method :normalize
    end
  end
end
