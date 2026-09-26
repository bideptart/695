// Imports the Google Cloud client library
const speech = require('@google-cloud/speech').v1p1beta1;
const fs = require('fs');
const client = new speech.SpeechClient();
import { NatsController } from "./NatsController";
export class ASR {
  public static async transcript(data) {
    const audio = {
      content: fs.readFileSync(data.filePath + data.fileName).toString('base64'),
    };
    const config = {
      encoding: 'LINEAR16',
      sampleRateHertz: 8000,
      languageCode: 'en-US',
      enableSpeakerDiarization: true,
      useEnhanced: true,
      minSpeakerCount: 1,
      maxSpeakerCount: 5,
      model: 'phone_call',
    };
    const request = {
      audio: audio,
      config: config,
    };

    const [response] = await client.recognize(request);

    fs.writeFileSync("/opt/call-recordings/asr/" + data.fileName + '.json', JSON.stringify(response, null, 2), 'utf-8');
    console.log("File has been saved.");

    NatsController.publishasr(data);
  }

}
