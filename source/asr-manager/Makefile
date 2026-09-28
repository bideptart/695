pkgname = asr-manager
buildname = asr-manager
namespace = mycountrymobile-voice
modname = bitbucket.org/$(namespace)/$(pkgname)

default: clean init build

init:
	go env -w GOPRIVATE=bitbucket.org/mycountrymobile-voice/*
	# go env -w GOPRIVATE=bitbucket.org/capanicus/*
	git config --global url."git@bitbucket.org:".insteadOf "https://bitbucket.org/"
	# go mod init $(modname)
	go mod tidy -go=1.19
	go mod tidy

build:
	CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o $(buildname)

clean:
	# rm -rf go.mod
	# rm -rf go.sum
