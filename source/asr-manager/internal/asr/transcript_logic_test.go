package asr

import "testing"

func TestExtractDomainKeywords(t *testing.T) {
	tests := []struct {
		name string
		text string
		want string
	}{
		{
			name: "support and billing",
			text: "I need support with this billing issue and refund",
			want: "support, billing",
		},
		{
			name: "account and finance",
			text: "my account has loan and bank balance mismatch",
			want: "account, finance",
		},
		{
			name: "none",
			text: "hello this is a simple greeting call",
			want: "",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := extractDomainKeywords(tt.text)
			if got != tt.want {
				t.Fatalf("extractDomainKeywords() = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestSelectSentimentLabelAndScore(t *testing.T) {
	tests := []struct {
		name   string
		label  string
		scores sentimentConfidenceScores
		wantL  string
		wantS  float64
	}{
		{
			name:  "positive direct",
			label: "positive",
			scores: sentimentConfidenceScores{
				Positive: 0.92,
				Neutral:  0.03,
				Negative: 0.05,
			},
			wantL: "positive",
			wantS: 0.92,
		},
		{
			name:  "mixed chooses max",
			label: "mixed",
			scores: sentimentConfidenceScores{
				Positive: 0.20,
				Neutral:  0.10,
				Negative: 0.70,
			},
			wantL: "negative",
			wantS: 0.70,
		},
		{
			name:  "empty chooses neutral default",
			label: "",
			scores: sentimentConfidenceScores{
				Positive: 0.10,
				Neutral:  0.80,
				Negative: 0.10,
			},
			wantL: "neutral",
			wantS: 0.80,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			gotL, gotS := selectSentimentLabelAndScore(tt.label, tt.scores)
			if gotL != tt.wantL || gotS != tt.wantS {
				t.Fatalf("selectSentimentLabelAndScore() = (%q, %v), want (%q, %v)", gotL, gotS, tt.wantL, tt.wantS)
			}
		})
	}
}

func TestBuildAzureResultSummaryFallbackWithoutAzureConfig(t *testing.T) {
	asr := ASR{}
	conv := []map[string]interface{}{
		{
			"speaker":    "0",
			"start_time": "00:00:00.000",
			"end_time":   "00:00:00.000",
			"text":       "This is a support and billing issue.",
		},
	}
	got := asr.buildAzureResult(conv, []int{7}, 0)

	if got["summary"] != "Not enough data!" {
		t.Fatalf("summary fallback mismatch: got %v", got["summary"])
	}
	if got["sentiment"] != "Not enough data!" {
		t.Fatalf("sentiment fallback mismatch: got %v", got["sentiment"])
	}
	if got["sentiment_score"] != float64(0) {
		t.Fatalf("sentiment_score fallback mismatch: got %v", got["sentiment_score"])
	}
	scores, ok := got["sentiment_scores"].(map[string]float64)
	if !ok {
		t.Fatalf("sentiment_scores missing or wrong type: got %T", got["sentiment_scores"])
	}
	if scores["positive"] != 0 || scores["neutral"] != 0 || scores["negative"] != 0 {
		t.Fatalf("sentiment_scores fallback mismatch: got %v", scores)
	}
	if got["keywords"] != "support, billing" {
		t.Fatalf("domain keyword mapping mismatch: got %v", got["keywords"])
	}
}

func TestExtractAbstractiveSummaryFromJobStatus(t *testing.T) {
	successBody := []byte(`{
	  "status":"succeeded",
	  "tasks":{"items":[{"results":{"documents":[{"summaries":[{"text":"Agent resolved the billing issue."}]}]}}]}
	}`)
	summary, done, failed, err := extractAbstractiveSummaryFromJobStatus(successBody)
	if err != nil || !done || failed || summary != "Agent resolved the billing issue." {
		t.Fatalf("unexpected success parse: summary=%q done=%v failed=%v err=%v", summary, done, failed, err)
	}

	failedBody := []byte(`{"status":"failed","tasks":{"items":[]}}`)
	summary, done, failed, err = extractAbstractiveSummaryFromJobStatus(failedBody)
	if err != nil || !done || !failed || summary != "" {
		t.Fatalf("unexpected failed parse: summary=%q done=%v failed=%v err=%v", summary, done, failed, err)
	}
}

func TestExtractConversationalSummaryFromJobStatus(t *testing.T) {
	body := []byte(`{
	  "status":"succeeded",
	  "tasks":{"items":[
	    {"results":{"conversations":[{"summaries":[{"aspect":"recap","text":"General recap."}]}]}},
	    {"results":{"conversations":[{"summaries":[{"aspect":"issue","text":"Customer has delayed transcription."}]}]}},
	    {"results":{"conversations":[{"summaries":[{"aspect":"resolution","text":"Agent will review logs."}]}]}}
	  ]}
	}`)
	summary, done, failed, err := extractConversationalSummaryFromJobStatus(body)
	want := "Customer has delayed transcription. Agent will review logs."
	if err != nil || !done || failed || summary != want {
		t.Fatalf("unexpected conversation parse: summary=%q done=%v failed=%v err=%v", summary, done, failed, err)
	}
}

func TestAzureConversationItemsUsesRoles(t *testing.T) {
	items := azureConversationItems([]map[string]interface{}{
		{"speaker": "Ramandeep", "speakerDetails": map[string]interface{}{"role": "Agent"}, "text": "Hello there"},
		{"speaker": "Saurabh", "speakerDetails": map[string]interface{}{"role": "Customer"}, "text": "Need help now"},
	})
	if len(items) != 2 {
		t.Fatalf("conversation item count = %d, want 2", len(items))
	}
	if items[0]["role"] != "Agent" || items[1]["role"] != "Customer" {
		t.Fatalf("roles not mapped: %#v", items)
	}
}

func TestCompactSummary(t *testing.T) {
	input := "Agent confirmed recording is active. Customer reported billing issue and requested help. Extra detail that should be trimmed."
	got := compactSummary(input, 2, 120)
	want := "Agent confirmed recording is active. Customer reported billing issue and requested help."
	if got != want {
		t.Fatalf("compactSummary() = %q, want %q", got, want)
	}
}

func TestCompactSummaryKeepsInitialisms(t *testing.T) {
	input := "The customer's issue is unclear from the transcript. The agent provided a summary of the global news, including the U. S.-Canada trade discussion and U. S. House activity. Extra detail that should be trimmed."
	got := compactSummary(input, 2, 320)
	want := "The customer's issue is unclear from the transcript. The agent provided a summary of the global news, including the U. S.-Canada trade discussion and U. S. House activity."
	if got != want {
		t.Fatalf("compactSummary() = %q, want %q", got, want)
	}
}
