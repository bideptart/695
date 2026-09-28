#!/bin/bash
systemctl stop sip-user-data-api
make
if test -f "sip-user-data-api"; then
    cp sip-user-data-api /opt/sip-user-data-api/sip-user-data-api
fi
systemctl start sip-user-data-api
