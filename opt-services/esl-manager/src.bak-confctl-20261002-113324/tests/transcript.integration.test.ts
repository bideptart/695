/**
 * Transcript Integration Test Cases
 * 
 * These test cases demonstrate how to send transcript requests over NATS
 * with agent and contact details that can be passed from the web end.
 */

import { connect, JSONCodec } from "nats";

const jc = JSONCodec();
const server = process.env.SERVER || "nats://localhost:4222";

/**
 * TEST CASE 1: Simple Transcript Start
 * Basic transcription start with just sipCallId
 */
export async function testBasicTranscriptStart() {
    console.log("\n=== TEST CASE 1: Basic Transcript Start ===");

    const nc = await connect({ servers: server });

    const transcriptRequest = {
        type: "transcript",
        sipCallId: "p146dhr7rbrk0gv5mm5a",
    };

    console.log("Sending basic transcript request:");
    console.log(JSON.stringify(transcriptRequest, null, 2));

    nc.publish("transcript.request", jc.encode(transcriptRequest));

    await nc.close();
}

/**
 * TEST CASE 2: Transcript Start with Agent Details
 * Transcription start with agent extension and name passed from web
 * 
 * This is the primary use case where web platform passes:
 * - agent_extension: Agent's extension number
 * - agent_name: Agent's display name
 * - contact_name: Customer/Contact name
 */
export async function testTranscriptWithAgentDetails() {
    console.log("\n=== TEST CASE 2: Transcript with Agent Details ===");

    const nc = await connect({ servers: server });

    const transcriptRequest = {
        type: "transcript",
        sipCallId: "p146dhr7rbrk0gv5mm5a",
        agent_extension: 1000,
        agent_name: "Ramandeep",
        contact_name: "Tauseef Ashher",
    };

    console.log("Sending transcript request with agent details:");
    console.log(JSON.stringify(transcriptRequest, null, 2));

    nc.publish("transcript.request", jc.encode(transcriptRequest));

    // Wait a bit for processing
    await new Promise(resolve => setTimeout(resolve, 1000));

    await nc.close();
}

/**
 * TEST CASE 3: Transcript with Conference ID and Member UUIDs
 * Alternative call identification methods
 */
export async function testTranscriptWithConfId() {
    console.log("\n=== TEST CASE 3: Transcript with Conference ID ===");

    const nc = await connect({ servers: server });

    const transcriptRequest = {
        type: "transcript",
        confId: "conf-123456",
        callerUniqueId: "caller-uuid-789",
        calledUniqueId: "called-uuid-789",
        agent_extension: 2000,
        agent_name: "John Smith",
        contact_name: "Jane Doe",
    };

    console.log("Sending transcript request with conference ID:");
    console.log(JSON.stringify(transcriptRequest, null, 2));

    nc.publish("transcript.request", jc.encode(transcriptRequest));

    await new Promise(resolve => setTimeout(resolve, 1000));
    await nc.close();
}

/**
 * TEST CASE 4: Pause/Stop Transcription
 * Stop an active transcription
 */
export async function testStopTranscription() {
    console.log("\n=== TEST CASE 4: Stop Transcription ===");

    const nc = await connect({ servers: server });

    const stopRequest = {
        type: "transcript-stop",
        sipCallId: "p146dhr7rbrk0gv5mm5a",
    };

    console.log("Sending transcription stop request:");
    console.log(JSON.stringify(stopRequest, null, 2));

    nc.publish("transcript.request", jc.encode(stopRequest));

    await nc.close();
}

/**
 * TEST CASE 5: Restart Transcription
 * Restart a paused/stopped transcription
 */
export async function testRestartTranscription() {
    console.log("\n=== TEST CASE 5: Restart Transcription ===");

    const nc = await connect({ servers: server });

    const restartRequest = {
        type: "transcript-restart",
        sipCallId: "p146dhr7rbrk0gv5mm5a",
        agent_extension: 1000,
        agent_name: "Ramandeep",
    };

    console.log("Sending transcription restart request:");
    console.log(JSON.stringify(restartRequest, null, 2));

    nc.publish("transcript.request", jc.encode(restartRequest));

    await nc.close();
}


/**
 * Run all test cases
 */
export async function runAllTests() {
    try {
        await testBasicTranscriptStart();
        await new Promise(resolve => setTimeout(resolve, 2000));

        await testTranscriptWithAgentDetails();
        await new Promise(resolve => setTimeout(resolve, 2000));

        await testTranscriptWithConfId();
        await new Promise(resolve => setTimeout(resolve, 2000));

        await testRestartTranscription();
        await new Promise(resolve => setTimeout(resolve, 2000));

        await testStopTranscription();
        await new Promise(resolve => setTimeout(resolve, 2000));

        console.log("\n=== All tests completed ===");
    } catch (err) {
        console.error("Test execution error:", err);
    }
}

// Run tests if this file is executed directly
if (require.main === module) {
    runAllTests().catch(console.error);
}

export default {
    testBasicTranscriptStart,
    testTranscriptWithAgentDetails,
    testTranscriptWithConfId,
    testStopTranscription,
    testRestartTranscription,
    runAllTests,
};
