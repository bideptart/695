pkgname = ucaas-configuration-manager
buildname = fs-configuration-manager
namespace = capanicus
modname = bitbucket.org/$(namespace)/$(pkgname)

default: clean init build

init:
# 	go env -w GOPRIVATE=bitbucket.org/capanicus/*
# 	git config --global url."git@bitbucket.org:".insteadOf "https://bitbucket.org/"
# 	go mod init $(modname)
# 	go mod tidy -go=1.19

build:
	CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o $(buildname)

clean:
# 	rm -rf go.mod
# 	rm -rf go.sum
