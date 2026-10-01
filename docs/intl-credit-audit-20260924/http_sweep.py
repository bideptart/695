# Sends the same dialplan requests to the plain (19101) and patched (19102) routers on 215 and compares bodies.
import sys, json, urllib.request, urllib.parse, itertools, concurrent.futures, time
EMERG = ["911", "+911", "9911", "9-911", "9 911", "1-911", "+1 911", "+1911", "00911", "011911", "112", "+112", "00112",
         "+44 999", "0044999", "+44999", "999", "000", "+61000", "0061000", "933", "911#", "*911", "1 1 2", "(911)", "9,911"]
SHORT = ["1000", "1001", "99999", "123456", "1234567", "+1234567", "+6834001", "+6901234", "00683 4001", "*97", "*71", "", "abc"]
INTL = ["+447700900123", "00447700900123", "011447700900123", "447700900123", "+44 7700 900123", "+44-7700-900123",
        "(0044) 7700 900123", "0044 7700-900-123", "9011447700900123", "90044 7700900123", "+919372123456", "919372123456",
        "\\919819279863", "919819279863#", "+91 98192 79863;", "+18765551234", "18765551234", "+33612345678",
        "+442071234567", "442071234567", "+3545551234", "3545551234", "+9607771234", "+5926001234", "+6797001234",
        "07700900123", "07911123456", "0612345678", "+491701234567", "004915112345678", "882123456789", "+88216123456"]
DOM = ["+16465551234", "16465551234", "6465551234", "(646) 555-1234", "1-646-555-1234", "+1 646 555 1234", "12125551234",
       "+14165551234", "9115551234", "16465550911"]
NUMBERS = EMERG + SHORT + INTL + DOM
COMPANIES = ["9000000", "9000001", "9000002", "9000003", "9000004", "9000005", "9000006", "9000007"]
KINDS = ["dialled", "transfer", "campaign_engine", "campaign_agent"]

def req(port, dest, dom, kind):
    p = {"Caller-Context": "default", "Hunt-Destination-Number": dest, "variable_user_name": "1000",
         "variable_domain_name": dom + ".mycountrymobile.com"}
    if kind == "transfer":
        p["Caller-Context"] = "xfer"
        p["variable_sip_h_X-Domain"] = dom + ".mycountrymobile.com"
    if kind == "campaign_engine":
        p["variable_forward_type"] = "CAMPAIGN"; p["variable_sip_h_X-CampaignUuid"] = "C1"
    if kind == "campaign_agent":
        p["variable_sip_h_X-CampaignUuid"] = "C1"
    data = urllib.parse.urlencode(p).encode()
    t = time.time()
    body = urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:%d/" % port, data=data), timeout=20).read()
    return body, time.time() - t

def run(label):
    cases = list(itertools.product(NUMBERS, COMPANIES, KINDS))
    same = diff = 0; refused = []; diffs = []
    for dest, dom, kind in cases:
        a, _ = req(19101, dest, dom, kind); b, _ = req(19102, dest, dom, kind)
        if a == b: same += 1
        else:
            diff += 1
            if b"INSUFFICIENT_INTL_CREDIT" in b: refused.append((dest, dom, kind))
            else: diffs.append((dest, dom, kind))
    print(json.dumps({"label": label, "cases": len(cases), "identical": same, "different": diff,
                      "refused": len(refused), "other_diffs": diffs[:20]}))
    return refused

if __name__ == "__main__":
    r = run(sys.argv[1])
    if len(sys.argv) > 2:
        json.dump(r, open(sys.argv[2], "w"))
