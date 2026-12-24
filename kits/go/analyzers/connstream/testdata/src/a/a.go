package a

import (
	"bufio"
	"crypto/tls"
	"encoding/binary"
	"encoding/gob"
	"encoding/json"
	"errors"
	"io"
	"net"
	"os"
)

const maxMessage = 1 << 20

func badJSON(conn net.Conn) (map[string]any, error) {
	var v map[string]any
	err := json.NewDecoder(conn).Decode(&v) // want "a decoder on a raw connection buffers as much as the peer sends"

	return v, err
}

func badBuffered(conn *net.TCPConn) error {
	rd := bufio.NewReader(conn)

	var v any

	return gob.NewDecoder(rd).Decode(&v) // want "a decoder on a raw connection"
}

func badTLS(conn *tls.Conn) ([]byte, error) {
	return io.ReadAll(conn) // want "io.ReadAll on a raw connection reads as much as the peer sends"
}

// goodFramed reads a length-prefixed frame capped at a maximum.
func goodFramed(conn net.Conn) (map[string]any, error) {
	var size uint32
	if err := binary.Read(conn, binary.BigEndian, &size); err != nil {
		return nil, err
	}

	if size > maxMessage {
		return nil, errors.New("message too large")
	}

	frame := make([]byte, size)
	if _, err := io.ReadFull(conn, frame); err != nil {
		return nil, err
	}

	var v map[string]any

	return v, json.Unmarshal(frame, &v)
}

func goodLimited(conn net.Conn) (map[string]any, error) {
	var v map[string]any

	return v, json.NewDecoder(io.LimitReader(conn, maxMessage)).Decode(&v)
}

// A file is no peer.
func goodFile(f *os.File) (any, error) {
	var v any

	return v, json.NewDecoder(f).Decode(&v)
}

var handle = func(conn net.Conn) error {
	rd := bufio.NewReader(conn)

	var v any

	return json.NewDecoder(rd).Decode(&v) // want "a decoder on a raw connection"
}

var handleFile = func(f *os.File) error {
	rd := bufio.NewReader(f)

	var v any

	return json.NewDecoder(rd).Decode(&v)
}
