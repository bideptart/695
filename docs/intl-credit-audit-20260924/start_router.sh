#!/bin/bash
# start_router.sh <plain|patched> <port> [mode]
cd $SCRATCH/build/$1
pkill -f "audit-router-$2" 2>/dev/null; sleep 0.5
env -i PATH=/usr/bin:/bin MYSQL_DSN='root:auditpw@tcp(127.0.0.1:33997)/mcmdp' HTTP_LISTEN_ADDR=127.0.0.1:$2 BASE_DOMAIN=mycountrymobile.com DATABASE_PREFIX=mcm_   MWI_ENABLED=false SERVER_IP=104.194.8.181 MCM_ONNET_ROUTING=1 LOG_LEVEL=info ${3:+INTL_CREDIT_MODE=$3} ${INTL_CREDIT_CAP:+INTL_CREDIT_CAP=$INTL_CREDIT_CAP}   /home/ucaas/UCAAS/mcm-repos/dialplan-router/.venv/bin/python -c "import sys; sys.argv=['audit-router-$2']; sys.path.insert(0,'.'); import runpy; runpy.run_path('dialplan_service.py', run_name='__main__')" > $SCRATCH/router-$2.log 2>&1 &
for i in $(seq 1 50); do curl -s -o /dev/null http://127.0.0.1:$2/ -X POST -d x=1 && break; sleep 0.2; done
echo "started $1 on $2 mode=${3:-unset}"
