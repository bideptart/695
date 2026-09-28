# ucaas-directory-manager
### Overview

`ucaas-directory-manager` simple http server to generate FreeSWITCH XML

This project supports both **MySQL** and **MongoDB** as the datastore backend with the same logic.

---

### Environment Variables
| Name | Description | Default Value |
| ------ | ------ | ------ |
| LOG_LEVEL | log level | INFO |
| DATASTORE_MODE | Database type: `mysql` or `mongodb` | mysql |
| MYSQL_DSN | MySQL DSN (used when DATASTORE_MODE=mysql) | ucaasuser:dugE.]qR]FX4qD9[@tcp(10.40.0.5:3306)/admin |
| MONGODB_URI | MongoDB connection URI (used when DATASTORE_MODE=mongodb) | mongodb://localhost:27017 |
| MONGODB_DATABASE | MongoDB database name (used when DATASTORE_MODE=mongodb) | admin |
| HTTP_LISTEN_ADDR | http server address to listen on | localhost:9001 |
| TEMPLATES_DIRECTORY | path to templates folder | ./templates |

---

### Database Support

#### MySQL
To use MySQL as the datastore:
```bash
export DATASTORE_MODE=mysql
export MYSQL_DSN="user:password@tcp(host:port)/database"
```

#### MongoDB
To use MongoDB as the datastore:
```bash
export DATASTORE_MODE=mongodb
export MONGODB_URI="mongodb://user:password@host:port"
export MONGODB_DATABASE="database_name"
```

Both implementations support the same features:
- User lookup with suffix removal (`_web`, `_hw`)
- User group lookup
- WebRTC detection based on user type
- Same FreeSWITCH XML generation logic

---

### Data Model

#### MongoDB Collections
- `companies`: Contains company information with `uuid` and `db_name` fields
- `users`: Contains user information with fields:
  - `extension`: User extension number
  - `uuid`: Unique user identifier
  - `first_name`, `last_name`: User name
  - `caller_id`: Caller ID
  - `company_uuid`: Reference to company

#### MySQL Tables
- Similar schema matching the existing MySQL implementation

