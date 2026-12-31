from collections.abc import Sequence

from duckdb import DuckDBPyConnection


def insert_rows(con: DuckDBPyConnection, table: str, rows: Sequence[tuple]) -> None:
    """Insert a batch into a table named by the pipeline code."""
    if not rows:
        return

    columns = list(zip(*rows, strict=True))
    expressions = ", ".join("unnest(?)" for _ in columns)
    identifier = '"' + table.replace('"', '""') + '"'
    con.execute(f"INSERT INTO {identifier} SELECT {expressions}", columns)
