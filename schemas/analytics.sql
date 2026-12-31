CREATE TABLE dim_geography (
    id VARCHAR PRIMARY KEY, code VARCHAR UNIQUE NOT NULL, name_ja VARCHAR NOT NULL,
    level VARCHAR NOT NULL CHECK(level IN ('prefecture','city','town','village','special_ward','ward')), parent_id VARCHAR,
    valid_from DATE, valid_to DATE,
    CHECK ((level = 'prefecture') = (parent_id IS NULL)),
    CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_from < valid_to)
);
CREATE MACRO active_geographies(day) AS TABLE
    SELECT * FROM dim_geography
    WHERE (valid_from IS NULL OR valid_from <= day)
      AND (valid_to IS NULL OR day < valid_to);

CREATE TABLE fact_observation (
    release_id VARCHAR, dataset_id VARCHAR, geography_id VARCHAR REFERENCES dim_geography(id),
    period VARCHAR, measure VARCHAR, unit VARCHAR NOT NULL, amount DECIMAL(32,9),
    census_year INTEGER, provisional BOOLEAN, account VARCHAR,
    PRIMARY KEY (release_id, dataset_id, geography_id, period, measure)
);
