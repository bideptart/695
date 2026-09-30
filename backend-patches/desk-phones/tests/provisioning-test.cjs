// default-api: the provisioning file rules, run against the compiled lib/provisioningTemplates.js.
//   BUILD_DIR=<dist>/lib node --test backend-patches/desk-phones/tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const m = require(`${process.env.BUILD_DIR}/provisioningTemplates.js`);

const CTX = {
  mac: "44dbd2b29d96", vendor: "yealink", model: "T46U",
  username: "1000", password: "exEQabc123", display_name: "Anu Nadar", label: 'Anu "desk" & co',
  realm: "1785851118409.mycountrymobile.com", proxy_host: "sip2.mycountrymobile.com",
  transport: "tcp", port: 5060, prov_url: "https://api2.mycountrymobile.com/prov/",
  prov_user: "44dbd2b29d96", prov_password: "provSecret", admin_password: "12345678", resync_minutes: 60,
};

test("file names: every vendor form is recognised, anything else is unknown", () => {
  assert.deepEqual(m.parseProvisioningPath("/prov/y000000000000.boot"), { kind: "ignore", name: "y000000000000.boot" });
  assert.deepEqual(m.parseProvisioningPath("/y000000000066.cfg"), { kind: "yealink-common", name: "y000000000066.cfg", model_code: "66" });
  assert.deepEqual(m.parseProvisioningPath("000000000000.cfg"), { kind: "poly-common", name: "000000000000.cfg" });
  assert.deepEqual(m.parseProvisioningPath("/prov/44DBD2B29D96.cfg?x=1"), { kind: "mac-master", name: "44dbd2b29d96.cfg", mac: "44dbd2b29d96" });
  assert.deepEqual(m.parseProvisioningPath("/prov/44dbd2b29d96-phone.cfg"), { kind: "poly-phone", name: "44dbd2b29d96-phone.cfg", mac: "44dbd2b29d96" });
  assert.equal(m.parseProvisioningPath("/prov/../etc/passwd").kind, "unknown");
  assert.equal(m.parseProvisioningPath("/prov/").kind, "unknown");
  assert.deepEqual(m.parseProvisioningPath("/prov/44dbd2b29d96.xml"), { kind: "mac-master", name: "44dbd2b29d96.xml", mac: "44dbd2b29d96" }, "Cisco MPP asks for <mac>.xml");
  assert.deepEqual(m.parseProvisioningPath("/prov/spa0011223344aa.cfg"), { kind: "mac-master", name: "spa0011223344aa.cfg", mac: "0011223344aa" });
  assert.deepEqual(m.parseProvisioningPath("/prov/spa504G.cfg"), { kind: "cisco-common", name: "spa504g.cfg" });
  assert.deepEqual(m.parseProvisioningPath("/prov/CP-7841-3PCC.xml").kind, "cisco-common");
  assert.deepEqual(m.parseProvisioningPath("/prov/cfg000b82123456.xml"), { kind: "mac-master", name: "cfg000b82123456.xml", mac: "000b82123456" });
  assert.deepEqual(m.parseProvisioningPath("/prov/cfggrp2613.xml"), { kind: "grandstream-common", name: "cfggrp2613.xml" });
  assert.deepEqual(m.parseProvisioningPath("/prov/cfg.xml"), { kind: "grandstream-common", name: "cfg.xml" });
  assert.equal(m.parseProvisioningPath("/prov/notes.txt").kind, "unknown");
});

test("cisco flat profile: line 1, proxy, resync rule with login, admin password", () => {
  const cfg = m.buildCiscoConfig({ ...CTX, vendor: "cisco", model: "SPA504G" });
  assert.ok(cfg.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<flat-profile>'));
  for (const w of [
    "<Line_Enable_1_>Yes</Line_Enable_1_>",
    "<User_ID_1_>1000</User_ID_1_>",
    "<Auth_ID_1_>1000</Auth_ID_1_>",
    "<Password_1_>exEQabc123</Password_1_>",
    "<Proxy_1_>1785851118409.mycountrymobile.com</Proxy_1_>",
    "<Outbound_Proxy_1_>sip2.mycountrymobile.com:5060</Outbound_Proxy_1_>",
    "<SIP_Transport_1_>TCP</SIP_Transport_1_>",
    "<Profile_Rule>[--uid 44dbd2b29d96 --pwd provSecret] https://api2.mycountrymobile.com/prov/spa$MA.cfg</Profile_Rule>",
    "<Resync_Periodic>3600</Resync_Periodic>",
    "<Admin_Passwd>12345678</Admin_Passwd>",
    'Anu &quot;desk&quot; &amp; co'.replace("&quot;", '"').replace("&quot;", '"') === 'Anu "desk" &amp; co' ? "<Display_Name_1_>Anu Nadar</Display_Name_1_>" : "<Display_Name_1_>Anu Nadar</Display_Name_1_>",
  ]) assert.ok(cfg.includes(w), `missing: ${w}`);
  assert.ok(!m.buildCiscoConfig({ ...CTX, vendor: "cisco", admin_password: null }).includes("Admin_Passwd"));
  const common = m.buildCiscoCommon(CTX.prov_url, 60);
  assert.ok(common.includes("<Profile_Rule>https://api2.mycountrymobile.com/prov/spa$MA.cfg</Profile_Rule>"));
  assert.ok(!/Password_1_|--pwd/.test(common), "common file carries no secret");
});

test("grandstream P-values: account 1, proxy, config server with login, admin password", () => {
  const cfg = m.buildGrandstreamConfig({ ...CTX, vendor: "grandstream", model: "GRP2613" });
  assert.ok(cfg.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<gs_provision version="1">'));
  assert.ok(cfg.includes("<mac>44dbd2b29d96</mac>"));
  for (const w of [
    "<P271>1</P271>", "<P35>1000</P35>", "<P36>1000</P36>", "<P34>exEQabc123</P34>",
    "<P47>1785851118409.mycountrymobile.com</P47>", "<P48>sip2.mycountrymobile.com:5060</P48>",
    "<P130>1</P130>", "<P237>api2.mycountrymobile.com/prov</P237>", "<P212>2</P212>",
    "<P1360>44dbd2b29d96</P1360>", "<P1361>provSecret</P1361>", "<P193>60</P193>", "<P2>12345678</P2>",
    "<P3>Anu Nadar</P3>",
  ]) assert.ok(cfg.includes(w), `missing: ${w}`);
  assert.ok(cfg.includes("<P270>Anu &quot;desk&quot; &amp; co</P270>") || cfg.includes('<P270>Anu "desk" &amp; co</P270>'), "label escaped");
  assert.ok(!m.buildGrandstreamConfig({ ...CTX, vendor: "grandstream", admin_password: null }).includes("<P2>"));
  const common = m.buildGrandstreamCommon(CTX.prov_url, 60);
  assert.ok(common.includes("<P237>api2.mycountrymobile.com/prov</P237>"));
  assert.ok(!/P34|P1361/.test(common), "common file carries no secret");
});

test("basic auth: parsed, MAC must match in any spelling, secret compared exactly", () => {
  /* The login name is the bare MAC: a colon-spelled MAC would split on its
     first colon, which is why the phone is told the bare form. */
  const hdr = "Basic " + Buffer.from("44DBD2B29D96:provSecret").toString("base64");
  const auth = m.parseBasicAuth(hdr);
  assert.deepEqual(auth, { user: "44DBD2B29D96", password: "provSecret" });
  assert.equal(m.basicAuthMatches(auth, "44dbd2b29d96", "provSecret"), true);
  assert.equal(m.basicAuthMatches(auth, "44dbd2b29d96", "provsecret"), false, "case matters");
  assert.equal(m.basicAuthMatches(auth, "44dbd2b29d97", "provSecret"), false, "other MAC");
  assert.equal(m.basicAuthMatches(null, "44dbd2b29d96", "provSecret"), false);
  assert.equal(m.parseBasicAuth("Bearer abc"), null);
  assert.equal(m.parseBasicAuth("Basic !!!"), null);
});

test("transport: tcp by default, tls means 5061", () => {
  assert.equal(m.normaliseTransport(undefined), "tcp");
  assert.equal(m.normaliseTransport("TLS"), "tls");
  assert.equal(m.normaliseTransport("udp"), "udp");
  assert.equal(m.sipPortFor("tls"), 5061);
  assert.equal(m.sipPortFor("tcp"), 5060);
});

test("yealink file: account, proxy, resync and admin password, one key per line", () => {
  const cfg = m.buildYealinkConfig(CTX);
  assert.match(cfg, /^#!version:1\.0\.0\.1\n/);
  const want = [
    "account.1.enable = 1",
    'account.1.label = Anu "desk" & co',
    "account.1.display_name = Anu Nadar",
    "account.1.auth_name = 1000",
    "account.1.user_name = 1000",
    "account.1.password = exEQabc123",
    "account.1.sip_server.1.address = 1785851118409.mycountrymobile.com",
    "account.1.sip_server.1.port = 5060",
    "account.1.sip_server.1.transport_type = 1",
    "account.1.outbound_proxy_enable = 1",
    "account.1.outbound_proxy.1.address = sip2.mycountrymobile.com",
    "account.1.outbound_proxy.1.port = 5060",
    "static.auto_provision.server.url = https://api2.mycountrymobile.com/prov/",
    "static.auto_provision.server.username = 44dbd2b29d96",
    "static.auto_provision.server.password = provSecret",
    "static.auto_provision.repeat.minutes = 60",
    "static.security.user_password = admin:12345678",
  ];
  for (const w of want) assert.ok(cfg.includes(w + "\n"), `missing: ${w}`);
  assert.ok(!m.buildYealinkConfig({ ...CTX, admin_password: null }).includes("user_password"), "no admin line when unset");
  assert.ok(m.buildYealinkConfig({ ...CTX, transport: "tls", port: 5061 }).includes("transport_type = 2\n"));
  assert.ok(!m.buildYealinkConfig({ ...CTX, label: "bad\nline" }).includes("bad\nline"), "newline stripped");
});

test("the message waiting light: every phone is told to ask about its mailbox", () => {
  /* The switch can only answer a phone that subscribes. Proved live 9 Sep
     2026: with no subscription the mailbox NOTIFY goes nowhere and the lamp
     stays dark no matter how many messages are waiting. */
  const y = m.buildYealinkConfig(CTX);
  assert.ok(y.includes("account.1.subscribe_mwi = 1\n"), "yealink must subscribe");
  assert.ok(y.includes("account.1.subscribe_mwi_to_vm = 0\n"), "for its own account, not a voicemail number");

  /* Poly sends the request only when this carries a contact; NULL means it
     never asks. The contact is the handset's own address. */
  const p = m.buildPolyPhoneConfig(CTX);
  assert.ok(p.includes('msg.mwi.1.subscribe="sip:1000@1785851118409.mycountrymobile.com"'), "poly must subscribe");

  /* Cisco asks once it has a voicemail server, and the server has to be the
     person's own domain: a subscription filed under the proxy's name would
     never match the mailbox the switch publishes. */
  const c = m.buildCiscoConfig(CTX);
  assert.ok(c.includes("<Voice_Mail_Server_1_>1785851118409.mycountrymobile.com</Voice_Mail_Server_1_>"));
  assert.ok(c.includes("<Mailbox_ID_1_>1000</Mailbox_ID_1_>"));
  assert.ok(c.includes("<Voice_Mail_Enable_1_>Yes</Voice_Mail_Enable_1_>"));
  /* The lamp's own state is kept in the phone's long-term memory. Writing it
     on every resync would pin the light on for good, so it is never sent. */
  assert.ok(!c.includes("Message_Waiting_1_"), "never provision the lamp state itself");
  /* missed-call-summary is answered "489 Bad Event" by most switches. */
  assert.ok(!c.includes("CFWD_Notify_Serv"), "do not ask for missed-call summaries");

  /* Grandstream ships the subscription off on every model. */
  const g = m.buildGrandstreamConfig(CTX);
  assert.ok(g.includes("<P99>1</P99>"), "grandstream must be switched on");
});

test("encryption is required, never merely offered", () => {
  /* "Optional" puts the crypto keys in a plain RTP/AVP line, which the
     standard forbids. The switch then either refuses the call outright or
     answers with media switched off, and the handset rings off a third of a
     second later. Both look like "call rejected" to the person holding it.
     Measured live 11 Sep 2026. */
  const tls = { ...CTX, transport: "tls", port: 5061 };
  assert.ok(m.buildYealinkConfig(tls).includes("account.1.srtp_encryption = 2\n"), "2 = compulsory");
  assert.ok(m.buildPolyPhoneConfig(tls).includes('sec.srtp.require="1"'));
  assert.ok(m.buildCiscoConfig(tls).includes("<Secure_Call_Option_1_>Required</Secure_Call_Option_1_>"));
  assert.ok(m.buildGrandstreamConfig(tls).includes("<P183>2</P183>"), "2 = forced");

  /* Over plain transport a crypto offer would only be a key sent in the
     clear, so encryption stays off and nothing is required. */
  const udp = { ...CTX, transport: "udp", port: 5060 };
  assert.ok(m.buildYealinkConfig(udp).includes("account.1.srtp_encryption = 0\n"));
  assert.ok(m.buildPolyPhoneConfig(udp).includes('sec.srtp.require="0"'));
  assert.ok(m.buildCiscoConfig(udp).includes("<Secure_Call_Option_1_>Disabled</Secure_Call_Option_1_>"));
  assert.ok(m.buildGrandstreamConfig(udp).includes("<P183>0</P183>"));
});

test("the Message key reaches the person's own messages, on every make", () => {
  /* A lit lamp a person cannot act on from the phone is half a feature. The
     switch answers this code by playing that extension's unread voicemail. */
  assert.equal(m.VOICEMAIL_CODE, "*97");
  assert.ok(m.buildYealinkConfig(CTX).includes(`voice_mail.number.1 = ${m.VOICEMAIL_CODE}\n`));

  const p = m.buildPolyPhoneConfig(CTX);
  assert.ok(p.includes('msg.mwi.1.callBackMode="contact"'), "otherwise it calls the line back");
  assert.ok(p.includes(`msg.mwi.1.callBack="${m.VOICEMAIL_CODE}"`));

  assert.ok(m.buildCiscoConfig(CTX).includes(`<Voice_Mail_Number>${m.VOICEMAIL_CODE}</Voice_Mail_Number>`));
  assert.ok(m.buildGrandstreamConfig(CTX).includes(`<P33>${m.VOICEMAIL_CODE}</P33>`));
});

test("yealink common file carries no secret", () => {
  const cfg = m.buildYealinkCommon(CTX.prov_url, 60);
  assert.ok(cfg.includes("static.auto_provision.server.url = https://api2.mycountrymobile.com/prov/\n"));
  assert.ok(!/password|account\./.test(cfg));
});

test("poly files: masters point at <mac>-phone.cfg, phone file is escaped XML", () => {
  assert.ok(m.buildPolyCommonMaster().includes('CONFIG_FILES="[PHONE_MAC_ADDRESS]-phone.cfg"'));
  assert.ok(m.buildPolyMaster("44:DB:D2:B2:9D:96").includes('CONFIG_FILES="44dbd2b29d96-phone.cfg"'));
  const cfg = m.buildPolyPhoneConfig({ ...CTX, vendor: "poly", model: "VVX450" });
  assert.ok(cfg.startsWith('<?xml version="1.0" encoding="utf-8" standalone="yes"?>\n<PHONE_CONFIG>'));
  assert.ok(cfg.includes('reg.1.auth.userId="1000"'));
  assert.ok(cfg.includes('reg.1.auth.password="exEQabc123"'));
  assert.ok(cfg.includes('reg.1.label="Anu &quot;desk&quot; &amp; co"'), "quotes and ampersand escaped");
  assert.ok(cfg.includes('reg.1.server.1.transport="TCPOnly"'));
  assert.ok(cfg.includes('reg.1.outboundProxy.address="sip2.mycountrymobile.com"'));
  assert.ok(cfg.includes('device.prov.serverName="api2.mycountrymobile.com/prov"'));
  assert.ok(cfg.includes('device.prov.user="44dbd2b29d96"'));
  assert.ok(cfg.includes('device.auth.localAdminPassword="12345678"'));
  assert.ok(cfg.includes('prov.polling.period="3600"'));
  assert.equal(m.polyServerName("https://api2.mycountrymobile.com/prov/"), "api2.mycountrymobile.com/prov");
});

test("poly obi edition: ParameterList XML, login inside the config address", () => {
  const cfg = m.buildObiConfig({ ...CTX, vendor: "poly-obi", model: "VVX450", prov_password: "s3cr/et" });
  assert.ok(cfg.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<ParameterList>'));
  for (const w of [
    "<Name>VoiceService.1.VoiceProfile.1.SIP.</Name>",
    "<Param><Name>ProxyServer</Name><Value>1785851118409.mycountrymobile.com</Value></Param>",
    "<Param><Name>OutboundProxy</Name><Value>sip2.mycountrymobile.com</Value></Param>",
    "<Param><Name>ProxyServerTransport</Name><Value>TCP</Value></Param>",
    "<Param><Name>AuthUserName</Name><Value>1000</Value></Param>",
    "<Param><Name>AuthPassword</Name><Value>exEQabc123</Value></Param>",
    "<Param><Name>DirectoryNumber</Name><Value>1000</Value></Param>",
    "<Param><Name>CallerIDName</Name><Value>Anu Nadar</Value></Param>",
    "<Param><Name>Method</Name><Value>Periodically</Value></Param>",
    "<Param><Name>Interval</Name><Value>3600</Value></Param>",
    "<Param><Name>ConfigURL</Name><Value>https://44dbd2b29d96:s3cr%2Fet@api2.mycountrymobile.com/prov/obi$MAC.xml</Value></Param>",
    "<Param><Name>AdminPassword</Name><Value>12345678</Value></Param>",
  ]) assert.ok(cfg.includes(w), `missing: ${w}`);
  assert.ok(!m.buildObiConfig({ ...CTX, vendor: "poly-obi", admin_password: null }).includes("AdminPassword"));
  assert.deepEqual(m.parseProvisioningPath("/prov/obi44DBD2B29D96.xml"), { kind: "mac-master", name: "obi44dbd2b29d96.xml", mac: "44dbd2b29d96" });
  assert.equal(m.contentTypeFor({ kind: "mac-master", name: "", mac: "" }, "poly-obi"), "application/xml; charset=utf-8");
});

test("content types follow the maker", () => {
  assert.equal(m.contentTypeFor({ kind: "poly-phone", name: "", mac: "" }, "poly"), "application/xml; charset=utf-8");
  assert.equal(m.contentTypeFor({ kind: "mac-master", name: "", mac: "" }, "poly"), "application/xml; charset=utf-8");
  assert.equal(m.contentTypeFor({ kind: "mac-master", name: "", mac: "" }, "yealink"), "text/plain; charset=utf-8");
  assert.equal(m.contentTypeFor({ kind: "mac-master", name: "", mac: "" }, "cisco"), "text/xml; charset=utf-8");
  assert.equal(m.contentTypeFor({ kind: "mac-master", name: "", mac: "" }, "grandstream"), "application/xml; charset=utf-8");
  assert.equal(m.contentTypeFor({ kind: "cisco-common", name: "" }, "cisco"), "text/xml; charset=utf-8");
});

test("show registrations CSV: rows parsed, header and total skipped", () => {
  const esl = require(`${process.env.BUILD_DIR}/eslRegistrations.js`);
  const body = [
    "reg_user,realm,token,url,expires,network_ip,network_port,network_proto,hostname,metadata",
    "1000_web,1785851118409.mycountrymobile.com,tok1,sofia/internal/sip:x@y.invalid;transport=ws,1788776588,127.0.0.1,4060,udp,UCaaS-Live,",
    "1000,1785851118409.mycountrymobile.com,reg1@134.119.214.215,sofia/internal/sip:1000@134.119.214.215:33081;alias=134.119.214.215~33081~1,1788777000,134.119.214.215,33081,udp,UCaaS-Live,Yealink SIP-T46U",
    "2002,1785312032037.mycountrymobile.com,t,sofia/internal/sip:2002@1.2.3.4:5060,1788777000,1.2.3.4,5060,tcp,UCaaS-Live,",
    "",
    "3 total.",
  ].join("\n");
  const rows = esl.parseShowRegistrations(body);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[1], { user: "1000", realm: "1785851118409.mycountrymobile.com", network_ip: "134.119.214.215", network_port: "33081", network_proto: "udp", agent: "Yealink SIP-T46U", expires: 1788777000 });
  assert.equal(rows[0].agent, "");
  assert.equal(esl.eslConfigured({}), false);
  assert.equal(esl.eslConfigured({ FS_ESL_HOST: "127.0.0.1", FS_ESL_PORT: "8021", FS_ESL_PASSWORD: "x" }), true);
});

test("a registration the switch has already expired is not Registered", () => {
  /* `show registrations` keeps printing a row past its expiry until the
     switch's own cleanup comes round. Counting those made an unplugged phone
     report Registered for minutes - seen live 11 Sep 2026 on a row whose
     expiry had passed eleven seconds earlier. */
  const esl = require(`${process.env.BUILD_DIR}/eslRegistrations.js`);
  const now = 1789110957000;
  assert.equal(esl.isCurrent({ expires: 1789111286 }, now), true, "expiry in the future");
  assert.equal(esl.isCurrent({ expires: 1789110946 }, now), false, "expiry eleven seconds ago");
  assert.equal(esl.isCurrent({ expires: 1789110957 }, now), false, "expiring exactly now");

  /* No usable expiry means the switch has not said when it lapses. Keep it:
     discarding it would invent an outage the switch never reported. */
  assert.equal(esl.isCurrent({ expires: 0 }, now), true);
  assert.equal(esl.isCurrent({ expires: NaN }, now), true);
  assert.equal(esl.isCurrent({}, now), true);
});
