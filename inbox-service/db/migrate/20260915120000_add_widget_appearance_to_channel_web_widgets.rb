# Website-widget consolidation, Phase 1 (see mcm-repos/captain-api's
# Inbox.DEFAULT_CONFIG for the full source list this is closing the gap
# against). Adds the three widget-appearance settings that captain-api's
# widget config has always had but Channel::WebWidget never did:
#
#   widget_position — "left" | "right" (bubble side)
#   widget_type      — "standard" | "expanded_bubble" (bubble design)
#   launcher_title    — optional label on the bubble itself
#
# Deliberately NOT adding every other field captain-api's config carries
# (bot_name, enable_widget_in_mobile_apps, identity_validation_enabled/
# require_identity_validation) in this migration -- those are either
# Captain-AI-specific (bot_name -- belongs with the Inbox<->Assistant
# relationship, a later phase) or already covered by this table's
# existing hmac_mandatory column (see Api::WebhooksController's
# #web_widget_identity_token header comment for that mapping decision).
# Smallest coherent change for Phase 1: only what the public widget
# config endpoint actually needs to render the launcher correctly.
class AddWidgetAppearanceToChannelWebWidgets < ActiveRecord::Migration[7.1]
  def change
    add_column :channel_web_widgets, :widget_position, :string, default: "right", null: false
    add_column :channel_web_widgets, :widget_type, :string, default: "standard", null: false
    add_column :channel_web_widgets, :launcher_title, :string
  end
end
