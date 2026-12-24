// Package owner answers whoever started the program, when the project is a cli.
package owner

import "net/http"

func status(w http.ResponseWriter, err error) {
	http.Error(w, err.Error(), http.StatusInternalServerError)
}
