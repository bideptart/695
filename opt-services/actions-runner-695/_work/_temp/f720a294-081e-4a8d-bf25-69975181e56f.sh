bash -n server/services-104/apply-back-office-api.sh
bash -n server/services-104/back-office-api/test/patch-tree.test.sh
python3 -m py_compile server/services-104/back-office-api/patch_dist.py
node --test server/services-104/back-office-api/test/rules.test.cjs
