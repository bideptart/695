"""Fill the Genesys column and the summary into rows.py."""
import re

G = {
"Adding a phone": "Telephony, Phone Management, create a phone: name, base settings profile, site, and a Hardware ID which is the MAC as one unbroken string ('Do not separate the numbers with a \":\" as it will cause problems during provisioning'). A phone is one of four categories: managed, unmanaged, remote or WebRTC.",
"Bulk add": "An Import phones operation exists in the phone taxonomy for CSV creation.",
"What counts as a supported phone": "A published matrix of managed models with a column per capability (G.711 and G.729, Opus, mutual TLS, auto answer, persistent connection, carrier compatibility). It also publishes what is end of life ('the manufacturer no longer provides firmware updates for that model') and, separately, models that are supported but still incompatible with its own carrier service.",
"Generic or unlisted SIP device": "A first-class category: 'Any SIP-compliant phone can register with Genesys Cloud as an unmanaged phone... FXS analog devices can be used with this phone type', driven by a generic SIP base settings profile.",
"Bought from us versus brought by the customer": "Not a flag. The equivalent split is managed versus unmanaged: a managed phone is configured by the platform, an unmanaged one only registers.",
"Naming and telling two phones apart": "The phone list shows name, base settings, site, hardware ID, who is using it, last provision, make and model, and the WebRTC person, each column filterable and hideable. The phone's own panel adds firmware version and the provisioning server it last used.",
"Several phones for one person": "A person is at one station at a time. The user record carries four related ideas: the station they are associated with now, their default station, their effective station and their last one. Only one WebRTC phone per user is allowed.",
"Provisioning server": "Three documented paths: the vendor's zero-touch service; DHCP option 160 pointing at a regional phone-home address such as https://phone-home.use1.pure.cloud; or typing the address into the phone, 'recommended only for troubleshooting'. Phones that support mutual TLS can use the cloud provisioning service, which also carries later configuration changes and firmware.",
"What the config file sets": "A base settings profile per phone family, inherited by every phone and overridable per phone. It carries codec order (Opus then G.711), the RTP port start, signalling protocol and port, registration period (600 seconds, or 120 on one deployment model), line keys, message waiting, auto-conference and the phone's own admin credentials. A warning attaches to editing a shared profile: every phone using it must reload, 'which could cause unintended problems'.",
"Zero touch from the vendor": "Polycom's service is supported with strict conditions: the phone must be a supported Polycom model on UC Software 4.0.8 or later, ZTP enabled, with its factory certificate, and must NOT already be receiving 'a DHCP phone provisioning response (Option 160, 66, or 67)' or a static server, 'else it may be best to reset the phone to factory defaults'.",
"Activation code at the handset": "NOT DOCUMENTED. No short-code claim flow exists; identity is the MAC, entered as the Hardware ID.",
"How the phone is told where to look on a network": "Option 160, explicitly, with legacy ports for older organisations. Options 66 and 67 appear only as settings that disqualify a phone from zero touch.",
"Firmware": "Per-model minimum versions and even manufacture-date gates ('must have a manufacture date of January 2010 or later'), published release notes per phone family, and delivery through the provisioning cycle rather than a separate push. The site-wide restart that updates every phone at once carries a blunt warning: it 'essentially takes your phone system offline'. There is no firmware-push or factory-reset endpoint in the public API.",
"Letting people set up their own phone": "The user picks their own phone from the Calls panel, Phone Details, Select Phone; an admin can also pin a default phone that 'remains assigned to that user indefinitely'.",
"One identity per handset": "Each phone is its own object with its own lines, and every phone registers twice: 'Genesys Cloud registers every phone to a primary and secondary registration service' and switches automatically if the primary is lost.",
"Whether the admin sees the SIP password": "For generic SIP phones the admin sets the digest credentials in the base settings, which default to admin and 1234 with a warning: 'Not changing the default password makes it easy for a bad actor to spoof the phone.' A Generate random password action is recommended.",
"Transport and encryption": "UDP, TCP or TLS per line. Managed phones use TLS on port 8061, unmanaged ones 5061, with SRTP for media. Mutual TLS is a per-model capability and is the gate for the cloud provisioning service. WebRTC is held up as stronger still, because its keys never travel in the signalling.",
"How registration is shown": "The phone's status object reports operational, degraded, offline or unknown, plus which edges are in service; each line reports whether it is reachable and since when; and the phone panel shows primary and secondary registration, last provision time and the provisioning server address.",
"A phone that is offline when a call comes": "A named catalogue of station errors covers it: station not found, station not reached, no contact address, do not disturb, dial attempt timeout and several media failures.",
"Line keys": "A Line Keys tab per phone: key label, which line appearance the key carries, an option to span one appearance across the remaining keys, and a per-key emergency callback number.",
"Busy lamp for colleagues": "NOT DOCUMENTED as presence monitoring of another person. The only related setting is spanning one line appearance across several keys.",
"Voicemail light": "A setting in the generic SIP base settings: 'configure the Message Waiting Indicator (MWI), the light that blinks to indicate that the user has a new voicemail'.",
"Park slots on keys": "NOT DOCUMENTED as a phone-side park key.",
"Paging": "NOT DOCUMENTED. No group paging article exists in the whole documentation set.",
"Directory on the phone": "NOT DOCUMENTED as a directory pushed to the handset. Voicemail is reachable from any handset by dialling *86.",
"Do not disturb that means something": "The platform reads it: 'The station connection attempt received a DND (do-not-disturb) status from the line appearance' is one of the named station errors, so a phone set to do not disturb is understood by the platform rather than ignored.",
"Appearance and branding": "NOT DOCUMENTED beyond the phone's name and line labels.",
"Expansion modules": "NOT DOCUMENTED.",
"Which devices ring": "One station rings. An admin can pin a default phone and set that person's ring time, 'default is 12 seconds... maximum is 60 seconds', which 'overrides any global timeout setting'. Ringing several devices is a group phone number, not a personal device list.",
"Desk phone rings on a call from outside": "The station model: the call reaches whichever station the person is associated with, or their default station.",
"Queue and contact-centre calls": "Auto answer is a per-model capability in the matrix and a per-user setting on the default phone. Persistent connection keeps a line open so queue calls connect instantly, with a 10-minute default and a 7-day maximum; remote phones support it but 'do not support the auto answer feature'.",
"Audio actually working": "Codec order is set in the base settings, Opus then G.711, and each phone declares the codecs it can do. WebRTC 'only works with the Opus codec'.",
"Moving a live call to the handset": "NOT DOCUMENTED as a call-flip action.",
"Hot desking": "NOT DOCUMENTED under that name; a search of the whole documentation set finds no hot desking, hoteling or shared workspace article. The nearest equivalent is the station model, where a person selects a station and an admin can force-unassign them from it.",
"Transfer, park and hold from the handset": "Not itemised per handset brand; transfers are documented from the agent client.",
"Forwarding set on the phone itself": "Read and respected: group ring 'does not alert group members who have call forwarding enabled'.",
"Room phone as an object": "A standalone flag on any phone: 'designed to allow you to configure a phone for use in a conference room or other common area where anyone can use it... will not be assigned to a specific user'. It needs either a direct number or an extension.",
"Dialling a room phone": "A standalone phone carries its own number or extension and is reachable on it; every address in the system must be unique.",
"Room phone licensing and cost": "NOT DOCUMENTED as a separate licence for a phone.",
"Analogue adapters": "Supported through the generic SIP station: 'FXS gateways and analog fax machines are supported... The connection to the Genesys Cloud Edge requires a SIP interface using a UDP or TCP protocol that support g.711 mu/a-law media.' Setup needs an unassigned generic profile, a line appearance matching the adapter port and a number.",
"Fax": "Bluntly limited: 'The Edge does not support SIP fax over T.38.' Fax works only as G.711 pass-through.",
"Cordless bases and handsets": "Poly Rove is handled as a first-class case: creating the phone requires the handset's own identity code, 'You can find the IPEI code on a sticker on the handset'.",
"Conference and room systems": "Trio and CCX models sit in the managed matrix as full-featured endpoints with Opus, mutual TLS, auto answer and persistent connection.",
"Address per handset": "Layered. A location carries a default emergency number used either 'only if the phone or user doesn't have a phone number' or always; each line key can carry its own emergency callback number; Poly phones can fetch a location from an emergency provider over HELD; and a remote worker sets their own address, but only in four regions and only where 'each agent must be assigned their own individual DID phone number'.",
"Test number and notifications": "NOT DOCUMENTED. No test number and no admin notification on an emergency call appear in the documentation. The legal rule is stated instead: 'you must not alter the 911 number with a prefix or other modifications'.",
"Emergency calling on an unmanaged phone": "Not refused outright, but a location's emergency number must be one the carrier service manages and can route, 'otherwise you will not be able to assign a Genesys Cloud Voice trunk to any site using this location'.",
"Reboot and resync from the portal": "Both, and it is careful to distinguish them: the Restart Phone button re-provisions and checks firmware and 'is not a remote reboot option', while a true reboot is an API action for one phone or for every phone at a site. There is no factory reset from the platform.",
"Handset admin password": "Set per base settings profile with a published default of admin and 1234, a warning about spoofing, and a generate-random action.",
"Moving a phone between people or providers": "Stations are assigned and unassigned; an admin can disassociate an agent from a station from the supervisor views, under its own permission, which 'makes the station available for another agent'.",
"Evidence when something goes wrong": "A named station error catalogue, packet captures kept 21 days for calls that cross an external trunk, optional syslog from the phones themselves with a performance warning, and a flag-this-call action that forwards diagnostics to engineering.",
"Warning an admin that a phone has gone quiet": "NOT DOCUMENTED as an alert. Status is a view, and an AI assistant can be asked whether an agent is telephony-ready.",
"Getting the config file": "Mutual TLS where the phone supports it: 'Mutual authentication is standard with Genesys Cloud Voice and managed phones', and the cloud provisioning service is available only to phones that can do it.",
"Encryption of the call itself": "TLS and SRTP for managed phones, available but harder to manage for unmanaged ones, and DTLS for WebRTC, which it argues is stronger because 'even if the signaling traffic were captured or logged, the audio stream could not be decrypted'.",
"Network guidance for customers": "Ports published per phone category, plus an access control list per trunk with a stated preference for allowlists and a warning that allowing everything 'could put your organization at risk of receiving a denial of service attack'.",
"Which device took the call": "Station is a first-class reporting dimension: analytics can group by station and by edge, and live events carry the station identifier so a dashboard can tie an interaction to a specific device.",
"Fleet and adoption view": "The phone list is the fleet view, filterable on every column including last provision and make and model.",
"Plans and licensing": "NOT DOCUMENTED for phones.",
"Firmware floor and support promise": "Per-model minimum firmware and manufacture dates, an explicit end-of-life statement for third-party managed phones, and a recommendation to move to its own software phone as the way out of hardware end-of-life.",
}

s = open("rows.py").read()
missing = []
for feat, txt in G.items():
    pat = re.compile(r'(R\("[A-L]","%s",\n  "(?:[^"\\]|\\.)*",\n)  "",' % re.escape(feat))
    m = pat.search(s)
    if not m:
        missing.append(feat); continue
    s = s[:m.end(1)] + '  "' + txt.replace('"', '\\"') + '",' + s[m.end():]

SUMMARY = '''SUMMARY = {
 "headline": [
  ("Emergency calling from a handset does not exist.",
   "No address per phone, no test number, no admin notification, and 911 is routed like any other number. Every reference platform ties an address to each device because US federal law requires it: direct dialling under Kari's Law, an internal notification, and a dispatchable location down to the room under RAY BAUM's Act. Selling desk phones into the US without this is a legal exposure, not a missing feature."),
  ("A room phone can be added, provisioned and registered, and then never ring.",
   "Proven today: a room extension resolves to nothing in the router, because it is not a person, a menu, a group or a queue. Both references make a shared or standalone phone reachable on its own number or extension. Either make it routable or withdraw the feature until it is."),
  ("There is no zero touch, so every phone is set up by hand.",
   "Both references, and every other platform read, rely on the handset vendors' redirection services: register the MAC with Yealink, Poly, Grandstream or Cisco and the phone finds its own way home on first boot. The services are free, though reseller-gated. Until then a person types a URL, a login and a 32-character secret into each phone."),
  ("No activation code, which is the fix that needs nobody's permission.",
   "Dialpad, Webex and 8x8 all let the person at the desk claim a phone by entering a short code on the handset. It removes both error-prone fields at once, the admin's 12-character MAC and the user's long secret, and it can be built on our own switch in about a day."),
  ("The voicemail light on a desk phone cannot work.",
   "Proven today: the proxy answers a handset's message subscription with 404. Voicemail itself works, so a desk-phone user simply has no way to know a message is waiting. Both references treat the light as basic."),
  ("Calls to and from handsets are unencrypted.",
   "Dialpad runs TLS and SRTP everywhere by default, and its API offers no other transport. Genesys runs TLS on managed phones and mutual TLS where the handset supports it. Ours runs TCP with no media encryption, although the code already supports TLS and would enable SRTP with it."),
  ("Nothing on the handset comes from us except the account.",
   "No line keys, no busy lamp, no shared line, no directory, no park keys, no paging, no branding. Line keys are the main reason the references provision phones at all rather than merely registering them, and Dialpad publishes a catalogue of nine key types with a per-brand support matrix."),
  ("A change takes up to an hour to reach a phone.",
   "There is no reboot or resync from the portal, and the switch's own resync was tried today and had no effect. Both references make restart a first-class admin action, and Genesys separates re-provision from true reboot in its own wording."),
  ("Hot desking is missing and is genuinely standard.",
   "Extension plus PIN at the handset, with an admin session timeout, appears in the same shape across Dialpad, RingCentral, Zoom and Webex. Genesys reaches the same end through its station model. Shift-based and shared-desk customers ask for this first."),
 ],
 "ahead": [
  "Provisioning is authenticated per device. Every config fetch needs the phone's MAC and its own 32-character secret over HTTPS, and the secret can be rotated. Dialpad serves from one shared address with no documented per-device credential, and published research showed a comparable zero-touch flow accepting any claimed MAC because there was no proof of ownership.",
  "The handset admin password is the customer's own and can be changed. Dialpad publishes a fixed company-wide default in its own help centre and states it cannot be changed.",
  "Registration state is the switch's live answer rather than an event that lags. Webex documents a five-minute delay before a phone shows as offline; ours is read at page load and now appears per phone on the person's ring list too.",
  "Bulk add of a whole delivery from a spreadsheet, with per-line rejection. Dialpad adds phones one at a time.",
  "The device list drives ringing, with a switch, a ring time and a drag order per phone. Dialpad has switches but one shared timer and no order; Genesys rings one station.",
  "Troubleshooting evidence is unusually good: every config fetch, every registration attempt and every ring is logged with the phone's own software and address. It is what found three real faults in one day.",
 ],
 "standard": [
  "MAC-first provisioning with a vendor redirect on top. Yealink, Poly, Grandstream, Cisco, Snom and Fanvil all run the same mechanism, and every platform read uses it. Activation codes sit on top of it rather than replacing it.",
  "Per-device SIP credentials, issued by the platform, never shared between phones. The only real difference between vendors is whether the admin is allowed to see them.",
  "A closed list of supported models, with support withdrawn or reduced for anything outside it. RingCentral drops firmware, presence, paging and intercom from a manually provisioned phone; Zoom requires approval for a generic device; 8x8 offers 'commercially reasonable effort'.",
  "Firmware managed by the platform, with admin choice inside limits, and no firmware at all for phones the platform does not provision.",
  "Hot desking as extension plus PIN at the handset, with an admin-set session timeout.",
  "Emergency address per device, because US law requires it rather than because anyone chose it.",
  "TLS for signalling and SRTP for media as the default, not an option.",
 ],
}'''
s = re.sub(r'SUMMARY = \{"headline": \[\], "ahead": \[\], "standard": \[\]\}', SUMMARY, s)
open("rows.py", "w").write(s)
print("unfilled:", missing)
