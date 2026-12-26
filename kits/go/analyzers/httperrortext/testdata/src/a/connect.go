package a

import "connectrpc.com/connect/v2"

func rpc(err error, code connect.Code) {
	const internal = connect.CodeInternal
	connect.NewError(internal, err.Error())                    // want "sends the error's text"
	connect.Errorf(connect.CodeUnknown, "failed: %v", err)     // want "sends the error's text"
	connect.Errorf(connect.CodeUnavailable, "%s", err.Error()) // want "sends the error's text"
	msg := err.Error()
	connect.NewError(connect.CodeDataLoss, msg) // want "sends the error's text"
	connect.NewError(connect.CodeInvalidArgument, err.Error())
	connect.NewError(code, err.Error())
	connect.NewError(internal, "request failed").WithCause(err)
}
