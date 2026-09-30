import sys,shutil,time
p='/var/www/prod/default-api/dist/app.js'
s=open(p).read()
a='const trustedDeviceRoute_1 = __importDefault(require("./routers/trustedDeviceRoute"));\n'
b='    app.use("/api/security/devices", trustedDeviceRoute_1.default);\n'
if 'sipDeviceRoute' in s:
    print('already patched'); sys.exit(0)
assert a in s and b in s, 'anchors missing'
shutil.copy(p, p+'.bak-deskphones-'+time.strftime('%Y%m%d-%H%M%S'))
s=s.replace(a, a+'const sipDeviceRoute_1 = __importDefault(require("./routers/sipDeviceRoute"));\n')
s=s.replace(b, b+'    /* Desk phones (Yealink, Poly): the company\'s handsets, keyed by MAC. */\n    app.use("/api/desk-phones", sipDeviceRoute_1.default);\n')
open(p,'w').write(s)
print('patched')
