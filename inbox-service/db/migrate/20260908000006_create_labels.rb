class CreateLabels < ActiveRecord::Migration[7.1]
  def change
    create_table :labels do |t|
      t.string :company_uuid, null: false
      t.string :title, null: false
      t.string :color, default: "#1f93ff", null: false
      t.text :description
      t.boolean :show_on_sidebar
      t.timestamps
    end
    add_index :labels, %i[company_uuid title], unique: true
  end
end
