#!/bin/bash
systemctl stop ucaas-xml-api
make
if test -f "ucaas-xml-api"; then
    cp ucaas-xml-api /opt/ucaas-xml-api/ucaas-xml-api
fi
chmod +x /opt/ucaas-xml-api/ucaas-xml-api
cp -R templates /opt/ucaas-xml-api/
systemctl start ucaas-xml-api
