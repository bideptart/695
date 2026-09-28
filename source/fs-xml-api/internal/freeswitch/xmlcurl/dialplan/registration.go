package dialplan

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"go.uber.org/zap"
)

type kamailioRPCRequest struct {
	ID      int      `json:"id"`
	JSONRPC string   `json:"jsonrpc"`
	Method  string   `json:"method"`
	Params  []string `json:"params"`
}

type kamailioRPCResponse struct {
	Result any `json:"result"`
	Error  *struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
	} `json:"error"`
}

func (d Dialplan) shouldIncludeExtensionDevice(userID, deviceType, domain string) bool {
	if deviceType == "" {
		return true
	}
	registered, ok := d.lookupKamailioRegistration(userID, deviceType, domain)
	if ok {
		return registered
	}
	// Preserve the previous fan-out if the RPC path is unavailable so we do not
	// accidentally stop ringing live devices because of a lookup outage.
	return true
}

func (d Dialplan) lookupKamailioRegistration(userID, deviceType, domain string) (bool, bool) {
	if d.kamailioRPCAddr == "" {
		return false, false
	}

	aor := fmt.Sprintf("%s%s@%s", userID, deviceType, domain)
	reqBody, err := json.Marshal(kamailioRPCRequest{
		ID:      1,
		JSONRPC: "2.0",
		Method:  "ul.lookup",
		Params:  []string{"location", aor},
	})
	if err != nil {
		d.logger.Warn("failed to encode kamailio registration lookup", zap.String("aor", aor), zap.Error(err))
		return false, false
	}

	req, err := http.NewRequest(http.MethodPost, d.kamailioRPCAddr, bytes.NewReader(reqBody))
	if err != nil {
		d.logger.Warn("failed to build kamailio registration lookup request", zap.String("aor", aor), zap.Error(err))
		return false, false
	}
	req.Header.Set("Content-Type", "application/json")

	client := &http.Client{Timeout: 2 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		d.logger.Warn("kamailio registration lookup failed", zap.String("aor", aor), zap.Error(err))
		return false, false
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		d.logger.Warn("failed to read kamailio registration lookup response", zap.String("aor", aor), zap.Error(err))
		return false, false
	}

	var rpcResp kamailioRPCResponse
	if err := json.Unmarshal(body, &rpcResp); err != nil {
		d.logger.Warn("failed to decode kamailio registration lookup response", zap.String("aor", aor), zap.ByteString("body", body), zap.Error(err))
		return false, false
	}

	if rpcResp.Error != nil {
		msg := strings.ToLower(strings.TrimSpace(rpcResp.Error.Message))
		if strings.Contains(msg, "not found") || strings.Contains(msg, "no record") || strings.Contains(msg, "not enough parameters") {
			return false, true
		}
		d.logger.Warn("kamailio registration lookup returned rpc error", zap.String("aor", aor), zap.Int("code", rpcResp.Error.Code), zap.String("message", rpcResp.Error.Message))
		return false, false
	}

	registered := hasKamailioContacts(rpcResp.Result)
	d.logger.Debug("kamailio registration gate", zap.String("aor", aor), zap.Bool("registered", registered))
	return registered, true
}

func hasKamailioContacts(result any) bool {
	if result == nil {
		return false
	}

	switch v := result.(type) {
	case []any:
		if len(v) == 0 {
			return false
		}
		for _, item := range v {
			if hasKamailioContacts(item) {
				return true
			}
		}
		return false
	case map[string]any:
		for key, value := range v {
			lowerKey := strings.ToLower(key)
			if (strings.Contains(lowerKey, "contact") || strings.Contains(lowerKey, "received")) && hasKamailioContacts(value) {
				return true
			}
		}
		return false
	case string:
		trimmed := strings.TrimSpace(v)
		if trimmed == "" {
			return false
		}
		lower := strings.ToLower(trimmed)
		return !strings.Contains(lower, "not found") && !strings.Contains(lower, "aor") && !strings.Contains(lower, "0 contacts")
	default:
		b, err := json.Marshal(v)
		if err != nil {
			return false
		}
		return hasKamailioContacts(string(b))
	}
}
