# Public one-click / link unsubscribe for email broadcasts. Unauthenticated
# (token is the capability) — same ActionController::API base as other
# public/* routes. Thin port of Floatchat UnsubscribesController#email.
class Api::PublicEmailUnsubscribesController < ActionController::API
  def show
    recipient = EmailCampaignRecipient.find_by!(unsubscribe_token: params[:token])
    EmailUnsubscribe.suppress!(recipient.company_uuid, recipient.email, source: "user_link")
    recipient.update!(unsubscribed_at: Time.current) if recipient.unsubscribed_at.blank?

    render html: <<~HTML.html_safe
      <!DOCTYPE html>
      <html><head><title>Unsubscribed</title>
      <style>body{font-family:system-ui,sans-serif;max-width:480px;margin:64px auto;padding:0 16px;color:#18181b}
      h1{font-size:1.25rem}p{color:#52525b;line-height:1.5}</style></head>
      <body><h1>You've been unsubscribed</h1>
      <p>#{ERB::Util.html_escape(recipient.email)} will no longer receive broadcast emails from this sender.</p>
      </body></html>
    HTML
  rescue ActiveRecord::RecordNotFound
    render html: "<!DOCTYPE html><html><body><p>Invalid or expired unsubscribe link.</p></body></html>".html_safe,
           status: :not_found
  end

  def create
    show
  end
end
