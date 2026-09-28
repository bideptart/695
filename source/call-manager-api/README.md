# README #

SIP User Data API

## Configuration

The API supports both MySQL and MongoDB as the datastore backend.

### Using MySQL

```sh
DATASTORE_MODE="mysql" MYSQL_DSN="user:pass@tcp(127.0.0.1:3306)/dbname" go run .
```

### Using MongoDB

```sh
DATASTORE_MODE="mongodb" MONGODB_URI="mongodb://localhost:27017" MONGODB_DATABASE="dbname" go run .
```

### Environment Variables

- `DATASTORE_MODE`: Set to either `mysql` or `mongodb` (default: `mysql`)
- `MYSQL_DSN`: MySQL connection string (required when using MySQL)
- `MONGODB_URI`: MongoDB connection URI (required when using MongoDB)
- `MONGODB_DATABASE`: MongoDB database name (required when using MongoDB)
- `HTTP_LISTEN_ADDR`: HTTP server listen address
- `DB_DATA_DIRECTORY`: BadgerDB data directory (default: `./tmp`)
- `NATS_NAME`: NATS client name (default: `call-manager-api`)
- `NATS_URL`: NATS server URL
- `NATS_RATE_DATA_SUBJECT`: NATS subject for rate data (default: `rate.lookup`)

## Error Codes

```sh
StatusNotAcceptable="Rate or Routes not available"
StatusInternalServerError="Cannot process response"
```
INVALID_DESTINATION: Destination is not allowed in Plan
NO_RATE: Rate could not be found
IN_ACTIVE_DESTINATION: Prefix is not active
LOW_BALANCE: Low Balance
UNKNOWN_ERR: Unknown Error
