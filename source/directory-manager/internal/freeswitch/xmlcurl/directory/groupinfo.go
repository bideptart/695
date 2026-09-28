package directory

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"

	"bitbucket.org/capanicus/ucaas-directory-manager/internal/datastore"
	"go.uber.org/zap"
)

func (d Directory) GroupInfo(ctx context.Context, group string, domain string) (datastore.Group, bool) {
	var client http.Client
	resp, err := client.Get(fmt.Sprintf("%s/group-info?domain=%s&group_extension=%s", d.httpExternalAPIAddr, domain, group))
	g := datastore.Group{}
	if err != nil {
		d.logger.Error("Error getting HTTP", zap.Error(err))
		return g, false
	}
	var groupResponse datastore.GroupResponse
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusOK {
		bodyBytes, err := io.ReadAll(resp.Body)
		if err != nil {
			d.logger.Error("No HTTP Response from group-info API", zap.Error(err))
			return g, false
		}
		bodyString := string(bodyBytes)
		fmt.Printf("bodyString: %v\n", bodyString)
		json.Unmarshal(bodyBytes, &groupResponse)
		p := []datastore.SIPUser{}
		for _, m := range groupResponse.ResponseData.Member {
			fmt.Printf("m.Exten: %v\n", m.Exten)
			u, ok := d.UserInfo(ctx, m.Exten, domain)
			if !ok {
				d.logger.Info("group not found", zap.String("domain", domain), zap.String("group", m.Exten))
				return g, false
			}
			p = append(p, u...)
		}
		g.Domain = domain
		g.GroupExten = group
		g.Member = p
	} else {
		d.logger.Debug("Group Not Found")
		return g, false
	}
	return g, true
}
