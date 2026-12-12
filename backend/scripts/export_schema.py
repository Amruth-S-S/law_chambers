"""Write the MySQL DDL for all tables to schema.sql (tables are also created automatically on start-up).

    python -m scripts.export_schema > schema.sql
"""
from sqlalchemy.dialects import mysql
from sqlalchemy.schema import CreateIndex, CreateTable

from app import models  # noqa: F401  (registers tables)
from app.database import Base

if __name__ == "__main__":
    print("-- Advocate Practice Manager - MySQL 8 / MariaDB 10.6+ schema")
    print("-- CREATE DATABASE advocate_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;\n")
    dialect = mysql.dialect()
    for table in Base.metadata.sorted_tables:
        ddl = str(CreateTable(table).compile(dialect=dialect)).strip()
        print(ddl.replace("\n)", "\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci") + ";\n")
        for index in sorted(table.indexes, key=lambda i: i.name or ""):
            print(str(CreateIndex(index).compile(dialect=dialect)).strip() + ";")
        print()
