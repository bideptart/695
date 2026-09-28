package natdata

// import (
// 	"encoding/json"
// 	"fmt"
// 	"io/ioutil"
// 	"os"
// 	"path/filepath"
// 	"strings"
// )

// type ASR struct {
// 	Speaker int32  `json:"Speaker"`
// 	Text    string `json:"Text"`
// }
// type ASRResult struct {
// 	Result []Result `json:"results"`
// }
// type Result struct {
// 	Alternatives []Alternatives `json:"alternatives"`
// }
// type Alternatives struct {
// 	Words []Words `json:"words"`
// }
// type Words struct {
// 	Word       string `json:"word"`
// 	SpeakerTag int32  `json:"speakerTag"`
// }

// // transcribe_diarization_gcs_beta Transcribes a remote audio file using speaker diarization.
// func (nat API) transcribeDiarization(fileName string) error {
// 	asrFile := "/opt/call-recordings/asr/" + fileName + ".json"
// 	fmt.Printf("asrFile: %v\n", asrFile)
// 	asrjson, err := os.Open(asrFile)
// 	if err != nil {
// 		return fmt.Errorf("error reading file %v", err)
// 	}
// 	defer asrjson.Close()

// 	byte, _ := ioutil.ReadAll(asrjson)
// 	var asrResult ASRResult
// 	json.Unmarshal(byte, &asrResult)

// 	alternative := asrResult.Result[len(asrResult.Result)-1].Alternatives[0]
// 	fmt.Printf("alternative: %v\n", alternative)
// 	wordInfo := alternative.Words[0]
// 	currentSpeakerTag := wordInfo.SpeakerTag
// 	var asr []ASR
// 	a := ASR{}
// 	a.Speaker = currentSpeakerTag
// 	a.Text = wordInfo.Word

// 	for i := 1; i < len(alternative.Words); i++ {
// 		wordInfo = alternative.Words[i]
// 		speakerTag := wordInfo.SpeakerTag
// 		if currentSpeakerTag == speakerTag {
// 			a.Text = a.Text + " " + wordInfo.Word
// 		} else {
// 			asr = append(asr, a)
// 			fmt.Printf("asr: %v\n", asr)
// 			a = ASR{}
// 			currentSpeakerTag = speakerTag
// 			a.Speaker = speakerTag
// 			a.Text = wordInfo.Word
// 			fmt.Printf("a: %v\n", a)
// 		}
// 	}
// 	asr = append(asr, a)
// 	fmt.Printf("asr 99: %v\n", asr)
// 	file, _ := json.MarshalIndent(asr, "", " ")
// 	_ = ioutil.WriteFile("/opt/call-recordings/asr/"+strings.TrimSuffix(fileName, filepath.Ext(fileName))+".json", file, 0644)

// 	return nil
// }
