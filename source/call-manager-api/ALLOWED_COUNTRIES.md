# Allowed Countries Configuration

## Overview

The system now supports configuring allowed destination countries for each company using a JSON array format. This allows fine-grained control over which countries can be called based on the company's plan.

## Database Schema

### MySQL

The `companies` table should have the following columns:
- `allow_country`: TEXT/JSON - Contains the JSON array of allowed countries
- `allow_country_flag`: VARCHAR - Optional flag field for additional metadata

Example SQL to update allowed countries:

```sql
UPDATE companies 
SET allow_country = '[
  {"country_name": "Canada", "country_prefix": "1", "country_code_iso2": "CA", "country_code_iso3": "CAN"},
  {"country_name": "India", "country_prefix": "91", "country_code_iso2": "IN", "country_code_iso3": "IND"},
  {"country_name": "United States", "country_prefix": "1", "country_code_iso2": "US", "country_code_iso3": "USA"}
]'
WHERE uuid = 'company-uuid-here';
```

### MongoDB

The `companies` collection should have documents with:
- `allow_country`: String - Contains the JSON array of allowed countries
- `allow_country_flag`: String - Optional flag field

Example MongoDB update:

```javascript
db.companies.updateOne(
  { uuid: "company-uuid-here" },
  { 
    $set: { 
      allow_country: '[{"country_name": "Canada", "country_prefix": "1", "country_code_iso2": "CA", "country_code_iso3": "CAN"}, {"country_name": "India", "country_prefix": "91", "country_code_iso2": "IN", "country_code_iso3": "IND"}, {"country_name": "United States", "country_prefix": "1", "country_code_iso2": "US", "country_code_iso3": "USA"}]'
    }
  }
);
```

## JSON Format

Each country object in the array should have the following fields:

```json
{
  "country_name": "Country Name",
  "country_prefix": "Dialing prefix (e.g., 1, 91, 44)",
  "country_code_iso2": "Two-letter ISO code (e.g., US, IN, GB)",
  "country_code_iso3": "Three-letter ISO code (e.g., USA, IND, GBR)"
}
```

## Examples

### Allow only North American countries:

```json
[
  {"country_name": "Canada", "country_prefix": "1", "country_code_iso2": "CA", "country_code_iso3": "CAN"},
  {"country_name": "United States", "country_prefix": "1", "country_code_iso2": "US", "country_code_iso3": "USA"}
]
```

### Allow multiple international countries:

```json
[
  {"country_name": "United States", "country_prefix": "1", "country_code_iso2": "US", "country_code_iso3": "USA"},
  {"country_name": "United Kingdom", "country_prefix": "44", "country_code_iso2": "GB", "country_code_iso3": "GBR"},
  {"country_name": "India", "country_prefix": "91", "country_code_iso2": "IN", "country_code_iso3": "IND"},
  {"country_name": "Australia", "country_prefix": "61", "country_code_iso2": "AU", "country_code_iso3": "AUS"}
]
```

## How It Works

When a call is attempted, the system:

1. Fetches the plan and company data
2. Retrieves the `allow_country` JSON array from the company record
3. Looks up the rate for the destination number
4. Validates the destination using two methods:
   - **Prefix Match**: Checks if the phone number starts with any allowed country prefix
   - **ISO Code Match**: Checks if the rate card's alpha2 code matches any allowed country's ISO2 code

5. If either match succeeds, the call is allowed; otherwise, it's rejected with `INVALID_DESTINATION`

## Call Flow Example

### Example 1: Calling India
- Number: `+919876543210`
- Allowed countries: `[..., {"country_name": "India", "country_prefix": "91", "country_code_iso2": "IN", ...}]`
- Result: ✅ **ALLOWED** (prefix `91` matches)

### Example 2: Calling UK (Not Allowed)
- Number: `+442071234567`
- Allowed countries: `[{"country_name": "United States", "country_prefix": "1", ...}]`
- Result: ❌ **REJECTED** - Returns `INVALID_DESTINATION`

### Example 3: ISO Code Match
- Number: `+16175551234`
- Rate Card Alpha2 Code: `US`
- Allowed countries: `[{"country_name": "United States", "country_code_iso2": "US", ...}]`
- Result: ✅ **ALLOWED** (ISO2 code `US` matches)

## Backward Compatibility

The system maintains backward compatibility with legacy regex patterns. If the `allow_country` field is not a valid JSON array, it falls back to treating it as a regex pattern.

## Notes

- Country prefixes can be shared (e.g., both US and Canada use `1`)
- The system will match if **any** allowed country matches the destination
- Both prefix matching and ISO code matching are performed for maximum flexibility
- Empty `allow_country` field will reject all destinations
