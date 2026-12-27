// Package cases holds forms that a first version of the rule missed, or reported though they are right.
package cases

import (
	"context"
	"encoding/json"
	"io"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/go-chi/chi/v5"
	"github.com/gofiber/fiber/v2"
	"github.com/labstack/echo/v4"
	"gorm.io/gorm"
)

type account struct {
	Name string `json:"name"`
	Role string `json:"role"`
}

type gUser struct {
	gorm.Model
	Name string
}

type gPost struct {
	ID     uint
	UserID uint
	Title  string
}

type baseU struct{ IsAdmin bool }

type embU struct {
	baseU
	Base2
	Name string
}

type Base2 struct{ Role string }

type Address struct {
	ID     int64  `db:"id"`
	UserID int64  `db:"user_id"`
	Street string `db:"street"`
}

type Editor struct {
	Name    string
	IsAdmin bool
}

func createAccount(context.Context, any) error { return nil }

func basic(w http.ResponseWriter, r *http.Request) {
	var in account
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil { // want `whoever sends the request sets Role too: decod`
		return
	}
	createAccount(r.Context(), in)
}

func defaultRole(w http.ResponseWriter, r *http.Request) {
	var in account
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil { // want `whoever sends the request sets Role too: decod`
		return
	}
	if in.Role == "" {
		in.Role = "user"
	}
	createAccount(r.Context(), in)
}

func setBeforeDecode(w http.ResponseWriter, r *http.Request) {
	var in account
	in.Role = "user"
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil { // want `whoever sends the request sets Role too: decod`
		return
	}
	createAccount(r.Context(), in)
}

func literalBeforeDecode(w http.ResponseWriter, r *http.Request) {
	in := account{Role: "user"}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil { // want `whoever sends the request sets Role too: decod`
		return
	}
	createAccount(r.Context(), in)
}

func gormGin(c *gin.Context, db *gorm.DB) {
	var in account
	if err := c.ShouldBindJSON(&in); err != nil { // want `whoever sends the request sets Role too: decod`
		return
	}
	db.Create(&in)
}

func gormModelEmbedded(c *gin.Context, db *gorm.DB) {
	var in gUser
	if err := c.ShouldBindJSON(&in); err != nil { // want `whoever sends the request sets ID too: decode `
		return
	}
	db.Save(&in)
}

func gormUntaggedIds(c *gin.Context, db *gorm.DB) {
	var in gPost
	if err := c.ShouldBindJSON(&in); err != nil { // want `whoever sends the request sets ID too: decode `
		return
	}
	db.Save(&in)
}

func gormUpdates(c *gin.Context, db *gorm.DB) {
	var in account
	if err := c.ShouldBindJSON(&in); err != nil { // want `whoever sends the request sets Role too: decod`
		return
	}
	db.Model(&account{}).Where("name = ?", in.Name).Updates(&in)
}

func embeddedRole(c *gin.Context, db *gorm.DB) {
	var in embU
	if err := c.ShouldBindJSON(&in); err != nil { // want `whoever sends the request sets IsAdmin too: de`
		return
	}
	db.Create(&in)
}

func typeAddress(w http.ResponseWriter, r *http.Request) {
	var in Address
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil { // want `whoever sends the request sets ID too: decode `
		return
	}
	createAccount(r.Context(), in)
}

func typeEditor(w http.ResponseWriter, r *http.Request) {
	var in Editor
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil { // want `whoever sends the request sets IsAdmin too: de`
		return
	}
	createAccount(r.Context(), in)
}

func fiberBodyparser(c *fiber.Ctx, db *gorm.DB) error {
	var in account
	if err := c.BodyParser(&in); err != nil { // want `whoever sends the request sets Role too: decod`
		return err
	}
	return db.Create(&in).Error
}

func echoBind(c echo.Context, db *gorm.DB) error {
	in := new(account)
	if err := c.Bind(in); err != nil { // want `whoever sends the request sets Role too: decod`
		return err
	}
	return db.Create(in).Error
}

func decodeJSON(r *http.Request, v any) error                      { return json.NewDecoder(r.Body).Decode(v) }
func readJSON(w http.ResponseWriter, r *http.Request, v any) error { return nil }

func helperDecodeJSON(w http.ResponseWriter, r *http.Request) {
	var in account
	if err := decodeJSON(r, &in); err != nil { // want `whoever sends the request sets Role too: decod`
		return
	}
	createAccount(r.Context(), in)
}

func unmarshal(w http.ResponseWriter, r *http.Request) {
	b, _ := io.ReadAll(r.Body)
	var in account
	if err := json.Unmarshal(b, &in); err != nil { // want `whoever sends the request sets Role too: decod`
		return
	}
	createAccount(r.Context(), in)
}

func load(id string) (*account, error) { return nil, nil }
func persist(*account)                 {}

func overExisting(w http.ResponseWriter, r *http.Request) {
	a, err := load(chi.URLParam(r, "id"))
	if err != nil {
		return
	}
	json.NewDecoder(r.Body).Decode(a) // want `whoever sends the request sets Role too: decod`
	persist(a)
}

func aliasCopy(w http.ResponseWriter, r *http.Request) {
	var in account
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil { // want `whoever sends the request sets Role too: decod`
		return
	}
	acc := in
	createAccount(r.Context(), acc)
}

func slice(w http.ResponseWriter, r *http.Request) {
	var in []account
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil { // want `whoever sends the request sets Role too: decod`
		return
	}
	createAccount(r.Context(), in)
}

func roleRefused(w http.ResponseWriter, r *http.Request) {
	var in account
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		return
	}
	if in.Role != "user" && in.Role != "guest" {
		http.Error(w, "role", 400)
		return
	}
	createAccount(r.Context(), in)
}

type Message struct{ Role, Content string }

type history struct{}

func (history) Add(Message) {}

func chatMessage(w http.ResponseWriter, r *http.Request, h history) {
	var in Message
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		return
	}
	h.Add(in)
}

type post struct {
	OwnerID int64 `db:"owner_id"`
	Role    string
	Content string
}

type gNote struct {
	gorm.Model
	Content string
}

type page struct {
	Roles   []string
	IsAdmin bool
	Parts   []string
}

// Only the role of a message is a word of the chat. Whose it is, the caller still must not say.
func ownedText(w http.ResponseWriter, r *http.Request, db *gorm.DB, saved *page) {
	var in post
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil { // want `whoever sends the request sets OwnerID too: decod`
		return
	}
	savePost(in)

	var note gNote
	if err := json.NewDecoder(r.Body).Decode(&note); err != nil { // want `whoever sends the request sets ID too: decod`
		return
	}
	db.Create(&note)

	json.NewDecoder(r.Body).Decode(saved) // want `whoever sends the request sets IsAdmin too: decod`
}

func savePost(post) {}

func otherServer(c *http.Client, req *http.Request) {
	resp, err := c.Do(req)
	if err != nil {
		return
	}
	defer resp.Body.Close()
	var in account
	json.NewDecoder(resp.Body).Decode(&in)
	createAccount(req.Context(), in)
}

func setAfter(w http.ResponseWriter, r *http.Request) {
	var in account
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		return
	}
	in.Role = "user"
	createAccount(r.Context(), in)
}

func parseAndExec(query string, into any) (any, error) { return into, nil }

// The rows go to the caller, and the request only says which.
func search(r *http.Request) (any, error) {
	return parseAndExec(r.URL.Query().Encode(), &[]*gUser{})
}
