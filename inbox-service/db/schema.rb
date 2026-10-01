# This file is auto-generated from the current state of the database. Instead
# of editing this file, please use the migrations feature of Active Record to
# incrementally modify your database, and then regenerate this schema definition.
#
# This file is the source Rails uses to define your schema when running `bin/rails
# db:schema:load`. When creating a new database, `bin/rails db:schema:load` tends to
# be faster and is potentially less error prone than running all of your
# migrations from scratch. Old migrations may fail to apply correctly if those
# migrations use external dependencies or application code.
#
# It's strongly recommended that you check this file into your version control system.

ActiveRecord::Schema[7.2].define(version: 2026_09_29_000000) do
  # These are extensions that must be enabled in order to support this database
  enable_extension "pg_trgm"
  enable_extension "plpgsql"

  create_table "active_storage_attachments", force: :cascade do |t|
    t.string "name", null: false
    t.string "record_type", null: false
    t.bigint "record_id", null: false
    t.bigint "blob_id", null: false
    t.datetime "created_at", null: false
    t.index ["blob_id"], name: "index_active_storage_attachments_on_blob_id"
    t.index ["record_type", "record_id", "name", "blob_id"], name: "index_active_storage_attachments_uniqueness", unique: true
  end

  create_table "active_storage_blobs", force: :cascade do |t|
    t.string "key", null: false
    t.string "filename", null: false
    t.string "content_type"
    t.text "metadata"
    t.string "service_name", null: false
    t.bigint "byte_size", null: false
    t.string "checksum"
    t.datetime "created_at", null: false
    t.index ["key"], name: "index_active_storage_blobs_on_key", unique: true
  end

  create_table "active_storage_variant_records", force: :cascade do |t|
    t.bigint "blob_id", null: false
    t.string "variation_digest", null: false
    t.index ["blob_id", "variation_digest"], name: "index_active_storage_variant_records_uniqueness", unique: true
  end

  create_table "attachments", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "message_id", null: false
    t.integer "file_type", default: 0, null: false
    t.string "external_url"
    t.string "fallback_title"
    t.string "extension"
    t.float "coordinates_lat", default: 0.0
    t.float "coordinates_long", default: 0.0
    t.jsonb "meta", default: {}
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid"], name: "index_attachments_on_company_uuid"
    t.index ["message_id"], name: "index_attachments_on_message_id"
  end

  create_table "bc_cascade_attempts", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "recipient_id", null: false
    t.bigint "stack_id", null: false
    t.bigint "campaign_id", null: false
    t.bigint "inbox_id"
    t.string "channel", limit: 20, null: false
    t.string "status", limit: 20, default: "sent", null: false
    t.text "status_reason"
    t.string "provider_message_id", limit: 200
    t.datetime "sent_at", null: false
    t.datetime "evaluate_at", null: false
    t.datetime "final_status_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["campaign_id"], name: "index_bc_cascade_attempts_on_campaign_id"
    t.index ["company_uuid", "sent_at"], name: "index_bc_cascade_attempts_on_company_uuid_and_sent_at"
    t.index ["evaluate_at", "status"], name: "index_bc_cascade_attempts_on_evaluate_at_and_status"
    t.index ["provider_message_id"], name: "index_bc_cascade_attempts_on_provider_message_id"
    t.index ["recipient_id", "stack_id"], name: "index_bc_cascade_attempts_on_recipient_id_and_stack_id", unique: true
    t.index ["recipient_id"], name: "index_bc_cascade_attempts_on_recipient_id"
  end

  create_table "bc_cascade_campaigns", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "contact_group_id"
    t.string "name", limit: 150, null: false
    t.string "status", limit: 20, default: "draft", null: false
    t.integer "total_recipients", default: 0, null: false
    t.integer "recipients_delivered", default: 0, null: false
    t.integer "recipients_exhausted", default: 0, null: false
    t.integer "recipients_in_progress", default: 0, null: false
    t.integer "recipients_cancelled", default: 0, null: false
    t.datetime "scheduled_at"
    t.datetime "started_at"
    t.datetime "completed_at"
    t.datetime "cancelled_at"
    t.string "created_by_user_uuid"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.text "recipients_raw"
    t.index ["company_uuid", "created_at"], name: "index_bc_cascade_campaigns_on_company_uuid_and_created_at"
    t.index ["company_uuid", "status"], name: "index_bc_cascade_campaigns_on_company_uuid_and_status"
    t.index ["company_uuid"], name: "index_bc_cascade_campaigns_on_company_uuid"
    t.index ["scheduled_at", "status"], name: "index_bc_cascade_campaigns_on_scheduled_at_and_status"
  end

  create_table "bc_cascade_recipients", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "campaign_id", null: false
    t.string "contact_name", limit: 200
    t.string "contact_number", limit: 20
    t.string "contact_email", limit: 255
    t.string "status", limit: 20, default: "queued", null: false
    t.integer "current_stack_position", default: 0, null: false
    t.integer "delivered_on_stack_position"
    t.datetime "finished_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["campaign_id", "status"], name: "index_bc_cascade_recipients_on_campaign_id_and_status"
    t.index ["campaign_id"], name: "index_bc_cascade_recipients_on_campaign_id"
    t.index ["company_uuid"], name: "index_bc_cascade_recipients_on_company_uuid"
  end

  create_table "bc_cascade_stacks", force: :cascade do |t|
    t.bigint "campaign_id", null: false
    t.integer "position", null: false
    t.string "channel", limit: 20, null: false
    t.jsonb "config", default: {}, null: false
    t.jsonb "fallback_on_statuses", default: ["failed"], null: false
    t.integer "timeout_minutes", default: 15, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["campaign_id", "position"], name: "index_bc_cascade_stacks_on_campaign_id_and_position", unique: true
    t.index ["campaign_id"], name: "index_bc_cascade_stacks_on_campaign_id"
  end

  create_table "bc_contact_group_members", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "contact_group_id", null: false
    t.string "phone", limit: 30
    t.string "email", limit: 255
    t.string "first_name", limit: 100
    t.string "last_name", limit: 100
    t.string "company", limit: 200
    t.jsonb "variables", default: {}, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid"], name: "index_bc_contact_group_members_on_company_uuid"
    t.index ["contact_group_id", "email"], name: "index_bc_contact_group_members_on_contact_group_id_and_email"
    t.index ["contact_group_id", "phone"], name: "index_bc_contact_group_members_on_contact_group_id_and_phone"
    t.index ["contact_group_id"], name: "index_bc_contact_group_members_on_contact_group_id"
  end

  create_table "bc_contact_groups", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.string "name", limit: 150, null: false
    t.text "description"
    t.integer "contact_count", default: 0, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid", "name"], name: "idx_bc_contact_groups_company_name"
    t.index ["company_uuid"], name: "index_bc_contact_groups_on_company_uuid"
  end

  create_table "bc_rcs_campaigns", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "inbox_id", null: false
    t.bigint "contact_group_id"
    t.string "name", limit: 200, null: false
    t.string "message_kind", limit: 20, default: "text", null: false
    t.text "body_text", null: false
    t.jsonb "rich_card"
    t.jsonb "carousel_cards"
    t.jsonb "suggestions", default: []
    t.text "recipients_raw"
    t.boolean "sms_fallback_enabled", default: false, null: false
    t.string "status", limit: 20, default: "draft", null: false
    t.datetime "scheduled_at"
    t.string "repeat_pattern", limit: 40
    t.string "repeat_timezone", limit: 64
    t.bigint "series_id"
    t.datetime "started_at"
    t.datetime "completed_at"
    t.datetime "cancelled_at"
    t.integer "total_count", default: 0, null: false
    t.integer "rcs_sent_count", default: 0, null: false
    t.integer "delivered_count", default: 0, null: false
    t.integer "read_count", default: 0, null: false
    t.integer "failed_count", default: 0, null: false
    t.integer "fallback_count", default: 0, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid", "status"], name: "index_bc_rcs_campaigns_on_company_uuid_and_status"
    t.index ["company_uuid"], name: "index_bc_rcs_campaigns_on_company_uuid"
    t.index ["contact_group_id"], name: "index_bc_rcs_campaigns_on_contact_group_id"
    t.index ["inbox_id"], name: "index_bc_rcs_campaigns_on_inbox_id"
    t.index ["scheduled_at", "status"], name: "index_bc_rcs_campaigns_on_scheduled_at_and_status"
    t.index ["series_id"], name: "index_bc_rcs_campaigns_on_series_id"
  end

  create_table "bc_rcs_recipients", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "rcs_message_id", null: false
    t.string "number", limit: 20, null: false
    t.string "name", limit: 100
    t.string "status", limit: 20, default: "pending", null: false
    t.string "capability", limit: 30, default: "unknown", null: false
    t.string "provider_message_id", limit: 200
    t.datetime "sent_at"
    t.datetime "delivered_at"
    t.datetime "read_at"
    t.datetime "failed_at"
    t.string "error_message", limit: 500
    t.jsonb "button_events"
    t.integer "cost_cents", default: 0, null: false
    t.string "billing_decision", limit: 20
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.string "first_name", limit: 100
    t.string "last_name", limit: 100
    t.string "email", limit: 255
    t.string "company_name", limit: 200
    t.index ["billing_decision"], name: "index_bc_rcs_recipients_on_billing_decision"
    t.index ["company_uuid"], name: "index_bc_rcs_recipients_on_company_uuid"
    t.index ["provider_message_id"], name: "index_bc_rcs_recipients_on_provider_message_id"
    t.index ["rcs_message_id", "status"], name: "index_bc_rcs_recipients_on_rcs_message_id_and_status"
    t.index ["rcs_message_id"], name: "index_bc_rcs_recipients_on_rcs_message_id"
  end

  create_table "bc_rcs_templates", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.string "name", limit: 200, null: false
    t.text "body_text", null: false
    t.string "status", limit: 20, default: "draft", null: false
    t.string "rejection_reason", limit: 500
    t.string "message_kind", limit: 20, default: "text", null: false
    t.jsonb "rich_card"
    t.jsonb "carousel_cards"
    t.jsonb "suggestions"
    t.bigint "inbox_id"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid", "status"], name: "index_bc_rcs_templates_on_company_uuid_and_status"
    t.index ["company_uuid"], name: "index_bc_rcs_templates_on_company_uuid"
    t.index ["inbox_id"], name: "index_bc_rcs_templates_on_inbox_id"
  end

  create_table "bc_whatsapp_campaigns", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "channel_whatsapp_id"
    t.string "name", limit: 200, null: false
    t.string "kind", limit: 20, default: "text", null: false
    t.bigint "whatsapp_message_template_id"
    t.text "body_text"
    t.jsonb "template_variables", default: {}, null: false
    t.jsonb "manual_numbers", default: [], null: false
    t.string "status", limit: 20, default: "draft", null: false
    t.datetime "scheduled_at"
    t.datetime "started_at"
    t.datetime "completed_at"
    t.datetime "cancelled_at"
    t.integer "total_recipients", default: 0, null: false
    t.integer "sent_count", default: 0, null: false
    t.integer "failed_count", default: 0, null: false
    t.decimal "cost_per_message", precision: 10, scale: 4, default: "0.0", null: false
    t.decimal "total_cost", precision: 20, scale: 4, default: "0.0", null: false
    t.string "error_message", limit: 500
    t.string "created_by_user_uuid"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.bigint "channel_twilio_sms_id"
    t.bigint "twilio_whatsapp_template_id"
    t.index ["channel_twilio_sms_id"], name: "index_bc_whatsapp_campaigns_on_channel_twilio_sms_id"
    t.index ["company_uuid", "status"], name: "index_bc_whatsapp_campaigns_on_company_uuid_and_status"
    t.index ["company_uuid"], name: "index_bc_whatsapp_campaigns_on_company_uuid"
    t.index ["scheduled_at", "status"], name: "index_bc_whatsapp_campaigns_on_scheduled_at_and_status"
    t.index ["twilio_whatsapp_template_id"], name: "index_bc_whatsapp_campaigns_on_twilio_whatsapp_template_id"
  end

  create_table "bc_whatsapp_recipients", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "whatsapp_message_id", null: false
    t.string "number", limit: 20, null: false
    t.string "status", limit: 20, default: "pending", null: false
    t.string "provider_message_id", limit: 200
    t.string "error_message", limit: 500
    t.decimal "cost", precision: 10, scale: 4, default: "0.0", null: false
    t.datetime "sent_at"
    t.datetime "failed_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid"], name: "index_bc_whatsapp_recipients_on_company_uuid"
    t.index ["provider_message_id"], name: "index_bc_whatsapp_recipients_on_provider_message_id"
    t.index ["whatsapp_message_id", "status"], name: "index_bc_whatsapp_recipients_on_whatsapp_message_id_and_status"
  end

  create_table "canned_responses", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.string "short_code", null: false
    t.text "content", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid", "short_code"], name: "index_canned_responses_on_company_uuid_and_short_code", unique: true
    t.index ["company_uuid"], name: "index_canned_responses_on_company_uuid"
  end

  create_table "channel_api", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.string "webhook_url"
    t.string "identifier"
    t.string "hmac_token"
    t.boolean "hmac_mandatory", default: false
    t.jsonb "additional_attributes", default: {}
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid"], name: "index_channel_api_on_company_uuid"
    t.index ["hmac_token"], name: "index_channel_api_on_hmac_token", unique: true
    t.index ["identifier"], name: "index_channel_api_on_identifier", unique: true
  end

  create_table "channel_email", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.string "email", null: false
    t.string "forward_to_email", null: false
    t.string "provider"
    t.jsonb "provider_config", default: {}
    t.boolean "imap_enabled", default: false
    t.string "imap_address", default: ""
    t.integer "imap_port", default: 0
    t.string "imap_login", default: ""
    t.string "imap_password", default: ""
    t.boolean "imap_enable_ssl", default: true
    t.boolean "smtp_enabled", default: false
    t.string "smtp_address", default: ""
    t.integer "smtp_port", default: 0
    t.string "smtp_login", default: ""
    t.string "smtp_password", default: ""
    t.string "smtp_domain", default: ""
    t.string "smtp_authentication", default: "login"
    t.boolean "smtp_enable_ssl_tls", default: false
    t.boolean "smtp_enable_starttls_auto", default: true
    t.string "smtp_openssl_verify_mode", default: "none"
    t.boolean "verified_for_sending", default: true, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.string "oauth_access_token"
    t.string "oauth_refresh_token"
    t.datetime "oauth_token_expires_at"
    t.boolean "reauthorization_required", default: false, null: false
    t.index ["company_uuid"], name: "index_channel_email_on_company_uuid"
    t.index ["email"], name: "index_channel_email_on_email", unique: true
    t.index ["forward_to_email"], name: "index_channel_email_on_forward_to_email", unique: true
  end

  create_table "channel_facebook_pages", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.string "page_id", null: false
    t.string "instagram_id"
    t.text "page_access_token"
    t.text "user_access_token"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.boolean "reauthorization_required", default: false, null: false
    t.string "page_name"
    t.index ["company_uuid", "page_id"], name: "idx_channel_fb_pages_company_page", unique: true
    t.index ["page_id"], name: "index_channel_facebook_pages_on_page_id"
  end

  create_table "channel_instagram", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.string "instagram_id", null: false
    t.text "access_token"
    t.datetime "expires_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.boolean "reauthorization_required", default: false, null: false
    t.string "username"
    t.string "name"
    t.string "profile_picture_url"
    t.index ["company_uuid"], name: "index_channel_instagram_on_company_uuid"
    t.index ["instagram_id"], name: "index_channel_instagram_on_instagram_id", unique: true
  end

  create_table "channel_rcs_infobip", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.string "sender_name"
    t.string "display_name", limit: 40
    t.string "description", limit: 100
    t.string "base_url"
    t.text "api_key"
    t.string "status", default: "pending", null: false
    t.string "infobip_sender_status"
    t.string "rejection_reason"
    t.string "brand_name", null: false
    t.string "hosting_region"
    t.string "billing_category"
    t.string "use_case"
    t.string "brand_color", limit: 20
    t.string "logo_url", limit: 500
    t.string "banner_url", limit: 500
    t.string "phone_number", limit: 40
    t.string "phone_label", limit: 40
    t.string "email_address", limit: 255
    t.string "email_label", limit: 40
    t.string "website_url", limit: 500
    t.string "website_label", limit: 40
    t.string "privacy_policy_url", limit: 500
    t.string "terms_of_service_url", limit: 500
    t.integer "setup_step", default: 1, null: false
    t.datetime "submitted_at"
    t.string "infobip_agent_id"
    t.string "infobip_subscription_id", limit: 200
    t.datetime "webhook_registered_at"
    t.datetime "reviewed_at"
    t.bigint "reviewed_by"
    t.text "infobip_rejection_reason"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid", "sender_name"], name: "idx_channel_rcs_infobip_on_company_and_sender_name", unique: true, where: "(sender_name IS NOT NULL)"
    t.index ["company_uuid"], name: "index_channel_rcs_infobip_on_company_uuid"
    t.index ["setup_step"], name: "index_channel_rcs_infobip_on_setup_step"
    t.index ["status"], name: "index_channel_rcs_infobip_on_status"
  end

  create_table "channel_sms", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.string "phone_number", null: false
    t.string "provider", default: "default", null: false
    t.jsonb "provider_config", default: {}, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid"], name: "index_channel_sms_on_company_uuid"
    t.index ["phone_number"], name: "index_channel_sms_on_phone_number", unique: true
  end

  create_table "channel_telegram", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.string "bot_name"
    t.text "bot_token", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.boolean "reauthorization_required", default: false, null: false
    t.index ["bot_token"], name: "index_channel_telegram_on_bot_token", unique: true
    t.index ["company_uuid"], name: "index_channel_telegram_on_company_uuid"
  end

  create_table "channel_twilio_sms", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.string "medium", default: "sms", null: false
    t.string "account_sid", null: false
    t.text "auth_token"
    t.string "api_key_sid"
    t.text "api_key_secret"
    t.string "messaging_service_sid"
    t.string "phone_number"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.datetime "content_templates_last_updated"
    t.index ["company_uuid"], name: "index_channel_twilio_sms_on_company_uuid"
    t.index ["messaging_service_sid"], name: "index_channel_twilio_sms_on_messaging_service_sid", unique: true
    t.index ["phone_number"], name: "index_channel_twilio_sms_on_phone_number", unique: true
  end

  create_table "channel_web_widgets", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.string "website_url"
    t.string "widget_color", default: "#1f93ff"
    t.string "welcome_title"
    t.string "welcome_tagline"
    t.string "website_token"
    t.string "hmac_token"
    t.boolean "hmac_mandatory", default: false
    t.boolean "pre_chat_form_enabled", default: false
    t.jsonb "pre_chat_form_options", default: {}
    t.string "reply_time", default: "in_a_few_minutes"
    t.boolean "continuity_via_email", default: true, null: false
    t.text "allowed_domains", default: ""
    t.jsonb "feature_flags", default: {}
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.string "widget_position", default: "right", null: false
    t.string "widget_type", default: "standard", null: false
    t.string "launcher_title"
    t.index ["company_uuid"], name: "index_channel_web_widgets_on_company_uuid"
    t.index ["hmac_token"], name: "index_channel_web_widgets_on_hmac_token", unique: true
    t.index ["website_token"], name: "index_channel_web_widgets_on_website_token", unique: true
  end

  create_table "channel_whatsapp", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.string "phone_number", null: false
    t.string "phone_number_id", null: false
    t.string "business_account_id", null: false
    t.text "access_token"
    t.string "webhook_verify_token"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.boolean "reauthorization_required", default: false, null: false
    t.string "provider", default: "whatsapp_cloud", null: false
    t.text "d360_api_key"
    t.string "embedded_signup_provider"
    t.datetime "message_templates_last_updated"
    t.index ["company_uuid"], name: "index_channel_whatsapp_on_company_uuid"
    t.index ["phone_number"], name: "index_channel_whatsapp_on_phone_number", unique: true
    t.index ["phone_number_id"], name: "index_channel_whatsapp_on_phone_number_id", unique: true
  end

  create_table "channel_whatsapp_infobip", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.string "phone_number", null: false
    t.string "infobip_sender_id"
    t.string "infobip_base_url", null: false
    t.text "infobip_api_key", null: false
    t.string "status", default: "pending_signup", null: false
    t.string "quality_rating"
    t.string "messaging_tier"
    t.string "rejection_reason"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid"], name: "index_channel_whatsapp_infobip_on_company_uuid"
    t.index ["phone_number"], name: "index_channel_whatsapp_infobip_on_phone_number", unique: true
  end

  create_table "contact_inboxes", force: :cascade do |t|
    t.string "contact_uuid", null: false
    t.bigint "inbox_id", null: false
    t.text "source_id", null: false
    t.string "pubsub_token"
    t.boolean "hmac_verified", default: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.string "display_name"
    t.index ["contact_uuid"], name: "index_contact_inboxes_on_contact_uuid"
    t.index ["inbox_id", "source_id"], name: "index_contact_inboxes_on_inbox_id_and_source_id", unique: true
    t.index ["inbox_id"], name: "index_contact_inboxes_on_inbox_id"
    t.index ["pubsub_token"], name: "index_contact_inboxes_on_pubsub_token", unique: true
  end

  create_table "conversation_labels", force: :cascade do |t|
    t.bigint "conversation_id", null: false
    t.bigint "label_id", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["conversation_id", "label_id"], name: "index_conversation_labels_on_conversation_id_and_label_id", unique: true
  end

  create_table "conversation_participants", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "conversation_id", null: false
    t.string "user_uuid", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["conversation_id", "user_uuid"], name: "idx_conversation_participants_on_conversation_and_user", unique: true
    t.index ["user_uuid"], name: "index_conversation_participants_on_user_uuid"
  end

  create_table "conversations", force: :cascade do |t|
    t.string "uuid", null: false
    t.string "company_uuid", null: false
    t.bigint "inbox_id", null: false
    t.bigint "contact_inbox_id"
    t.string "contact_uuid"
    t.string "assignee_uuid"
    t.bigint "team_id"
    t.bigint "campaign_id"
    t.bigint "sla_policy_id"
    t.integer "display_id", null: false
    t.integer "status", default: 0, null: false
    t.string "priority"
    t.string "identifier"
    t.jsonb "additional_attributes", default: {}
    t.jsonb "custom_attributes", default: {}
    t.text "cached_label_list"
    t.datetime "last_activity_at", null: false
    t.datetime "first_reply_created_at"
    t.datetime "waiting_since"
    t.datetime "snoozed_until"
    t.datetime "agent_last_seen_at"
    t.datetime "contact_last_seen_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.datetime "assignee_last_seen_at"
    t.datetime "muted_at"
    t.index ["company_uuid", "display_id"], name: "index_conversations_on_company_uuid_and_display_id", unique: true
    t.index ["company_uuid", "inbox_id", "status", "assignee_uuid"], name: "idx_conversations_company_inbox_status_assignee"
    t.index ["contact_inbox_id"], name: "index_conversations_on_contact_inbox_id"
    t.index ["contact_uuid"], name: "index_conversations_on_contact_uuid"
    t.index ["inbox_id"], name: "index_conversations_on_inbox_id"
    t.index ["team_id"], name: "index_conversations_on_team_id"
    t.index ["uuid"], name: "index_conversations_on_uuid", unique: true
  end

  create_table "csat_survey_responses", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "conversation_id", null: false
    t.bigint "message_id"
    t.integer "rating", null: false
    t.text "feedback_message"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid"], name: "index_csat_survey_responses_on_company_uuid"
    t.index ["conversation_id"], name: "index_csat_survey_responses_on_conversation_id", unique: true
  end

  create_table "custom_filters", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.string "user_uuid", null: false
    t.string "name", null: false
    t.integer "filter_type", default: 0, null: false
    t.jsonb "query", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid"], name: "index_custom_filters_on_company_uuid"
    t.index ["user_uuid"], name: "index_custom_filters_on_user_uuid"
  end

  create_table "dlt_entities", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.string "entity_name", limit: 200, null: false
    t.string "entity_id", limit: 50, null: false
    t.string "entity_type", limit: 50, default: "Principal Entity", null: false
    t.string "status", limit: 20, default: "pending", null: false
    t.string "rejection_reason", limit: 500
    t.datetime "approved_at"
    t.string "submitted_by_user_uuid"
    t.string "reviewed_by_user_uuid"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid", "entity_id"], name: "idx_dlt_entities_company_entity_id", unique: true
    t.index ["company_uuid", "status"], name: "index_dlt_entities_on_company_uuid_and_status"
    t.index ["company_uuid"], name: "index_dlt_entities_on_company_uuid"
  end

  create_table "email_campaign_recipients", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "email_campaign_id", null: false
    t.string "email", limit: 255, null: false
    t.string "name", limit: 100
    t.jsonb "variables", default: {}, null: false
    t.string "unsubscribe_token", limit: 64
    t.string "status", limit: 30, default: "pending", null: false
    t.text "bounce_reason"
    t.datetime "sent_at"
    t.datetime "unsubscribed_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid"], name: "index_email_campaign_recipients_on_company_uuid"
    t.index ["email"], name: "index_email_campaign_recipients_on_email"
    t.index ["email_campaign_id", "status"], name: "idx_on_email_campaign_id_status_90909c2255"
    t.index ["email_campaign_id"], name: "index_email_campaign_recipients_on_email_campaign_id"
    t.index ["unsubscribe_token"], name: "index_email_campaign_recipients_on_unsubscribe_token", unique: true
  end

  create_table "email_campaigns", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "inbox_id", null: false
    t.string "name", limit: 200, null: false
    t.string "from_name", limit: 100, null: false
    t.string "from_email", limit: 255, null: false
    t.string "reply_to", limit: 255
    t.string "subject", limit: 998, null: false
    t.text "body_html", null: false
    t.text "body_text"
    t.text "recipients_raw"
    t.integer "total_recipients", default: 0, null: false
    t.integer "sent_count", default: 0, null: false
    t.integer "failed_count", default: 0, null: false
    t.string "status", limit: 20, default: "draft", null: false
    t.datetime "started_at"
    t.datetime "completed_at"
    t.datetime "cancelled_at"
    t.string "created_by_user_uuid"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.datetime "scheduled_at"
    t.index ["company_uuid", "status"], name: "index_email_campaigns_on_company_uuid_and_status"
    t.index ["company_uuid"], name: "index_email_campaigns_on_company_uuid"
    t.index ["inbox_id"], name: "index_email_campaigns_on_inbox_id"
    t.index ["status", "scheduled_at"], name: "index_email_campaigns_on_status_and_scheduled_at"
  end

  create_table "email_unsubscribes", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.string "email", limit: 255, null: false
    t.string "source", limit: 30, default: "user_link", null: false
    t.text "reason"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid", "email"], name: "index_email_unsubscribes_on_company_uuid_and_email", unique: true
    t.index ["email"], name: "index_email_unsubscribes_on_email"
  end

  create_table "inbox_members", force: :cascade do |t|
    t.bigint "inbox_id", null: false
    t.string "user_uuid", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["inbox_id", "user_uuid"], name: "index_inbox_members_on_inbox_id_and_user_uuid", unique: true
    t.index ["user_uuid"], name: "index_inbox_members_on_user_uuid"
  end

  create_table "inboxes", force: :cascade do |t|
    t.string "uuid", null: false
    t.string "company_uuid", null: false
    t.string "site_uuid"
    t.string "name", null: false
    t.string "channel_type", null: false
    t.bigint "channel_id", null: false
    t.string "business_name"
    t.string "email_address"
    t.boolean "greeting_enabled", default: false, null: false
    t.string "greeting_message"
    t.boolean "working_hours_enabled", default: false, null: false
    t.string "out_of_office_message"
    t.boolean "csat_survey_enabled", default: false, null: false
    t.jsonb "csat_config", default: {}, null: false
    t.boolean "enable_auto_assignment", default: true, null: false
    t.jsonb "auto_assignment_config"
    t.boolean "allow_messages_after_resolved", default: true, null: false
    t.boolean "lock_to_single_conversation", default: false, null: false
    t.string "timezone", default: "UTC", null: false
    t.string "sender_name_type", default: "friendly", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.boolean "enable_email_collect", default: true, null: false
    t.integer "auto_resolve_after"
    t.text "auto_resolve_message"
    t.bigint "auto_resolve_label_id"
    t.bigint "sla_policy_id"
    t.string "db_name"
    t.string "created_by_user_uuid"
    t.bigint "captain_assistant_id"
    t.index ["auto_resolve_label_id"], name: "index_inboxes_on_auto_resolve_label_id"
    t.index ["captain_assistant_id"], name: "index_inboxes_on_captain_assistant_id"
    t.index ["channel_id", "channel_type"], name: "index_inboxes_on_channel_id_and_channel_type"
    t.index ["company_uuid"], name: "index_inboxes_on_company_uuid"
    t.index ["sla_policy_id"], name: "index_inboxes_on_sla_policy_id"
    t.index ["uuid"], name: "index_inboxes_on_uuid", unique: true
  end

  create_table "labels", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.string "title", null: false
    t.string "color", default: "#1f93ff", null: false
    t.text "description"
    t.boolean "show_on_sidebar"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid", "title"], name: "index_labels_on_company_uuid_and_title", unique: true
  end

  create_table "macros", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.string "name", null: false
    t.jsonb "actions", default: [], null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid"], name: "index_macros_on_company_uuid"
  end

  create_table "mentions", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "conversation_id", null: false
    t.string "user_uuid", null: false
    t.datetime "mentioned_at", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["conversation_id", "user_uuid"], name: "idx_mentions_on_conversation_and_user", unique: true
    t.index ["user_uuid"], name: "index_mentions_on_user_uuid"
  end

  create_table "messages", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "inbox_id", null: false
    t.bigint "conversation_id", null: false
    t.string "sender_type"
    t.string "sender_uuid"
    t.integer "message_type", null: false
    t.string "content_type", default: "text"
    t.text "content"
    t.jsonb "content_attributes", default: {}
    t.boolean "private", default: false, null: false
    t.string "status", default: "sent"
    t.text "source_id"
    t.jsonb "external_source_ids", default: {}
    t.jsonb "additional_attributes", default: {}
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.text "external_error"
    t.bigint "in_reply_to_message_id"
    t.index ["company_uuid", "created_at", "message_type"], name: "idx_messages_company_created_type"
    t.index ["company_uuid", "inbox_id"], name: "index_messages_on_company_uuid_and_inbox_id"
    t.index ["content"], name: "idx_messages_content_trgm", opclass: :gin_trgm_ops, using: :gin
    t.index ["conversation_id"], name: "index_messages_on_conversation_id"
    t.index ["in_reply_to_message_id"], name: "index_messages_on_in_reply_to_message_id_agent_bot", unique: true, where: "((sender_type)::text = 'agent_bot'::text)"
    t.index ["inbox_id", "source_id"], name: "index_messages_on_inbox_id_and_source_id", unique: true
  end

  create_table "sla_metric_logs", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "sla_session_id", null: false
    t.string "metric_type", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid"], name: "index_sla_metric_logs_on_company_uuid"
    t.index ["sla_session_id", "metric_type"], name: "idx_sla_metric_logs_on_session_and_type"
    t.index ["sla_session_id"], name: "index_sla_metric_logs_on_sla_session_id"
  end

  create_table "sla_policies", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.string "name", null: false
    t.text "description"
    t.integer "first_response_time_threshold"
    t.integer "next_response_time_threshold"
    t.integer "resolution_time_threshold"
    t.boolean "only_during_business_hours", default: false, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid"], name: "index_sla_policies_on_company_uuid"
  end

  create_table "sla_sessions", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "conversation_id", null: false
    t.bigint "sla_policy_id", null: false
    t.string "session_status", default: "active", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid"], name: "index_sla_sessions_on_company_uuid"
    t.index ["conversation_id"], name: "index_sla_sessions_on_conversation_id", unique: true
    t.index ["sla_policy_id"], name: "index_sla_sessions_on_sla_policy_id"
  end

  create_table "smpp_gateway_events", force: :cascade do |t|
    t.string "event_type", null: false
    t.string "smpp_gateway_id"
    t.string "recipient_id"
    t.string "message_id"
    t.jsonb "payload", default: {}, null: false
    t.datetime "created_at", null: false
    t.index ["created_at"], name: "index_smpp_gateway_events_on_created_at"
    t.index ["event_type"], name: "index_smpp_gateway_events_on_event_type"
    t.index ["message_id"], name: "index_smpp_gateway_events_on_message_id"
  end

  create_table "smpp_gateways", force: :cascade do |t|
    t.string "name", null: false
    t.string "host", null: false
    t.integer "port", default: 2775, null: false
    t.string "system_id", null: false
    t.string "password"
    t.string "system_type", default: ""
    t.string "bind_type", default: "transceiver", null: false
    t.boolean "enabled", default: true, null: false
    t.integer "weight", default: 1
    t.decimal "traffic_percentage", precision: 5, scale: 2
    t.integer "window_size"
    t.string "sync_status", default: "pending", null: false
    t.datetime "last_synced_at"
    t.text "last_sync_error"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["name"], name: "index_smpp_gateways_on_name", unique: true
  end

  create_table "sms_campaigns", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.string "campaign_type", limit: 20, default: "quick", null: false
    t.string "name", limit: 200, null: false
    t.bigint "sms_sender_id_id"
    t.bigint "sms_template_id"
    t.string "contact_group_id", limit: 100
    t.text "body", null: false
    t.text "recipients_raw"
    t.string "route_type", limit: 20, default: "promotional", null: false
    t.string "encoding", limit: 10, default: "gsm7", null: false
    t.integer "sms_parts", default: 1, null: false
    t.boolean "filter_duplicates", default: true, null: false
    t.integer "total_recipients", default: 0, null: false
    t.integer "sent_count", default: 0, null: false
    t.integer "delivered_count", default: 0, null: false
    t.integer "failed_count", default: 0, null: false
    t.string "status", limit: 20, default: "draft", null: false
    t.datetime "scheduled_at"
    t.string "repeat_pattern", limit: 40
    t.string "repeat_timezone", limit: 64
    t.datetime "started_at"
    t.datetime "completed_at"
    t.datetime "cancelled_at"
    t.string "created_by_user_uuid"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.bigint "series_id"
    t.string "company_db_name"
    t.index ["company_uuid", "company_db_name"], name: "idx_sms_campaigns_company_db"
    t.index ["company_uuid", "created_at"], name: "index_sms_campaigns_on_company_uuid_and_created_at"
    t.index ["company_uuid", "scheduled_at"], name: "index_sms_campaigns_on_company_uuid_and_scheduled_at"
    t.index ["company_uuid", "status"], name: "index_sms_campaigns_on_company_uuid_and_status"
    t.index ["company_uuid"], name: "index_sms_campaigns_on_company_uuid"
    t.index ["series_id"], name: "index_sms_campaigns_on_series_id"
    t.index ["sms_sender_id_id"], name: "index_sms_campaigns_on_sms_sender_id_id"
    t.index ["sms_template_id"], name: "index_sms_campaigns_on_sms_template_id"
  end

  create_table "sms_recipients", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "sms_campaign_id", null: false
    t.string "phone", limit: 30, null: false
    t.string "rendered_body", limit: 4096
    t.integer "sms_parts", default: 1, null: false
    t.string "status", limit: 20, default: "pending", null: false
    t.string "provider_message_id", limit: 200
    t.string "error_message", limit: 500
    t.datetime "sent_at"
    t.datetime "delivered_at"
    t.datetime "failed_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid"], name: "index_sms_recipients_on_company_uuid"
    t.index ["provider_message_id"], name: "index_sms_recipients_on_provider_message_id"
    t.index ["sms_campaign_id", "status"], name: "index_sms_recipients_on_sms_campaign_id_and_status"
    t.index ["sms_campaign_id"], name: "index_sms_recipients_on_sms_campaign_id"
  end

  create_table "sms_sender_ids", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "dlt_entity_id"
    t.string "sender_id", limit: 20, null: false
    t.string "dlt_id", limit: 50
    t.string "header", limit: 30
    t.string "entity", limit: 200
    t.string "operator", limit: 50
    t.string "status", limit: 20, default: "pending", null: false
    t.string "rejection_reason", limit: 500
    t.datetime "approved_at"
    t.string "submitted_by_user_uuid"
    t.string "reviewed_by_user_uuid"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid", "sender_id"], name: "idx_sms_sender_ids_company_sender", unique: true
    t.index ["company_uuid", "status"], name: "index_sms_sender_ids_on_company_uuid_and_status"
    t.index ["company_uuid"], name: "index_sms_sender_ids_on_company_uuid"
    t.index ["dlt_entity_id"], name: "index_sms_sender_ids_on_dlt_entity_id"
  end

  create_table "sms_templates", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "sms_sender_id_id"
    t.string "name", limit: 200, null: false
    t.text "message", null: false
    t.string "dlt_template_id", limit: 100
    t.string "media_type", limit: 20, default: "text", null: false
    t.string "status", limit: 20, default: "pending", null: false
    t.string "rejection_reason", limit: 500
    t.datetime "approved_at"
    t.string "submitted_by_user_uuid"
    t.string "reviewed_by_user_uuid"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid", "status"], name: "index_sms_templates_on_company_uuid_and_status"
    t.index ["company_uuid"], name: "index_sms_templates_on_company_uuid"
    t.index ["sms_sender_id_id"], name: "index_sms_templates_on_sms_sender_id_id"
  end

  create_table "team_members", force: :cascade do |t|
    t.bigint "team_id", null: false
    t.string "user_uuid", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["team_id", "user_uuid"], name: "index_team_members_on_team_id_and_user_uuid", unique: true
    t.index ["user_uuid"], name: "index_team_members_on_user_uuid"
  end

  create_table "teams", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.string "name", null: false
    t.text "description"
    t.boolean "allow_auto_assign", default: true
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid", "name"], name: "index_teams_on_company_uuid_and_name", unique: true
  end

  create_table "twilio_whatsapp_templates", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "channel_twilio_sms_id", null: false
    t.string "name", null: false
    t.string "language"
    t.string "category"
    t.string "status", default: "draft"
    t.jsonb "components", default: []
    t.string "content_sid"
    t.text "rejection_reason"
    t.datetime "submitted_at"
    t.datetime "approved_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["channel_twilio_sms_id", "name", "language"], name: "idx_twilio_wa_templates_channel_name_lang", unique: true
    t.index ["channel_twilio_sms_id"], name: "index_twilio_whatsapp_templates_on_channel_twilio_sms_id"
  end

  create_table "webhooks", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "inbox_id"
    t.string "url", null: false
    t.jsonb "subscriptions", default: [], null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid"], name: "index_webhooks_on_company_uuid"
    t.index ["inbox_id"], name: "index_webhooks_on_inbox_id"
  end

  create_table "whatsapp_campaign_recipients", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "whatsapp_campaign_id", null: false
    t.string "number", limit: 20, null: false
    t.string "status", limit: 20, default: "pending", null: false
    t.string "provider_message_id", limit: 200
    t.string "error_message", limit: 500
    t.decimal "cost", precision: 10, scale: 4, default: "0.0", null: false
    t.datetime "sent_at"
    t.datetime "failed_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid"], name: "index_whatsapp_campaign_recipients_on_company_uuid"
    t.index ["provider_message_id"], name: "index_whatsapp_campaign_recipients_on_provider_message_id"
    t.index ["whatsapp_campaign_id", "status"], name: "idx_on_whatsapp_campaign_id_status_f15515cb59"
  end

  create_table "whatsapp_campaigns", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "channel_whatsapp_id", null: false
    t.string "name", limit: 200, null: false
    t.string "kind", limit: 20, default: "text", null: false
    t.bigint "whatsapp_message_template_id"
    t.text "body_text"
    t.jsonb "template_variables", default: {}, null: false
    t.jsonb "manual_numbers", default: [], null: false
    t.string "status", limit: 20, default: "draft", null: false
    t.datetime "scheduled_at"
    t.datetime "started_at"
    t.datetime "completed_at"
    t.datetime "cancelled_at"
    t.integer "total_recipients", default: 0, null: false
    t.integer "sent_count", default: 0, null: false
    t.integer "failed_count", default: 0, null: false
    t.decimal "cost_per_message", precision: 10, scale: 4, default: "0.0", null: false
    t.decimal "total_cost", precision: 20, scale: 4, default: "0.0", null: false
    t.string "error_message", limit: 500
    t.string "created_by_user_uuid"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid", "status"], name: "index_whatsapp_campaigns_on_company_uuid_and_status"
    t.index ["company_uuid"], name: "index_whatsapp_campaigns_on_company_uuid"
    t.index ["scheduled_at", "status"], name: "index_whatsapp_campaigns_on_scheduled_at_and_status"
  end

  create_table "whatsapp_message_templates", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "channel_whatsapp_id", null: false
    t.string "name", null: false
    t.string "category"
    t.string "language"
    t.string "status"
    t.jsonb "components", default: []
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.string "meta_template_id"
    t.text "rejection_reason"
    t.datetime "submitted_at"
    t.datetime "approved_at"
    t.index ["channel_whatsapp_id", "name", "language"], name: "idx_wa_templates_channel_name_lang", unique: true
    t.index ["channel_whatsapp_id"], name: "index_whatsapp_message_templates_on_channel_whatsapp_id"
  end

  create_table "working_hours", force: :cascade do |t|
    t.string "company_uuid", null: false
    t.bigint "inbox_id", null: false
    t.integer "day_of_week", default: 0, null: false
    t.boolean "closed_all_day", default: false, null: false
    t.boolean "open_all_day", default: false, null: false
    t.integer "open_hour"
    t.integer "open_minutes"
    t.integer "close_hour"
    t.integer "close_minutes"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["company_uuid"], name: "index_working_hours_on_company_uuid"
    t.index ["inbox_id", "day_of_week"], name: "idx_working_hours_on_inbox_and_day", unique: true
  end

  add_foreign_key "active_storage_attachments", "active_storage_blobs", column: "blob_id"
  add_foreign_key "active_storage_variant_records", "active_storage_blobs", column: "blob_id"
  add_foreign_key "attachments", "messages", on_delete: :cascade
  add_foreign_key "bc_cascade_attempts", "bc_cascade_campaigns", column: "campaign_id"
  add_foreign_key "bc_cascade_attempts", "bc_cascade_recipients", column: "recipient_id"
  add_foreign_key "bc_cascade_attempts", "bc_cascade_stacks", column: "stack_id"
  add_foreign_key "bc_cascade_attempts", "inboxes"
  add_foreign_key "bc_cascade_campaigns", "bc_contact_groups", column: "contact_group_id"
  add_foreign_key "bc_cascade_recipients", "bc_cascade_campaigns", column: "campaign_id"
  add_foreign_key "bc_cascade_stacks", "bc_cascade_campaigns", column: "campaign_id"
  add_foreign_key "bc_contact_group_members", "bc_contact_groups", column: "contact_group_id"
  add_foreign_key "bc_rcs_campaigns", "bc_contact_groups", column: "contact_group_id"
  add_foreign_key "bc_rcs_campaigns", "inboxes"
  add_foreign_key "bc_rcs_recipients", "bc_rcs_campaigns", column: "rcs_message_id"
  add_foreign_key "bc_rcs_templates", "inboxes"
  add_foreign_key "bc_whatsapp_campaigns", "channel_twilio_sms", column: "channel_twilio_sms_id"
  add_foreign_key "bc_whatsapp_campaigns", "channel_whatsapp"
  add_foreign_key "bc_whatsapp_campaigns", "twilio_whatsapp_templates"
  add_foreign_key "bc_whatsapp_recipients", "bc_whatsapp_campaigns", column: "whatsapp_message_id"
  add_foreign_key "contact_inboxes", "inboxes", on_delete: :cascade
  add_foreign_key "conversation_labels", "conversations", on_delete: :cascade
  add_foreign_key "conversation_labels", "labels"
  add_foreign_key "conversation_participants", "conversations", on_delete: :cascade
  add_foreign_key "conversations", "contact_inboxes", on_delete: :cascade
  add_foreign_key "conversations", "inboxes", on_delete: :cascade
  add_foreign_key "conversations", "teams"
  add_foreign_key "csat_survey_responses", "conversations", on_delete: :cascade
  add_foreign_key "csat_survey_responses", "messages", on_delete: :nullify
  add_foreign_key "email_campaign_recipients", "email_campaigns"
  add_foreign_key "email_campaigns", "inboxes"
  add_foreign_key "inbox_members", "inboxes", on_delete: :cascade
  add_foreign_key "inboxes", "labels", column: "auto_resolve_label_id"
  add_foreign_key "inboxes", "sla_policies"
  add_foreign_key "mentions", "conversations", on_delete: :cascade
  add_foreign_key "messages", "conversations", on_delete: :cascade
  add_foreign_key "messages", "inboxes", on_delete: :cascade
  add_foreign_key "messages", "messages", column: "in_reply_to_message_id", on_delete: :nullify
  add_foreign_key "sla_metric_logs", "sla_sessions", on_delete: :cascade
  add_foreign_key "sla_sessions", "conversations", on_delete: :cascade
  add_foreign_key "sla_sessions", "sla_policies"
  add_foreign_key "sms_campaigns", "sms_sender_ids"
  add_foreign_key "sms_campaigns", "sms_templates"
  add_foreign_key "sms_recipients", "sms_campaigns"
  add_foreign_key "sms_sender_ids", "dlt_entities"
  add_foreign_key "sms_templates", "sms_sender_ids"
  add_foreign_key "team_members", "teams"
  add_foreign_key "twilio_whatsapp_templates", "channel_twilio_sms", column: "channel_twilio_sms_id", on_delete: :cascade
  add_foreign_key "webhooks", "inboxes"
  add_foreign_key "whatsapp_campaign_recipients", "whatsapp_campaigns"
  add_foreign_key "whatsapp_campaigns", "channel_whatsapp"
  add_foreign_key "whatsapp_message_templates", "channel_whatsapp", on_delete: :cascade
  add_foreign_key "working_hours", "inboxes", on_delete: :cascade
end
