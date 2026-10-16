// MCM_SIP_CALL_AUTH_V1 lab only: the REAL JsSIP the 695 web phone ships
// (node_modules/jssip, same UA options as src/context/dialpad-context.tsx:
// uri <ext>_web@<domain>, password, registrar_server sip:<domain>) registers over
// WSS through the lab Kamailio and places a call. WebRTC is replaced by a stub
// RTCPeerConnection that hands JsSIP a fixed audio SDP - signalling only.
//
//   node jssip_test.cjs <node_modules dir> <wss url> <ext> <domain> <password> <dest>
// prints one JSON line: {"registered":..., "final":..., "challenged":..., ...}
const [nm, wssUrl, ext, domain, password, dest] = process.argv.slice(2);
const JsSIP = require(`${nm}/jssip`);
const WS = require(`${nm}/ws`);

globalThis.WebSocket = class extends WS {
  constructor(url, protocols) {
    super(url, protocols, { rejectUnauthorized: false, headers: { Host: "695sip.mycountrymobile.com:8080" } });
  }
};

const SDP = [
  "v=0", "o=- 1 1 IN IP4 172.31.250.1", "s=-", "c=IN IP4 172.31.250.1", "t=0 0",
  "m=audio 40002 RTP/AVP 0 8 101", "a=rtpmap:0 PCMU/8000", "a=rtpmap:8 PCMA/8000",
  "a=rtpmap:101 telephone-event/8000", "a=sendrecv", "",
].join("\r\n");

class StubPC {
  constructor() { this.iceGatheringState = "complete"; this.signalingState = "stable"; this.iceConnectionState = "new";
    this.localDescription = null; this.remoteDescription = null; this._l = {}; }
  addEventListener(n, f) { (this._l[n] = this._l[n] || []).push(f); }
  removeEventListener() {}
  addTrack() {} getSenders() { return []; } getReceivers() { return []; } getLocalStreams() { return []; }
  getRemoteStreams() { return []; } getTransceivers() { return []; }
  async createOffer() { return { type: "offer", sdp: SDP }; }
  async createAnswer() { return { type: "answer", sdp: SDP }; }
  async setLocalDescription(d) { this.localDescription = d; this.signalingState = d.type === "offer" ? "have-local-offer" : "stable"; }
  async setRemoteDescription(d) { this.remoteDescription = d; this.signalingState = "stable"; }
  close() { this.signalingState = "closed"; }
}
globalThis.RTCPeerConnection = StubPC;
globalThis.window = globalThis;   // JsSIP checks window.RTCPeerConnection
globalThis.RTCSessionDescription = class { constructor(d) { Object.assign(this, d); } };

const out = { registered: null, final: null, events: [] };
const done = (code) => { console.log(JSON.stringify(out)); process.exit(code); };
setTimeout(() => { out.why = "timeout"; done(1); }, 25000);

const ua = new JsSIP.UA({
  sockets: [new JsSIP.WebSocketInterface(wssUrl)],
  uri: `sip:${ext}_web@${domain}`,
  password,
  registrar_server: `sip:${domain}`,
  register: true,
  session_timers: false,
});
ua.on("registered", () => {
  out.registered = true;
  const s = ua.call(`sip:${dest}@${domain}`, {
    mediaConstraints: { audio: false, video: false },
    rtcOfferConstraints: { offerToReceiveAudio: true },
  });
  s.on("sending", () => out.events.push("sending"));
  s.on("progress", () => {});
  s.on("progress", (e) => out.events.push(`progress ${e.response && e.response.status_code}`));
  s.on("accepted", (e) => {
    out.final = e.response ? e.response.status_code : 200;
    out.x_lab_ctx = e.response ? e.response.getHeader("X-Lab-Ctx") : null;
    out.x_lab_auth = e.response ? e.response.getHeader("X-Lab-Auth") : null;
    out.authenticated_as = String(out.x_lab_auth || "").split("|")[0] || null;
    setTimeout(() => { try { s.terminate(); } catch (_) {} setTimeout(() => done(0), 500); }, 500);
  });
  s.on("failed", (e) => { out.final = e.message && e.message.status_code; out.cause = e.cause; done(1); });
});
ua.on("registrationFailed", (e) => { out.registered = false; out.cause = e.cause; done(1); });
// JsSIP answers a 407 inside its RequestSender, invisibly to the session; the
// proof that it did is X-Lab-Auth (who FreeSWITCH authenticated) on the 200.
ua.start();
