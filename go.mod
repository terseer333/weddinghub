// Root module used only by the Vercel function in /api. The application itself lives in
// backend/ (module weddinghub) and is pulled in through the replace directive below.
module weddinghub-vercel

go 1.24.7

require (
	weddinghub v0.0.0-00010101000000-000000000000
	github.com/lib/pq v1.10.9 // indirect
	golang.org/x/crypto v0.31.0
)

replace weddinghub => ./backend
