package jwt

type Claims struct{ Issuer, Subject string }

type JSONWebToken struct{}

func ParseSigned(string) (*JSONWebToken, error) { return &JSONWebToken{}, nil }

func (*JSONWebToken) Claims(key any, dest ...any) error { return nil }

func (*JSONWebToken) UnsafeClaimsWithoutVerification(dest ...any) error { return nil }
