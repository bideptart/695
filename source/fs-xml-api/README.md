# ucaas-xml-api
### Overview
Service Running 

fs-xml-api [localhost:9000]
fs-directory-manager [localhost:9001]
sip-presence [localhost:9003]
fs-configuration-manager [localhost:9002]
esl-manager 
freeswitch
nats-server [localhost: 4222,8222]
prometheus [localhost:9100]
node-exporter [localhost:9106]

---

## Environment Variables
| Name | Description | Default Value |
| ------ | ------ | ------ |
| LOG_LEVEL | log level | INFO |
| MYSQL_DSN | MySQL DSN |  |
| HTTP_LISTEN_ADDR | http server address to listen on | localhost:9000 |
| TEMPLATES_DIRECTORY | path to templates folder | ./templates |
| RECORDING_PATH | path to call recordings | /opt/call-recordings/tmp |
| FFMPEG_PATH | optional ffmpeg binary for FreeSWITCH media conversion | ffmpeg |
| DEFAULT_VOICEMAIL_EXTENSION | default extension to dial into voicemail | *97 |


## Dial Status Error Message
|Error Code | Error Message
| ------ | ------
| NO_CALLERID | User has not assigned any callerID
| INVALID_DESTINATION | Destination is not allowed in Plan
| NO_RATE | Rate could not be found
| IN_ACTIVE_DESTINATION | Prefix is not active
| LOW_BALANCE | Low Balance
| UNKNOWN_ERR | Unknown Error
