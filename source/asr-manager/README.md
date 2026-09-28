# asr-manager
### Overview

`asr-manager` is a high-performance ASR (Automatic Speech Recognition) management service designed for call center environments. The system:

- **Monitors recording directories** in real-time to automatically process call recordings
- **Handles speech-to-text conversion** using Claude or other ASR providers for call transcription
- **Generates FreeSWITCH XML** configurations to integrate with FreeSWITCH telephony systems
- **Manages transcription workflows** including recording ingestion, transcription processing, and result storage
- **Provides HTTP API endpoints** for triggering and monitoring ASR operations
- **Stores transcription results** in MySQL for persistence and querying
- **Integrates with NATS messaging** for asynchronous event processing and system communication

The service is built in Go and designed for scalability in high-volume call center operations.

---

### Configuration

#### Environment Variables
| Name | Description | Default Value | Required |
| ------ | ------ | ------ | ------ |
| `HTTP_LISTEN_ADDR` | HTTP server listening address and port | localhost:9004 | No |
| `ASR_JSON_PATH` | Directory path for JSON metadata files | - | Yes |
| `ASR_RECORD_PATH` | Directory path for recording files and temporary processing | - | Yes |
| `ASR_TRANSCRIPT_PATH` | Directory path for transcribed output files | - | Yes |
| `ASR_PROCESSED_PATH` | Directory path for processed/completed metadata files | - | Yes |
| `JWT_SECRET_KEY` | Secret key for JWT authentication | - | Yes |
| `DB_DATA_DIRECTORY` | BadgerDB data directory for local storage | ./tmp | No |
| `MYSQL_DSN` | MySQL database connection string | - | No |

---

### Workflow & Functionality Flow

#### 1. **Request Submission**
- Client sends HTTP POST request to `/v1/transcript` with ASR job data
- Request body includes: UUID, recordFile, accountcode, mediaUrl, callback URL, etc.
- Server writes JSON metadata file to `ASR_JSON_PATH` directory

#### 2. **File Monitoring**
- Real-time directory watcher monitors `ASR_JSON_PATH` for new JSON files
- Filters for `.json` files (excludes `*.wav.json` and `*.speaker.json`)
- Triggers transcription workflow on file creation/modification

#### 3. **Recording Processing**
The system handles two processing paths based on account type:

**A. Standard Recording Path (Non-CallCenter Accounts):**
1. Download ZIP file from media URL
2. Extract audio files from ZIP archive
3. Run transcription with diarization using Python transcribe.py
4. Generate diarized JSON output with speaker identification
5. Move transcribed output to `ASR_TRANSCRIPT_PATH`
6. Move metadata to transcript folder for tracking

**B. CallCenter Recording Path (CallCenter Accountcode):**
1. Run CallCenter-specific transcription using transcallcenter.py
2. Extract keywords from diarized JSON output
3. Prepare callback payload with transcription results and keywords
4. Move metadata to `ASR_PROCESSED_PATH` for completion tracking

#### 4. **Output & Results**
- Transcribed files: `{recordFile}_diarized.json` (contains speaker-attributed transcript and keywords)
- Metadata files moved to either transcript or processed folder for status tracking
- Results available via callback URL for client notification

#### 5. **Data Flow Diagram**
```
HTTP Request (/v1/transcript)
    ↓
JSON Metadata → ASR_JSON_PATH (Directory)
    ↓
Directory Watcher (Real-time monitoring)
    ↓
Load ASRData from JSON
    ↓
    ├─→ [Non-CallCenter] → Download ZIP → Extract → Transcribe (transcribe.py)
    │       ↓
    │   Generate Diarized Output
    │       ↓
    │   Move to ASR_TRANSCRIPT_PATH
    │
    └─→ [CallCenter] → Run transcallcenter.py → Extract Keywords
            ↓
        Move to ASR_PROCESSED_PATH
            ↓
        Send Callback Response
```

---

### System Architecture

**Key Components:**

- **ASR Core** (`internal/asr/`): Handles transcription workflows, file processing, and directory monitoring
- **HTTP Server** (`internal/serverhttp/`): Exposes REST API endpoints for job submission
- **Configuration** (`internal/config/`): Manages environment variables and application settings
- **DataStore** (`internal/datastore/`): MySQL integration for recording metadata (optional)
- **NATS Integration** (`internal/nats/`): Asynchronous event processing and messaging

**Processing Paths:**

- Jobs are queued via JSON metadata in watched directories
- Asynchronous processing with real-time directory monitoring
- Multiple jobs can be processed in parallel
- Failed jobs are moved to failure directories for retry logic 


### Link
https://github.com/AndreDalwin/Whisper2Summarize/blob/main/whisper2summarize.py
https://github.com/MahmoudAshraf97/whisper-diarization/blob/main/helpers.py
https://github.com/facebookresearch/demucs
https://github.com/m-bain/whisperX/tree/v3.1.1?tab=readme-ov-file