class CreateCannedResponses < ActiveRecord::Migration[7.1]
  def change
    create_table :canned_responses do |t|
      t.string :company_uuid, null: false
      t.string :short_code, null: false
      t.text :content, null: false
      t.timestamps
    end

    add_index :canned_responses, :company_uuid
    add_index :canned_responses, [:company_uuid, :short_code], unique: true
  end
end
