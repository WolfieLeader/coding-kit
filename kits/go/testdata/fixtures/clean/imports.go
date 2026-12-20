// Written by `go run ./cmd/render` from picks.yaml: one import for every path the picks must keep allowed.

package clean

import (
	_ "encoding/json/jsontext"
	_ "encoding/json/v2"
	_ "errors"
	_ "log/slog"
	_ "math/rand/v2"
	_ "uuid"

	_ "connectrpc.com/connect/v2"
	_ "connectrpc.com/connect/v2/connecthttp"
	_ "github.com/aws/aws-sdk-go-v2/aws"
	_ "github.com/coder/websocket"
	_ "github.com/golang-jwt/jwt/v5"
	_ "github.com/jackc/pgx/v5"
	_ "github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/pressly/goose/v3"
	_ "github.com/testcontainers/testcontainers-go"
	_ "github.com/twmb/franz-go/pkg/kgo"
	_ "github.com/valkey-io/valkey-go"
	_ "go.uber.org/goleak"
	_ "go.uber.org/mock/gomock"
	_ "go.yaml.in/yaml/v4"
	_ "golang.org/x/crypto/argon2"
	_ "golang.org/x/exp/constraints"
	_ "golang.org/x/net/http2"
	_ "google.golang.org/protobuf/proto"
)
