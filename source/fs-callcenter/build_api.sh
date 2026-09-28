#!/bin/bash
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o fs-callcenter main.go
