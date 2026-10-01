class CreateChannelApi < ActiveRecord::Migration[7.1]
  def change
    create_table :channel_api do |t|
      t.string :company_uuid, null: false
      t.string :webhook_url
      t.string :identifier
      t.string :hmac_token
      t.boolean :hmac_mandatory, default: false
      t.jsonb :additional_attributes, default: {}
      t.timestamps
    end
    add_index :channel_api, :identifier, unique: true
    add_index :channel_api, :hmac_token, unique: true
    add_index :channel_api, :company_uuid
  end
end
