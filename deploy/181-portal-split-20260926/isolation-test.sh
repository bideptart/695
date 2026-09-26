#!/bin/bash
# Every "denied" result is only meaningful next to a "granted" control.
echo "================ ISOLATION TEST ================"
t() { # actor description expect command
  local actor=$1 desc=$2 expect=$3; shift 3
  if sudo -n -u "$actor" bash -c "$*" >/dev/null 2>&1; then got=ALLOWED; else got=DENIED; fi
  if [ "$got" = "$expect" ]; then verdict="PASS"; else verdict="** FAIL **"; fi
  printf "%-11s %-46s want=%-7s got=%-7s %s\n" "$actor" "$desc" "$expect" "$got" "$verdict"
}

echo "--- CONTROLS: each user must reach its OWN files ---"
t pbx         "read own  /var/www/pbx/dist/index.html"         ALLOWED "cat /var/www/pbx/dist/index.html"
t campaigns   "read own  /var/www/campaigns/dist/index.html"   ALLOWED "cat /var/www/campaigns/dist/index.html"
t performance "read own  /var/www/performance/dist/index.html" ALLOWED "cat /var/www/performance/dist/index.html"
t pbx         "write into own webroot"                         ALLOWED "touch /var/www/pbx/dist/.writetest && rm -f /var/www/pbx/dist/.writetest"

echo "--- CROSS-READ: must all be denied ---"
t pbx         "read  campaigns   index.html"                   DENIED  "cat /var/www/campaigns/dist/index.html"
t pbx         "read  performance index.html"                   DENIED  "cat /var/www/performance/dist/index.html"
t campaigns   "read  pbx         index.html"                   DENIED  "cat /var/www/pbx/dist/index.html"
t campaigns   "read  performance index.html"                   DENIED  "cat /var/www/performance/dist/index.html"
t performance "read  pbx         index.html"                   DENIED  "cat /var/www/pbx/dist/index.html"
t performance "read  campaigns   index.html"                   DENIED  "cat /var/www/campaigns/dist/index.html"

echo "--- CROSS-LIST: directory listing must be denied ---"
t pbx         "list  /var/www/campaigns/dist"                  DENIED  "ls /var/www/campaigns/dist"
t campaigns   "list  /var/www/pbx/dist"                        DENIED  "ls /var/www/pbx/dist"
t performance "list  /var/www/campaigns/dist"                  DENIED  "ls /var/www/campaigns/dist"

echo "--- CROSS-WRITE: must be denied ---"
t pbx         "write into campaigns webroot"                   DENIED  "touch /var/www/campaigns/dist/.evil"
t campaigns   "write into performance webroot"                 DENIED  "touch /var/www/performance/dist/.evil"

echo "--- HOME DIRECTORIES ---"
t pbx         "list own  /home/pbx"                            ALLOWED "ls -a /home/pbx"
t pbx         "list      /home/campaigns"                      DENIED  "ls -a /home/campaigns"
t campaigns   "list      /home/pbx"                            DENIED  "ls -a /home/pbx"
t performance "list      /home/pbx"                            DENIED  "ls -a /home/pbx"

echo "--- PRIVILEGE ESCALATION ---"
t pbx         "sudo -n true"                                   DENIED  "sudo -n true"
t campaigns   "sudo -n true"                                   DENIED  "sudo -n true"
t performance "sudo -n true"                                   DENIED  "sudo -n true"
t pbx         "read /etc/shadow"                               DENIED  "cat /etc/shadow"
t pbx         "read TLS private key of campaigns"              DENIED  "cat /etc/letsencrypt/live/campaigns.mycountrymobile.com/privkey.pem"
t pbx         "read its OWN TLS private key"                   DENIED  "cat /etc/letsencrypt/live/pbx.mycountrymobile.com/privkey.pem"

echo "--- WEB SERVER must still read all three (that is its job) ---"
t www-data    "read pbx         index.html"                    ALLOWED "cat /var/www/pbx/dist/index.html"
t www-data    "read campaigns   index.html"                    ALLOWED "cat /var/www/campaigns/dist/index.html"
t www-data    "read performance index.html"                    ALLOWED "cat /var/www/performance/dist/index.html"
echo "================================================"
