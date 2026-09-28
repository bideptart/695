import argparse
import whisper
import subprocess
import tempfile
import json
import os
import warnings
from deepgram import Deepgram
from dotenv import load_dotenv
from gtts import gTTS


os.environ["OMP_WARNING"] = "0"  # Suppress OpenMP warnings
warnings.filterwarnings("ignore", message="FP16 is not supported on CPU; using FP32 instead")

SPEAKER_NAME = "speaker"
AUDIO_PATH = "file"

load_dotenv()

DEEPGRAM_API_KEY = os.getenv("DEEPGRAM_API_KEY")
dg_client = Deepgram(DEEPGRAM_API_KEY)

class _AudioTranscriber:

    def __init__(self):
        self.model = whisper.load_model("small")

    def format_timestamp(self,
        milliseconds: float, always_include_hours: bool = False, decimal_marker: str = "."
    ):
        assert milliseconds >= 0, "non-negative timestamp expected"

        hours = milliseconds // 3_600_000
        milliseconds -= hours * 3_600_000

        minutes = milliseconds // 60_000
        milliseconds -= minutes * 60_000

        seconds = milliseconds // 1_000
        milliseconds -= seconds * 1_000

        hours_marker = f"{hours:02d}:" if always_include_hours or hours > 0 else ""
        return (
            f"{hours_marker}{minutes:02d}:{seconds:02d}{decimal_marker}{milliseconds:03d}"
        )

    def transcribe_audio(self, audio_path, speaker):
        with  tempfile.NamedTemporaryFile(suffix=".wav",  delete=True) as temp_wav:
            temp_wav_name = temp_wav.name
            subprocess.run(["ffmpeg", "-i", audio_path, "-ar", "16000", "-ac", "3", temp_wav_name, "-y"], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            result = self.model.transcribe(temp_wav_name, word_timestamps=True, temperature=0.2)

        segments = result["segments"]
        language = result["language"]
        words = []
        word_count = 0
        transcript = ""
        for segment in segments:
            word_count += len(segment["words"])
            for word in segment["words"]:
                start_time = word['start']
                st_time = int(start_time*1000)
                formatted_start_timestamp = self.format_timestamp(milliseconds=st_time, always_include_hours=True)

                end_time = word['end']
                e_time = int(end_time*1000)
                formatted_end_timestamp = self.format_timestamp(milliseconds=e_time, always_include_hours=True)
                transcript = transcript + word['word']
                last_word_index = len(words) - 1
                if len(words) > 0 :
                    prev_word = words[last_word_index]
                    prev_e_time = prev_word['e_time']
                    if st_time - prev_e_time < 0.5:
                        prev_word['e_time'] = e_time
                        prev_word['end_time'] = formatted_end_timestamp
                        prev_word['text'] = prev_word['text'] + word['word']
                        words[last_word_index] = prev_word
                    else:
                        words.append({'speaker': speaker, 'sort_key': start_time, 'e_time': e_time, 'start_time': formatted_start_timestamp, 'end_time': formatted_end_timestamp, 'text': word['word']})
                else:
                    words.append({'speaker': speaker, 'sort_key': start_time, 'e_time': e_time, 'start_time': formatted_start_timestamp, 'end_time': formatted_end_timestamp, 'text': word['word']})
        return words, language, word_count, transcript

    def transcribe_audio_task(self, recording):
        speaker = recording[SPEAKER_NAME]
        file = recording[AUDIO_PATH]
        return self.transcribe_audio(file, speaker)

    def new_dict(self, old_dict):
        n = old_dict.copy()
        n.pop('sort_key',None)
        n.pop('e_time',None)
        return n

    def transcribe(self, json_content):
        speaker_scripts = []
        for recording in json_content:
            speaker_scripts.append(self.transcribe_audio_task(recording))
        conversation = []
        transcript = ""
        for speaker_script, language, count, sentence in speaker_scripts:
            conversation.extend(speaker_script)
            transcript += sentence


        conversation = sorted(conversation, key=lambda x: x['sort_key'])

        clubbed_conversation = []
        if len(conversation) > 0:
            clubbed_conversation.append(conversation[0])

        for i in range(1, len(conversation)):
            conv = conversation[i]
            index = len(clubbed_conversation) - 1
            prev_conv = clubbed_conversation[index]
            if prev_conv["speaker"] == conv["speaker"]:
                prev_conv["end_time"] = conv["end_time"]
                prev_conv["text"] = prev_conv["text"] + conv["text"]
                clubbed_conversation[index] = prev_conv
            else:
                clubbed_conversation.append(conv)


        clubbed_conversation = [ self.new_dict(d) for d in clubbed_conversation ]
        speaker_word = {}
        for item in clubbed_conversation:
            speaker = item.get("speaker") or "unknown"
            speaker_word[speaker] = speaker_word.get(speaker, 0) + len((item.get("text") or "").split())
        return clubbed_conversation, speaker_word, transcript

    def verify_json(self, json_content):
        for item in json_content:
            if SPEAKER_NAME not in item or isinstance(item[SPEAKER_NAME], str) is False or len(item[SPEAKER_NAME]) == 0:
                return False
            if AUDIO_PATH not in item or isinstance(item[AUDIO_PATH], str) is False or len(item[AUDIO_PATH]) == 0:
                return False
        return True


async def extract_keywords(transcript):
    print("Extracting keywords with Deepgram...")
    print("\nTranscript length:", len(transcript))
    print("First 200 chars:", transcript[:200], "..." if len(transcript) > 200 else "")

    try:
        import aiohttp

        # Configure request
        url = "https://api.deepgram.com/v1/read"
        headers = {
            "Authorization": f"Token {DEEPGRAM_API_KEY}",
            "Content-Type": "application/json"
        }

        # Prepare payload
        payload = {
            "text": transcript
        }

        print("\nSending request to Deepgram read API...")

        # Make the request
        async with aiohttp.ClientSession() as session:
            async with session.post(
                url + "?topics=true&language=en",
                headers=headers,
                json=payload
            ) as response:
                result = await response.json()
                print("\nReceived response from Deepgram")

                if "results" in result and "topics" in result["results"]:
                    topics_data = result["results"]["topics"]
                    all_topics = []

                    # Extract topics from segments
                    for segment in topics_data.get("segments", []):
                        if "topics" in segment:
                            # Sort topics by confidence score
                            segment_topics = sorted(
                                segment["topics"],
                                key=lambda x: x.get("confidence_score", 0),
                                reverse=True
                            )
                            # Add topics with their confidence scores
                            for topic in segment_topics:
                                topic_text = topic.get("topic")
                                confidence = topic.get("confidence_score", 0)
                                if topic_text and confidence > 0.2:  # Filter low confidence topics
                                    all_topics.append(topic_text)

                    # Remove duplicates while preserving order
                    unique_topics = []
                    for topic in all_topics:
                        if topic not in unique_topics:
                            unique_topics.append(topic)

                    print("\nExtracted topics:", unique_topics)
                    if unique_topics:
                        return ", ".join(unique_topics)

                return "No topics found"

    except Exception as e:
        print(f"\nError in keyword extraction: {str(e)}")
        return f"Error extracting keywords: {str(e)}"
    except Exception as e:
        print(f"Error in keyword extraction: {str(e)}")
        return "Error extracting keywords"

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "-j", "--json", help="name of the json file", required=True
    )
    args = parser.parse_args()
    try:
        json_file = args.json
        with open(json_file, 'r') as handle:
            json_content = json.load(handle)
        transcriber = _AudioTranscriber()
        if transcriber.verify_json(json_content) is False:
            raise json.JSONDecodeError("Incorrect JSON format", "{}", 0)
        conversation, word_count, transcript = transcriber.transcribe(json_content)
        jsonWrite = {}
        jsonWrite['speaker'] = conversation
        jsonWrite['speaker_word'] = json.dumps({'speaker_word': word_count})

        if sum(word_count) > 50:
            try:
                import asyncio
                keywords = asyncio.run(extract_keywords(transcript))
                jsonWrite['keywords'] = keywords
            except Exception as e:
                print(e)
                jsonWrite['keywords'] = "Error extracting keywords"
        else:
            jsonWrite['keywords'] = "Not enough data for keywords"

        with open(f"{os.path.splitext(args.json)[0]}_diarized.json", "w",encoding='utf-8') as text_file:
            text_file.write(json.dumps(jsonWrite))
    except FileNotFoundError:
        print(f"Error: The file {json_file} was not found.")
    except json.JSONDecodeError:
        print(f"Error: Invalid json file")
