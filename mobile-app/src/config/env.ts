import {Platform} from 'react-native';

/* Matches the web console's own configuration so both clients talk to exactly
   the same platform. See docs/PLATFORM-MAP.md in the web repository: the API is
   the only public entry point; the switch is reached over SIP, not over HTTP. */
export const API_BASE_URL = 'https://api2.mycountrymobile.com';

/* The login API validates this against A / I / W / D — Android, iOS, Web, Desk
   phone — and REQUIRES it. It is what tells the platform which push service to
   use when this device has to be woken for a call. */
export const DEVICE_TYPE: 'A' | 'I' = Platform.OS === 'ios' ? 'I' : 'A';

export const SESSION_KEY = 'ucaas-public-token';
export const ORG_ID_KEY = 'org_uuid';
export const ORG_ID_HEADER = 'X-ORG-ID';

/* The web client registers as `{extension}_web`. A handset must use a
   different suffix or the two clients fight over one registration and whichever
   registered last silently steals every inbound call. Separate suffixes make
   them ring together instead, which is also what makes "move this call to my
   phone" possible without building anything extra. */
export const SIP_DEVICE_SUFFIX = '_mobile';

export const APP_VERSION = '0.1.0';
