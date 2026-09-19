/* WebRTC must install its globals (RTCPeerConnection, mediaDevices, …) BEFORE
   JsSIP is imported anywhere, because JsSIP captures those globals at module
   load. Importing the SIP service from a screen instead of here was the cause
   of a silent "no audio" failure during bring-up: JsSIP had already bound to
   undefined globals by the time the first screen mounted. */
import {registerGlobals} from 'react-native-webrtc';
registerGlobals();

import {AppRegistry} from 'react-native';
import {name as appName} from './app.json';
import App from './src/App';
import {registerCallPushHandlers} from './src/telephony/PushService';

/* Registered at the top level, not inside a component. A push that wakes the
   app from a cold start arrives before React has mounted anything, so the
   handler has to exist at module scope or the call is lost. */
registerCallPushHandlers();

AppRegistry.registerComponent(appName, () => App);
