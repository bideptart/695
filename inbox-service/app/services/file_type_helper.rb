# Minimal port of Chatwoot's FileTypeHelper — content-type sniffing down
# to Attachment's file_type enum. Shared by MessagesController (agent
# uploads) and WebhooksController (inbound provider attachments).
module FileTypeHelper
  def self.infer(content_type)
    return "file" if content_type.blank?

    case content_type
    when %r{\Aimage/} then "image"
    when %r{\Avideo/} then "video"
    when %r{\Aaudio/} then "audio"
    else "file"
    end
  end
end
