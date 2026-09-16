/* Fax coverage is two separate facts that were previously one.

   is_covered  - what the carrier can actually deliver. Machine-maintained by
                 fax-coverage-refresh.js. Never edit by hand.
   is_enabled  - what we choose to sell. Human-maintained in super-admin.

   A country/type is offered only when both are true. The old arrangement read
   availability out of did_countries_package_cost, which is a PRICE list and
   knows nothing about carrier stock, so a third of the menu was unfillable. */

CREATE TABLE IF NOT EXISTS fax_number_coverage (
  id                INT AUTO_INCREMENT PRIMARY KEY,
  country_code_iso2 VARCHAR(2)  NOT NULL,
  number_type       ENUM('local','toll_free') NOT NULL,
  is_covered        TINYINT(1)  NOT NULL DEFAULT 0,
  is_enabled        TINYINT(1)  NOT NULL DEFAULT 0,
  sample_count      INT         NOT NULL DEFAULT 0,
  last_error        VARCHAR(255)     NULL,
  checked_at        TIMESTAMP        NULL,
  created_at        TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP
                                ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_fax_coverage_country_type (country_code_iso2, number_type),
  KEY idx_fax_coverage_sellable (is_enabled, is_covered)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

/* One row per country/type we currently list. is_covered starts 0 and the
   refresher fills it in; nothing is sellable until the carrier has been asked. */
INSERT IGNORE INTO fax_number_coverage (country_code_iso2, number_type, is_enabled)
SELECT c.country_code_iso2, t.number_type, 0
FROM did_countries_package_cost c
CROSS JOIN (SELECT 'local' AS number_type UNION ALL SELECT 'toll_free') t
WHERE c.status = 1 AND c.country_code_iso2 IS NOT NULL AND c.country_code_iso2 <> '';

/* We sell fax in the United States and nowhere else for now. Every number this
   company has ever sold is American and no customer uses fax yet, so a narrow,
   provably-working shelf beats a wide broken one. Widening later is one UPDATE. */
UPDATE fax_number_coverage SET is_enabled = 1 WHERE country_code_iso2 = 'US';
