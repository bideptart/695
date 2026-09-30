'use strict';
const {MediaApiService}=require('/var/www/prod/default-api/dist/services/MediaApiService');
const axios=require('/var/www/prod/default-api/node_modules/axios');
(async()=>{
 const path='97c247e7-5d10-4a1c-98bc-efd16bc4f6b5/recording/msg_98674432-cc0b-4aeb-9871-d0c3ead55e41.wav';
 const result=await MediaApiService.callMediaApi(path,'GET');
 const url=result?.data?.data?.result?.url;
 if(!url)throw Error('No media URL returned');
 const response=await axios.get(url,{headers:{Origin:'https://unified.mycountrymobile.com'},responseType:'arraybuffer',timeout:15000,validateStatus:()=>true,maxContentLength:20*1024*1024});
 const data=Buffer.from(response.data);
 const fmt=data.indexOf(Buffer.from('fmt '));
 console.log(JSON.stringify({status:response.status,bytes:data.length,type:response.headers['content-type'],corsOrigin:response.headers['access-control-allow-origin']||null,isWave:data.subarray(0,4).toString()==='RIFF'&&data.subarray(8,12).toString()==='WAVE',waveFormat:fmt>=0?data.readUInt16LE(fmt+8):null,channels:fmt>=0?data.readUInt16LE(fmt+10):null,sampleRate:fmt>=0?data.readUInt32LE(fmt+12):null}));
 process.exit(0);
})().catch(error=>{console.error(JSON.stringify({error:error.code||error.name,status:error.response?.status||null}));process.exit(1);});
