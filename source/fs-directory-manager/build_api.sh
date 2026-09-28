#!/bin/bash
systemctl stop ucaas-directory-manager
make
if test -f "ucaas-directory-manager"; then
    cp ucaas-directory-manager /opt/ucaas-directory-manager/ucaas-directory-manager
fi
chmod +x /opt/ucaas-directory-manager/ucaas-directory-manager
systemctl start ucaas-directory-manager
