#!/bin/bash
systemctl stop ucaas-call-manager-api
make
if test -f "ucaas-call-manager-api"; then
    cp ucaas-call-manager-api /opt/ucaas-call-manager-api/ucaas-call-manager-api
fi
systemctl start ucaas-call-manager-api
