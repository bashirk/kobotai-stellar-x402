# Bazaar

Provides discovery endpoints:

- `GET /discovery/resources`
- `GET /discovery/search`
- `POST /internal/catalog`

The current prototype uses a shared JSON file store but preserves the schema shape described in the PRD so it can be swapped for PostgreSQL + pgVector later.
