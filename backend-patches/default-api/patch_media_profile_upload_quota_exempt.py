#!/usr/bin/env python3
"""A person's profile photo is no longer refused by the company's storage quota
(15 Sep 2026).

Applied to the COMPILED dist/controllers/Media/MediaController.js on 104.

WHAT HAPPENS TODAY (LIVE dist/controllers/Media/MediaController.js)

  POST /api/media/upload/url  ->  MediaController.getUploadSignedUrl

  The website asks this endpoint for a presigned PUT URL before every upload,
  with `{ uuid: <company uuid>, type: <kind>, file_name }`. The handler:

    1. forwards the body unchanged to media-api (`upload/url`), which
       validates `type` against its own list (profile, resource, company_logo,
       recording, greeting, voicemail, prompt, chat, contact, slider_image,
       video_recording, mms, ai, fax), checks the mime against the type
       (a `profile` must be an image), signs an S3/Wasabi PutObject for
       `<uuid>/<type>/<file_name>`, and - in the same call - lists EVERY object
       under the `<uuid>/` prefix and returns the total as
       `get_bucket_size.total_size_gb` (two decimals);
    2. reads the company's plan `free_storage` and the company's
       `extra_storage_space` (both in GB) and adds them up;
    3. refuses with 422 "Storage limit exceeded" when the bucket total from
       step 1 is greater than the sum from step 2 - FOR EVERY `type`.

  So the figure being compared is the company's whole media footprint - call
  recordings, voicemails, faxes, MMS, meeting recordings - and once those
  fill the plan, a person can no longer change their own avatar. That is what
  the office hit today: two POST /api/media/upload/url 422s at 05:14 and
  05:32 UTC from the Profile page, which sends `type: "profile"`.

  The `type` values the website sends here (every caller checked, 15 Sep):
    profile          My Account > Profile photo   <- this patch
    recording        screen capture from the dialer
    greeting, voicemail, prompt   audio library / company greetings
    mms, fax         inbox attachments
    contact          contact photo
    logo             company logo (NOTE: not in media-api's list; unrelated,
                     reported separately)
  Internal callers (PrivateCallAuth on /direct/upload/url) send recording /
  video_recording. Only the literal `profile` is exempted below.

WHAT THIS PATCH CHANGES

  ONE anchored replacement, inside getUploadSignedUrl only (the Prosody
  meeting-recording handler keeps its check; its ternary spans three lines, so
  the single-line anchor cannot match it):

    - `type` is read from the request body, trimmed and lower-cased;
    - when it is exactly "profile", the 422 quota refusal is skipped. An
      avatar is one small image (the website caps it at 2 MB and media-api
      insists it is an image) and it belongs to the person, not to the
      recording quota;
    - everything else is untouched: uuid still required, company and plan
      still looked up (404s unchanged), media-api still validates type/mime,
      and the `storage` figures are still returned in the response so the
      website can show them;
    - when a profile upload is allowed past an exceeded quota it is logged as
      [PROFILE_UPLOAD_OVER_QUOTA] with the used/allowed GB, so an over-quota
      company stays visible in `pm2 logs default-api`.

  Every other `type` is refused exactly as before.

    python3 patch_media_profile_upload_quota_exempt.py            # dry run
    python3 patch_media_profile_upload_quota_exempt.py --check    # dry run
    python3 patch_media_profile_upload_quota_exempt.py --apply    # backup + write
    FILE=/path/to/copy python3 patch_media_profile_upload_quota_exempt.py --apply

Then: pm2 reload default-api   (cluster mode: zero-downtime)

VERIFY
    node --check /var/www/prod/default-api/dist/controllers/Media/MediaController.js
    grep -c MCM_PROFILE_UPLOAD_QUOTA_EXEMPT_V1 /var/www/prod/default-api/dist/controllers/Media/MediaController.js
      -> 1
    Then change a profile photo on a company that is over its plan storage:
    POST /api/media/upload/url answers 200 and the log shows
      [PROFILE_UPLOAD_OVER_QUOTA] avatar allowed past the storage quota company=... used_gb=... allowed_gb=...
    A recording upload on the same company still answers 422 "Storage limit exceeded".

TO REVERSE: restore the .bak-profile-quota-* file this script writes and reload.
"""
import hashlib, os, shutil, sys, time

FILE = os.environ.get("FILE", "/var/www/prod/default-api/dist/controllers/Media/MediaController.js")

MARKER = "MCM_PROFILE_UPLOAD_QUOTA_EXEMPT_V1"

# The single-line ternary is what makes this anchor unique: the Prosody handler
# has the same `if` but its ternary is split over three lines.
OLD = """                const normalizedTotalSizeGb = Number.isFinite(totalSizeGb) ? totalSizeGb : 0;
                if (normalizedTotalSizeGb > totalAllowedStorage) {
"""

NEW = """                const normalizedTotalSizeGb = Number.isFinite(totalSizeGb) ? totalSizeGb : 0;
                /* MCM_PROFILE_UPLOAD_QUOTA_EXEMPT_V1 (15 Sep 2026)
                   The figure above is the company's WHOLE bucket prefix - every
                   recording, voicemail, fax and MMS - and the quota is the plan's
                   free_storage plus extra_storage_space. A profile photo is one
                   person's avatar (an image the website caps at 2 MB) and must not
                   be refused because the company's recordings have filled the
                   plan. Only the literal type "profile" is exempt; media-api has
                   already checked the type and mime, and the storage figures are
                   still returned below. Logged so an over-quota company stays
                   visible in the logs. */
                const uploadType = String((requestData === null || requestData === void 0 ? void 0 : requestData.type) || "").trim().toLowerCase();
                const quotaExempt = uploadType === "profile";
                if (quotaExempt && normalizedTotalSizeGb > totalAllowedStorage) {
                    console.warn(`[PROFILE_UPLOAD_OVER_QUOTA] avatar allowed past the storage quota company=${requestData.uuid} used_gb=${normalizedTotalSizeGb} allowed_gb=${totalAllowedStorage}`);
                }
                if (!quotaExempt && normalizedTotalSizeGb > totalAllowedStorage) {
"""


def md5(p):
    return hashlib.md5(open(p, "rb").read()).hexdigest()


def main():
    apply_it = "--apply" in sys.argv
    src = open(FILE, encoding="utf-8").read()
    print("file :", FILE)
    print("md5  :", md5(FILE))

    if MARKER in src:
        print("  [skip] profile upload quota exemption   already applied (marker present)")
        print("nothing to do")
        return

    n = src.count(OLD)
    if n != 1:
        sys.exit(
            "ANCHOR FOUND %d TIMES, EXPECTED 1 - nothing written.\n"
            "getUploadSignedUrl has been edited since this patch was written;\n"
            "re-read the quota block in MediaController.js before trying again." % n
        )
    out = src.replace(OLD, NEW)
    print("  [ ok ] profile upload quota exemption   (getUploadSignedUrl only)")
    print("size change: %+d bytes" % (len(out) - len(src)))

    if not apply_it:
        print("DRY RUN. Nothing written. Re-run with --apply.")
        return

    bak = "%s.bak-profile-quota-%s" % (FILE, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(FILE, bak)
    open(FILE, "w", encoding="utf-8").write(out)
    print("backup:", bak)
    print("md5 now:", md5(FILE))
    print("Now: pm2 reload default-api")


if __name__ == "__main__":
    main()
