# ESL Manager - FreeSWITCH Event Socket Library Manager

A high-performance Node.js/TypeScript service for managing FreeSWITCH Event Socket Layer (ESL) connections with integrated real-time transcription capabilities powered by Deepgram AI.

## Features

- **Real-time Call Management**: Handle FreeSWITCH ESL events for call control, bridging, and conferencing
- **Live Transcription**: AI-powered speech-to-text with speaker diarization using Deepgram
- **Call Recording**: Automatic call recording with transcription integration  
- **Conference Management**: Dynamic conference creation and participant management
- **WebSocket API**: Real-time communication for web clients
- **NATS Messaging**: Distributed messaging for scalable architectures
- **Voice Activity Detection**: Optional VAD processing for optimized audio streaming

## Architecture

```
┌─────────────────┐    ┌──────────────────┐    ┌─────────────────┐
│   FreeSWITCH    │    │   ESL Manager    │    │   Web Clients   │
│                 │◄──►│                  │◄──►│                 │
│ Event Socket    │    │  - Call Control  │    │  - Live UI      │
│ Audio Stream    │    │  - Transcription │    │  - Transcripts  │
└─────────────────┘    └──────────────────┘    └─────────────────┘
                               │
                               ▼
                       ┌──────────────────┐
                       │   Deepgram AI    │
                       │                  │
                       │ Speech-to-Text   │
                       │ Speaker ID       │
                       └──────────────────┘
```

## Getting Started

### Prerequisites

- Node.js 16+ 
- TypeScript
- FreeSWITCH server with Event Socket enabled
- Deepgram API key
- NATS server (optional, for distributed setup)

### Installation

1. Clone the repository:
```bash
git clone <repository-url>
cd esl-manager
```

2. Install dependencies:
```bash
npm install
```

3. Configure environment variables:
```bash
cp .env.example .env
# Edit .env with your configuration
```

### Environment Configuration

Create a `.env` file with the following variables:

```env
# FreeSWITCH Configuration
FSSERVER=your-freeswitch-server:8021
ESL_PASSWORD=your-esl-password

# Deepgram Configuration  
DEEPGRAM_API_KEY=your-deepgram-api-key

# Transcription Performance Settings
ENABLE_VAD=true                    # Enable Voice Activity Detection (adds ~50ms latency)
ULTRA_FAST_TRANSCRIPTION=false     # Enable ultra-fast mode (100ms endpointing)

# File Paths
TRANSCRIPTPATH=/path/to/transcripts
RECORDINGPATH=/path/to/recordings
JSONDBPATH=/path/to/json/db

# API Configuration
CALLBACK_URL=http://your-callback-url
MEDIA_URL=http://your-media-url
JWT_SECRET_KEY=your-jwt-secret

# NATS Configuration (optional)
NATS_URL=nats://localhost:4222
```

## Transcription Performance Optimization

The ESL Manager includes advanced transcription optimizations for minimal latency:

### Speed Optimizations

| Setting | Default | Fast Mode | Ultra-Fast Mode |
|---------|---------|-----------|-----------------|
| Endpointing | 200ms | 150ms | 100ms |
| VAD Processing | Enabled | Optional | Disabled |
| Result Processing | Final only | Smart buffering | Smart buffering |
| Expected Latency | ~3 seconds | ~1-1.5 seconds | ~0.5-1 second |

### Configuration Options

#### Standard Fast Mode (Recommended)
```env
ENABLE_VAD=true
ULTRA_FAST_TRANSCRIPTION=false
```
- Balanced speed vs accuracy
- 150ms endpointing
- ~1-1.5 second latency

#### Ultra-Fast Mode (Real-time applications)
```env
ENABLE_VAD=false  
ULTRA_FAST_TRANSCRIPTION=true
```
- Maximum speed priority
- 100ms endpointing
- ~0.5-1 second latency
- May include background noise

### Sync and Accuracy Features

- **Smart Buffering**: Prevents missing sentences and duplicate transcripts
- **Speaker Diarization**: Automatic speaker identification and separation
- **Duplicate Detection**: Filters repeated transcriptions
- **Transcript Merging**: Combines consecutive messages from same speaker
- **Memory Management**: Automatic cleanup of transcript buffers

## API Reference

### Call Control

```typescript
// Start transcription for a call
CallController.startTrans({
  sipCallId: "call-uuid",
  // ... other parameters
});

// Stop transcription
CallController.stopTrans({
  sipCallId: "call-uuid"
});

// Add call to conference
CallController.addCallToConf({
  confId: "conference-id",
  uniqueId: "call-uuid"
});
```

### ESL Events Handled

- `CHANNEL_BRIDGE` - Call bridging events
- `CHANNEL_UNBRIDGE` - Call unbridging events  
- `CHANNEL_ORIGINATE` - Outbound call events
- `CHANNEL_HANGUP` - Call termination events
- `CHANNEL_STATE` - Call state changes
- `CUSTOM` - Custom application events

## NATS Topics Reference

ESL Manager publishes real-time call events to NATS topics for distributed system integration. These topics are consumed by fs-callcenter for call tracking and monitoring systems.

### Call Lifecycle Topics

#### callcenter.call-start
**When:** CHANNEL_CREATE event (call initiated)  
**Purpose:** Create call records, mark call start time  
**Payload:**
```json
{
  "type": "call-start",
  "call_uuid": "uuid",
  "caller_number": "+1234567890",
  "caller_name": "John Doe",
  "call_type": "queue",
  "timestamp": "2026-03-13T10:30:00Z"
}
```

#### callcenter.call-ringing
**When:** CHANNEL_STATE event with ringing state  
**Purpose:** Track agent phone ringing state  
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
**When:** CHANNEL_BRIDGE event (non-queue calls)  
**Purpose:** Mark two-way audio established for non-queue calls  
**Payload:**
```json
{
  "type": "call-bridge",
  "call_uuid": "uuid",
  "agent_name": "9527@example.com",
  "agent_extension": "9527",
  "status": "answered",
  "domain": "example.com",
  "timestamp": "2026-03-13T10:30:10Z"
}
```

#### callcenter.queue-call-bridge
**When:** CHANNEL_BRIDGE event (queue calls)  
**Purpose:** Update MongoDB with agent info, context path, and bridge status for queue calls  
**Subscribers:** fs-callcenter handleQueueCallBridge (updates live_calls record)  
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
  "domain": "example.com",
  "context_path": ["public", "queue"],
  "current_context": "queue",
  "status": "answered",
  "timestamp": "2026-03-13T10:30:10Z"
}
```

#### callcenter.call-answered
**When:** Call picked up by agent  
**Purpose:** Track agent answer events  
**Payload:**
```json
{
  "type": "call-answered",
  "call_uuid": "uuid",
  "agent_name": "9527@example.com",
  "answered_at": "2026-03-13T10:30:08Z"
}
```

#### callcenter.call-end
**When:** CHANNEL_HANGUP event (call terminated)  
**Purpose:** Mark call completion, record duration  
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

### Call Center Queue Topics

#### callcenter.call-start (from member-queue-start)
**When:** Lua `member-queue-start` event fired  
**Purpose:** Trigger queue enrichment in fs-callcenter (EnrichCallWithQueueData)  
**Payload includes:** `queue_uuid`, `company_uuid`

#### callcenter.member-offered
**When:** Lua `member-offered` event fired (agents selected for routing)  
**Purpose:** Update agent state to "Receiving" during outbound offer  
**Subscribers:** fs-callcenter (updates agent state)  
**Payload:**
```json
{
  "type": "member-offered",
  "call_uuid": "member_uuid",
  "agent_name": "9527@example.com",
  "agent_display_name": "John Smith",
  "strategy": "ring_all|longest_idle|random",
  "agent_count": 2,
  "agent_state": "Receiving",
  "queue": "queue_uuid",
  "timestamp": "2026-03-13T10:30:03Z"
}
```

#### callcenter.call-bridge (from member-bridged)
**When:** Lua `member-bridged` event fired and CHANNEL_BRIDGE fires  
**Purpose:** Mark queue call bridged, update agent state to "OnCall"  
**Subscribers:** fs-callcenter EnrichCallOnBridge (updates live_calls.bridged_at)  

### Agent Management Topics

#### callcenter.agent-status-change
**When:** Agent status update (Available, Busy, OnBreak, Offline)  
**Purpose:** Update routing engine with agent availability  
**Source:** External agent management systems, API calls  
**Consumers:** fs-callcenter routing engine  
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

### Supervision Topics (Supervisor Call Control)

#### supervisor.listen.request
**When:** Supervisor initiates silent call listening  
**Purpose:** Add supervisor to conference with muted read-only audio  
**Payload:**
```json
{
  "supervisor_uuid": "sup_uuid",
  "supervisor_name": "supervisor@example.com",
  "agent_uuid": "agent_uuid",
  "call_uuid": "call_uuid"
}
```

#### supervisor.listen.done
**When:** Supervisor successfully joined listen session  
**Purpose:** Confirm listen mode active, provide conference details  
**Payload:**
```json
{
  "status": "success",
  "supervisor_uuid": "sup_uuid",
  "supervision_type": "listen",
  "conference_name": "supervision-conf-uuid",
  "timestamp": "2026-03-13T10:30:15Z"
}
```

#### supervisor.barge.request
**When:** Supervisor initiates call barging (3-way conversation)  
**Purpose:** Add supervisor unmuted to conference with agent and caller  
**Payload:**
```json
{
  "supervisor_uuid": "sup_uuid",
  "supervisor_name": "supervisor@example.com",
  "agent_uuid": "agent_uuid",
  "call_uuid": "call_uuid"
}
```

#### supervisor.barge.done
**When:** Supervisor successfully barges into call  
**Purpose:** Confirm barge mode active, all three parties unmuted  
**Payload:**
```json
{
  "status": "success",
  "supervisor_uuid": "sup_uuid",
  "supervision_type": "barge",
  "conference_name": "supervision-conf-uuid",
  "timestamp": "2026-03-13T10:30:15Z"
}
```

#### supervisor.whisper.request
**When:** Supervisor initiates whisper coaching (supervisor ↔ agent audio only)  
**Purpose:** Add supervisor to isolated audio path with agent, caller cannot hear  
**Payload:**
```json
{
  "supervisor_uuid": "sup_uuid",
  "supervisor_name": "supervisor@example.com",
  "agent_uuid": "agent_uuid",
  "call_uuid": "call_uuid"
}
```

#### supervisor.whisper.done
**When:** Supervisor successfully joined whisper conference  
**Purpose:** Confirm whisper mode active, isolated audio established  
**Payload:**
```json
{
  "status": "success",
  "supervisor_uuid": "sup_uuid",
  "supervision_type": "whisper",
  "conference_name": "supervision-conf-uuid",
  "timestamp": "2026-03-13T10:30:15Z"
}
```

#### supervisor.supervision.stop
**When:** Supervisor ends listening/barging/whispering session  
**Purpose:** Terminate supervision, remove supervisor from conference  
**Payload:**
```json
{
  "supervisor_uuid": "sup_uuid",
  "supervision_type": "listen|barge|whisper"
}
```

#### supervisor.*.end
**When:** Supervision session ended by any means  
**Purpose:** Notify completion of supervision, cleanup state  
**Payload:**
```json
{
  "status": "ended",
  "supervisor_uuid": "sup_uuid",
  "supervision_type": "listen|barge|whisper",
  "reason": "user_requested|agent_hangup|supervisor_hangup",
  "timestamp": "2026-03-13T10:35:20Z"
}
```

#### supervisor.error
**When:** Supervision operation failed  
**Purpose:** Report errors during supervision setup  
**Payload:**
```json
{
  "status": "error",
  "supervisor_uuid": "sup_uuid",
  "supervisor_name": "supervisor@example.com",
  "operation": "listen|barge|whisper",
  "error_code": "NO_ACTIVE_CALL|SUPERVISOR_NOT_FOUND|AGENT_NOT_FOUND|VALIDATION_ERROR",
  "error_message": "Agent UUID not found or call ended",
  "timestamp": "2026-03-13T10:30:15Z"
}
```

### Topic Publishing Strategy

All callcenter events are published through `NatsController.publishCallcenterEvents()`:

```typescript
// Map event type to specific NATS subject
switch (event.type) {
  case "agent-status-change":
    subject = "callcenter.agent-status-change";
  case "member-offered":
    subject = "callcenter.member-offered";
  case "call-start":
    subject = "callcenter.call-start";
  case "call-bridge":
    subject = "callcenter.call-bridge";
  case "queue-call-bridge":
    subject = "callcenter.queue-call-bridge";
  case "call-end":
    subject = "callcenter.call-end";
  // ... etc
  default:
    subject = "callcenter.events";
}

nc.publish(subject, jc.encode(event));
```

Supervisor topics are published through `NatsController.publishSupervisor()`:

```typescript
const subject = `supervisor.${event.action}.${event.status}`;
// e.g., "supervisor.listen.request", "supervisor.barge.done", "supervisor.error"
nc.publish(subject, jc.encode(event));
```

## File Structure

```
src/
├── controllers/
│   ├── CallController.ts      # Main call management logic
│   ├── TranscriptController.ts # Transcription and AI processing
│   ├── ESLController.ts       # FreeSWITCH ESL interface
│   ├── NatsController.ts      # NATS messaging
│   └── CampaignController.ts  # Campaign management
├── store.ts                   # State management
└── app.ts                     # Application entry point
```

## Build and Deploy

### Development
```bash
npm run dev
```

### Production Build
```bash
npm run build
npm start
```

### Docker Deployment
```bash
docker build -t esl-manager .
docker run -p 5555:5555 --env-file .env esl-manager
```

## Performance Monitoring

### Transcription Metrics
- Monitor transcript processing delays
- Track WebSocket connection stability  
- Measure Deepgram API response times
- Monitor memory usage for transcript buffers

### Logging
The service provides detailed logging for:
- ESL event processing
- Transcription pipeline performance
- WebSocket connection status
- Error handling and recovery

## Troubleshooting

### Common Issues

#### Slow Transcriptions
1. Check `ENABLE_VAD=false` for fastest processing
2. Verify Deepgram API key and quota
3. Monitor network latency to Deepgram
4. Consider `ULTRA_FAST_TRANSCRIPTION=true`

#### Missing Sentences
- Smart buffering system prevents this automatically
- Check transcript logs for processing errors
- Verify WebSocket connection stability

#### Sync Issues  
- Transcript buffering handles duplicate detection
- Monitor call UUID consistency
- Check for proper call cleanup

### Debug Mode
Enable detailed logging:
```env
DEBUG=esl-manager:*
NODE_ENV=development
```

## Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/new-feature`
3. Commit changes: `git commit -am 'Add new feature'`
4. Push to branch: `git push origin feature/new-feature`
5. Submit a Pull Request

### Code Style
- Use TypeScript strict mode
- Follow ESLint configuration
- Add JSDoc comments for public methods
- Include unit tests for new features

## License

This project is licensed under the MIT License - see the LICENSE file for details.

## Support

For support and questions:
- Create an issue in the repository
- Check existing documentation
- Review troubleshooting section

## Changelog

### v1.2.0 (Latest)
- ✅ **Performance**: Reduced transcription latency from 3s to 0.5-1.5s
- ✅ **Reliability**: Added smart buffering to prevent missing sentences  
- ✅ **Sync**: Fixed duplicate and out-of-sync transcription issues
- ✅ **Features**: Speaker text merging for cleaner transcripts
- ✅ **Configuration**: Added ultra-fast mode and VAD control

### v1.1.0
- Added Deepgram integration
- Implemented speaker diarization
- Added conference management

### v1.0.0
- Initial ESL Manager implementation
- Basic call control features
- WebSocket API foundation