"""Bounded call to the owner's verified direct line; no carrier origination."""
import sys
import urllib.request
import urllib.parse
import xml.etree.ElementTree as ET
sys.path.insert(0,'/opt/fs-xml-api-1.2.5')
from call_waiting import esl_api, parse_channels

TEST_UUID='389ad4b7-58a2-4ed0-a643-72a125460b53'
mode=sys.argv[1]
if mode=='end':
    print(esl_api('uuid_kill '+TEST_UUID))
elif mode=='start':
    rows=parse_channels(esl_api('show channels as json'))
    if any('1000' in str(r.get('presence_id','')) and '1788249250757.mycountrymobile.com' in str(r.get('presence_id','')) for r in rows):
        raise SystemExit('Owner is already in a call; test cancelled.')
    body=urllib.parse.urlencode({'Caller-Context':'public','Caller-Destination-Number':'12135107512','Caller-Caller-ID-Number':'15555550100'}).encode()
    xml=ET.fromstring(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:9000/',data=body),timeout=10).read())
    bridges=[a.get('data','') for a in xml.iter('action') if a.get('application')=='bridge']
    if len(bridges)!=1 or 'user/1000_web@1788249250757.mycountrymobile.com' not in bridges[0] or 'sofia/' in bridges[0]:
        raise SystemExit('Not the verified direct ringing route; test cancelled.')
    print('Starting bounded internal test call',flush=True)
    print(esl_api('originate {origination_uuid='+TEST_UUID+',origination_caller_id_name=Unified_Test,origination_caller_id_number=15555550100,originate_timeout=25,call_timeout=25}loopback/12135107512/public &hangup()',timeout=32))
else:
    raise SystemExit('Expected start or end')
