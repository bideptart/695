/** Validate the destination before asking storage to sign anything. */
export const UPLOAD_TYPES = new Set([
  "profile", "resource", "company_logo", "recording", "greeting", "voicemail", "prompt",
  "chat", "contact", "slider_image", "video_recording", "mms", "ai", "fax",
]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type UploadDecision =
  | { ok: true; payload: { uuid: string; type: string; file_name: string }; companyLogo: boolean }
  | { ok: false; status: number; message: string };

export function authorizeUpload(raw: any, auth: any, internal = false): UploadDecision {
  const deny = (status: number, message: string): UploadDecision => ({ ok: false, status, message });
  if (!internal && (!auth?.uuid || !auth?.company_uuid)) return deny(401, "Sign in to upload files.");
  const company = String(internal ? raw?.uuid ?? "" : auth.company_uuid).trim();
  if (!uuidPattern.test(company)) return deny(422, "Choose a valid company.");
  if (!internal && raw?.uuid !== undefined && String(raw.uuid).trim() !== company) {
    return deny(403, "You can only upload files to your own company.");
  }
  if (!internal && raw?.user_uuid !== undefined && String(raw.user_uuid).trim() !== String(auth.uuid)) {
    return deny(403, "Upload this file from the intended person's own account.");
  }
  // Older UI sends logo; both names resolve to the same approved company folder.
  const requestedType = String(raw?.type ?? "").trim().toLowerCase();
  const type = requestedType === "logo" && !internal ? "company_logo" : requestedType;
  if (!UPLOAD_TYPES.has(type)) return deny(422, "That upload type is not supported.");
  const file = typeof raw?.file_name === "string" ? raw.file_name.trim() : "";
  if (!file || file.length > 200 || /[\\/\x00-\x1f\x7f]/.test(file) || file === "." || file === "..") {
    return deny(422, "Choose a file with a valid name, without folders.");
  }
  const ext = file.includes(".") ? file.split(".").pop()!.toLowerCase() : "";
  if (["profile", "company_logo"].includes(type) && !["png", "jpg", "jpeg", "gif", "webp"].includes(ext)) {
    return deny(422, "Choose a PNG, JPEG, GIF or WebP image.");
  }
  if (["greeting", "voicemail", "prompt"].includes(type) && !["wav", "mp3", "ogg", "m4a", "aac", "flac", "webm"].includes(ext)) {
    return deny(422, "Choose a supported audio file.");
  }
  if (type === "ai" && ext !== "pdf") return deny(422, "AI files must be PDF.");
  // No browser-supplied bucket, path, owner or signing options are forwarded.
  return { ok: true, payload: { uuid: company, type, file_name: file }, companyLogo: type === "company_logo" };
}
