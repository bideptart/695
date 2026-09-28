package asr

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"time"

	"github.com/golang-jwt/jwt"
	"go.uber.org/zap"
)

type GetUrlResponse struct {
	Success bool `json:"success"`
	Data    Data `json:"data"`
}

type Data struct {
	GetUrlResponseData GetUrlResponseData `json:"result"`
}

type GetUrlResponseData struct {
	MediaUrl string `json:"url"`
	Filename string `json:"file_name"`
}

func (c ASR) httpPostmediaapi(url string, val []byte) ([]byte, bool) {

	// Send HTTP POST request

	req, err := http.NewRequest("POST", url, bytes.NewBuffer(val))
	if err != nil {
		c.logger.Error("Error making HTTP POST request", zap.String("api", url), zap.Error(err))
		return nil, false
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "bearer "+c.createToken("asr"))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "bearer "+c.PrivateCallSecret)
	client := &http.Client{}
	resp, err := client.Do(req)
	if err != nil {
		c.logger.Error("error reading response", zap.String("api", url), zap.Error(err))
		return nil, false
	}
	defer resp.Body.Close()

	b, err := io.ReadAll(resp.Body)
	if err != nil {
		c.logger.Error("error reading response", zap.String("api", url), zap.Error(err))
		return b, false
	}

	// Handle non-200 responses
	if resp.StatusCode != http.StatusOK {
		c.logger.Warn("Received non-OK response", zap.String("api", url), zap.Int("status_code", resp.StatusCode), zap.ByteString("response", b))
		return nil, false
	}

	return b, true
}

func (c ASR) httpPostapi(url string, val []byte) ([]byte, bool) {

	// Send HTTP POST request

	req, err := http.NewRequest("POST", url, bytes.NewBuffer(val))
	if err != nil {
		c.logger.Error("Error making HTTP POST request", zap.String("api", url), zap.Error(err))
		return nil, false
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "bearer "+c.createToken("asr"))
	client := &http.Client{}
	resp, err := client.Do(req)
	if err != nil {
		c.logger.Error("error reading response", zap.String("api", url), zap.Error(err))
		return nil, false
	}
	defer resp.Body.Close()

	b, err := io.ReadAll(resp.Body)
	if err != nil {
		c.logger.Error("error reading response", zap.String("api", url), zap.Error(err))
		return b, false
	}

	// Handle non-200 responses
	if resp.StatusCode != http.StatusOK {
		c.logger.Warn("Received non-OK response", zap.String("api", url), zap.Int("status_code", resp.StatusCode), zap.ByteString("response", b))
		return nil, false
	}

	return b, true
}

func (c ASR) httpPutapi(directory string, filename string, url string) bool {
	rp := fmt.Sprintf("%s%s", directory, filename)
	rf, err := os.Open(rp)
	if err != nil {
		c.logger.Error("error opening transcript:", zap.Error(err))
		return false
	}
	defer rf.Close()
	req, err := http.NewRequest("PUT", url, rf)
	if err != nil {
		c.logger.Error("error put on storage media url:", zap.Error(err))
		return false
	}
	req.Header.Set("Content-Type", "application/json")

	client := &http.Client{}
	resp, err := client.Do(req)
	if err != nil {
		c.logger.Error("error in reading storage media response:", zap.Error(err))
		return false
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		c.logger.Error("error putting media files")
		return false
	}
	return true
}

func (c ASR) getUploadUrl(filetype string, contentType string, getUrlResponse *GetUrlResponse, filename string, recordFileSize string, accountcode string, mediaURL string) bool {

	val := map[string]string{"type": filetype, "uuid": accountcode, "file_name": filename}

	jsn, err := json.Marshal(val)
	if err != nil {
		c.logger.Fatal("error making json:", zap.Error(err))
		return false
	}

	url := fmt.Sprintf("%s/direct/upload/url", mediaURL)
	resp, ok := c.httpPostmediaapi(url, jsn)
	if !ok {
		return false
	}

	err = json.Unmarshal(resp, &getUrlResponse)
	if err != nil {
		c.logger.Error("error unmarshing response", zap.String("api", url), zap.Error(err))
		return false
	}
	return true
}

func (c ASR) createToken(username string) string {
	token := jwt.NewWithClaims(jwt.SigningMethodHS256,
		jwt.MapClaims{
			"username": username,
			"exp":      time.Now().Add(time.Hour * 24).Unix(),
		})

	tokenString, err := token.SignedString(c.jwtSecretKey)
	if err != nil {
		return ""
	}

	return tokenString
}

// formatTimestamp converts milliseconds to HH:MM:SS.mmm format (standalone helper for providers)
func formatTimestamp(milliseconds int) string {
	hours := milliseconds / 3600000
	milliseconds -= hours * 3600000

	minutes := milliseconds / 60000
	milliseconds -= minutes * 60000

	seconds := milliseconds / 1000
	milliseconds -= seconds * 1000

	return fmt.Sprintf("%02d:%02d:%02d.%03d", hours, minutes, seconds, milliseconds)
}

// formatTimestamp converts milliseconds to HH:MM:SS.mmm format
func (c ASR) formatTimestamp(milliseconds int) string {
	hours := milliseconds / 3600000
	milliseconds -= hours * 3600000

	minutes := milliseconds / 60000
	milliseconds -= minutes * 60000

	seconds := milliseconds / 1000
	milliseconds -= seconds * 1000

	return fmt.Sprintf("%02d:%02d:%02d.%03d", hours, minutes, seconds, milliseconds)
}
