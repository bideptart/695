# Dated read-only copies of live bytes from 181

Each directory is one read of `104.194.8.181` (`ssh mcm-api-new`), named for the
UTC minute it was taken. **A dated directory is never overwritten.** When the
live bytes move, take a new dated copy beside the old one.

The layout under each dated directory is the host's own absolute path with the
leading `/` removed, so `var/www/prod/default-api/dist/...` is
`/var/www/prod/default-api/dist/...` on 181.

- `MD5SUMS` — md5 of every file in the copy, as read back on 215.
- `READ-FROM-181.txt` — the md5, mtime and size read on 181 itself, plus the
  service start times. The two must agree, or the copy is not the file.

Nothing was written, restarted or left behind on 181 to take these.
`scripts/prove-deploy-chains.sh` builds its replica from the newest dated copy.
