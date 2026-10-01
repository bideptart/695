class Api::BaseController < ApplicationController
  private

  def company_scope
    { company_uuid: Current.company_uuid }
  end
end
