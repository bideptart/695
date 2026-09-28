package datastore

type DS interface {
	SIPUserData(username string, domain string) (SIPUserData, bool)
	Close()
}

type SIPUserData struct {
	ID       string
	Username string
	Domain   string
	Password string
}
