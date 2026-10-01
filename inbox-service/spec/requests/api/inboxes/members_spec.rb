# This is the spec that matters most: the reported 422 bug lived in
# Inbox#add_members specifically (Team#add_members already deduped against
# current membership -- Inbox#add_members didn't, and re-inserted every
# uuid in the request body unconditionally). Api::Inboxes::MembersController
# #update always re-sends the FULL desired member list (existing + new), so
# this is the exact call shape that used to 422. See app/models/inbox.rb's
# #add_members header comment for the full explanation.
#
# Run with: bundle exec rspec spec/requests/api/inboxes/members_spec.rb
require "rails_helper"

RSpec.describe "Api::Inboxes::MembersController", type: :request do
  let(:company_uuid) { "11111111-1111-4111-8111-111111111111" }
  let(:auth_headers) { { "Authorization" => "Bearer test-token" } }

  let(:user_a) { "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }
  let(:user_b) { "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }
  let(:user_c) { "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }

  let!(:inbox) do
    channel = Channel::WebWidget.create!(company_uuid: company_uuid)
    Inbox.create!(name: "Support Widget", company_uuid: company_uuid, channel: channel, channel_type: "Channel::WebWidget")
  end

  before do
    allow(AuthenticationService).to receive(:verify_token).and_return(
      "uuid" => "99999999-9999-4999-8999-999999999999",
      "company_uuid" => company_uuid,
      "site_uuid" => nil,
      "email" => "tester@example.com",
      "first_name" => "Test",
      "last_name" => "Agent",
      "role" => "administrator",
      "db_name" => nil,
    )
  end

  it "adds members, then handles the overlapping-members PUT without 422 (the actual reported bug)" do
    # Step 1 -- POST /api/inboxes/:id/members with 2 users
    post "/api/inboxes/#{inbox.id}/members",
         params: { user_uuids: [user_a, user_b] }.to_json,
         headers: auth_headers.merge("Content-Type" => "application/json")

    expect(response).to have_http_status(:ok)
    expect(JSON.parse(response.body)["data"]).to match_array([user_a, user_b])
    expect(InboxMember.where(inbox_id: inbox.id).pluck(:user_uuid)).to match_array([user_a, user_b])

    # Step 2 -- THE regression case: PUT with the 2 existing members PLUS
    # 1 new one. Pre-fix: inbox_members.create! on the unfiltered list hit
    # the (inbox_id, user_uuid) unique index for user_a/user_b and raised
    # ActiveRecord::RecordInvalid -> 422.
    put "/api/inboxes/#{inbox.id}/members",
        params: { user_uuids: [user_a, user_b, user_c] }.to_json,
        headers: auth_headers.merge("Content-Type" => "application/json")

    expect(response).to have_http_status(:ok) # <- was 422 before the fix
    body = JSON.parse(response.body)
    expect(body["success"]).to eq(true)
    expect(body["data"]).to match_array([user_a, user_b, user_c])

    # Step 3 -- DB has exactly 3 members, no duplicate rows.
    expect(InboxMember.where(inbox_id: inbox.id).pluck(:user_uuid)).to match_array([user_a, user_b, user_c])
    expect(InboxMember.where(inbox_id: inbox.id, user_uuid: user_a).count).to eq(1)

    # Step 4 -- removal via PUT (drop user_a, keep b/c).
    put "/api/inboxes/#{inbox.id}/members",
        params: { user_uuids: [user_b, user_c] }.to_json,
        headers: auth_headers.merge("Content-Type" => "application/json")

    expect(response).to have_http_status(:ok)
    expect(InboxMember.where(inbox_id: inbox.id).pluck(:user_uuid)).to match_array([user_b, user_c])

    # Step 5 -- explicit DELETE endpoint.
    delete "/api/inboxes/#{inbox.id}/members",
           params: { user_uuids: [user_b] }.to_json,
           headers: auth_headers.merge("Content-Type" => "application/json")

    expect(response).to have_http_status(:ok)
    expect(InboxMember.where(inbox_id: inbox.id).pluck(:user_uuid)).to eq([user_c])
  end
end
