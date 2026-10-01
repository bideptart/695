# Covers Api::PublicAttachmentsController#show. The bug report: an inbound
# (incoming) image's /api/public/attachments/:token link 500s while an
# outbound (agent-uploaded) one's works. `attachment.file.attached?` only
# proves the ActiveStorage blob ROW exists, not that its bytes are still
# readable from disk -- see that controller's rescue StandardError branch
# for the full explanation. This spec forces exactly that read failure
# (stubbing ActiveStorage::Blob#download to raise, the same shape a
# missing/ENOENT local-disk file produces) and checks the controller now
# falls back to the attachment's `external_url` instead of leaking a bare
# 500 -- and that it still genuinely 500s (loudly logged, not silently)
# when there is no such fallback, e.g. an outbound attachment.
#
# Run with: bundle exec rspec spec/requests/api/public_attachments_spec.rb
require "rails_helper"

RSpec.describe "Api::PublicAttachmentsController", type: :request do
  # See conversation_spec.rb's own comment: creating a conversation (and,
  # here, an incoming message) now also fires EventPublisher's real
  # notification calls, unrelated to what this spec covers.
  before do
    allow(EventPublisher).to receive(:notify_conversation_created)
    allow(EventPublisher).to receive(:notify_agents_of_new_message)
  end

  let(:company_uuid) { "11111111-1111-4111-8111-111111111111" }

  let!(:inbox) do
    channel = Channel::WebWidget.create!(company_uuid: company_uuid)
    Inbox.create!(name: "Support Widget", company_uuid: company_uuid, channel: channel, channel_type: "Channel::WebWidget")
  end

  let!(:conversation) { Conversation.create!(company_uuid: company_uuid, inbox_id: inbox.id) }

  let!(:message) do
    Message.create!(company_uuid: company_uuid, conversation_id: conversation.id, inbox_id: inbox.id,
                     sender_type: "contact", message_type: :incoming, content: "a photo")
  end

  def token_for(attachment)
    expires_at = 24.hours.from_now.change(min: 0, sec: 0)
    Rails.application.message_verifier(Api::PublicAttachmentsController::TOKEN_PURPOSE).generate(attachment.id, expires_at: expires_at)
  end

  context "attachment has a readable local file" do
    let!(:attachment) do
      Attachment.create!(company_uuid: company_uuid, message: message, file_type: :image,
                          file: { io: StringIO.new("fake bytes"), filename: "photo.jpg", content_type: "image/jpeg" })
    end

    it "streams the file inline (existing, already-working path)" do
      get "/api/public/attachments/#{token_for(attachment)}"

      expect(response).to have_http_status(:ok)
      expect(response.body).to eq("fake bytes")
      expect(response.headers["Content-Type"]).to eq("image/jpeg")
    end
  end

  context "attachment row is attached but the underlying bytes can't be read (the reported bug)" do
    let!(:attachment) do
      Attachment.create!(company_uuid: company_uuid, message: message, file_type: :image,
                          fallback_title: "photo.jpg", external_url: "https://provider.example.com/media/abc123.jpg",
                          file: { io: StringIO.new("fake bytes"), filename: "photo.jpg", content_type: "image/jpeg" })
    end

    before do
      allow_any_instance_of(ActiveStorage::Blob).to receive(:download).and_raise(Errno::ENOENT, "no such file")
    end

    it "falls back to the inbound provider URL instead of 500ing" do
      get "/api/public/attachments/#{token_for(attachment)}"

      expect(response).to have_http_status(:found) # 302 redirect
      expect(response.headers["Location"]).to eq("https://provider.example.com/media/abc123.jpg")
    end
  end

  context "attachment row is attached, bytes unreadable, and there is no external_url (outbound/agent-uploaded)" do
    let!(:attachment) do
      Attachment.create!(company_uuid: company_uuid, message: message, file_type: :image,
                          file: { io: StringIO.new("fake bytes"), filename: "photo.jpg", content_type: "image/jpeg" })
    end

    before do
      allow_any_instance_of(ActiveStorage::Blob).to receive(:download).and_raise(Errno::ENOENT, "no such file")
    end

    it "still reports failure, but as a clean JSON 500 instead of a bare Rails error page" do
      get "/api/public/attachments/#{token_for(attachment)}"

      expect(response).to have_http_status(:internal_server_error)
      expect(JSON.parse(response.body)["success"]).to eq(false)
    end
  end

  it "returns 404 for an invalid/tampered token (existing, already-working path)" do
    get "/api/public/attachments/not-a-real-token"

    expect(response).to have_http_status(:not_found)
  end
end
