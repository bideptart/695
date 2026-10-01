class CreateChannelEmail < ActiveRecord::Migration[7.1]
  def change
    create_table :channel_email do |t|
      t.string :company_uuid, null: false
      t.string :email, null: false
      t.string :forward_to_email, null: false
      t.string :provider
      t.jsonb :provider_config, default: {}
      t.boolean :imap_enabled, default: false
      t.string :imap_address, default: ""
      t.integer :imap_port, default: 0
      t.string :imap_login, default: ""
      t.string :imap_password, default: ""
      t.boolean :imap_enable_ssl, default: true
      t.boolean :smtp_enabled, default: false
      t.string :smtp_address, default: ""
      t.integer :smtp_port, default: 0
      t.string :smtp_login, default: ""
      t.string :smtp_password, default: ""
      t.string :smtp_domain, default: ""
      t.string :smtp_authentication, default: "login"
      t.boolean :smtp_enable_ssl_tls, default: false
      t.boolean :smtp_enable_starttls_auto, default: true
      t.string :smtp_openssl_verify_mode, default: "none"
      t.boolean :verified_for_sending, default: false, null: false
      t.timestamps
    end
    add_index :channel_email, :email, unique: true
    add_index :channel_email, :forward_to_email, unique: true
    add_index :channel_email, :company_uuid
  end
end
