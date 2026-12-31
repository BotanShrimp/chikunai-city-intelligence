CREATE TABLE IF NOT EXISTS publications (
 geography TEXT NOT NULL,
 dataset TEXT NOT NULL,
 release TEXT NOT NULL,
 key TEXT NOT NULL,
 digest TEXT NOT NULL,
 PRIMARY KEY (geography, dataset)
);
