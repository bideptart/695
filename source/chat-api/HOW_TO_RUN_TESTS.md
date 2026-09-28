# How to Run Security Tests

## Setup (One-time)

1. **Install test dependencies:**
   ```bash
   npm install
   ```
   
   This will install all dependencies including:
   - `jest` - Test framework
   - `@types/jest` - TypeScript types for Jest
   - `@types/supertest` - TypeScript types for Supertest
   - `ts-jest` - TypeScript preprocessor for Jest
   - `supertest` - HTTP assertion library

2. **Verify installation:**
   ```bash
   npm list jest supertest
   ```

## Running Tests

### Run All Tests
```bash
npm test
```

### Run Only Security Tests
```bash
npm run test:security
```

### Run Tests in Watch Mode (auto-rerun on changes)
```bash
npm run test:watch
```

### Run Tests with Coverage Report
```bash
npm run test:coverage
```

This will generate:
- Coverage report in terminal
- HTML coverage report in `coverage/` directory
- LCOV report for CI/CD integration

### Run Specific Test File
```bash
npx jest src/tests/security.test.ts
```

### Run Specific Test Suite
```bash
npx jest src/tests/security.test.ts -t "SQL Injection"
```

### Run Tests Silently (minimal output)
```bash
npm run test:silent
```

## What the Tests Verify

The security tests verify that:

1. **SQL Injection Prevention** - 16+ attack patterns are blocked (using syntax-based detection)
2. **XSS Prevention** - 12+ attack patterns are blocked  
3. **Command Injection Prevention** - 11+ attack patterns are blocked (using pattern-based detection)
4. **Buffer Overflow** - Large inputs are handled safely
5. **Edge Cases** - Null, empty strings, nested objects
6. **Dynamic Detection** - Currency values, parentheses, and business names are automatically handled

## Expected Output

When tests pass, you'll see:
```
PASS  src/tests/security.test.ts
  Input Sanitization and Validation
    SQL Injection Prevention
      ✓ should block SQL injection: '; DROP TABLE users; --
      ✓ should block SQL injection: ' OR '1'='1
      ...
    XSS Prevention
      ✓ should block XSS: <script>alert('XSS')</script>
      ...
    Command Injection Prevention
      ✓ should block command injection: ; ls -la
      ...
    Buffer Overflow Prevention
      ✓ should handle large input without crashing
      ...
    Input Sanitization
      ✓ should sanitize normal input without blocking
      ...
    Array and Object Input
      ✓ should validate nested objects
      ...
    Edge Cases
      ✓ should handle null values
      ...

Test Suites: 1 passed, 1 total
Tests:       59 passed, 59 total
Snapshots:   0 total
Time:        2.345 s
```

## Test Coverage

After running `npm run test:coverage`, you can view the HTML coverage report:
```bash
# Open in browser (Windows)
start coverage/lcov-report/index.html

# Open in browser (Mac/Linux)
open coverage/lcov-report/index.html
```

## Troubleshooting

### Error: Cannot find module '@jest/globals'
- Run: `npm install --save-dev @types/jest jest`

### Error: Cannot find module 'supertest'
- Run: `npm install --save-dev supertest @types/supertest`

### TypeScript errors
- Ensure `ts-jest` is installed: `npm install --save-dev ts-jest`
- Check `tsconfig.json` has proper paths configuration
- Verify `jest.config.js` exists and is properly configured

### Tests fail with "Cannot find module"
- Check that `moduleNameMapper` in `jest.config.js` matches your `tsconfig.json` paths
- Verify path aliases are correctly configured

### Tests fail with "SecurityLogger" errors
- Ensure the `logs/` directory exists or can be created
- Check file permissions for log directory

### Tests timeout
- Increase timeout in `jest.config.js`:
  ```javascript
  testTimeout: 30000, // 30 seconds
  ```

## Test Configuration

The test configuration is in `jest.config.js`:
- Uses `ts-jest` for TypeScript support
- Maps path aliases (`@/*`, `@config`, etc.)
- Excludes test files from coverage
- Sets test timeout to 10 seconds

## Continuous Integration

For CI/CD pipelines, use:
```bash
# Run tests with coverage
npm run test:coverage

# Run tests silently (for CI)
npm run test:silent
```

## Security Logs During Testing

When tests run, security logs are written to:
- `logs/security-YYYY-MM-DD.log`

Note: In test mode, console output from SecurityLogger is suppressed, but file logging still works.

## Additional Resources

- See `SECURITY.md` for security implementation details
- See `SECURITY_TEST_RESULTS.md` for test results
- See `SECURITY_AUDIT_REPORT.md` for audit findings

