package directory

import (
	"context"
	"fmt"
	"strings"

	"bitbucket.org/capanicus/ucaas-directory-manager/internal/datastore"
	"go.uber.org/zap"
)

func (d Directory) UserInfo(ctx context.Context, user string, domain string) ([]datastore.SIPUser, bool) {
	p, ok := d.ds.UserGroupLookup(user, domain)
	if !ok {
		d.logger.Info("User not found", zap.String("domain", domain), zap.String("User", user))
		return []datastore.SIPUser{}, false
	}
	counter := 0
	for _, m := range p {
		n := []string{}
		n = append(n, fmt.Sprintf("presence_id=%s@%s", m.Exten, m.Domain))
		if strings.HasSuffix(m.Exten, "_hw") {
			n = append(n, "absolute_codec_string=pcmu,pcma,opus")
		} else {
			n = append(n, "absolute_codec_string=opus")
		}
		n = append(n, "sip_h_X-WebRTC=true")
		n = append(n, "media_webrtc=true")
		if !strings.HasSuffix(m.Exten, "_web") && !strings.HasSuffix(m.Exten, "_hw") {
			n = append(n, "sip_h_X-Mobile=true")
		}

		v := strings.Join(n, ":")
		dialString := fmt.Sprintf("{^^:%s}sofia/internal/sip:%s@%s;fs_path=sip:${distributor sipcore ${sofia profile internal gwlist down}}", v, m.Exten, m.Domain)
		p[counter].DialString = dialString
		counter = counter + 1
	}
	return p, true
}
