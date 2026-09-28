package nats

import (
	"github.com/nats-io/nats.go"
	"go.uber.org/zap"
)

func New(url string, logger *zap.Logger) (*nats.Conn, error) {
	nc, err := nats.Connect(url)
	if err != nil {
		logger.Error("Failed to connect to NATS", zap.Error(err))
		return nil, err
	}
	logger.Info("Connected to NATS", zap.String("url", url))
	return nc, nil
}
