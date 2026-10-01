class AddExternalErrorToMessages < ActiveRecord::Migration[7.1]
  def change
    add_column :messages, :external_error, :text
  end
end
