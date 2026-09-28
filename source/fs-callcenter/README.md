# fs-callcenter

FreeSWITCH Callcenter Management Service

## Overview

fs-callcenter is a Go-based service that implements callcenter functionality for FreeSWITCH, replacing the built-in callcenter with application-level routing and management.

## Features

- Queue member tracking (waiting, offered, bridged, completed, abandoned)
- Agent status and state management
- Tier-based call routing with priority levels
- Real-time queue statistics
- NATS event-driven architecture
- MongoDB datastore integration
- RESTful API for queue and member management

## Configuration

Set environment variables:

```bash
MONGODB_URI=mongodb_uri
authSource=mycountrymobile
MONGODB_DATABASE=mycountrymobile
HTTP_LISTEN_ADDR=:8080
NATS_URL=nats://localhost:4222
```

## Building

```bash
make deps
make build
make run
```

## API Endpoints

### Queue & Member Management

- `GET /api/callcenter/queues/:queue/depth` - Get queue depth
- `GET /api/callcenter/queues/:queue/members` - List waiting members
- `GET /api/callcenter/queues/:queue/agents` - Get available agents for queue
  - Returns agent objects with `{name, contact}` fields
  - Filters agents by: Status="Available" AND State in (Idle, Ready, Waiting)
  - Used by Lua script for routing decisions
- `GET /api/callcenter/members/:uuid` - Get member details
- `GET /api/callcenter/agents/:name` - Get agent details
- `PUT /api/callcenter/agents/:name/status` - Update agent status
- `GET /health` - Health check

### GetQueueAgents Endpoint Details

**Request:**

```
GET /api/callcenter/queues/{queue_uuid}/agents
```

**Response:**

```json
{
  "queue": "699469439a1b642cf770b14b",
  "agents": [
    {
      "name": "9527@xxxxxxxxxx.mycountrymobile.com",
      "contact": "user/9527_web@xxxxxxxxxx.mycountrymobile.com"
    },
    {
      "name": "9528@xxxxxxxxxx.mycountrymobile.com",
      "contact": "user/9528_web@xxxxxxxxxx.mycountrymobile.com"
    }
  ]
}
```

**Agent Object Fields:**

- `name`: Agent identifier (SIP user@domain format)
- `contact`: Full contact URI for bridging (user/endpoint@domain format)

## Custom Events Published by Lua (callcenter::queue)

The Lua script `callcenter-queue.lua` publishes custom FreeSWITCH events under the `callcenter::queue` event subclass. These events are captured by ESL-Manager and published to NATS for system-wide event distribution.

### Event Types & Payload

All events include these base fields:

- `Event-Subclass`: `callcenter::queue`
- `callcenter_event_type`: Event type identifier
- `queue`: Queue UUID
- `member_uuid`: Caller UUID
- `caller_number`: Caller phone number
- `caller_name`: Caller name

#### 1. member-queue-start

**Trigger:** When a call arrives at the queue  
**Strategy:** N/A  
**Payload:**

```json
{
  "callcenter_event_type": "member-queue-start",
  "queue": "699469439a1b642cf770b14b",
  "member_uuid": "52e4a8f8-abc1-4a2f-a8d2-1234567890ab",
  "caller_number": "16175551234",
  "caller_name": "John Doe",
  "join_time": "2026-02-20T14:30:45Z"
}
```

#### 2. no-agents-available

**Trigger:** When queue is empty and call enters wait loop  
**Strategy:** N/A  
**Payload:**

```json
{
  "callcenter_event_type": "no-agents-available",
  "queue": "699469439a1b642cf770b14b",
  "member_uuid": "52e4a8f8-abc1-4a2f-a8d2-1234567890ab",
  "caller_number": "16175551234",
  "timeout_seconds": "300"
}
```

#### 3. member-offered

**Trigger:** When agents are selected and ringing starts  
**Strategy:** Depends on ring strategy (single, ring_all, random, longest_idle)  
**Payload (ring_all):**

```json
{
  "callcenter_event_type": "member-offered",
  "queue": "699469439a1b642cf770b14b",
  "member_uuid": "52e4a8f8-abc1-4a2f-a8d2-1234567890ab",
  "caller_number": "16175551234",
  "agent_names": "9527@xxxxxxxxxx.mycountrymobile.com,9528@xxxxxxxxxx.mycountrymobile.com",
  "strategy": "ring_all",
  "agent_count": "2"
}
```

**Payload (single agent):**

```json
{
  "callcenter_event_type": "member-offered",
  "queue": "699469439a1b642cf770b14b",
  "member_uuid": "52e4a8f8-abc1-4a2f-a8d2-1234567890ab",
  "caller_number": "16175551234",
  "agent_name": "9527@xxxxxxxxxx.mycountrymobile.com",
  "strategy": "single"
}
```

#### 4. member-bridged

**Trigger:** When an agent answers and bridge succeeds  
**Strategy:** Includes the strategy that led to successful bridge  
**Payload:**

```json
{
  "callcenter_event_type": "member-bridged",
  "queue": "699469439a1b642cf770b14b",
  "member_uuid": "52e4a8f8-abc1-4a2f-a8d2-1234567890ab",
  "caller_number": "16175551234",
  "agent_name": "9527@xxxxxxxxxx.mycountrymobile.com",
  "strategy": "ring_all",
  "duration": "0"
}
```

#### 5. agent-on-call

**Trigger:** When bridge succeeds and agent is now on call  
**Strategy:** N/A  
**Payload:**

```json
{
  "callcenter_event_type": "agent-on-call",
  "queue": "699469439a1b642cf770b14b",
  "member_uuid": "52e4a8f8-abc1-4a2f-a8d2-1234567890ab",
  "caller_number": "16175551234",
  "agent_name": "9527@xxxxxxxxxx.mycountrymobile.com"
}
```

#### 6. bridge-failed

**Trigger:** When bridge attempt fails (agents don't answer, decline, etc.)  
**Strategy:** Includes the strategy that failed  
**Payload:**

```json
{
  "callcenter_event_type": "bridge-failed",
  "queue": "699469439a1b642cf770b14b",
  "member_uuid": "52e4a8f8-abc1-4a2f-a8d2-1234567890ab",
  "caller_number": "16175551234",
  "agents": "9527@xxxxxxxxxx.mycountrymobile.com,9528@xxxxxxxxxx.mycountrymobile.com",
  "cause": "NO_ANSWER"
}
```

#### 7. member-queue-timeout

**Trigger:** When queue wait timeout is reached (300 seconds default)  
**Strategy:** N/A  
**Payload:**

```json
{
  "callcenter_event_type": "member-queue-timeout",
  "queue": "699469439a1b642cf770b14b",
  "member_uuid": "52e4a8f8-abc1-4a2f-a8d2-1234567890ab",
  "caller_number": "16175551234",
  "wait_time": "300"
}
```

#### 8. member-queue-end

**Trigger:** When call completes or is abandoned  
**Strategy:** N/A  
**Payload (completed):**

```json
{
  "callcenter_event_type": "member-queue-end",
  "queue": "699469439a1b642cf770b14b",
  "member_uuid": "52e4a8f8-abc1-4a2f-a8d2-1234567890ab",
  "caller_number": "16175551234",
  "cause": "completed",
  "hang_cause": "SUCCESS",
  "duration": "145"
}
```

**Payload (abandoned):**

```json
{
  "callcenter_event_type": "member-queue-end",
  "queue": "699469439a1b642cf770b14b",
  "member_uuid": "52e4a8f8-abc1-4a2f-a8d2-1234567890ab",
  "caller_number": "16175551234",
  "cause": "abandoned",
  "hang_cause": "NO_ANSWER"
}
```

### Call Lifecycle & Event Flow

```
1. member-queue-start
   ↓
2a. member-offered (agents found immediately)
    OR
2b. no-agents-available → wait → member-offered (agents found after polling)
    ↓
3a. member-bridged (agent answered) → agent-on-call → member-queue-end (completed)
    OR
3b. bridge-failed (agent didn't answer/declined) → Try other agents or timeout
    OR
3c. member-queue-timeout (wait time exceeded) → member-queue-end (timeout)
```

## Member Status Lifecycle

```
WAITING → OFFERED → BRIDGED → COMPLETED
                ↓
         ABANDONED
```

## ESL-Manager Integration

ESL-Manager (Event Socket Listener) is the bridge between FreeSWITCH events and the NATS message broker:

### Event Flow

1. **FreeSWITCH** (callcenter-queue.lua) fires custom `callcenter::queue` events
2. **ESL-Manager** listens on EventSocket connection (default port 8021)
3. **Event Processing** parses `callcenter_event_type` header to identify event type
4. **NATS Publishing** republishes to topic: `callcenter.{event_type}`
   - Example: `callcenter.member-queue-start`, `callcenter.member-bridged`, `callcenter.agent-on-call`, etc.
5. **Downstream Systems** subscribe to NATS topics for real-time monitoring

### Supported Event Types

- `callcenter.member-queue-start` - Call arrives at queue
- `callcenter.no-agents-available` - No agents in queue
- `callcenter.member-offered` - Agents selected for ringing
- `callcenter.member-bridged` - Agent answered call
- `callcenter.agent-on-call` - Agent is now on call with member
- `callcenter.bridge-failed` - Bridge failed (agent didn't answer)
- `callcenter.member-queue-timeout` - Queue wait timeout reached
- `callcenter.member-queue-end` - Call completed or abandoned

## NATS Topics Reference

Complete documentation of all NATS topics used in the callcenter system, including event flow between services.

### Inbound Topics (fs-callcenter Subscribes)

#### callcenter.agent-status-change

**Description:** Agent status update (Available, Busy, OnBreak, Offline)  
**Publisher:** fs-callcenter API, external agent management systems  
**Subscriber:** fs-callcenter routing engine  
**Purpose:** Track agent availability for call routing decisions  
**Payload:**

```json
{
  "type": "agent-status-change",
  "agent_name": "9527@example.com",
  "status": "Available|Busy|OnBreak|Offline",
  "state": "Idle|Ready|Waiting|Busy|OnCall",
  "queue": "queue_uuid",
  "timestamp": "2026-03-13T10:30:00Z"
}
```

#### callcenter.call-start

**Description:** Call initiated (CHANNEL_CREATE)  
**Publisher:** esl-manager (maps from `member-queue-start` event)  
**Subscriber:** fs-callcenter  
**Purpose:** Create live_calls record, track call lifecycle  
**Payload:**

```json
{
  "type": "call-start",
  "call_uuid": "uuid",
  "caller_number": "+1234567890",
  "caller_name": "John Doe",
  "call_type": "queue",
  "queue": "queue_uuid",
  "timestamp": "2026-03-13T10:30:00Z"
}
```

#### callcenter.call-end

**Description:** Call terminated (CHANNEL_HANGUP) - non-queue calls  
**Publisher:** esl-manager  
**Subscriber:** fs-callcenter  
**Purpose:** Mark call as completed, clean up live_calls record  
**Payload:**

```json
{
  "type": "call-end",
  "call_uuid": "uuid",
  "reason": "normal_clearing|user_busy|no_answer",
  "duration_seconds": 145,
  "timestamp": "2026-03-13T10:31:25Z"
}
```

#### callcenter.call-update

**Description:** B-leg call enrichment (secondary channel details)  
**Publisher:** esl-manager  
**Subscriber:** fs-callcenter  
**Purpose:** Track forwarded/transferred call details  
**Payload:**

```json
{
  "type": "call-update",
  "call_uuid": "uuid",
  "b_leg_uuid": "b_uuid",
  "b_leg_contact": "sip:forward@example.com",
  "timestamp": "2026-03-13T10:30:05Z"
}
```

#### callcenter.call-ringing

**Description:** Agent phone ringing (CHANNEL_STATE ringing)  
**Publisher:** esl-manager  
**Subscriber:** fs-callcenter  
**Purpose:** Track agent alerting phase  
**Payload:**

```json
{
  "type": "call-ringing",
  "call_uuid": "uuid",
  "agent_name": "9527@example.com",
  "agent_extension": "9527",
  "timestamp": "2026-03-13T10:30:02Z"
}
```

#### callcenter.call-bridge

**Description:** Non-queue call bridge (two-way audio established)  
**Publisher:** esl-manager  
**Subscriber:** fs-callcenter  
**Purpose:** Mark bridged non-queue calls in live_calls  
**Payload:**

```json
{
  "type": "call-bridge",
  "call_uuid": "uuid",
  "b_leg_uuid": "b_uuid",
  "agent_name": "9527@example.com",
  "agent_extension": "9527",
  "domain": "example.com",
  "status": "answered",
  "timestamp": "2026-03-13T10:30:10Z"
}
```

#### callcenter.call-answered

**Description:** Call answered by agent  
**Publisher:** esl-manager  
**Subscriber:** fs-callcenter, monitoring systems  
**Purpose:** Track when agent picks up incoming calls  
**Payload:**

```json
{
  "type": "call-answered",
  "call_uuid": "uuid",
  "agent_name": "9527@example.com",
  "answered_at": "2026-03-13T10:30:08Z"
}
```

#### callcenter.queue-call-bridge

**Description:** Queue call bridged to agent (Lua member-bridged event via ESL)  
**Publisher:** esl-manager (published when CHANNEL_BRIDGE event fires for queue calls)  
**Subscriber:** fs-callcenter (handleQueueCallBridge)  
**Purpose:** Update MongoDB live_calls with agent info, status, and context when queue call is answered by agent  
**Payload:**

```json
{
  "type": "queue-call-bridge",
  "call_uuid": "member_uuid",
  "agent_name": "9527@example.com",
  "agent_extension": "9527",
  "queue": "queue_uuid",
  "queue_uuid": "queue_uuid",
  "caller_number": "+1234567890",
  "channel_uuid": "channel_uuid",
  "other_leg_channel": "b_leg_channel_name",
  "domain": "example.com",
  "context_path": ["public", "queue"],
  "current_context": "queue",
  "status": "answered",
  "timestamp": "2026-03-13T10:30:10Z"
}
```

#### callcenter.member-offered

**Description:** Call offered to agent(s) (Lua member-offered event)  
**Publisher:** esl-manager (maps from `member-offered` FreeSWITCH event)  
**Subscriber:** fs-callcenter  
**Purpose:** Update agent state to "Receiving" during call offering phase  
**Payload:**

```json
{
  "type": "member-offered",
  "call_uuid": "member_uuid",
  "agent_name": "9527@example.com",
  "agent_names": "9527@example.com,9528@example.com",
  "agent_display_name": "John Smith",
  "strategy": "ring_all|longest_idle|random",
  "agent_count": 2,
  "agent_state": "Receiving",
  "queue": "queue_uuid",
  "timestamp": "2026-03-13T10:30:03Z"
}
```

### Outbound Topics (fs-callcenter Publishes)

#### callcenter.events

**Description:** Fallback topic for unmapped event types  
**Published By:** esl-manager  
**Consumers:** Monitoring systems, analytics  
**Purpose:** Catch-all for events that don't match specific topic mappings

### Complete Event Flow Example

**Queue Call Lifecycle → NATS Topics:**

```
1. Caller dials queue (CHANNEL_CREATE)
   → esl-manager publishes callcenter.call-start
   → fs-callcenter creates live_calls entry

2. Lua queues call, publishes member-queue-start
   → esl-manager publishes callcenter.call-start (enriched with queue_uuid)
   → fs-callcenter enriches live_calls with queue metadata

3. Lua routes to agents, publishes member-offered
   → esl-manager publishes callcenter.member-offered
   → fs-callcenter updates agent state → "Receiving"

4. Agent phone rings (CHANNEL_STATE ringing)
   → esl-manager publishes callcenter.call-ringing
   → fs-callcenter updates live_calls with ringing status

5. Agent answers (CHANNEL_STATE up)
   → esl-manager publishes callcenter.call-answered
   → fs-callcenter marks call as answered

6. Lua publishes member-bridged, CHANNEL_BRIDGE fires
   → esl-manager publishes callcenter.queue-call-bridge
   → fs-callcenter UpdateCallBridgeStatus: sets bridged_at, agent_name, agent_extension, context_path
   → fs-callcenter updates agent state → "OnCall"

7. Call ends (CHANNEL_HANGUP)
   → esl-manager publishes callcenter.call-end
   → fs-callcenter marks call as completed/abandoned
```

### Topic Subscription Pattern

The fs-callcenter service uses explicit subscriptions for each topic:

```go
// esl-manager pub locations:
// NatsController.publishCallcenterEvents() - main publisher

// fs-callcenter sub locations:
// CallcenterEngine.SubscribeToEvents() - subscribes to all topics
// Event handlers:
// - handleAgentStatusChange(msg) for callcenter.agent-status-change
// - handleCallStart(msg) for callcenter.call-start
// - handleCallEnd(msg) for callcenter.call-end
// - handleCallUpdate(msg) for callcenter.call-update
// - handleCallRinging(msg) for callcenter.call-ringing
// - handleCallBridge(msg) for callcenter.call-bridge
// - handleCallAnswered(msg) for callcenter.call-answered
// - handleQueueCallBridge(msg) for callcenter.queue-call-bridge
```

### Topic Mapping in esl-manager

Event types are mapped to specific NATS topics via `NatsController.publishCallcenterEvents()`:

| Event Type                              | NATS Topic                     |
| --------------------------------------- | ------------------------------ |
| agent-status-change, agent-state-change | callcenter.agent-status-change |
| member-offered                          | callcenter.member-offered      |
| call-start, member-queue-start          | callcenter.call-start          |
| call-update                             | callcenter.call-update         |
| call-ringing                            | callcenter.call-ringing        |
| call-bridge, member-bridged             | callcenter.call-bridge         |
| queue-call-bridge                       | callcenter.queue-call-bridge   |
| call-answered, call-waiting             | callcenter.call-answered       |
| call-end                                | callcenter.call-end            |
| (any unmapped type)                     | callcenter.events              |

### ESL Connection Configuration

FreeSWITCH must have EventSocket configured (default: localhost:8021):

```xml
<!-- In freeswitch.xml -->
<configuration name="event_socket.conf" description="Event Socket">
  <settings>
    <param name="listen-ip" value="0.0.0.0"/>
    <param name="listen-port" value="8021"/>
    <param name="password" value="ClueCon"/>
  </settings>
</configuration>
```

### Event-Driven Architecture

```
FreeSWITCH (Lua callcenter-queue.lua)
    ↓
    publishes callcenter::queue events
    ↓
ESL-Manager (EventSocket Listener)
    ↓
    parses event type and data
    ↓
NATS Message Broker
    ↓
Subscriber Services (monitoring, analytics, agent management)
```

## Core Features Implemented

✅ MongoDB Integration

- Member tracking with full lifecycle (waiting → offered → bridged → completed/abandoned)
- Agent status and state management
- Tier-based routing configuration
- Queue management

✅ Routing Engine

- Find available agents from tier-ordered list (via GetQueueAgents REST API)
- Detect no-agent scenarios and trigger polling with MOH
- Calculate queue depth and position
- Support multiple ring strategies: ring_all, random, longest_idle

✅ NATS Event Publishing

- Lua script publishes 8 custom callcenter::queue events
- ESL-Manager listens to events via EventSocket connection
- All events republished to NATS for system-wide distribution
- Integration with external monitoring and analytics services

✅ RESTful API Endpoints

- GET /api/callcenter/queues/:queue/depth - Queue depth
- GET /api/callcenter/queues/:queue/members - Waiting members
- GET /api/callcenter/queues/:queue/agents - Available agents (used by Lua)
- GET /api/callcenter/members/:uuid - Member details
- GET /api/callcenter/agents/:name - Agent details
- PUT /api/callcenter/agents/:name/status - Update agent status
- GET /health - Health check

✅ Member Status Lifecycle

- waiting → offered → bridged → completed
- ↓
- abandoned

Call arrives → Lua publishes member-queue-start → ESL-Manager receives → NATS broadcasts
↓
Agents found → Lua publishes member-offered → ESL-Manager receives → NATS broadcasts
↓
Agent answers → Lua publishes member-bridged → Agent goes on call (agent-on-call event) → ESL-Manager receives → NATS broadcasts
↓
Call completes → Lua publishes member-queue-end → ESL-Manager receives → NATS broadcasts
↓
Agent freed → Ready for next call
