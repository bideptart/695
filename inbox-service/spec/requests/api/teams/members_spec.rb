# Reproduces the exact scenario reported against Api::Teams::MembersController
# and Api::Inboxes::MembersController: PUT .../members with a body that
# re-sends already-current members alongside a genuinely new one. Before the
# fix, Inbox#add_members (unlike Team#add_members) inserted every uuid in the
# request unconditionally, so any uuid already present tripped the unique
# index on (inbox_id/team_id, user_uuid) via the model's own uniqueness
# validation and raised ActiveRecord::RecordInvalid -- a 422 on the ordinary
# "keep the current members, add one more" update. This spec drives the real
# controller/model code (no stubbing of Team/TeamMember/Inbox/InboxMember)
# through actual HTTP requests against a real Postgres, only stubbing the
# external default-api auth call every request already goes through.
#
# Run with: bundle exec rspec spec/requests/api/teams/members_spec.rb
#           bundle exec rspec spec/requests/api/inboxes/members_spec.rb
require "rails_helper"

RSpec.describe "Api::Teams::MembersController", type: :request do
  let(:company_uuid) { "11111111-1111-4111-8111-111111111111" }
  let(:auth_headers) { { "Authorization" => "Bearer test-token" } }

  let(:user_a) { "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }
  let(:user_b) { "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }
  let(:user_c) { "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }

  before do
    # Stands in for default-api's /api/socket-verify -- this is the only
    # part of the request cycle that talks to another service, so it's the
    # only thing stubbed. Every controller/model/DB call downstream of
    # authenticate_request! runs for real.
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

  it "creates a team, adds members, and handles the overlapping-members PUT without 422 (regression test for the add_members bug)" do
    # Step 1 -- POST /api/teams
    post "/api/teams",
         params: { team: { name: "Support Squad", description: "Tier 1 support" } }.to_json,
         headers: auth_headers.merge("Content-Type" => "application/json")

    expect(response).to have_http_status(:created)
    team_body = JSON.parse(response.body)
    expect(team_body["success"]).to eq(true)
    team_id = team_body["data"]["id"]
    expect(team_body["data"]["member_uuids"]).to eq([])

    team = Team.find(team_id)
    expect(team.company_uuid).to eq(company_uuid)

    # Step 2 -- POST /api/teams/:id/members with 2 users
    post "/api/teams/#{team_id}/members",
         params: { user_uuids: [user_a, user_b] }.to_json,
         headers: auth_headers.merge("Content-Type" => "application/json")

    expect(response).to have_http_status(:ok)
    create_body = JSON.parse(response.body)
    expect(create_body["data"]).to match_array([user_a, user_b])
    expect(TeamMember.where(team_id: team_id).pluck(:user_uuid)).to match_array([user_a, user_b])

    # Step 3 -- THE regression case: PUT with the 2 existing members PLUS
    # 1 new one. Pre-fix this raised ActiveRecord::RecordInvalid (422)
    # because add_members re-inserted user_a/user_b unconditionally.
    put "/api/teams/#{team_id}/members",
        params: { user_uuids: [user_a, user_b, user_c] }.to_json,
        headers: auth_headers.merge("Content-Type" => "application/json")

    expect(response).to have_http_status(:ok) # <- was 422 before the fix
    update_body = JSON.parse(response.body)
    expect(update_body["success"]).to eq(true)
    expect(update_body["data"]).to match_array([user_a, user_b, user_c])

    # Step 4 -- DB reflects exactly the 3 expected members, no duplicates,
    # no accidental drops.
    expect(TeamMember.where(team_id: team_id).pluck(:user_uuid)).to match_array([user_a, user_b, user_c])
    expect(TeamMember.where(team_id: team_id, user_uuid: user_a).count).to eq(1)
    expect(TeamMember.where(team_id: team_id, user_uuid: user_b).count).to eq(1)

    # Step 5 -- removal via PUT (the "update" semantics: whatever's left
    # out of the list gets removed). Drop user_a, keep b and c.
    put "/api/teams/#{team_id}/members",
        params: { user_uuids: [user_b, user_c] }.to_json,
        headers: auth_headers.merge("Content-Type" => "application/json")

    expect(response).to have_http_status(:ok)
    expect(JSON.parse(response.body)["data"]).to match_array([user_b, user_c])
    expect(TeamMember.where(team_id: team_id).pluck(:user_uuid)).to match_array([user_b, user_c])

    # Step 6 -- explicit DELETE endpoint (Api::Teams::MembersController#destroy)
    delete "/api/teams/#{team_id}/members",
           params: { user_uuids: [user_b] }.to_json,
           headers: auth_headers.merge("Content-Type" => "application/json")

    expect(response).to have_http_status(:ok)
    expect(JSON.parse(response.body)["data"]).to eq([user_c])
    expect(TeamMember.where(team_id: team_id).pluck(:user_uuid)).to eq([user_c])
  end

  it "still 404s cleanly for a team outside the caller's company (company_scope enforcement)" do
    other_team = Team.create!(company_uuid: "22222222-2222-4222-8222-222222222222", name: "other")

    put "/api/teams/#{other_team.id}/members",
        params: { user_uuids: [user_a] }.to_json,
        headers: auth_headers.merge("Content-Type" => "application/json")

    expect(response).to have_http_status(:not_found)
  end
end
