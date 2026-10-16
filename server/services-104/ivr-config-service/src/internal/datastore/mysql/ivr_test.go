package mysql

import "testing"

func TestTenantSchema(t *testing.T) {
	cases := map[string]string{
		"1789462060143.mycountrymobile.com":           "mcm_1789462060143",
		"ACME.mycountrymobile.com":                    "mcm_ACME",
		"x`; drop database y; --.mycountrymobile.com": "",
		"1789462060143.example.com":                   "",
		".mycountrymobile.com":                        "",
		"a.b.mycountrymobile.com":                     "",
		"":                                            "",
	}
	for in, want := range cases {
		if got := TenantSchema(in); got != want {
			t.Errorf("TenantSchema(%q) = %q, want %q", in, got, want)
		}
	}
	for _, id := range []string{"fc641260-b113-4455-86ad-319d1bd2195e"} {
		if !menuIDPattern.MatchString(id) {
			t.Errorf("menu id %q refused", id)
		}
	}
	for _, id := range []string{"x' or '1'='1", "a b", ""} {
		if menuIDPattern.MatchString(id) {
			t.Errorf("menu id %q accepted", id)
		}
	}
}
