# Downloads a provider-hosted inbound media file so it can be stored locally
# (ActiveStorage) and shown in the dashboard. Twilio / WhatsApp Cloud / Infobip
# media URLs all require the channel's own credentials, so a browser can't load
# the raw provider URL -- storing only `external_url` renders as a broken image.
#
# Auth is sent only to the provider host: a redirect (Twilio 307s to a signed
# S3 URL) is followed WITHOUT the credentials.
require "faraday"
require "stringio"

class MediaDownloadService
  MAX_BYTES = 25.megabytes
  MAX_REDIRECTS = 3

  Result = Struct.new(:io, :filename, :content_type, keyword_init: true)

  # @param auth [Hash, nil] { basic: [user, pass] } | { bearer: token } | { header: "App key" }
  # @return [Result, nil] nil on any failure (caller falls back to external_url)
  def self.fetch(url, auth: nil, content_type: nil, filename: nil)
    current = url
    response = nil
    (MAX_REDIRECTS + 1).times do |hop|
      response = request(current, hop.zero? ? auth : nil)
      break unless response.status.between?(300, 399) && response.headers["location"].present?

      current = URI.join(current, response.headers["location"]).to_s
    end
    return nil unless response&.success?

    body = response.body.to_s
    return nil if body.empty? || body.bytesize > MAX_BYTES

    type = response.headers["content-type"].to_s.split(";").first.presence || content_type
    Result.new(io: StringIO.new(body), filename: filename.presence || filename_for(current, type), content_type: type || "application/octet-stream")
  rescue StandardError => e
    Rails.logger.warn("inbox-api: media download failed for #{url.to_s.truncate(120)}: #{e.class} #{e.message}")
    nil
  end

  def self.request(url, auth)
    Faraday.new do |f|
      f.request :authorization, :basic, *auth[:basic] if auth&.dig(:basic)
      f.request :authorization, "Bearer", auth[:bearer] if auth&.dig(:bearer)
      f.headers["Authorization"] = auth[:header] if auth&.dig(:header)
      f.options.timeout = 20
      f.adapter Faraday.default_adapter
    end.get(url)
  end
  private_class_method :request

  def self.filename_for(url, content_type)
    base = File.basename(URI.parse(url).path.to_s).presence || "attachment"
    return base unless File.extname(base).empty?

    ext = Rack::Mime::MIME_TYPES.invert[content_type.to_s]
    ext ? "#{base}#{ext}" : base
  rescue URI::InvalidURIError
    "attachment"
  end
  private_class_method :filename_for
end
