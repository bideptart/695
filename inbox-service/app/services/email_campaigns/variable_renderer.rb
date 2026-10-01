# Simple {{variable}} substitution for email broadcast subject/body.
# Mirrors Floatchat's Broadcasting::Sms::VariableRenderer happy path.
class EmailCampaigns::VariableRenderer
  PATTERN = /\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/

  def self.render(template, variables = {})
    return "" if template.blank?

    vars = (variables || {}).transform_keys(&:to_s)
    template.to_s.gsub(PATTERN) { |match| vars.key?(Regexp.last_match(1)) ? vars[Regexp.last_match(1)].to_s : match }
  end
end
