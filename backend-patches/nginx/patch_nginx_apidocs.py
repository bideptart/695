#!/usr/bin/env python3
"""nginx: stop serving Swagger (/api-docs) to the public internet.
Adds a map (CF-Connecting-IP -> allowed) in conf.d/00-apidocs-allow.conf and a
location in the api server block, inserted before the purchase-did guard.
Allowed addresses = MASTER_OTP_ALLOWED_IPS from default-api/.env (same trust list).
Idempotent; backs up; runs nginx -t and restores on failure."""
import sys, time, subprocess, re
CONF = "/etc/nginx/conf.d/ucaas-lb.conf"
MAPF = "/etc/nginx/conf.d/00-apidocs-allow.conf"
ENV = "/var/www/prod/default-api/.env"
CHECK = "--check" in sys.argv
ips = ""
for line in open(ENV):
    if line.startswith("MASTER_OTP_ALLOWED_IPS="):
        ips = line.split("=", 1)[1].strip()
ips = [i.strip() for i in ips.split(",") if re.match(r"^\d+\.\d+\.\d+\.\d+$", i.strip())]
if len(ips) < 5:
    print("ABORT: allow-list too short:", ips); sys.exit(1)
src = open(CONF).read()
MARK = "location ~* ^/api-docs(/|$) {"
if MARK in src:
    print("already applied, no-op"); sys.exit(0)
ANCHOR = "    location ~* ^/api/(purchase-did|didw/order)/?$ {\n"
n = src.count(ANCHOR)
if n != 1:
    print(f"ABORT: anchor matched {n} times"); sys.exit(1)
loc = (
"    # Swagger is for our own developers, not the public internet. The same\n"
"    # addresses that may use the master OTP may read it; everyone else gets 404\n"
"    # (not 403, so the path does not advertise itself). Behind Cloudflare the\n"
"    # visitor address is CF-Connecting-IP, hence the map in 00-apidocs-allow.conf.\n"
"    location ~* ^/api-docs(/|$) {\n"
"        if ($apidocs_allowed = 0) { return 404; }\n"
"        proxy_pass http://127.0.0.1:3000;\n"
"        proxy_set_header Host $host;\n"
"        proxy_set_header X-Real-IP $remote_addr;\n"
"        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n"
"        proxy_set_header X-Forwarded-Proto $scheme;\n"
"    }\n\n")
out = src.replace(ANCHOR, loc + ANCHOR)
mapc = ("# Who may read Swagger at /api-docs. Mirrors MASTER_OTP_ALLOWED_IPS in\n"
        "# default-api/.env at the time of writing; re-run patch_nginx_apidocs.py\n"
        "# after changing that list. Visitor address comes from Cloudflare.\n"
        "map $http_cf_connecting_ip $apidocs_allowed {\n    default 0;\n" +
        "".join(f"    {ip} 1;\n" for ip in ips) + "}\n")
if CHECK:
    print(f"check ok: anchor matched once; {len(ips)} addresses would be allowed"); sys.exit(0)
stamp = time.strftime("%Y%m%d-%H%M%S")
open(CONF + f".bak-apidocs-{stamp}", "w").write(src)
open(MAPF, "w").write(mapc)
open(CONF, "w").write(out)
r = subprocess.run(["nginx", "-t"], capture_output=True, text=True)
if r.returncode != 0:
    open(CONF, "w").write(src); subprocess.run(["rm", "-f", MAPF]); print("nginx -t FAILED, restored:\n", r.stderr); sys.exit(1)
subprocess.run(["systemctl", "reload", "nginx"], check=True)
print(f"applied + reloaded. backup {CONF}.bak-apidocs-{stamp}; {len(ips)} addresses allowed")
