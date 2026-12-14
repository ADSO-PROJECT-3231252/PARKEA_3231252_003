# Database

This folder holds `schema.sql`, a readable reference of the PARKEA (SIGMUI) database design: tables, primary keys, foreign keys and constraints.

The real database is created with the Sequelize migrations and seeders in `backend/src/migrations` and `backend/src/seeders` (see **Installation and Setup** in the main README). `schema.sql` is written from a database built with those 48 migrations (up to the one of #490), with `SHOW CREATE TABLE` of each of the 17 tables, so it has the same columns, defaults, indexes, foreign keys and checks (#372). When the design changes, add a new migration first and then write this file again the same way.

Do not run `schema.sql` on the database you use with the migrations: the tables would already exist and sequelize-cli would not know which migrations have run.
