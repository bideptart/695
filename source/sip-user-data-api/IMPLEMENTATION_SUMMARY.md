# Database Support Implementation Summary

## Changes Made

Your SIP User Data API now supports both **MySQL** and **MongoDB** databases with runtime selection via environment variables.

## Files Created/Modified

### 1. Configuration (`internal/config/config.go`)
- Added `DATABASE_TYPE` environment variable (defaults to "mysql")
- Added MongoDB configuration: `MONGODB_URI` and `MONGODB_DATABASE`
- Maintains backward compatibility with existing MySQL configuration

### 2. MongoDB Implementation
**New files created:**
- `internal/datastore/mongodb/mongodb.go` - MongoDB connection and lifecycle management
- `internal/datastore/mongodb/sipuserdata.go` - SIP user data queries using MongoDB aggregation pipeline

### 3. Main Application (`main.go`)
- Updated to support database type selection
- Creates appropriate datastore based on `DATABASE_TYPE` configuration
- Provides clear logging about which database is being used

### 4. Dependencies (`go.mod`)
- Added `go.mongodb.org/mongo-driver v1.13.1`

### 5. Documentation (`DATABASE_CONFIG.md`)
- Comprehensive guide for configuring both databases
- Environment variable reference
- Usage examples for both MySQL and MongoDB
- Database schema requirements

## Usage

### For MySQL (Default):
```bash
export DATABASE_TYPE=mysql
export MYSQL_DSN="user:password@tcp(localhost:3306)/database"
./sip-user-data-api
```

### For MongoDB:
```bash
export DATABASE_TYPE=mongodb
export MONGODB_URI="mongodb://user:password@localhost:27017"
export MONGODB_DATABASE="sipuserdata"
./sip-user-data-api
```

## Implementation Details

### MongoDB Implementation Features:
- Connection pooling with 10-second timeout
- Automatic connection health check (ping)
- Graceful shutdown with proper disconnection
- Aggregation pipeline for joining users and companies collections
- Same business logic as MySQL (jigasi user, extension cleanup)
- Proper error handling with MongoDB-specific error types

### Database Schema:
Both implementations expect the same logical structure:
- Users collection/table: `uuid`, `extension`, `password`, `company_uuid`
- Companies collection/table: `uuid`, `db_name`

## Next Steps

1. **Install MongoDB Driver Dependencies:**
   ```bash
   go get go.mongodb.org/mongo-driver/mongo go.mongodb.org/mongo-driver/bson
   ```
   
   Note: You may need to configure SSH keys for Bitbucket access first.

2. **Build the Application:**
   ```bash
   go build -o sip-user-data-api
   ```

3. **Test with MySQL:**
   ```bash
   DATABASE_TYPE=mysql ./sip-user-data-api
   ```

4. **Test with MongoDB:**
   ```bash
   DATABASE_TYPE=mongodb ./sip-user-data-api
   ```

## Backward Compatibility

The implementation maintains full backward compatibility:
- Default database type is `mysql`
- Existing MySQL configuration continues to work without changes
- No changes to the datastore interface
- No changes to HTTP server or NATS integration

## Error Handling

The application will:
- Log which database type is being used on startup
- Fail fast with clear error messages if database connection fails
- Validate database type (only "mysql" and "mongodb" are supported)
- Handle database-specific error types appropriately

## Future Enhancements

Consider these optional improvements:
- Connection pooling configuration for both databases
- Database health check endpoints
- Metrics for database query performance
- Support for database migrations/schema setup
- Additional database types (PostgreSQL, etc.)
