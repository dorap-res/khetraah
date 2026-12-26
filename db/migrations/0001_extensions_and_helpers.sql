-- Migration 0001: Approved PostgreSQL extensions and shared helper functions
-- Buildbook Section 2 & 2.1: btree_gist, PostGIS, and pgvector

CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS vector;

-- Trigger helper to keep updated_at current on mutable tables
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
