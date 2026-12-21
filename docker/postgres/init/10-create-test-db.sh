#!/bin/sh
# Runs once, when the Postgres volume is first created (official image: /docker-entrypoint-initdb.d).
# The main database (POSTGRES_DB) is created by the image itself; this adds the separate test database.
# A shell script, not a .sql file, because .gitignore blocks every *.sql file (no database dumps in the public repo).
set -eu
TEST_DB="${POSTGRES_TEST_DB:-medusa_test}"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -c "CREATE DATABASE \"$TEST_DB\" OWNER \"$POSTGRES_USER\";"
echo "created test database $TEST_DB"
