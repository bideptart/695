# ucaas-configuration-manager
### Overview

`ucaas-configuration-manager` simple http server to generate FreeSWITCH XML

---

## Environment Variables
| Name | Description | Default Value |
| ------ | ------ | ------ |
| LOG_LEVEL | log level | INFO |
| MYSQL_DSN | MySQL DSN |  |
| HTTP_LISTEN_ADDR | http server address to listen on | localhost:9000 |
| TEMPLATES_DIRECTORY | path to templates folder | ./templates | 
# Datastore Configuration Guide

The FreeSWITCH Configuration Manager supports both MySQL and MongoDB as datastore backends. You can choose which one to use via environment variables.

## Environment Variables

### Common Configuration
```bash
# HTTP Server Configuration
HTTP_LISTEN_ADDR=localhost:9000
HTTP_EXTERNAL_ADDR=https://api.example.com
HTTP_MEDIA_ADDR=https://media.example.com

# Templates and Recording
TEMPLATES_DIRECTORY=./templates
RECORDING_PATH=/temp/raw

# Application Defaults
DEFAULT_VOICEMAIL_EXTENSION=*97
DEFAULT_TRUNK=

# Datastore Mode Selection
DATASTORE_MODE=mysql           # Options: "mysql" or "mongodb"
DATABASE_PREFIX=mcm            # Prefix for multi-tenant databases
BASE_DOMAIN=mycountrymobile.com # Base domain to strip from tenant domains
```

### MySQL Configuration
When using `DATASTORE_MODE=mysql`:

```bash
MYSQL_DSN=user:password@tcp(localhost:3306)/database_name?parseTime=true
```

### MongoDB Configuration
When using `DATASTORE_MODE=mongodb`:

```bash
MONGODB_URI=mongodb://username:password@localhost:27017
MONGODB_DATABASE=ucaas
```

## Usage Examples

### Using MySQL (Default)
```bash
export DATASTORE_MODE=mysql
export MYSQL_DSN=root:password@tcp(localhost:3306)/ucaas?parseTime=true
export DATABASE_PREFIX=mcm
export BASE_DOMAIN=mycountrymobile.com

./fs-configuration-manager
```

### Using MongoDB
```bash
export DATASTORE_MODE=mongodb
export MONGODB_URI=mongodb://admin:password@localhost:27017
export MONGODB_DATABASE=ucaas
export DATABASE_PREFIX=mcm
export BASE_DOMAIN=mycountrymobile.com

./fs-configuration-manager
```

## Multi-Tenant Database Architecture

Both datastores support multi-tenant architecture where each tenant/domain has its own database:

### Database Naming Convention
- **Format**: `{DATABASE_PREFIX}_{domain_without_base}`
- **Example**: For domain `company.mycountrymobile.com` with prefix `mcm`:
  - Database name: `mcm_company`

### MySQL Multi-Tenant
```sql
-- Databases are named: mcm_company1, mcm_company2, etc.
CREATE DATABASE mcm_company1;
CREATE DATABASE mcm_company2;

-- Tables in each database
USE mcm_company1;
CREATE TABLE ivrs (...);
CREATE TABLE queues (...);
```

### MongoDB Multi-Tenant
```javascript
// Databases are named: mcm_company1, mcm_company2, etc.
use mcm_company1

// Collections in each database
db.createCollection("ivrs")
db.createCollection("queues")
```

## Data Structures

### IVR Document/Table Structure
```json
{
  "uuid": "string",
  "name": "string",
  "created_by": "string",
  "direct_extension_call": boolean,
  "timeout": number,
  "max_timeouts": number,
  "max_failures": number,
  "settings": {
    "media": { ... }
  },
  "ivr_option": [ ... ],
  "generic_keys": { ... }
}
```

### Queue Document/Table Structure
```json
{
  "uuid": "string",
  "company_uuid": "string",
  "extension": "string",
  "domain": "string",
  "settings": {
    "media": {
      "waiting": {
        "enabled": boolean,
        "value": "string",
        "label": "string"
      }
    },
    "ring_strategy": {
      "value": "string",
      "max_wait_time": {
        "queue_timeout": number,
        "leave_room_if_no_agent": boolean
      }
    }
  }
}
```

## Switching Between Datastores

To switch between MySQL and MongoDB:

1. **Set the datastore mode**:
   ```bash
   export DATASTORE_MODE=mongodb  # or mysql
   ```

2. **Configure the appropriate connection string**:
   ```bash
   # For MongoDB
   export MONGODB_URI=mongodb://localhost:27017
   export MONGODB_DATABASE=ucaas
   
   # For MySQL
   export MYSQL_DSN=user:pass@tcp(localhost:3306)/dbname
   ```

3. **Restart the application**:
   ```bash
   ./fs-configuration-manager
   ```

## Migration Between Datastores

To migrate data from MySQL to MongoDB (or vice versa), you'll need to:

1. Export data from the source datastore
2. Transform the data to match the target schema
3. Import data into the target datastore

Example migration script structure:
```go
// Read from MySQL
mysqlDS, _ := mysql.New(mysqlDSN, logger)
ivr, _ := mysqlDS.IvrsLookup(uuid, domain)

// Write to MongoDB
mongoDB, _ := mongodb.New(mongoURI, dbName, logger, prefix, baseDomain)
// Insert IVR data into MongoDB collection
```

## Performance Considerations

### MySQL
- **Pros**: ACID compliance, mature ecosystem, complex queries
- **Cons**: Requires schema migrations, vertical scaling limitations
- **Best for**: Relational data, complex transactions

### MongoDB
- **Pros**: Flexible schema, horizontal scaling, JSON-native
- **Cons**: Eventual consistency (default), memory usage
- **Best for**: Document-based data, rapid development, scaling

## Troubleshooting

### MySQL Connection Issues
```bash
# Test MySQL connection
mysql -h localhost -u user -p database_name

# Check DSN format
MYSQL_DSN=user:password@tcp(host:port)/database?parseTime=true
```

### MongoDB Connection Issues
```bash
# Test MongoDB connection
mongosh "mongodb://localhost:27017"

# Check URI format
MONGODB_URI=mongodb://username:password@host:port/?authSource=admin
```

### Common Errors

**Error**: "could not setup MySQL datastore"
- **Solution**: Verify MYSQL_DSN is correctly formatted and database is accessible

**Error**: "could not setup MongoDB datastore"
- **Solution**: Verify MONGODB_URI is correct and MongoDB server is running

**Error**: "datastore mode not recognized"
- **Solution**: Ensure DATASTORE_MODE is set to either "mysql" or "mongodb"

## Docker Compose Example

```yaml
version: '3.8'

services:
  # MySQL version
  fs-config-mysql:
    image: fs-configuration-manager:latest
    environment:
      - DATASTORE_MODE=mysql
      - MYSQL_DSN=root:password@tcp(mysql:3306)/ucaas?parseTime=true
      - DATABASE_PREFIX=mcm
      - BASE_DOMAIN=mycountrymobile.com
    depends_on:
      - mysql
  
  # MongoDB version
  fs-config-mongodb:
    image: fs-configuration-manager:latest
    environment:
      - DATASTORE_MODE=mongodb
      - MONGODB_URI=mongodb://root:password@mongodb:27017
      - MONGODB_DATABASE=ucaas
      - DATABASE_PREFIX=mcm
      - BASE_DOMAIN=mycountrymobile.com
    depends_on:
      - mongodb
  
  mysql:
    image: mysql:8.0
    environment:
      - MYSQL_ROOT_PASSWORD=password
      - MYSQL_DATABASE=ucaas
  
  mongodb:
    image: mongo:7.0
    environment:
      - MONGO_INITDB_ROOT_USERNAME=root
      - MONGO_INITDB_ROOT_PASSWORD=password
```
