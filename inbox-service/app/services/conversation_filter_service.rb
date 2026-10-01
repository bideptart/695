# Equivalent of Chatwoot's FilterService + Conversations::FilterService
# (gap-audit 1.4 — the CustomFilter model already stores a saved filter's
# `payload`; nothing previously executed it). Trimmed to what this
# schema/scope actually supports:
#   - Operators: exactly the ones the gap audit calls out — equal_to,
#     not_equal_to, contains, does_not_contain, is_present, is_not_present,
#     is_greater_than, is_less_than, days_before. Chatwoot's own
#     filter_operation has a `starts_with` case in a sibling helper that
#     it never actually wires up either, so that's not missing anything.
#   - Standard attributes: trimmed from Chatwoot's
#     lib/filters/filter_keys.yml conversations section to the columns
#     this schema has (plan §1/§3) — no `contacts`/message-sender
#     filters (Contact lives in contact-api), no
#     custom_attribute_definitions-typed lookups (that registry table
#     isn't ported; custom_attributes here is untyped jsonb).
#   - Anything not in STANDARD_ATTRIBUTES is treated as an
#     additional_attributes JSON-path lookup, the same fallback Chatwoot
#     uses for browser_language/conversation_language/referer/
#     mail_subject etc. — generic instead of one hardcoded key at a time.
#   - `labels` gets its own EXISTS-subquery branch against this schema's
#     `conversation_labels` join table (Chatwoot's equivalent runs against
#     acts-as-taggable-on's `taggings`, which inbox-api doesn't use — see
#     Label's header comment).
#
# All values are passed as bind parameters (never interpolated), and
# attribute_key/filter_operator/query_operator are only ever used to
# select a fixed, hardcoded SQL fragment — user input never reaches the
# query string directly, matching Chatwoot's own sanitize_sql_array
# discipline.
class ConversationFilterService
  class InvalidFilter < StandardError; end

  OPERATORS = %w[equal_to not_equal_to contains does_not_contain is_present is_not_present is_greater_than is_less_than days_before].freeze

  # column/type/allowed operators, matching Floatchat-web-app's
  # lib/filters/filter_keys.yml conversations section entry for each key.
  STANDARD_ATTRIBUTES = {
    "status" => { column: "status", type: :text, operators: %w[equal_to not_equal_to] },
    "assignee_id" => { column: "assignee_uuid", type: :text, operators: %w[equal_to not_equal_to is_present is_not_present] },
    "inbox_id" => { column: "inbox_id", type: :text, operators: %w[equal_to not_equal_to is_present is_not_present] },
    "team_id" => { column: "team_id", type: :text, operators: %w[equal_to not_equal_to is_present is_not_present] },
    "priority" => { column: "priority", type: :text, operators: %w[equal_to not_equal_to] },
    "display_id" => { column: "display_id", type: :number, operators: %w[equal_to not_equal_to contains does_not_contain] },
    "created_at" => { column: "created_at", type: :date, operators: %w[is_greater_than is_less_than days_before] },
    "last_activity_at" => { column: "last_activity_at", type: :date, operators: %w[is_greater_than is_less_than days_before] },
  }.freeze
  LABELS_OPERATORS = %w[equal_to not_equal_to is_present is_not_present].freeze

  DEFAULT_PAGE_SIZE = 25

  def initialize(payload:, company_uuid:, user_uuid:, page: 1)
    # `payload` arrives as an Array of ActionController::Parameters from
    # the controller (unpermitted — this drives a read-only query builder,
    # not mass-assignment, same trust level Chatwoot's own controller
    # gives its raw `@params[:payload]`), or plain Hashes when called
    # directly (e.g. from a spec). Normalize both to indifferent-access
    # Hashes.
    @payload = Array(payload).map { |condition| condition.respond_to?(:to_unsafe_h) ? condition.to_unsafe_h.with_indifferent_access : condition.with_indifferent_access }
    @company_uuid = company_uuid
    @user_uuid = user_uuid
    @page = [page.to_i, 1].max
  end

  def perform
    raise InvalidFilter, "payload must have at least one condition" if @payload.blank?

    scope = filtered_scope
    {
      conversations: scope.order(last_activity_at: :desc).limit(DEFAULT_PAGE_SIZE).offset((@page - 1) * DEFAULT_PAGE_SIZE),
      count: {
        mine_count: scope.where(assignee_uuid: @user_uuid).count,
        unassigned_count: scope.where(assignee_uuid: nil).count,
        all_count: scope.count,
      },
    }
  end

  private

  def filtered_scope
    query_string = +""
    bind_values = {}

    @payload.each_with_index do |condition, index|
      fragment, value = build_condition(condition, index)
      bind_values["value_#{index}"] = value unless value.equal?(NO_BIND)
      query_string << " #{fragment.strip} #{query_operator_for(condition)}".rstrip
    end

    Conversation.where(company_uuid: @company_uuid).where(query_string.strip, bind_values)
  end

  NO_BIND = Object.new.freeze

  def query_operator_for(condition)
    operator = condition["query_operator"].to_s.upcase
    return "" if operator.blank?
    raise InvalidFilter, "query_operator must be AND or OR" unless %w[AND OR].include?(operator)

    operator
  end

  def build_condition(condition, index)
    attribute_key = condition["attribute_key"].to_s
    filter_operator = condition["filter_operator"].to_s
    raise InvalidFilter, "unsupported filter_operator: #{filter_operator}" unless OPERATORS.include?(filter_operator)
    raise InvalidFilter, "attribute_key is required" if attribute_key.blank?
    raise InvalidFilter, "values is required" if %w[is_present is_not_present].exclude?(filter_operator) && condition["values"].blank?

    if attribute_key == "labels"
      raise InvalidFilter, "labels does not support #{filter_operator}" unless LABELS_OPERATORS.include?(filter_operator)

      [labels_fragment(condition, index), condition["values"]]
    elsif (standard = STANDARD_ATTRIBUTES[attribute_key])
      raise InvalidFilter, "#{attribute_key} does not support #{filter_operator}" unless standard[:operators].include?(filter_operator)

      standard_fragment(standard, filter_operator, condition, index)
    else
      additional_attribute_fragment(attribute_key, filter_operator, condition, index)
    end
  end

  def standard_fragment(standard, filter_operator, condition, index)
    column = "conversations.#{standard[:column]}"
    column = "(#{column})::date" if standard[:type] == :date
    op, value = operator_sql(filter_operator, condition, index, cast: standard[:type])
    ["#{column} #{op}", value]
  end

  def additional_attribute_fragment(attribute_key, filter_operator, condition, index)
    op, value = operator_sql(filter_operator, condition, index, cast: :text)
    fragment = ActiveRecord::Base.sanitize_sql_array(
      ["conversations.additional_attributes ->> ? #{op}", attribute_key]
    )
    [fragment, value]
  end

  def labels_fragment(condition, index)
    exists = "SELECT 1 FROM conversation_labels " \
             "INNER JOIN labels ON labels.id = conversation_labels.label_id " \
             "WHERE conversation_labels.conversation_id = conversations.id " \
             "AND labels.title IN (:value_#{index})"
    case condition["filter_operator"]
    when "equal_to" then "EXISTS (#{exists})"
    when "not_equal_to" then "NOT EXISTS (#{exists})"
    when "is_present" then "EXISTS (SELECT 1 FROM conversation_labels WHERE conversation_labels.conversation_id = conversations.id)"
    when "is_not_present" then "NOT EXISTS (SELECT 1 FROM conversation_labels WHERE conversation_labels.conversation_id = conversations.id)"
    else
      raise InvalidFilter, "labels does not support #{condition['filter_operator']}"
    end
  end

  def operator_sql(filter_operator, condition, index, cast:)
    placeholder = ":value_#{index}"
    case filter_operator
    when "equal_to"
      ["IN (#{placeholder})", Array(condition["values"])]
    when "not_equal_to"
      ["NOT IN (#{placeholder})", Array(condition["values"])]
    when "contains"
      ["ILIKE ANY (ARRAY[#{placeholder}])", ilike_values(condition["values"])]
    when "does_not_contain"
      ["NOT ILIKE ALL (ARRAY[#{placeholder}])", ilike_values(condition["values"])]
    when "is_present"
      ["IS NOT NULL", NO_BIND]
    when "is_not_present"
      ["IS NULL", NO_BIND]
    when "is_greater_than"
      ["> #{placeholder}", coerce(condition["values"], cast)]
    when "is_less_than"
      ["< #{placeholder}", coerce(condition["values"], cast)]
    when "days_before"
      # Chatwoot: FilterService#days_before_filter_query — rewrites to an
      # is_less_than against (today - N days).
      ["< #{placeholder}", coerce([days_before_value(condition["values"])], cast)]
    end
  end

  def ilike_values(values)
    Array(values).map { |v| "%#{v}%" }
  end

  def coerce(values, cast)
    value = Array(values).first
    return value if cast != :date

    value.is_a?(String) ? Date.iso8601(value) : value
  rescue ArgumentError
    raise InvalidFilter, "invalid date value: #{value.inspect}"
  end

  def days_before_value(values)
    days = Array(values).first.to_i
    (Time.zone.today - days.days).iso8601
  end
end
