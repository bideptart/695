package dialplan

import (
	"context"
	"fmt"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
)

func (d Dialplan) voicemailXML(ctx context.Context, user datastore.SIPUser) []datastore.ActionXML {
	x := []datastore.ActionXML{}
	x = append(x, datastore.ActionXML{
		Application: "set",
		Data:        fmt.Sprintf("mailbox=%s", user.Mailbox),
	})
	x = append(x, datastore.ActionXML{
		Application: "set",
		Data:        fmt.Sprintf("timezone=%s", user.TimeZone),
	})
	x = append(x, datastore.ActionXML{
		Application: "answer",
		Data:        "",
	})
	x = append(x, datastore.ActionXML{
		Application: "lua",
		Data:        "/etc/freeswitch/scripts/voicemail.lua",
	})
	return x
}

func (d Dialplan) playVoicemailXML(voicemailUrl string) []datastore.ActionXML {
	x := []datastore.ActionXML{}
	x = append(x, datastore.ActionXML{
		Application: "answer",
		Data:        "",
	})
	if voicemailUrl != "" && voicemailUrl != "DEFAULT" {
		x = append(x, datastore.ActionXML{
			Application: "playback",
			Data:        voicemailUrl,
		})
	} else {
		x = append(x, datastore.ActionXML{
			Application: "playback",
			Data:        fmt.Sprintf("%svm-nobodyavail.wav", CustomIVRPath),
		})
		x = append(x, datastore.ActionXML{
			Application: "playback",
			Data:        fmt.Sprintf("%svm-intro.wav", CustomIVRPath),
		})
	}
	return x
}

func (d Dialplan) saveVoicemailXML(officeHour bool, voicemailUrl string) []datastore.ActionXML {
	x := []datastore.ActionXML{}
	x = append(x, datastore.ActionXML{
		Application: "answer",
		Data:        "",
	})
	if voicemailUrl != "" && voicemailUrl != "DEFAULT" {
		x = append(x, datastore.ActionXML{
			Application: "playback",
			Data:        voicemailUrl,
		})
	} else {
		x = append(x, datastore.ActionXML{
			Application: "playback",
			Data:        fmt.Sprintf("%svm-nobodyavail.wav", CustomIVRPath),
		})
		x = append(x, datastore.ActionXML{
			Application: "playback",
			Data:        fmt.Sprintf("%svm-intro.wav", CustomIVRPath),
		})
	}
	x = append(x, datastore.ActionXML{
		Application: "export",
		Data:        "is_voicemail=true",
	})
	x = append(x, datastore.ActionXML{
		Application: "lua",
		Data:        "/etc/freeswitch/scripts/save-voicemail.lua",
	})
	return x
}
