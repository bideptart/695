# New table -- see SlaPolicy's header comment for the full design writeup
# (thresholds, business-hours simplification). `account_id` ->
# `company_uuid`, same substitution pattern as everywhere else in this
# schema.
class CreateSlaPolicies < ActiveRecord::Migration[7.1]
  def change
    create_table :sla_policies do |t|
      t.string :company_uuid, null: false
      t.string :name, null: false
      t.text :description
      t.integer :first_response_time_threshold
      t.integer :next_response_time_threshold
      t.integer :resolution_time_threshold
      t.boolean :only_during_business_hours, default: false, null: false
      t.timestamps
    end
    add_index :sla_policies, :company_uuid
  end
end
