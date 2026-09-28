package dialplan

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
	"go.uber.org/zap"
)

type ContactData struct {
	ID          string `json:"contactUuid"`
	FirstName   string `json:"firstName"`
	LastName    string `json:"lastName"`
	Email       string `json:"email"`
	Phone       string `json:"phone"`
	Gender      string `json:"gender"`
	DOB         string `json:"dob"`
	IsVIP       bool   `json:"is_vip"`
	IsBlocked   bool   `json:"is_blocked"`
	ContactType string `json:"type"`
	SourceCRM   string `json:"sourceCRM"`
}

type ContactResponse struct {
	Success bool         `json:"success"`
	Data    *ContactData `json:"data"`
}

func (d Dialplan) contactXML(cidNumber string, domain string, companyUuid string, dbName string, source string) ([]datastore.ActionXML, bool) {
	a := []datastore.ActionXML{}
	if len(cidNumber) < 8 {
		d.logger.Debug("contact search skipped for short number", zap.String("phone", cidNumber))
		return a, false
	}
	// Build request body as JSON
	reqBody := map[string]string{"phone": cidNumber, "company_uuid": companyUuid, "db_name": dbName}
	reqBodyJSON, err := json.Marshal(reqBody)
	if err != nil {
		d.logger.Error("error marshalling contact request", zap.Error(err))
		return a, false
	}

	d.logger.Debug("contact search request", zap.String("body", string(reqBodyJSON)))

	// Create context with 5 second timeout
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// Make POST request to contact search API with timeout
	apiURL := fmt.Sprintf("%s/contact/search", d.httpExternalAPIAddr)
	req, err := http.NewRequestWithContext(ctx, "POST", apiURL, bytes.NewBuffer(reqBodyJSON))
	if err != nil {
		d.logger.Error("error creating contact request", zap.String("api", apiURL), zap.Error(err))
		return a, false
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "bearer "+d.PrivateCallSecret)

	d.logger.Debug("calling contact search API", zap.String("url", apiURL), zap.String("method", "POST"))

	client := &http.Client{Timeout: 5 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		d.logger.Error("error calling contact search API", zap.String("api", apiURL), zap.Error(err), zap.String("phone", cidNumber))
		return a, false
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		d.logger.Error("contact search API returned non-200 status", zap.String("api", apiURL), zap.Int("status", resp.StatusCode), zap.String("phone", cidNumber))
		return a, false
	}

	respBody, err := io.ReadAll(resp.Body)
	if err != nil {
		d.logger.Error("error reading contact response", zap.String("api", apiURL), zap.Error(err))
		return a, false
	}

	d.logger.Debug("contact search response", zap.String("body", string(respBody)))

	var contactResponse ContactResponse
	err = json.Unmarshal(respBody, &contactResponse)
	if err != nil {
		d.logger.Error("error unmarshalling contact response", zap.String("api", apiURL), zap.Error(err), zap.String("response", string(respBody)))
		return a, false
	}

	// Check if contact was found
	if !contactResponse.Success || contactResponse.Data == nil {
		d.logger.Debug("contact not found", zap.String("phone", cidNumber), zap.String("company_uuid", companyUuid))
		return a, false
	}

	if contactResponse.Data.IsBlocked {
		a = append(a, d.addSetAction("set", fmt.Sprintf("DIALSTATUS=BLOCKED_CONTACT")))
		d.logger.Debug("contact is blocked", zap.String("phone", cidNumber), zap.String("company_uuid", companyUuid))
		return a, true
	}

	// Only set contact headers if we have actual contact data
	if contactResponse.Data.ID == "" && (contactResponse.Data.FirstName == "" && contactResponse.Data.LastName == "") {
		d.logger.Debug("contact data is empty", zap.String("phone", cidNumber), zap.String("company_uuid", companyUuid))
		return a, false
	}

	// Populate contact information
	a = append(a,
		d.addSetAction("export", fmt.Sprintf("is_vip=%t", contactResponse.Data.IsVIP)),
		d.addSetAction("export", fmt.Sprintf("sip_h_X-ContactUuid=%s", contactResponse.Data.ID)),
		d.addSetAction("export", fmt.Sprintf("sip_h_X-ContactName=%s", contactResponse.Data.FirstName+" "+contactResponse.Data.LastName)),
		d.addSetAction("export", fmt.Sprintf("sip_h_X-ContactType=%s", contactResponse.Data.ContactType)),
		d.addSetAction("export", fmt.Sprintf("sip_h_X-Call-Source=%s", contactResponse.Data.SourceCRM)),
	)
	if source == "number" {
		a = append(a,
			d.addSetAction("export", fmt.Sprintf("sip_h_X-ForwardName=%s", contactResponse.Data.FirstName+" "+contactResponse.Data.LastName)),
			d.addSetAction("set", fmt.Sprintf("forward_name=%s", contactResponse.Data.FirstName+" "+contactResponse.Data.LastName)),
		)
	}

	return a, false
}
