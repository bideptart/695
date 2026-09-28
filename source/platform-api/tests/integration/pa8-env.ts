// Lane PA-8 uses its own throwaway container, on its own port, so two lanes can
// run their suites at the same time without touching each other.
//
//   docker run -d --name pa-test-int -e MYSQL_ROOT_PASSWORD=... \
//     -p 127.0.0.1:33620:3306 mysql:8.0 --max-connections=200 --performance-schema=ON
//
// Never ucaas-mysql, never c12-rehearsal, never 104.194.8.181.
//
// This module must be imported BEFORE ./harness, which reads the environment at
// load time. TypeScript compiles to CommonJS here, so import order is the order
// the statements appear in.

if (process.env['PA_TEST_DB_PORT'] === undefined) process.env['PA_TEST_DB_PORT'] = '33620';
if (process.env['PA_TEST_CONTROL_DB'] === undefined) process.env['PA_TEST_CONTROL_DB'] = 'mcm_control_pa8';
if (process.env['PA_TEST_MAIN_DB'] === undefined) process.env['PA_TEST_MAIN_DB'] = 'mycountrymobile_db_pa8';
if (process.env['PA8_OBSERVER_HOST'] === undefined) {
  process.env['PA8_OBSERVER_HOST'] = '134.119.214.215 (215, throwaway container pa-test-int)';
}

export const PA8_CONTAINER = 'pa-test-int';
