class CreateCustomFilters < ActiveRecord::Migration[7.1]
  def change
    create_table :custom_filters do |t|
      t.string :company_uuid, null: false
      t.string :user_uuid, null: false
      t.string :name, null: false
      t.integer :filter_type, default: 0, null: false
      t.jsonb :query, null: false
      t.timestamps
    end
    add_index :custom_filters, :company_uuid
    add_index :custom_filters, :user_uuid
  end
end
