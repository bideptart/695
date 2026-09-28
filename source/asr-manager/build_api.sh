#!/bin/bash
systemctl stop asr-manager
make
if test -f "asr-manager"; then
    cp asr-manager /opt/asr-manager/asr-manager
fi
chmod +x /opt/asr-manager/asr-manager
systemctl start asr-manager
