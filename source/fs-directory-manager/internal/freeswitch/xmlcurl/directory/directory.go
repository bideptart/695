package directory

import (
	"context"

	"bitbucket.org/capanicus/ucaas-directory-manager/internal/datastore"
	"go.uber.org/zap"
)

type Directory struct {
	ds                  datastore.DS
	logger              *zap.Logger
	httpExternalAPIAddr string
}

func New(ds datastore.DS, httpExternalAddr string, logger *zap.Logger) (Directory, error) {
	d := Directory{
		ds:                  ds,
		httpExternalAPIAddr: httpExternalAddr,
		logger:              logger,
	}
	return d, nil
}

type UserDirectoryData struct {
	Exten      string
	Domain     string
	CallRecord bool
	DialString string
	UniqueCode string
	CallerName string
	CallerID   string
}

func (d Directory) UserLookup(ctx context.Context, user string, domain string) ([]datastore.SIPUser, bool) {
	d.logger.Info("UserLookup user", zap.String("user", user), zap.String("domain", domain))
	p, ok := d.UserInfo(ctx, user, domain)
	if !ok {
		d.logger.Info("user not found", zap.String("domain", domain), zap.String("group", user))
		return []datastore.SIPUser{}, false
	}
	return p, true
}

func (d Directory) GroupLookup(ctx context.Context, group string, domain string) (datastore.Group, bool) {
	d.logger.Info("GroupLookup group", zap.String("group", group), zap.String("domain", domain))
	g, ok := d.GroupInfo(ctx, group, domain)
	if !ok {
		d.logger.Info("group not found", zap.String("domain", domain), zap.String("group", group))
		return datastore.Group{}, false
	}
	return g, true
}
