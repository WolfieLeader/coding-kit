package a

// Only tests are read: a program can keep a field for its reader.
func ports() (sum int) {
	for _, port := range []struct {
		name   string
		number int
	}{{"http", 80}} {
		sum += port.number
	}

	return sum
}
