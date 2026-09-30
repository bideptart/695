#!/usr/bin/env bash
set -euo pipefail

recording_dir="${1:-}"
env_file="/etc/jitsi/jibri/upload.env"
log_file="/var/log/jitsi/jibri/finalize.log"

log() {
  printf '%s %s\n' "$(date -u +'%Y-%m-%dT%H:%M:%SZ')" "$*" >>"${log_file}"
}

if [[ -z "${recording_dir}" || ! -d "${recording_dir}" ]]; then
  log "error=invalid_recording_directory directory=${recording_dir}"
  exit 1
fi

if [[ ! -r "${env_file}" ]]; then
  log "error=missing_upload_environment file=${env_file}"
  exit 1
fi

# shellcheck disable=SC1090
source "${env_file}"
: "${PRIVATE_CALL_SECRET:?PRIVATE_CALL_SECRET is required}"

metadata_file="${recording_dir}/metadata.json"
video_file="$(find "${recording_dir}" -maxdepth 1 -type f -name '*.mp4' -print -quit)"

if [[ ! -s "${metadata_file}" || -z "${video_file}" || ! -s "${video_file}" ]]; then
  log "error=missing_recording_artifacts directory=${recording_dir}"
  exit 1
fi

meeting_url="$(jq -r '.meeting_url // empty' "${metadata_file}")"
meeting_path="${meeting_url%%\?*}"
meeting_id="${meeting_path##*/}"
meeting_id="${meeting_id#mcm_}"
meeting_id="${meeting_id#live_}"
meeting_id="${meeting_id#qa_}"
meeting_id="${meeting_id#dev_}"

if [[ -z "${meeting_id}" || ! "${meeting_id}" =~ ^[A-Za-z0-9_-]+$ ]]; then
  log "error=invalid_meeting_id meeting_url=${meeting_url}"
  exit 1
fi

file_name="${meeting_id}-$(date -u +'%Y%m%dT%H%M%SZ').mp4"
file_size="$(stat -c '%s' "${video_file}")"
duration="$(ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${video_file}" | awk '{printf "%d", $1 + 0.5}')"

signed_response="$(curl --fail-with-body --silent --show-error \
  --retry 3 --retry-all-errors \
  -H "Authorization: Bearer ${PRIVATE_CALL_SECRET}" \
  -H 'Content-Type: application/json' \
  --data "$(jq -cn --arg uuid "${meeting_id}" --arg file_name "${file_name}" '{uuid:$uuid,file_name:$file_name}')" \
  http://127.0.0.1:3000/api/media/upload/url/prosody)"

upload_url="$(jq -r '.data.result.url // empty' <<<"${signed_response}")"
stored_name="$(jq -r '.data.result.file_name // empty' <<<"${signed_response}")"

if [[ -z "${upload_url}" || -z "${stored_name}" ]]; then
  log "error=missing_signed_upload_url meeting_id=${meeting_id}"
  exit 1
fi

curl --fail-with-body --silent --show-error \
  --retry 3 --retry-all-errors \
  -X PUT -H 'Content-Type: video/mp4' \
  --upload-file "${video_file}" "${upload_url}" >/dev/null

curl --fail-with-body --silent --show-error \
  --retry 3 --retry-all-errors \
  -H 'Content-Type: application/json' \
  --data "$(jq -cn \
    --arg meetingId "${meeting_id}" \
    --arg fileName "${stored_name}" \
    --arg duration "${duration}" \
    --arg fileSize "${file_size}" \
    '{meetingId:$meetingId,fileName:$fileName,duration:$duration,fileSize:$fileSize}')" \
  http://127.0.0.1:3010/api/v1/meeting/save-recording >/dev/null

log "status=uploaded meeting_id=${meeting_id} file_name=${stored_name} bytes=${file_size} duration=${duration}"

