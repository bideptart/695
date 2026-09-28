#!/bin/bash
systemctl stop ucaas-configuration-manager
make
if test -f "ucaas-configuration-manager"; then
    cp ucaas-configuration-manager /opt/ucaas-configuration-manager/ucaas-configuration-manager
fi
chmod +x /opt/ucaas-configuration-manager/ucaas-configuration-manager
cp -R templates /opt/ucaas-configuration-manager/
systemctl start ucaas-configuration-manager
