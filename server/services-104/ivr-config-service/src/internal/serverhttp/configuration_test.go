package serverhttp

import (
	"encoding/xml"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/datastore"
	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/freeswitch/xmlcurl/configuration/callcenter"
	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/freeswitch/xmlcurl/configuration/ivr"
	"go.uber.org/zap"
)

type fakeDS struct{ menus map[string]datastore.IVR }

func (f fakeDS) IvrsLookup(id string, domain string) (datastore.IVR, bool) {
	m, ok := f.menus[id]
	return m, ok
}
func (f fakeDS) CallCenterLookup(string, string) (datastore.CallcenterData, bool) {
	return datastore.CallcenterData{}, false
}
func (f fakeDS) CallCenterLookupAll() ([]datastore.CallcenterData, bool) { return nil, false }
func (f fakeDS) Close()                                                  {}

const (
	company = "11111111-2222-3333-4444-555555555555"
	menuID  = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
)

func newHandler(t *testing.T) (httpHandler, string) {
	t.Helper()
	media := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer test-secret" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		switch r.URL.Path {
		case "/direct/" + company + "/greeting/menu.mp3", "/direct/" + company + "/greeting/welcome.mp3",
			"/direct/default/recording/mcm-default-welcome.mp3":
			_, _ = w.Write([]byte("ID3fake-mp3-bytes"))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(media.Close)
	sounds := t.TempDir()
	t.Setenv("IVR_SOUNDS_DIR", sounds)
	t.Setenv("PRIVATE_CALL_SECRET", "test-secret")
	t.Setenv("FFMPEG_PATH", filepath.Join(sounds, "no-ffmpeg-here"))

	m := datastore.IVR{Uuid: menuID, Timeout: "5000", MaxFailures: 4, MaxTimeouts: 3}
	m.Setting.Media.Menu.Enabled = true
	m.Setting.Media.Menu.Value = "menu.mp3"
	m.Setting.Media.Welcome.Enabled = true
	m.Setting.Media.Welcome.Value = "welcome.mp3"
	m.Options = []datastore.Options{
		{Key: 1, Type: "EXTENSION", Value: "1001", Name: `Sales & "Support" <main>`},
		{Key: 2, Type: "VOICEMAIL", Value: "1002", Name: "Bob's line"},
		{Key: 3, Type: "GREETING", Value: "hours.mp3", Name: "Hours"},
	}
	stock := datastore.IVR{Uuid: "stock-menu", Timeout: "5000"}
	stock.Setting.Media.Menu.Value = "mcm-default-welcome.mp3"
	evil := datastore.IVR{Uuid: "evil-menu", Timeout: "5000"}
	evil.Setting.Media.Menu.Value = "../../../../etc/cron.d/x"
	ds := fakeDS{menus: map[string]datastore.IVR{menuID: m, "stock-menu": stock, "evil-menu": evil}}

	logger := zap.NewNop()
	iv, err := ivr.New(ds, logger, "", "", media.URL)
	if err != nil {
		t.Fatal(err)
	}
	cc, err := callcenter.New(ds, logger, "", "", media.URL)
	if err != nil {
		t.Fatal(err)
	}
	return httpHandler{
		ivrTemplateFilePath:        "../../templates/ivr.conf.xml",
		callcenterTemplateFilePath: "../../templates/callcenter.conf.xml",
		notFoundTemplateFile:       "../../templates/notfound.xml",
		ivr:                        iv,
		callcenter:                 cc,
		logger:                     logger,
	}, sounds
}

func post(h httpHandler, form url.Values) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodPost, "/v1/configuration", strings.NewReader(form.Encode()))
	r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	w := httptest.NewRecorder()
	h.configurationHandler(w, r)
	return w
}

func ivrForm(menu string) url.Values {
	return url.Values{
		"section": {"configuration"}, "tag_name": {"configuration"}, "key_name": {"name"},
		"key_value": {"ivr.conf"}, "Menu-Name": {menu}, "variable_current_application": {"ivr"},
		"variable_sip_h_X-Domain": {"1789462060143.mycountrymobile.com"}, "variable_company_uuid": {company},
	}
}

type menuDoc struct {
	Menus []struct {
		Name       string `xml:"name,attr"`
		GreetLong  string `xml:"greet-long,attr"`
		GreetShort string `xml:"greet-short,attr"`
		Invalid    string `xml:"invalid-sound,attr"`
		Exit       string `xml:"exit-sound,attr"`
		Entries    []struct {
			Action string `xml:"action,attr"`
			Digits string `xml:"digits,attr"`
			Param  string `xml:"param,attr"`
		} `xml:"entry"`
	} `xml:"section>configuration>menus>menu"`
}

func isNotFound(t *testing.T, w *httptest.ResponseRecorder) {
	t.Helper()
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `status="not found"`) {
		t.Fatalf("want 200 not-found, got %d %q", w.Code, w.Body.String())
	}
}

func TestOtherSectionsAreNotFound(t *testing.T) {
	h, _ := newHandler(t)
	for _, name := range []string{"sofia.conf", "conference.conf", "switch.conf", "acl.conf", "", "callcenter.conf"} {
		isNotFound(t, post(h, url.Values{"section": {"configuration"}, "key_value": {name}}))
	}
	// Directory and dialplan shapes too, in case a binding is ever pointed here.
	isNotFound(t, post(h, url.Values{"section": {"directory"}, "key_value": {"1000.mycountrymobile.com"}}))
	isNotFound(t, post(h, url.Values{"section": {"dialplan"}}))
}

func TestUnknownMenuIsNotFound(t *testing.T) {
	h, _ := newHandler(t)
	isNotFound(t, post(h, ivrForm("no-such-menu")))
	f := ivrForm(menuID)
	f.Del("Menu-Name")
	isNotFound(t, post(h, f))
}

func TestMenuRendersValidXML(t *testing.T) {
	h, sounds := newHandler(t)
	w := post(h, ivrForm(menuID))
	if w.Code != http.StatusOK {
		t.Fatalf("status %d", w.Code)
	}
	var d menuDoc
	if err := xml.Unmarshal(w.Body.Bytes(), &d); err != nil {
		t.Fatalf("not well-formed: %v\n%s", err, w.Body.String())
	}
	if len(d.Menus) != 1 || d.Menus[0].Name != menuID {
		t.Fatalf("menus: %+v", d.Menus)
	}
	m := d.Menus[0]
	menuPath := filepath.Join(sounds, company, "menu.mp3")
	welcomePath := filepath.Join(sounds, company, "welcome.mp3")
	if m.GreetLong != "file_string://"+welcomePath+"!"+menuPath {
		t.Errorf("greet-long %q", m.GreetLong)
	}
	if m.GreetShort != menuPath {
		t.Errorf("greet-short %q", m.GreetShort)
	}
	if m.Invalid != ivr.StockInvalidSound || m.Exit != ivr.StockExitSound {
		t.Errorf("invalid %q exit %q", m.Invalid, m.Exit)
	}
	for _, p := range []string{menuPath, welcomePath} {
		if b, err := os.ReadFile(p); err != nil || !strings.HasPrefix(string(b), "ID3") {
			t.Errorf("prompt %s not cached: %v", p, err)
		}
	}
	keys := map[string]string{}
	for _, e := range m.Entries {
		keys[e.Digits] = e.Param
	}
	if !strings.Contains(keys["1"], `forward_name='Sales & "Support" <main>'`) || !strings.Contains(keys["1"], "transfer:'1001 XML extension' inline") {
		t.Errorf("key 1 param %q", keys["1"])
	}
	if !strings.Contains(keys["2"], `forward_name='Bob\'s line'`) {
		t.Errorf("key 2 param %q", keys["2"])
	}
	if !strings.Contains(keys["3"], "transfer:'hours.mp3 XML message'") {
		t.Errorf("key 3 param %q", keys["3"])
	}
	if _, ok := keys["*"]; !ok {
		t.Errorf("menu-top entry missing")
	}
}

func TestStockPromptFallsBackToDefaultFolder(t *testing.T) {
	h, sounds := newHandler(t)
	var d menuDoc
	if err := xml.Unmarshal(post(h, ivrForm("stock-menu")).Body.Bytes(), &d); err != nil {
		t.Fatal(err)
	}
	want := filepath.Join(sounds, company, "mcm-default-welcome.mp3")
	if d.Menus[0].GreetLong != want || d.Menus[0].GreetShort != want {
		t.Errorf("stock prompt: %+v", d.Menus[0])
	}
}

func TestPathTraversalNameIsRefused(t *testing.T) {
	h, sounds := newHandler(t)
	var d menuDoc
	if err := xml.Unmarshal(post(h, ivrForm("evil-menu")).Body.Bytes(), &d); err != nil {
		t.Fatal(err)
	}
	if d.Menus[0].GreetLong != ivr.NoPromptGreeting || d.Menus[0].GreetShort != ivr.NoPromptGreeting {
		t.Errorf("unsafe name rendered: %q / %q", d.Menus[0].GreetLong, d.Menus[0].GreetShort)
	}
	matches, _ := filepath.Glob(filepath.Join(sounds, "*", "*"))
	for _, m := range matches {
		if strings.Contains(m, "cron") {
			t.Errorf("wrote %s", m)
		}
	}
}
