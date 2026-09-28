package dialplan

import (
	"fmt"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
)

const PHONE = "PHONE"

func (d Dialplan) callTypeDialplanXML(ft string, fv string, domain string) []datastore.ActionXML {
	a := []datastore.ActionXML{}

	switch ft {
	case "GROUP", "DEPARTMENT":
		a = append(a, datastore.ActionXML{
			Application: "transfer",
			Data:        fv + " XML department",
		})
		return a
	case "AI":
		a = append(a, datastore.ActionXML{
			Application: "transfer",
			Data:        fv + " XML ai",
		})
		return a
	case "IVR":
		a = append(a, datastore.ActionXML{
			Application: "transfer",
			Data:        fmt.Sprintf("%s XML ivr", fv),
		})
		return a
	case "QUEUE":
		a = append(a, datastore.ActionXML{
			Application: "transfer",
			Data:        fmt.Sprintf("%s XML queue", fv),
		})
		// a = append(a, datastore.ActionXML{
		// 	Application: "callcenter",
		// 	Data:        fmt.Sprintf("%s@%s", fv, domain),
		// })
		return a
	case "CLIENT":
		a = append(a, datastore.ActionXML{
			Application: "transfer",
			Data:        fmt.Sprintf("%s XML client", fv),
		})
		// a = append(a, datastore.ActionXML{
		// 	Application: "callcenter",
		// 	Data:        fmt.Sprintf("%s@%s", fv, domain),
		// })
		return a
	case "EXTENSION":
		a = append(a, datastore.ActionXML{
			Application: "transfer",
			Data:        fmt.Sprintf("%s XML extension", fv),
		})
		return a
	case "MESSAGE", "GREETING":
		a = append(a, datastore.ActionXML{
			Application: "transfer",
			Data:        fv + " XML message",
		})
		return a
	case "PLAYMESSAGE":
		a = append(a, datastore.ActionXML{
			Application: "answer",
			Data:        "",
		})
		a = append(a, datastore.ActionXML{
			Application: "playback",
			Data:        "silence_stream://2000", // 2 seconds silence
		})
		a = append(a, datastore.ActionXML{
			Application: "playback",
			Data:        fv,
		})
		return a
	case PHONE:
		a = append(a, datastore.ActionXML{
			Application: "transfer",
			Data:        fv + " XML number",
		})
		return a
	case "VOICEMAIL":
		a = append(a, datastore.ActionXML{
			Application: "transfer",
			Data:        fv + " XML voicemail",
		})
		return a
	case "VOICEMAILGROUP":
		a = append(a, datastore.ActionXML{
			Application: "transfer",
			Data:        fv + " XML voicemailgroup",
		})
		return a
	case "CONFERENCE":
		a = append(a, datastore.ActionXML{
			Application: "conference",
			Data:        fmt.Sprintf("%s@%s", fv, domain),
		})
		return a
	case "HANGUP":
		a = append(a, datastore.ActionXML{
			Application: "hangup",
			Data:        "",
		})
		return a
	default:
		return a
	}
}
