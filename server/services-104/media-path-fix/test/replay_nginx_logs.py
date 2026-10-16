#!/usr/bin/env python3
"""Replay every /api/media/ request in the nginx logs against the interim rule, OFFLINE.

usage: replay_nginx_logs.py [--raw-out FILE] [log files...]
       (default logs: /var/log/nginx/access.log* and /var/log/nginx/695-web.access.log*)

Prints only counts and REDACTED path shapes (uuids -> <uuid>, names -> <name.ext>).
Gate: a request the rule would block that the server answered with a status
below 400 (i.e. a request that was really served) is a LEGITIMATE request that
would be refused. That count must be 0; exit 1 otherwise.
--raw-out writes "METHOD<TAB>PATH" lines (mode 600) for the container replay; the
caller deletes it. Nothing from that file is printed.
"""
import sys, re, gzip, glob, os, collections

# Exact port of nginx/695-media-path-guard.conf (PCRE ~* = case-insensitive).
RULE = re.compile(r'^/+api/+media/[^?]*(%2e|%2f|%5c|%25|\.\.|\\)', re.I)
MEDIA = re.compile(r'^/+api/+media(/|$)', re.I)
REQ = re.compile(r'"([A-Z]{3,10}) (\S+) HTTP/[0-9.]+"\s+(\d{3})')
UUID = re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', re.I)
KNOWN = {'api', 'media', 'direct', 'default', 'upload', 'url', 'prosody', 'delete', 'get-bucket-size',
         'recording', 'greeting', 'profile', 'fax', 'video_recording', 'voicemail', 'prompt', ''}

def shape(p):
    p = UUID.sub('<uuid>', p.split('?', 1)[0])
    out = []
    for s in p.split('/'):
        if s in KNOWN or s == '<uuid>':
            out.append(s); continue
        marks = sorted(set(m.lower() for m in re.findall(r'%[0-9a-fA-F]{2}|\.\.|\\', s)))
        ext = re.search(r'\.([A-Za-z0-9]{1,5})$', s)
        out.append('<name%s%s>' % ('.' + ext.group(1).lower() if ext else '', (' marks=' + ','.join(marks)) if marks else ''))
    return '/'.join(out)

def main():
    args = sys.argv[1:]
    raw_out = None
    if args[:1] == ['--raw-out']:
        raw_out = args[1]; args = args[2:]
    files = args or sorted(set(glob.glob('/var/log/nginx/access.log*') + glob.glob('/var/log/nginx/695-web.access.log*')))
    lines = media = 0
    blocked = collections.Counter(); kept = collections.Counter(); legit_blocked = 0
    raw = []
    for f in files:
        op = gzip.open if f.endswith('.gz') else open
        try:
            fh = op(f, 'rt', errors='replace')
        except OSError as e:
            print('skip %s (%s)' % (f, e.strerror)); continue
        with fh:
            for line in fh:
                lines += 1
                m = REQ.search(line)
                if not m: continue
                meth, path, st = m.groups()
                if not MEDIA.search(path): continue
                media += 1
                raw.append('%s\t%s\t%d' % (meth, path, 1 if RULE.search(path) else 0))
                if RULE.search(path):
                    blocked[(meth, shape(path), st)] += 1
                    if int(st) < 400: legit_blocked += 1
                else:
                    kept[(meth, re.sub(r'<name[^>]*>', '<name>', shape(path)))] += 1
    print('log files: %d   lines: %d   /api/media requests: %d' % (len(files), lines, media))
    print('would be BLOCKED: %d   of which served (<400) = LEGITIMATE BLOCKED: %d' % (sum(blocked.values()), legit_blocked))
    for (meth, shp, st), n in blocked.most_common():
        print('  BLOCK x%d  %s %s  (logged status %s)' % (n, meth, shp, st))
    print('passing shapes:')
    for (meth, shp), n in kept.most_common():
        print('  x%-4d %s %s' % (n, meth, shp))
    if raw_out:
        fd = os.open(raw_out, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, 'w') as o:
            o.write('\n'.join(raw) + ('\n' if raw else ''))
    sys.exit(1 if legit_blocked else 0)

main()
