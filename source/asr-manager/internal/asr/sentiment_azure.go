package asr

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

type azureLanguageSentimentRequest struct {
	Kind          string `json:"kind"`
	Parameters    any    `json:"parameters,omitempty"`
	AnalysisInput struct {
		Documents []struct {
			ID       string `json:"id"`
			Language string `json:"language"`
			Text     string `json:"text"`
		} `json:"documents"`
	} `json:"analysisInput"`
}

type azureLanguageSummaryRequest struct {
	DisplayName   string `json:"displayName,omitempty"`
	AnalysisInput struct {
		Documents []struct {
			ID       string `json:"id"`
			Language string `json:"language"`
			Text     string `json:"text"`
		} `json:"documents"`
	} `json:"analysisInput"`
	Tasks []struct {
		Kind       string `json:"kind"`
		Parameters struct {
			SentenceCount int    `json:"sentenceCount"`
			SortBy        string `json:"sortBy,omitempty"`
		} `json:"parameters,omitempty"`
	} `json:"tasks"`
}

type azureLanguageSentimentResponse struct {
	Kind    string `json:"kind"`
	Results struct {
		Documents []struct {
			ID               string `json:"id"`
			Sentiment        string `json:"sentiment"`
			ConfidenceScores struct {
				Positive float64 `json:"positive"`
				Neutral  float64 `json:"neutral"`
				Negative float64 `json:"negative"`
			} `json:"confidenceScores"`
		} `json:"documents"`
	} `json:"results"`
}

type sentimentConfidenceScores struct {
	Positive float64
	Neutral  float64
	Negative float64
}

func (c ASR) getSentimentFromAzure(text string) (string, float64, map[string]float64, error) {
	text = strings.TrimSpace(text)
	if text == "" {
		return "unknown", 0, map[string]float64{
			"positive": 0,
			"neutral":  0,
			"negative": 0,
		}, nil
	}
	ep := strings.TrimSpace(c.azureLangEndpoint)
	key := strings.TrimSpace(c.azureLangKey)
	if ep == "" || key == "" {
		return "unknown", 0, nil, fmt.Errorf("azure language config missing: endpoint_set=%t key_set=%t", ep != "", key != "")
	}

	apiVersion := strings.TrimSpace(c.azureLangAPIVer)
	if apiVersion == "" {
		apiVersion = "2025-01-01-preview"
	}

	endpoint := strings.TrimRight(strings.TrimSpace(c.azureLangEndpoint), "/")
	url := fmt.Sprintf("%s/language/:analyze-text?api-version=%s", endpoint, apiVersion)

	reqBody := azureLanguageSentimentRequest{
		Kind: "SentimentAnalysis",
	}
	reqBody.AnalysisInput.Documents = []struct {
		ID       string `json:"id"`
		Language string `json:"language"`
		Text     string `json:"text"`
	}{
		{
			ID:       "1",
			Language: "en",
			Text:     text,
		},
	}

	payload, err := json.Marshal(reqBody)
	if err != nil {
		return "unknown", 0, nil, err
	}

	req, err := http.NewRequest("POST", url, bytes.NewBuffer(payload))
	if err != nil {
		return "unknown", 0, nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Ocp-Apim-Subscription-Key", c.azureLangKey)

	client := &http.Client{Timeout: 20 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return "unknown", 0, nil, err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return "unknown", 0, nil, err
	}

	if resp.StatusCode != http.StatusOK {
		return "unknown", 0, nil, fmt.Errorf("azure language api error: %d - %s", resp.StatusCode, string(body))
	}

	var parsed azureLanguageSentimentResponse
	if err := json.Unmarshal(body, &parsed); err != nil {
		return "unknown", 0, nil, err
	}
	if len(parsed.Results.Documents) == 0 {
		return "unknown", 0, nil, fmt.Errorf("azure language response has no documents")
	}

	doc := parsed.Results.Documents[0]
	label, score := selectSentimentLabelAndScore(strings.ToLower(strings.TrimSpace(doc.Sentiment)), sentimentConfidenceScores{
		Positive: doc.ConfidenceScores.Positive,
		Neutral:  doc.ConfidenceScores.Neutral,
		Negative: doc.ConfidenceScores.Negative,
	})

	// Convert to percentage (0-100) with 2 decimals.
	score = toPercent(score)
	scores := map[string]float64{
		"positive": toPercent(doc.ConfidenceScores.Positive),
		"neutral":  toPercent(doc.ConfidenceScores.Neutral),
		"negative": toPercent(doc.ConfidenceScores.Negative),
	}
	return label, score, scores, nil
}

func toPercent(v float64) float64 {
	return float64(int(v*10000+0.5)) / 100.0
}

func selectSentimentLabelAndScore(label string, scores sentimentConfidenceScores) (string, float64) {
	if label == "mixed" || label == "" {
		label = "neutral"
		maxScore := scores.Neutral
		if scores.Positive > maxScore {
			maxScore = scores.Positive
			label = "positive"
		}
		if scores.Negative > maxScore {
			maxScore = scores.Negative
			label = "negative"
		}
	}

	switch label {
	case "positive":
		return "positive", scores.Positive
	case "negative":
		return "negative", scores.Negative
	default:
		return "neutral", scores.Neutral
	}
}

func (c ASR) getSummaryFromAzureConversational(conversation []map[string]interface{}) (string, error) {
	items := azureConversationItems(conversation)
	if len(items) == 0 {
		return "", nil
	}
	ep := strings.TrimSpace(c.azureLangEndpoint)
	key := strings.TrimSpace(c.azureLangKey)
	if ep == "" || key == "" {
		return "", fmt.Errorf("azure language config missing: endpoint_set=%t key_set=%t", ep != "", key != "")
	}

	apiVersion := "2024-11-15-preview"
	endpoint := strings.TrimRight(strings.TrimSpace(c.azureLangEndpoint), "/")
	createURL := fmt.Sprintf("%s/language/analyze-conversations/jobs?api-version=%s", endpoint, apiVersion)

	reqBody := map[string]interface{}{
		"displayName": "asr-conversational-summary",
		"analysisInput": map[string]interface{}{
			"conversations": []map[string]interface{}{
				{
					"conversationItems": items,
					"modality":          "text",
					"id":                "conversation1",
					"language":          "en",
				},
			},
		},
		"tasks": []map[string]interface{}{
			{
				"taskName": "Issue",
				"kind":     "ConversationalSummarizationTask",
				"parameters": map[string]interface{}{
					"summaryAspects": []string{"issue"},
				},
			},
			{
				"taskName": "Resolution",
				"kind":     "ConversationalSummarizationTask",
				"parameters": map[string]interface{}{
					"summaryAspects": []string{"resolution"},
					"sentenceCount":  1,
				},
			},
			{
				"taskName": "Recap",
				"kind":     "ConversationalSummarizationTask",
				"parameters": map[string]interface{}{
					"summaryAspects": []string{"recap"},
				},
			},
		},
	}

	payload, err := json.Marshal(reqBody)
	if err != nil {
		return "", err
	}

	req, err := http.NewRequest("POST", createURL, bytes.NewBuffer(payload))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Ocp-Apim-Subscription-Key", c.azureLangKey)

	client := &http.Client{Timeout: 20 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return "", err
	}
	if resp.StatusCode != http.StatusAccepted {
		return "", fmt.Errorf("azure conversation summary create job error: %d - %s", resp.StatusCode, string(body))
	}

	jobURL := strings.TrimSpace(resp.Header.Get("operation-location"))
	if jobURL == "" {
		jobURL = strings.TrimSpace(resp.Header.Get("Operation-Location"))
	}
	if jobURL == "" {
		return "", fmt.Errorf("azure conversation summary job location missing")
	}

	for i := 0; i < 30; i++ {
		statusReq, err := http.NewRequest("GET", jobURL, nil)
		if err != nil {
			return "", err
		}
		statusReq.Header.Set("Ocp-Apim-Subscription-Key", c.azureLangKey)

		statusResp, err := client.Do(statusReq)
		if err != nil {
			return "", err
		}
		statusBody, err := io.ReadAll(statusResp.Body)
		statusResp.Body.Close()
		if err != nil {
			return "", err
		}
		if statusResp.StatusCode != http.StatusOK {
			return "", fmt.Errorf("azure conversation summary job status error: %d - %s", statusResp.StatusCode, string(statusBody))
		}

		summary, done, failed, err := extractConversationalSummaryFromJobStatus(statusBody)
		if err != nil {
			return "", err
		}
		if failed {
			return "", fmt.Errorf("azure conversation summary job failed")
		}
		if done {
			if strings.TrimSpace(summary) == "" {
				return "", fmt.Errorf("azure conversation summary empty")
			}
			return compactSummary(strings.TrimSpace(summary), 2, 320), nil
		}
		time.Sleep(3 * time.Second)
	}
	return "", fmt.Errorf("azure conversation summary job timeout")
}

func (c ASR) getSummaryFromAzureAbstractive(text string) (string, error) {
	text = strings.TrimSpace(text)
	if text == "" {
		return "", nil
	}
	ep := strings.TrimSpace(c.azureLangEndpoint)
	key := strings.TrimSpace(c.azureLangKey)
	if ep == "" || key == "" {
		return "", fmt.Errorf("azure language config missing: endpoint_set=%t key_set=%t", ep != "", key != "")
	}

	// Azure abstractive summarization is served via jobs API on this stable version.
	// Keep it fixed for summary calls to avoid mismatched preview versions.
	apiVersion := "2023-04-01"

	endpoint := strings.TrimRight(strings.TrimSpace(c.azureLangEndpoint), "/")
	createURL := fmt.Sprintf("%s/language/analyze-text/jobs?api-version=%s", endpoint, apiVersion)

	var reqBody azureLanguageSummaryRequest
	reqBody.DisplayName = "asr-abstractive-summary"
	reqBody.AnalysisInput.Documents = []struct {
		ID       string `json:"id"`
		Language string `json:"language"`
		Text     string `json:"text"`
	}{
		{ID: "1", Language: "en", Text: text},
	}
	task := struct {
		Kind       string `json:"kind"`
		Parameters struct {
			SentenceCount int    `json:"sentenceCount"`
			SortBy        string `json:"sortBy,omitempty"`
		} `json:"parameters,omitempty"`
	}{Kind: "AbstractiveSummarization"}
	task.Parameters.SentenceCount = 2
	reqBody.Tasks = []struct {
		Kind       string `json:"kind"`
		Parameters struct {
			SentenceCount int    `json:"sentenceCount"`
			SortBy        string `json:"sortBy,omitempty"`
		} `json:"parameters,omitempty"`
	}{task}

	payload, err := json.Marshal(reqBody)
	if err != nil {
		return "", err
	}

	req, err := http.NewRequest("POST", createURL, bytes.NewBuffer(payload))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Ocp-Apim-Subscription-Key", c.azureLangKey)

	client := &http.Client{Timeout: 20 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return "", err
	}
	if resp.StatusCode != http.StatusAccepted {
		return "", fmt.Errorf("azure summary create job error: %d - %s", resp.StatusCode, string(body))
	}

	jobURL := strings.TrimSpace(resp.Header.Get("operation-location"))
	if jobURL == "" {
		jobURL = strings.TrimSpace(resp.Header.Get("Operation-Location"))
	}
	if jobURL == "" {
		return "", fmt.Errorf("azure summary job location missing")
	}

	for i := 0; i < 12; i++ {
		statusReq, err := http.NewRequest("GET", jobURL, nil)
		if err != nil {
			return "", err
		}
		statusReq.Header.Set("Ocp-Apim-Subscription-Key", c.azureLangKey)

		statusResp, err := client.Do(statusReq)
		if err != nil {
			return "", err
		}
		statusBody, err := io.ReadAll(statusResp.Body)
		statusResp.Body.Close()
		if err != nil {
			return "", err
		}
		if statusResp.StatusCode != http.StatusOK {
			return "", fmt.Errorf("azure summary job status error: %d - %s", statusResp.StatusCode, string(statusBody))
		}

		summary, done, failed, err := extractAbstractiveSummaryFromJobStatus(statusBody)
		if err != nil {
			return "", err
		}
		if failed {
			return "", fmt.Errorf("azure summary job failed")
		}
		if done {
			if strings.TrimSpace(summary) == "" {
				return "", fmt.Errorf("azure summary empty")
			}
			return compactSummary(strings.TrimSpace(summary), 2, 280), nil
		}
		time.Sleep(1500 * time.Millisecond)
	}
	return "", fmt.Errorf("azure summary job timeout")
}

func (c ASR) getSummaryFromAzureExtractive(text string) (string, error) {
	text = strings.TrimSpace(text)
	if text == "" {
		return "", nil
	}
	ep := strings.TrimSpace(c.azureLangEndpoint)
	key := strings.TrimSpace(c.azureLangKey)
	if ep == "" || key == "" {
		return "", fmt.Errorf("azure language config missing: endpoint_set=%t key_set=%t", ep != "", key != "")
	}

	apiVersion := "2023-04-01"
	endpoint := strings.TrimRight(strings.TrimSpace(c.azureLangEndpoint), "/")
	createURL := fmt.Sprintf("%s/language/analyze-text/jobs?api-version=%s", endpoint, apiVersion)

	var reqBody azureLanguageSummaryRequest
	reqBody.DisplayName = "asr-extractive-summary"
	reqBody.AnalysisInput.Documents = []struct {
		ID       string `json:"id"`
		Language string `json:"language"`
		Text     string `json:"text"`
	}{
		{ID: "1", Language: "en", Text: text},
	}
	task := struct {
		Kind       string `json:"kind"`
		Parameters struct {
			SentenceCount int    `json:"sentenceCount"`
			SortBy        string `json:"sortBy,omitempty"`
		} `json:"parameters,omitempty"`
	}{Kind: "ExtractiveSummarization"}
	task.Parameters.SentenceCount = 2
	task.Parameters.SortBy = "Offset"
	reqBody.Tasks = []struct {
		Kind       string `json:"kind"`
		Parameters struct {
			SentenceCount int    `json:"sentenceCount"`
			SortBy        string `json:"sortBy,omitempty"`
		} `json:"parameters,omitempty"`
	}{task}

	payload, err := json.Marshal(reqBody)
	if err != nil {
		return "", err
	}

	req, err := http.NewRequest("POST", createURL, bytes.NewBuffer(payload))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Ocp-Apim-Subscription-Key", c.azureLangKey)

	client := &http.Client{Timeout: 20 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return "", err
	}
	if resp.StatusCode != http.StatusAccepted {
		return "", fmt.Errorf("azure extractive summary create job error: %d - %s", resp.StatusCode, string(body))
	}

	jobURL := strings.TrimSpace(resp.Header.Get("operation-location"))
	if jobURL == "" {
		jobURL = strings.TrimSpace(resp.Header.Get("Operation-Location"))
	}
	if jobURL == "" {
		return "", fmt.Errorf("azure extractive summary job location missing")
	}

	for i := 0; i < 12; i++ {
		statusReq, err := http.NewRequest("GET", jobURL, nil)
		if err != nil {
			return "", err
		}
		statusReq.Header.Set("Ocp-Apim-Subscription-Key", c.azureLangKey)

		statusResp, err := client.Do(statusReq)
		if err != nil {
			return "", err
		}
		statusBody, err := io.ReadAll(statusResp.Body)
		statusResp.Body.Close()
		if err != nil {
			return "", err
		}
		if statusResp.StatusCode != http.StatusOK {
			return "", fmt.Errorf("azure extractive summary job status error: %d - %s", statusResp.StatusCode, string(statusBody))
		}

		summary, done, failed, err := extractExtractiveSummaryFromJobStatus(statusBody)
		if err != nil {
			return "", err
		}
		if failed {
			return "", fmt.Errorf("azure extractive summary job failed")
		}
		if done {
			if strings.TrimSpace(summary) == "" {
				return "", fmt.Errorf("azure extractive summary empty")
			}
			return compactSummary(strings.TrimSpace(summary), 2, 280), nil
		}
		time.Sleep(1500 * time.Millisecond)
	}
	return "", fmt.Errorf("azure extractive summary job timeout")
}

func compactSummary(summary string, maxSentences int, maxChars int) string {
	s := strings.TrimSpace(summary)
	if s == "" {
		return ""
	}
	if maxSentences > 0 {
		sentences := splitSummarySentences(s)
		if len(sentences) > 0 {
			if len(sentences) > maxSentences {
				sentences = sentences[:maxSentences]
			}
			s = strings.TrimSpace(strings.Join(sentences, " "))
		}
	}
	if maxChars > 0 && len(s) > maxChars {
		s = strings.TrimSpace(s[:maxChars])
		s = strings.TrimRight(s, ",;:-")
		if !strings.HasSuffix(s, ".") {
			s += "."
		}
	}
	return strings.Join(strings.Fields(s), " ")
}

func splitSummarySentences(summary string) []string {
	words := strings.Fields(summary)
	sentences := make([]string, 0, 2)
	current := make([]string, 0, len(words))

	for _, word := range words {
		current = append(current, word)
		if isSummarySentenceEnd(word) {
			sentences = append(sentences, strings.Join(current, " "))
			current = current[:0]
		}
	}
	if len(current) > 0 {
		sentences = append(sentences, strings.Join(current, " "))
	}

	return sentences
}

func isSummarySentenceEnd(word string) bool {
	trimmed := strings.TrimRight(word, "\"')]}”’")
	if trimmed == "" {
		return false
	}
	last := trimmed[len(trimmed)-1]
	if last != '.' && last != '!' && last != '?' {
		return false
	}
	if last == '.' && isSummaryAbbreviation(trimmed) {
		return false
	}
	return true
}

func isSummaryAbbreviation(word string) bool {
	normalized := strings.ToLower(strings.Trim(word, "\"'([{“‘"))
	normalized = strings.TrimRight(normalized, ".")
	if normalized == "" {
		return false
	}
	if len(normalized) == 1 && normalized[0] >= 'a' && normalized[0] <= 'z' {
		return true
	}

	abbreviations := map[string]struct{}{
		"mr": {}, "mrs": {}, "ms": {}, "dr": {}, "prof": {}, "sr": {}, "jr": {},
		"st": {}, "vs": {}, "etc": {}, "e.g": {}, "i.e": {},
	}
	if _, ok := abbreviations[normalized]; ok {
		return true
	}

	parts := strings.Split(normalized, ".")
	if len(parts) < 2 {
		return false
	}
	for _, part := range parts {
		if len(part) != 1 || part[0] < 'a' || part[0] > 'z' {
			return false
		}
	}
	return true
}

func extractAbstractiveSummaryFromJobStatus(body []byte) (summary string, done bool, failed bool, err error) {
	var root map[string]interface{}
	if err := json.Unmarshal(body, &root); err != nil {
		return "", false, false, err
	}
	status := strings.ToLower(strings.TrimSpace(anyString(root["status"])))
	switch status {
	case "failed", "cancelled", "canceled":
		return "", true, true, nil
	case "succeeded":
		// continue and try extraction
	default:
		return "", false, false, nil
	}

	tasks, _ := root["tasks"].(map[string]interface{})
	items, _ := tasks["items"].([]interface{})
	for _, it := range items {
		item, _ := it.(map[string]interface{})
		results, _ := item["results"].(map[string]interface{})
		docs, _ := results["documents"].([]interface{})
		for _, d := range docs {
			doc, _ := d.(map[string]interface{})
			if s := firstSummaryFromDocument(doc); s != "" {
				return s, true, false, nil
			}
		}
	}
	return "", true, false, nil
}

func extractExtractiveSummaryFromJobStatus(body []byte) (summary string, done bool, failed bool, err error) {
	var root map[string]interface{}
	if err := json.Unmarshal(body, &root); err != nil {
		return "", false, false, err
	}
	status := strings.ToLower(strings.TrimSpace(anyString(root["status"])))
	switch status {
	case "failed", "cancelled", "canceled":
		return "", true, true, nil
	case "succeeded":
	default:
		return "", false, false, nil
	}

	tasks, _ := root["tasks"].(map[string]interface{})
	items, _ := tasks["items"].([]interface{})
	for _, it := range items {
		item, _ := it.(map[string]interface{})
		results, _ := item["results"].(map[string]interface{})
		docs, _ := results["documents"].([]interface{})
		for _, d := range docs {
			doc, _ := d.(map[string]interface{})
			if s := firstExtractiveSummaryFromDocument(doc); s != "" {
				return s, true, false, nil
			}
		}
	}
	return "", true, false, nil
}

func extractConversationalSummaryFromJobStatus(body []byte) (summary string, done bool, failed bool, err error) {
	var root map[string]interface{}
	if err := json.Unmarshal(body, &root); err != nil {
		return "", false, false, err
	}
	status := strings.ToLower(strings.TrimSpace(anyString(root["status"])))
	switch status {
	case "failed", "cancelled", "canceled":
		return "", true, true, nil
	case "succeeded":
	default:
		return "", false, false, nil
	}

	byAspect := make(map[string][]string)
	var fallback []string
	tasks, _ := root["tasks"].(map[string]interface{})
	items, _ := tasks["items"].([]interface{})
	for _, it := range items {
		item, _ := it.(map[string]interface{})
		results, _ := item["results"].(map[string]interface{})
		conversations, _ := results["conversations"].([]interface{})
		for _, c := range conversations {
			conversation, _ := c.(map[string]interface{})
			summaries, _ := conversation["summaries"].([]interface{})
			for _, s := range summaries {
				summaryItem, _ := s.(map[string]interface{})
				text := strings.TrimSpace(anyString(summaryItem["text"]))
				if text == "" {
					continue
				}
				aspect := strings.ToLower(strings.TrimSpace(anyString(summaryItem["aspect"])))
				if aspect == "" {
					aspect = "summary"
				}
				byAspect[aspect] = append(byAspect[aspect], text)
				fallback = append(fallback, text)
			}
		}
	}

	var parts []string
	for _, aspect := range []string{"issue", "resolution"} {
		parts = append(parts, byAspect[aspect]...)
	}
	if len(parts) == 0 {
		for _, aspect := range []string{"recap", "narrative", "summary"} {
			parts = append(parts, byAspect[aspect]...)
		}
	}
	if len(parts) == 0 {
		parts = fallback
	}
	return strings.TrimSpace(strings.Join(parts, " ")), true, false, nil
}

func azureConversationItems(conversation []map[string]interface{}) []map[string]string {
	items := make([]map[string]string, 0, len(conversation))
	participantBySpeaker := make(map[string]string)
	nextAgent := 1
	nextCustomer := 1
	for _, segment := range conversation {
		text, _ := segment["text"].(string)
		text = strings.TrimSpace(text)
		if text == "" {
			continue
		}

		role := azureConversationRole(segment)
		speaker := strings.TrimSpace(anyString(segment["speaker"]))
		if speaker == "" {
			speaker = fmt.Sprintf("%s_%d", role, len(items)+1)
		}
		participantID, ok := participantBySpeaker[speaker]
		if !ok {
			if role == "Agent" {
				participantID = fmt.Sprintf("Agent_%d", nextAgent)
				nextAgent++
			} else {
				participantID = fmt.Sprintf("Customer_%d", nextCustomer)
				nextCustomer++
			}
			participantBySpeaker[speaker] = participantID
		}

		items = append(items, map[string]string{
			"text":          text,
			"id":            fmt.Sprintf("%d", len(items)+1),
			"role":          role,
			"participantId": participantID,
		})
	}
	return items
}

func azureConversationRole(segment map[string]interface{}) string {
	if role := normalizedAzureRole(anyString(segment["role"])); role != "" {
		return role
	}
	if details, ok := segment["speakerDetails"].(map[string]interface{}); ok {
		if role := normalizedAzureRole(anyString(details["role"])); role != "" {
			return role
		}
	}

	speaker := strings.ToLower(strings.TrimSpace(anyString(segment["speaker"])))
	if strings.Contains(speaker, "agent") {
		return "Agent"
	}
	if strings.Contains(speaker, "customer") || strings.Contains(speaker, "caller") {
		return "Customer"
	}
	if speaker == "0" {
		return "Agent"
	}
	return "Customer"
}

func normalizedAzureRole(role string) string {
	switch strings.ToLower(strings.TrimSpace(role)) {
	case "agent":
		return "Agent"
	case "customer", "caller":
		return "Customer"
	default:
		return ""
	}
}

func firstSummaryFromDocument(doc map[string]interface{}) string {
	candidates := []string{"summaries", "abstractiveSummaries"}
	for _, key := range candidates {
		if arr, ok := doc[key].([]interface{}); ok && len(arr) > 0 {
			if m, ok := arr[0].(map[string]interface{}); ok {
				if txt := anyString(m["text"]); strings.TrimSpace(txt) != "" {
					return strings.TrimSpace(txt)
				}
			}
		}
	}
	if txt := anyString(doc["summary"]); strings.TrimSpace(txt) != "" {
		return strings.TrimSpace(txt)
	}
	return ""
}

func firstExtractiveSummaryFromDocument(doc map[string]interface{}) string {
	sentences, _ := doc["sentences"].([]interface{})
	parts := make([]string, 0, len(sentences))
	for _, sentence := range sentences {
		item, _ := sentence.(map[string]interface{})
		text := strings.TrimSpace(anyString(item["text"]))
		if text != "" {
			parts = append(parts, text)
		}
	}
	return strings.TrimSpace(strings.Join(parts, " "))
}

func anyString(v interface{}) string {
	if s, ok := v.(string); ok {
		return s
	}
	return ""
}
