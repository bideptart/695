# Database Configuration

This API supports both MySQL and MongoDB databases. You can choose which database to use by setting the `DATABASE_TYPE` environment variable.

## Environment Variables

### Common Configuration
- `DATABASE_TYPE` - Database type to use (`mysql` or `mongodb`). Default: `mysql`
- `HTTP_LISTEN_ADDR` - HTTP server listen address. Default: `:8081`
- `NATS_NAME` - NATS client name. Default: `sip-user-data-api`
- `NATS_URL` - NATS server URL. Default: `127.0.0.1:4222`
- `NATS_SIP_USER_DATA_SUBJECT` - NATS subject for SIP user data. Default: `sipuserdata`

### MySQL Configuration
Required when `DATABASE_TYPE=mysql`:
- `MYSQL_DSN` - MySQL Data Source Name
  - Example: `user:password@tcp(localhost:3306)/database`

### MongoDB Configuration
Required when `DATABASE_TYPE=mongodb`:
- `MONGODB_URI` - MongoDB connection URI. Default: `mongodb://localhost:27017`
  - Example: `mongodb://user:password@localhost:27017`
  - Example with options: `mongodb://user:password@localhost:27017/?authSource=admin`
- `MONGODB_DATABASE` - MongoDB database name. Default: `sipuserdata`

## Usage Examples

### Using MySQL
```bash
export DATABASE_TYPE=mysql
export MYSQL_DSN="user:password@tcp(localhost:3306)/mydatabase"
./sip-user-data-api
```

### Using MongoDB
```bash
export DATABASE_TYPE=mongodb
export MONGODB_URI="mongodb://user:password@localhost:27017"
export MONGODB_DATABASE="sipuserdata"
./sip-user-data-api
```

## Database Schema

### MySQL
The MySQL implementation expects the following schema:
- `users` table with columns: `uuid`, `extension`, `password`, `company_uuid`
- `companies` table with columns: `uuid`, `db_name`

### MongoDB
The MongoDB implementation expects the following collections:
- `users` collection with fields: `uuid`, `extension`, `password`, `company_uuid`
- `companies` collection with fields: `uuid`, `db_name`

The MongoDB implementation uses aggregation pipelines to join data between users and companies collections.

## Installing Dependencies

Add the MongoDB driver to your project:
```bash
go get go.mongodb.org/mongo-driver/mongo
go get go.mongodb.org/mongo-driver/bson
```

The MySQL driver should already be installed:
```bash
go get github.com/go-sql-driver/mysql
```
