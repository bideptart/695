package logger

import (
	"log"
	"os"
	"strings"

	"go.uber.org/zap"
	"go.uber.org/zap/zapcore"
)

func outputPath() []string {
	files := []string{}
	logFile := os.Getenv("LOG_FILE")
	if len(logFile) == 0 {
		return files
	}
	files = append(files, logFile)
	return files
}

func logLevel() zapcore.Level {
	level := strings.ToLower(os.Getenv("LOG_LEVEL"))
	if level == "debug" {
		return zap.DebugLevel
	}
	if level == "warn" {
		return zap.WarnLevel
	}
	if level == "error" {
		return zap.ErrorLevel
	}
	if level == "dpanic" {
		return zap.DPanicLevel
	}
	if level == "panic" {
		return zap.PanicLevel
	}
	if level == "fatal" {
		return zap.FatalLevel
	}

	return zap.InfoLevel
}

func encoderConfig() zapcore.EncoderConfig {
	return zapcore.EncoderConfig{
		TimeKey:        "@timestamp",
		LevelKey:       "level",
		NameKey:        "logger",
		CallerKey:      "caller",
		MessageKey:     "msg",
		StacktraceKey:  "stacktrace",
		LineEnding:     zapcore.DefaultLineEnding,
		EncodeLevel:    zapcore.LowercaseLevelEncoder,
		EncodeTime:     zapcore.ISO8601TimeEncoder,
		EncodeDuration: zapcore.SecondsDurationEncoder,
		EncodeCaller:   zapcore.ShortCallerEncoder,
	}
}

func newCore() zapcore.Core {
	encoder := zapcore.NewJSONEncoder(encoderConfig())
	return zapcore.NewCore(encoder, zapcore.Lock(os.Stderr), logLevel())
}

func new() (*zap.Logger, error) {
	filePaths := outputPath()
	if len(filePaths) == 0 {
		logger := zap.New(newCore())
		return logger, nil
	}
	cfg := zap.NewProductionConfig()
	cfg.Encoding = "json"
	cfg.OutputPaths = outputPath()
	cfg.EncoderConfig = encoderConfig()
	cfg.Level = zap.NewAtomicLevelAt(logLevel())
	logger, err := cfg.Build()
	if err != nil {
		return logger, err
	}
	return logger, nil
}

func New() *zap.Logger {
	l, err := new()
	if err != nil {
		log.Fatalf("could not setup logger [%s]", err.Error())
	}
	l.WithOptions(
		zap.AddCaller(),
		zap.AddStacktrace(zap.ErrorLevel),
	)
	l.Sync()
	return l
}
