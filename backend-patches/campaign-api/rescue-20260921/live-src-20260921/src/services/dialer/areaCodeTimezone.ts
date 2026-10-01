{
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.leadWindow = exports.zoneForNumber = exports.CALLING_WINDOW_END_HOUR = exports.CALLING_WINDOW_START_HOUR = exports.AREA_CODE_ZONES = void 0;
/**
 * Where a North American number probably is, from its area code.
 *
 * The dialer must not ring a person before 8 am or after 9 pm *their* time,
 * whatever the campaign's own timezone says. Leads carry a phone number and
 * nothing else, so the area code is the only clue. That is what every dialer
 * does; a lead whose area code is unknown, or outside North America, falls
 * back to the campaign's timezone rather than being skipped.
 *
 * Area codes that straddle two zones are mapped to the zone where most of
 * the population is, and the window is applied with a one-hour safety margin
 * on each side (9 am to 8 pm) for those, so a split zone cannot produce a
 * call at 7 am.
 */
const moment_timezone_1 = __importDefault(__webpack_require__(/*! moment-timezone */ "moment-timezone"));
const ET = "America/New_York";
const CT = "America/Chicago";
const MT = "America/Denver";
const AZ = "America/Phoenix";
const PT = "America/Los_Angeles";
const AK = "America/Anchorage";
const HI = "Pacific/Honolulu";
const AT = "America/Halifax";
const NT = "America/St_Johns";
const PR = "America/Puerto_Rico";
const z = (tz, split = false) => ({ tz, split });
/** NANP area code -> zone. US and Canada; territories as listed. */
exports.AREA_CODE_ZONES = {
    // Eastern
    "201": z(ET), "202": z(ET), "203": z(ET), "207": z(ET), "212": z(ET), "215": z(ET), "216": z(ET), "223": z(ET),
    "227": z(ET), "229": z(ET), "231": z(ET), "232": z(ET), "234": z(ET), "239": z(ET), "240": z(ET), "248": z(ET),
    "267": z(ET), "269": z(ET), "272": z(ET), "276": z(ET), "279": z(ET), "301": z(ET), "302": z(ET), "304": z(ET),
    "305": z(ET), "313": z(ET), "315": z(ET), "317": z(ET), "321": z(ET), "326": z(ET), "329": z(ET), "330": z(ET),
    "332": z(ET), "336": z(ET), "339": z(ET), "340": z(AT), "341": z(PT), "343": z(ET), "345": z(ET), "347": z(ET),
    "351": z(ET), "352": z(ET), "365": z(ET), "367": z(ET), "380": z(ET), "386": z(ET), "401": z(ET), "404": z(ET),
    "407": z(ET), "410": z(ET), "412": z(ET), "413": z(ET), "416": z(ET), "419": z(ET), "434": z(ET), "437": z(ET),
    "440": z(ET), "443": z(ET), "445": z(ET), "448": z(ET), "470": z(ET), "475": z(ET), "478": z(ET), "484": z(ET),
    "502": z(ET), "508": z(ET), "513": z(ET), "514": z(ET), "516": z(ET), "517": z(ET), "518": z(ET), "519": z(ET),
    "540": z(ET), "548": z(ET), "551": z(ET), "561": z(ET), "567": z(ET), "570": z(ET), "571": z(ET), "581": z(ET),
    "585": z(ET), "586": z(ET), "603": z(ET), "607": z(ET), "609": z(ET), "610": z(ET), "613": z(ET), "614": z(ET),
    "616": z(ET), "617": z(ET), "631": z(ET), "640": z(ET), "645": z(ET), "646": z(ET), "647": z(ET), "656": z(ET),
    "667": z(ET), "678": z(ET), "680": z(ET), "681": z(ET), "689": z(ET), "703": z(ET), "704": z(ET), "705": z(ET),
    "706": z(ET), "716": z(ET), "717": z(ET), "718": z(ET), "724": z(ET), "726": z(CT), "727": z(ET), "732": z(ET),
    "734": z(ET), "740": z(ET), "742": z(ET), "743": z(ET), "753": z(ET), "754": z(ET), "757": z(ET), "762": z(ET),
    "770": z(ET), "772": z(ET), "774": z(ET), "781": z(ET), "786": z(ET), "802": z(ET), "803": z(ET), "804": z(ET),
    "807": z(ET, true), "810": z(ET), "813": z(ET), "814": z(ET), "819": z(ET), "826": z(ET), "828": z(ET), "838": z(ET),
    "839": z(ET), "843": z(ET), "845": z(ET), "848": z(ET), "854": z(ET), "856": z(ET), "857": z(ET), "859": z(ET),
    "860": z(ET), "862": z(ET), "863": z(ET), "864": z(ET), "873": z(ET), "878": z(ET), "902": z(AT), "904": z(ET),
    "905": z(ET), "906": z(ET, true), "908": z(ET), "910": z(ET), "912": z(ET), "914": z(ET), "917": z(ET), "919": z(ET),
    "929": z(ET), "931": z(CT), "934": z(ET), "937": z(ET), "941": z(ET), "947": z(ET), "954": z(ET), "959": z(ET),
    "970": z(MT), "973": z(ET), "978": z(ET), "980": z(ET), "984": z(ET), "989": z(ET),
    // Central
    "205": z(CT), "210": z(CT), "214": z(CT), "217": z(CT), "218": z(CT), "219": z(CT), "224": z(CT), "225": z(CT),
    "228": z(CT), "251": z(CT), "254": z(CT), "256": z(CT), "260": z(ET), "262": z(CT), "270": z(CT), "281": z(CT),
    "283": z(ET), "306": z(CT), "308": z(CT, true), "309": z(CT), "312": z(CT), "314": z(CT), "316": z(CT), "318": z(CT),
    "319": z(CT), "320": z(CT), "325": z(CT), "331": z(CT), "334": z(CT), "337": z(CT), "346": z(CT), "361": z(CT),
    "364": z(CT), "382": z(CT), "402": z(CT), "405": z(CT), "409": z(CT), "414": z(CT), "417": z(CT), "430": z(CT),
    "431": z(CT), "432": z(CT, true), "469": z(CT), "479": z(CT), "501": z(CT), "504": z(CT), "507": z(CT), "512": z(CT),
    "515": z(CT), "531": z(CT), "534": z(CT), "539": z(CT), "563": z(CT), "573": z(CT), "574": z(ET), "580": z(CT),
    "601": z(CT), "605": z(CT, true), "606": z(ET), "608": z(CT), "612": z(CT), "615": z(CT), "618": z(CT), "620": z(CT),
    "630": z(CT), "636": z(CT), "641": z(CT), "651": z(CT), "660": z(CT), "662": z(CT), "659": z(CT), "682": z(CT),
    "701": z(CT, true), "708": z(CT), "712": z(CT), "713": z(CT), "715": z(CT), "731": z(CT), "737": z(CT), "763": z(CT),
    "769": z(CT), "773": z(CT), "779": z(CT), "785": z(CT, true), "806": z(CT), "812": z(ET, true), "815": z(CT),
    "816": z(CT), "817": z(CT), "830": z(CT), "832": z(CT), "847": z(CT), "850": z(CT, true), "870": z(CT), "872": z(CT),
    "901": z(CT), "903": z(CT), "913": z(CT), "915": z(MT), "918": z(CT), "920": z(CT), "936": z(CT), "938": z(CT),
    "940": z(CT), "945": z(CT), "952": z(CT), "956": z(CT), "972": z(CT), "979": z(CT), "985": z(CT),
    // Mountain
    "208": z(MT, true), "303": z(MT), "307": z(MT), "385": z(MT), "406": z(MT), "435": z(MT), "505": z(MT), "575": z(MT),
    "587": z(MT), "719": z(MT), "720": z(MT), "780": z(MT), "801": z(MT), "825": z(MT), "986": z(MT, true),
    "403": z(MT), "236": z(PT), "250": z(PT, true), "604": z(PT), "672": z(PT), "778": z(PT),
    // Arizona (no daylight saving)
    "480": z(AZ), "520": z(AZ), "602": z(AZ), "623": z(AZ), "928": z(AZ),
    // Pacific
    "209": z(PT), "213": z(PT), "253": z(PT), "310": z(PT), "323": z(PT), "360": z(PT), "408": z(PT),
    "415": z(PT), "424": z(PT), "442": z(PT), "458": z(PT), "503": z(PT), "509": z(PT), "510": z(PT), "530": z(PT),
    "559": z(PT), "562": z(PT), "619": z(PT), "626": z(PT), "628": z(PT), "650": z(PT), "657": z(PT), "661": z(PT),
    "669": z(PT), "702": z(PT), "707": z(PT), "714": z(PT), "725": z(PT), "747": z(PT), "760": z(PT), "775": z(PT),
    "805": z(PT), "818": z(PT), "820": z(PT), "831": z(PT), "840": z(PT), "858": z(PT), "909": z(PT), "916": z(PT),
    "925": z(PT), "949": z(PT), "951": z(PT), "971": z(PT),
    // Alaska, Hawaii, Atlantic, Newfoundland, Caribbean
    "907": z(AK), "808": z(HI), "506": z(AT), "709": z(NT), "782": z(AT), "787": z(PR), "939": z(PR), "868": z(PR),
    "876": z(PR), "246": z(PR), "264": z(PR), "268": z(PR), "284": z(PR), "473": z(PR), "649": z(ET), "658": z(PR),
    "664": z(PR), "721": z(PR), "758": z(PR), "767": z(PR), "784": z(PR), "809": z(PR), "829": z(PR), "849": z(PR),
    "869": z(PR),
    // Northern Canada
    "867": z(MT, true),
};
exports.CALLING_WINDOW_START_HOUR = 8;
exports.CALLING_WINDOW_END_HOUR = 21;
/** The zone a number is probably in; null when it is not a North American number we know. */
function zoneForNumber(phone) {
    const digits = String(phone ?? "").replace(/\D/g, "");
    if (!digits)
        return null;
    let national = digits;
    if (digits.length === 11 && digits.startsWith("1"))
        national = digits.slice(1);
    if (national.length !== 10)
        return null;
    return exports.AREA_CODE_ZONES[national.slice(0, 3)] ?? null;
}
exports.zoneForNumber = zoneForNumber;
/**
 * May this number be rung right now? 8 am to 9 pm in the number's own zone
 * (9 am to 8 pm where the area code straddles two zones). Unknown zones use
 * the fallback, normally the campaign's timezone.
 */
function leadWindow(phone, fallbackTimezone, nowUtc = new Date()) {
    const zone = zoneForNumber(phone);
    const timezone = zone?.tz || fallbackTimezone || "UTC";
    const margin = zone?.split ? 1 : 0;
    const startHour = exports.CALLING_WINDOW_START_HOUR + margin;
    const endHour = exports.CALLING_WINDOW_END_HOUR - margin;
    const local = moment_timezone_1.default.utc(nowUtc).tz(timezone);
    const hour = local.hour() + local.minute() / 60;
    if (hour >= startHour && hour < endHour) {
        return { open: true, timezone, localHour: local.hour(), nextOpenAt: null, reason: "" };
    }
    const next = local.clone().hour(startHour).minute(0).second(0).millisecond(0);
    if (hour >= endHour)
        next.add(1, "day");
    return {
        open: false,
        timezone,
        localHour: local.hour(),
        nextOpenAt: next.toDate(),
        reason: `It is ${local.format("h:mm a")} for this number (${timezone}); calls are allowed ${startHour}:00-${endHour}:00.`,
    };
}
exports.leadWindow = leadWindow;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/services/dialer/areaCodeTimezone.ts?
}