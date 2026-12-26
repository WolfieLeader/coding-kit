package a

import (
	"bufio"
	"crypto/tls"
	"encoding/json"
	"io"
	"net"
	"os"
)

type secure = *tls.Conn

func badAlias(conn secure) ([]byte, error) {
	return io.ReadAll(conn) // want "io.ReadAll on a raw connection"
}

func badDeclared(conn net.Conn) error {
	var rd = bufio.NewReader(conn)

	var v any

	return json.NewDecoder(rd).Decode(&v) // want "a decoder on a raw connection"
}

func badInterface(conn net.Conn) ([]byte, error) {
	var r io.Reader = conn

	return io.ReadAll(r) // want "io.ReadAll on a raw connection"
}

func badConverted(conn net.Conn) ([]byte, error) {
	r := io.Reader(conn)
	r = bufio.NewReader(r)

	return io.ReadAll(r) // want "io.ReadAll on a raw connection"
}

// The peer decides where a line ends.
func badLines(conn net.Conn) (string, error) {
	rd := bufio.NewReader(conn)
	if _, err := rd.ReadBytes('\n'); err != nil { // want "ReadBytes on a raw connection keeps all that the peer sends before the delimiter"
		return "", err
	}

	return rd.ReadString('\n') // want "ReadString on a raw connection keeps all that the peer sends before the delimiter"
}

func goodLines(conn net.Conn, f *os.File) (string, error) {
	rd := bufio.NewReader(conn)
	if _, err := rd.ReadSlice('\n'); err != nil {
		return "", err
	}

	if _, err := bufio.NewReader(io.LimitReader(conn, maxMessage)).ReadString('\n'); err != nil {
		return "", err
	}

	return bufio.NewReader(f).ReadString('\n')
}

func goodLimitedLater(conn net.Conn) ([]byte, error) {
	var r io.Reader = conn

	r = io.LimitReader(r, maxMessage)

	return io.ReadAll(r)
}

func newReader(conn net.Conn) (*bufio.Reader, error) {
	return bufio.NewReader(io.LimitReader(conn, maxMessage)), nil
}

func goodMade(conn net.Conn) ([]byte, error) {
	rd, err := newReader(conn)
	if err != nil {
		return nil, err
	}

	return io.ReadAll(rd)
}

// capped decides itself how much one can read from it.
type capped struct {
	net.Conn

	left int
}

func (c *capped) Read(p []byte) (int, error) {
	if c.left < len(p) {
		return 0, io.ErrShortBuffer
	}

	n, err := c.Conn.Read(p)
	c.left -= n

	return n, err
}

func goodCapped(conn *capped) ([]byte, error) { return io.ReadAll(conn) }

type labeled struct {
	net.Conn

	label string
}

func badLabeled(conn *labeled) ([]byte, error) {
	return io.ReadAll(conn) // want "io.ReadAll on a raw connection"
}
