# Kamailio API Endpoints

This document describes the REST API endpoints for managing Kamailio tiers and agents.

## Configuration

Add the following environment variable to enable Kamailio support:

```bash
KAMAILIO_DSN="user=kamailio password=kamailio host=localhost port=5432 dbname=kamailio sslmode=disable"
```

## Tier Endpoints

### Create a Tier
- **Endpoint**: `POST /kamailio/tiers`
- **Content-Type**: `application/json`
- **Request Body**:
```json
{
  "queue": "support_queue",
  "agent": "agent_001",
  "state": "Ready",
  "level": 1,
  "position": 1
}
```

**Response (201 Created)**:
```json
{
  "success": true,
  "data": {
    "id": 1,
    "queue": "support_queue",
    "agent": "agent_001",
    "state": "Ready",
    "level": 1,
    "position": 1
  }
}
```

### Update a Tier
- **Endpoint**: `PUT /kamailio/tiers/:id`
- **Content-Type**: `application/json`
- **Request Body** (all fields optional):
```json
{
  "queue": "support_queue",
  "agent": "agent_001",
  "state": "Away",
  "level": 2,
  "position": 2
}
```

**Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "id": 1,
    "queue": "support_queue",
    "agent": "agent_001",
    "state": "Away",
    "level": 2,
    "position": 2
  }
}
```

### Get a Tier
- **Endpoint**: `GET /kamailio/tiers/:id`

**Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "id": 1,
    "queue": "support_queue",
    "agent": "agent_001",
    "state": "Ready",
    "level": 1,
    "position": 1
  }
}
```

## Agent Endpoints

### Create an Agent
- **Endpoint**: `POST /kamailio/agents`
- **Content-Type**: `application/json`
- **Request Body**:
```json
{
  "uuid": "550e8400-e29b-41d4-a716-446655440000",
  "instance_id": "single_box",
  "queue_uuid": "650e8400-e29b-41d4-a716-446655440001",
  "name": "John Doe",
  "user_detail": {
    "email": "john@example.com",
    "phone": "+1234567890"
  },
  "type": "callback",
  "contact": "user/1001@default",
  "status": "On Break",
  "state": "Idle"
}
```

**Response (201 Created)**:
```json
{
  "success": true,
  "data": {
    "id": 1,
    "uuid": "550e8400-e29b-41d4-a716-446655440000",
    "instance_id": "single_box",
    "queue_uuid": "650e8400-e29b-41d4-a716-446655440001",
    "name": "John Doe",
    "user_detail": {
      "email": "john@example.com",
      "phone": "+1234567890"
    },
    "type": "callback",
    "contact": "user/1001@default",
    "status": "On Break",
    "state": "Idle"
  }
}
```

### Update an Agent
- **Endpoint**: `PUT /kamailio/agents/:id`
- **Content-Type**: `application/json`
- **Request Body** (all fields optional):
```json
{
  "name": "Jane Doe",
  "status": "Available",
  "state": "Active",
  "user_detail": {
    "email": "jane@example.com",
    "phone": "+1234567891"
  }
}
```

**Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "id": 1,
    "uuid": "550e8400-e29b-41d4-a716-446655440000",
    "instance_id": "single_box",
    "queue_uuid": "650e8400-e29b-41d4-a716-446655440001",
    "name": "Jane Doe",
    "user_detail": {
      "email": "jane@example.com",
      "phone": "+1234567891"
    },
    "type": "callback",
    "contact": "user/1001@default",
    "status": "Available",
    "state": "Active"
  }
}
```

### Get an Agent
- **Endpoint**: `GET /kamailio/agents/:id`

**Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "id": 1,
    "uuid": "550e8400-e29b-41d4-a716-446655440000",
    "instance_id": "single_box",
    "queue_uuid": "650e8400-e29b-41d4-a716-446655440001",
    "name": "John Doe",
    "user_detail": {
      "email": "john@example.com",
      "phone": "+1234567890"
    },
    "type": "callback",
    "contact": "user/1001@default",
    "status": "On Break",
    "state": "Idle"
  }
}
```

## Error Responses

### Bad Request (400)
```json
{
  "error": "Invalid request body",
  "details": "Field validation failed"
}
```

### Not Found (404)
```json
{
  "error": "Tier not found"
}
```
or
```json
{
  "error": "Agent not found"
}
```

### Internal Server Error (500)
```json
{
  "error": "Failed to create tier"
}
```

## Default Values

### Tier Defaults
- `state`: "Ready"
- `level`: 1
- `position`: 1

### Agent Defaults
- `instance_id`: "single_box"
- `type`: "callback"
- `contact`: "user/1001@default"
- `status`: "On Break"
- `state`: "Idle"

## Usage Examples

### cURL Examples

**Create a Tier**:
```bash
curl -X POST http://localhost:8003/kamailio/tiers \
  -H "Content-Type: application/json" \
  -d '{
    "queue": "support_queue",
    "agent": "agent_001",
    "state": "Ready",
    "level": 1,
    "position": 1
  }'
```

**Update a Tier**:
```bash
curl -X PUT http://localhost:8003/kamailio/tiers/1 \
  -H "Content-Type: application/json" \
  -d '{
    "state": "Away"
  }'
```

**Create an Agent**:
```bash
curl -X POST http://localhost:8003/kamailio/agents \
  -H "Content-Type: application/json" \
  -d '{
    "uuid": "550e8400-e29b-41d4-a716-446655440000",
    "name": "John Doe",
    "contact": "user/1001@default"
  }'
```

**Update an Agent**:
```bash
curl -X PUT http://localhost:8003/kamailio/agents/1 \
  -H "Content-Type: application/json" \
  -d '{
    "status": "Available",
    "state": "Active"
  }'
```

**Get an Agent**:
```bash
curl -X GET http://localhost:8003/kamailio/agents/1 \
  -H "Content-Type: application/json"
```
