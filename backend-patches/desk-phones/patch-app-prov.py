import sys, shutil, time
p = '/var/www/prod/default-api/dist/app.js'
s = open(p).read()
if 'provisioningRoute' in s:
    print('already patched'); sys.exit(0)
a = 'const sipDeviceRoute_1 = __importDefault(require("./routers/sipDeviceRoute"));\n'
b = '    app.use("/api/desk-phones", sipDeviceRoute_1.default);\n'
assert a in s and b in s, 'anchors missing'
shutil.copy(p, p + '.bak-prov-' + time.strftime('%Y%m%d-%H%M%S'))
s = s.replace(a, a + 'const provisioningRoute_1 = __importDefault(require("./routers/provisioningRoute"));\n')
s = s.replace(b, b + '    /* Desk phones fetching their settings files: HTTP Basic per phone, no session. */\n    app.use("/prov", provisioningRoute_1.default);\n')
open(p, 'w').write(s)
print('patched')
