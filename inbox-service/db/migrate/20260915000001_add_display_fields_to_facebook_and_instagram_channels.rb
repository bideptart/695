# RCS/Instagram/Facebook settings-page build (see project doc
# facebook-instagram-inbox-settings-build.md): the settings page's
# "Settings" tab needs to show the actually-connected Page/Account by
# name, not just its raw numeric page_id/instagram_id. Both
# InstagramLoginService's #perform and FacebookPagesLookupService's
# #perform already fetch this (username/name/profile_picture_url;
# page name) at connect time -- see their own header comments -- it
# was just never given a column to land in. Nullable/no default: every
# existing row backfills to nil, which the frontend already falls back
# on (raw id) exactly like it does today.
class AddDisplayFieldsToFacebookAndInstagramChannels < ActiveRecord::Migration[7.2]
  def change
    add_column :channel_facebook_pages, :page_name, :string

    add_column :channel_instagram, :username, :string
    add_column :channel_instagram, :name, :string
    add_column :channel_instagram, :profile_picture_url, :string
  end
end
