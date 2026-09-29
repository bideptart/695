"use strict";
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`CREATE TABLE IF NOT EXISTS ai_quality_evaluations (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, company_uuid VARCHAR(36) NOT NULL,
      call_uuid VARCHAR(64) NOT NULL, agent_uuid VARCHAR(36) NULL,
      agent_name VARCHAR(160) NULL, issue_resolved TINYINT(1) NULL,
      policy_adherence TINYINT(1) NULL, factual_consistency TINYINT(1) NULL,
      escalation_needed TINYINT(1) NULL, sentiment VARCHAR(16) NULL,
      predicted_csat DECIMAL(4,2) NULL, tags TEXT NULL, confidence DECIMAL(5,4) NULL,
      provider_model VARCHAR(80) NULL, evaluated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id), UNIQUE KEY ai_quality_company_call (company_uuid, call_uuid),
      KEY ai_quality_company_date (company_uuid, evaluated_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  },
  async down(queryInterface) { await queryInterface.dropTable("ai_quality_evaluations"); },
};
