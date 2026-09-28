import argparse
import whisper
import subprocess
import tempfile
import json
import os
import warnings
import aiohttp
from dotenv import load_dotenv


os.environ["OMP_WARNING"] = "0"  # Suppress OpenMP warnings
warnings.filterwarnings("ignore", message="FP16 is not supported on CPU; using FP32 instead")

SPEAKER_NAME = "speaker"
AUDIO_PATH = "file"

load_dotenv()

DEEPGRAM_API_KEY = os.getenv("DEEPGRAM_API_KEY")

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


async def process_with_deepgram(transcript):
    print("Processing with Deepgram API...")
    
    try:
        # Configure base request settings
        headers = {
            "Authorization": f"Token {DEEPGRAM_API_KEY}",
            "Content-Type": "application/json"
        }
        base_url = "https://api.deepgram.com/v1/read"
        
        async with aiohttp.ClientSession() as session:
            # Get summary
            print("\nGetting summary...")
            summary_url = f"{base_url}?summarize=v2&language=en"
            async with session.post(
                summary_url,
                headers=headers,
                json={"text": transcript}
            ) as summary_response:
                summary_result = await summary_response.json()
                summary = summary_result.get("results", {}).get("summary", "No summary available")
            
            # Get topics/keywords
            print("\nGetting topics...")
            topics_url = f"{base_url}?topics=true&language=en"
            async with session.post(
                topics_url,
                headers=headers,
                json={"text": transcript}
            ) as topics_response:
                topics_result = await topics_response.json()
                
                # Extract topics from response
                all_topics = []
                if "results" in topics_result and "topics" in topics_result["results"]:
                    topics_data = topics_result["results"]["topics"]
                    for segment in topics_data.get("segments", []):
                        if "topics" in segment:
                            segment_topics = sorted(
                                segment["topics"],
                                key=lambda x: x.get("confidence_score", 0),
                                reverse=True
                            )
                            for topic in segment_topics:
                                topic_text = topic.get("topic")
                                confidence = topic.get("confidence_score", 0)
                                if topic_text and confidence > 0.2:
                                    all_topics.append(topic_text)
                
                # Remove duplicates while preserving order
                unique_topics = []
                for topic in all_topics:
                    if topic not in unique_topics:
                        unique_topics.append(topic)
                
                keywords = ", ".join(unique_topics) if unique_topics else "No topics found"
            
            # Get sentiment analysis
            print("\nGetting sentiment analysis...")
            sentiment_url = f"{base_url}?sentiment=true&language=en"
            async with session.post(
                sentiment_url,
                headers=headers,
                json={"text": transcript}
            ) as sentiment_response:
                sentiment_result = await sentiment_response.json()
                print(f"Sentiment API response: {sentiment_result}")
                
                # Extract sentiment from response
                sentiment_info = "No sentiment data available"
                if "results" in sentiment_result:
                    results = sentiment_result["results"]
                    print(f"Results section: {results}")
                    
                    if "sentiments" in results:
                        sentiments_data = results["sentiments"]
                        print(f"Sentiments data: {sentiments_data}")
                        
                        # Try to get overall sentiment from different possible locations
                        overall_sentiment = None
                        
                        # Check for average sentiment
                        if "average" in sentiments_data:
                            overall_sentiment = sentiments_data["average"]
                            print(f"Found average sentiment: {overall_sentiment}")
                        
                        # Check for segments and get the first one if no average
                        elif "segments" in sentiments_data and len(sentiments_data["segments"]) > 0:
                            overall_sentiment = sentiments_data["segments"][0]
                            print(f"Using first segment sentiment: {overall_sentiment}")
                        
                        # Check if sentiments_data itself contains sentiment info
                        elif "sentiment" in sentiments_data:
                            overall_sentiment = sentiments_data
                            print(f"Using direct sentiment: {overall_sentiment}")
                        
                        if overall_sentiment and "sentiment" in overall_sentiment:
                            sentiment_label = overall_sentiment.get("sentiment", "neutral")
                            confidence = overall_sentiment.get("confidence", 0)
                            sentiment_info = f"{sentiment_label.capitalize()} (confidence: {confidence:.2f})"
                        else:
                            print("No sentiment data found in expected format")
                            sentiment_info = "No sentiment detected"
                    else:
                        print("No 'sentiments' key found in results")
                else:
                    print("No 'results' key found in response")
        
        return summary, keywords, sentiment_info
        
    except Exception as e:
        print(f"Error in Deepgram processing: {str(e)}")
        return "Error generating summary", "Error extracting keywords", "Error analyzing sentiment"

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

        if sum(word_count) > 100:
            try:
                import asyncio
                summary, keywords, sentiment = asyncio.run(process_with_deepgram(transcript))
                jsonWrite['summary'] = summary
                jsonWrite['keywords'] = keywords
                jsonWrite['sentiment'] = sentiment
            except Exception as e:
                print(e)
                jsonWrite['summary'] = "Error processing with Deepgram"
                jsonWrite['keywords'] = "Error processing with Deepgram"
                jsonWrite['sentiment'] = "Error processing with Deepgram"
        else:
            jsonWrite['summary'] = "Not enough data for summary"
            jsonWrite['keywords'] = "Not enough data for keywords"
            jsonWrite['sentiment'] = "Not enough data for sentiment"

        with open(f"{os.path.splitext(args.json)[0]}_diarized.json", "w",encoding='utf-8') as text_file:
            text_file.write(json.dumps(jsonWrite))
    except FileNotFoundError:
        print(f"Error: The file {json_file} was not found.")
    except json.JSONDecodeError:
        print(f"Error: Invalid json file")
