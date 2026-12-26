package postgresutil

import (
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestConnectionURL(t *testing.T) {
	for _, host := range []string{"localhost", "::1"} {
		cfg := PostgresConfig{Host: host, User: "user@team", Password: "synthetic/#%?@:", Database: "sample #db"}
		pool, err := pgxpool.ParseConfig(connectionURL(cfg))
		if err != nil {
			t.Fatal(err)
		}
		got := pool.ConnConfig
		if got.Host != host || got.Port != 5432 || got.User != cfg.User || got.Password != cfg.Password || got.Database != cfg.Database {
			t.Fatal("PostgreSQL options did not round-trip")
		}
	}
}

func TestEachPoolStartsWithEmptySettings(t *testing.T) {
	pools, err := ParsePostgresConfig(map[string]string{"one": "maxConns: 3", "two": "minConns: 2"})
	if err != nil {
		t.Fatal(err)
	}
	if pools["two"].MaxConns != 0 || pools["one"].MinConns != 0 {
		t.Fatal("settings inherited from another pool")
	}
}
