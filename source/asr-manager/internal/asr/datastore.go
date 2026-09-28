package asr

type DS interface {
	UpdateCallLog(string, string, string) error
	Close()
}

type ASRData struct {
	Type             string  `json:"type"`
	UUID             string  `json:"uuid"`
	RecordFile       string  `json:"recordFile"`
	TranscriptedFile string  `json:"transcriptedFile"`
	DbName           string  `json:"dbName"`
	Accountcode      string  `json:"accountcode"`
	Callback         string  `json:"callback"`
	Keywords         string  `json:"keywords,omitempty"`
	Sentiment        string  `json:"sentiment,omitempty"`
	SentimentScore   float64 `json:"sentiment_score"`
	// Filename         string `json:"filename"`
	// UploadUrl   string `json:"uploadUrl"`
	MediaUrl string `json:"mediaUrl"`
}
