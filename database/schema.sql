-- PARKEA (SIGMUI) — Official database schema
-- Written from a database built with the Sequelize migrations in
-- backend/src/migrations (the 53 migrations of v0.5, up to
-- 20261219100100-add-invitation-actions-to-admin-action-logs), with SHOW
-- CREATE TABLE, so it has the same tables, columns, defaults, indexes,
-- foreign keys and CHECK constraints. The 41st migration (#429) only rewrites
-- saved data; the 42nd (#391) adds the dates of reservations, payments and
-- zones; the 43rd to 45th (#480) add the role of the zone administrator, the
-- table of the administrators of each zone and the new actions of the change
-- log; the 46th and 47th (#483) add the three tables of the parking requests
-- and the phone of a zone; the 48th (#490) adds the reviews of the zones; the
-- 49th (#489) the photo of a zone and the one of a request; the 50th (#492)
-- the PQRS; the 51st (#488) the history of the acceptances of the terms; and
-- the 52nd and 53rd (#494) the invitations to administer a zone and their
-- actions in the change log.
-- The application's database is created with those migrations and
-- seeders (see README); this file is the readable reference of the same
-- design, and the comments explain each table.

CREATE DATABASE IF NOT EXISTS parkea_db;
USE parkea_db;

-- 1. Table: roles
-- HU-32 (#480): zone_admin is a user who also manages their own zones. Its
-- migration inserts the role, because the published database already ran
-- the seeders.
CREATE TABLE `roles` (
    `id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `name` enum('admin','user','zone_admin') NOT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 2. Table: users
-- Relation: roles (1) - (N) users
-- Accounts are deactivated with is_active = FALSE instead of being deleted.
-- The only exception is an account that was never verified (HU-30): once its
-- links have expired, a new sign-up with the same document deletes it (it
-- never signed in, so it has no vehicles or reservations). If an
-- administrator action names it, it only loses the document
-- email_verified_at: NULL until the user opens the link of the verification
-- email, or sets a new password with a recovery link (HU-30); an account that
-- is not verified cannot sign in. Accounts created before HU-30 and the
-- administrator of the seeders are verified
-- password_version goes up on every password change, and a session token
-- issued with an older version stops working (#199)
-- document_number can be NULL only for that case; phone can be NULL because
-- the administrator of the seeders has none (#372)
-- terms_version and terms_accepted_at: the version of the terms and the
-- personal data policy (Ley 1581 de 2012) that the account accepted, and
-- when (#376). NULL until it accepts them, like the accounts created before
-- them and the administrator of the seeders. While it is not the current
-- version, the API only lets the account read its profile and accept them.
-- Both are NULL or both have a value (CHECK users_terms_version_with_date)
-- guardian_consent_at: only for TI, when the person declared that the legal
-- representative authorized the processing of the data, with the same date
-- as the terms. It stays when the person turns 18 and the document changes
-- Every version that the account accepted is also kept in terms_acceptances
-- (#488)
-- #498: when the person asks to delete their data, the row stays, because
-- reservations, the change log and terms_acceptances point to it, but it is
-- deactivated and loses the name ("Cuenta eliminada"), the email, the phone,
-- the document and the password
CREATE TABLE `users` (
    `id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `full_name` varchar(100) NOT NULL,
    `email` varchar(150) NOT NULL,
    `password` varchar(255) NOT NULL,
    `phone` varchar(20) DEFAULT NULL,
    `role_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `created_at` datetime NOT NULL,
    `document_type` enum('CC','TI','CE','PASSPORT') NOT NULL,
    `document_number` varchar(20) DEFAULT NULL,
    `is_active` tinyint(1) NOT NULL DEFAULT '1',
    `is_primary_admin` tinyint(1) NOT NULL DEFAULT '0',
    `email_verified_at` datetime DEFAULT NULL,
    `password_version` int NOT NULL DEFAULT '0',
    `terms_version` varchar(20) DEFAULT NULL,
    `terms_accepted_at` datetime DEFAULT NULL,
    `guardian_consent_at` datetime DEFAULT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `email` (`email`),
    UNIQUE KEY `users_document_number_unique` (`document_number`),
    KEY `role_id` (`role_id`),
    CONSTRAINT `users_ibfk_1` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`),
    CONSTRAINT `users_terms_version_with_date` CHECK (((`terms_version` is null) = (`terms_accepted_at` is null)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 3. Table: vehicles
-- Relation: users (1) - (N) vehicles
-- Soft delete: deleted_at is set instead of removing the row, so the booking
-- history keeps showing the correct plate
-- #498: deleting the data of an account removes its vehicles that no
-- reservation uses; the ones of its reservations stay, deleted, without the
-- serial and the description, and with the plate ELIMINADA (NULL for a bicycle)
-- plate_active is NULL for deleted vehicles and MySQL allows several NULLs in
-- a unique index, so a plate is unique only among vehicles that are not
-- deleted: the plate of a deleted vehicle can be registered again (HU-10, AC-04)
-- vehicle_type has bicycle and tricycle (the motocarro) since #428. A bicycle
-- has no plate, and every other type has one (CHECK
-- vehicles_plate_unless_bicycle). frame_serial, the serial number of
-- the frame, is optional and only for bicycles (CHECK
-- vehicles_frame_serial_only_bicycle), and it is unique among the vehicles
-- that are not deleted through frame_serial_active, like the plate
-- brand is a name of the list of its vehicle type since #429
-- (backend/src/constants/vehicleBrands.js). The API checks it, not the
-- database, so the column is still text: vehicles saved before the list keep
-- their brand, written as the list writes it when it is one of its names
-- (migration 20261205100000-write-vehicle-brands-as-the-list). The type and
-- the brand cannot be changed after the vehicle is registered
-- (VEHICLE_FIELD_LOCKED)
CREATE TABLE `vehicles` (
    `id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `plate` varchar(20) DEFAULT NULL,
    `frame_serial` varchar(30) DEFAULT NULL,
    `brand` varchar(50) NOT NULL,
    `model` varchar(50) NOT NULL,
    `color` varchar(30) NOT NULL,
    `user_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `vehicle_type` enum('car','motorcycle','bicycle','tricycle','truck') NOT NULL DEFAULT 'car',
    `visual_description` varchar(255) DEFAULT NULL,
    `is_default` tinyint(1) NOT NULL DEFAULT '0',
    `deleted_at` datetime DEFAULT NULL,
    `created_at` datetime NOT NULL,
    `plate_active` varchar(20) GENERATED ALWAYS AS (if((`deleted_at` is null),`plate`,NULL)) STORED,
    `frame_serial_active` varchar(30) GENERATED ALWAYS AS (if((`deleted_at` is null),`frame_serial`,NULL)) STORED,
    PRIMARY KEY (`id`),
    UNIQUE KEY `vehicles_plate_active_unique` (`plate_active`),
    UNIQUE KEY `vehicles_frame_serial_active_unique` (`frame_serial_active`),
    KEY `user_id` (`user_id`),
    CONSTRAINT `vehicles_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
    CONSTRAINT `vehicles_frame_serial_only_bicycle` CHECK (((`frame_serial` is null) or (`vehicle_type` = _utf8mb4'bicycle'))),
    CONSTRAINT `vehicles_plate_unless_bicycle` CHECK ((((`vehicle_type` = _utf8mb4'bicycle') and (`plate` is null)) or ((`vehicle_type` <> _utf8mb4'bicycle') and (`plate` is not null))))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 4. Table: zones
-- Coordinates are required to locate the zone on a map (HU-25)
-- The name is unique, also without capitals or accents (zones_name_unique,
-- #304), so two administrators cannot save the same name at the same time
-- Zones are never deleted: they are deactivated with is_active = FALSE
-- open_24h: TRUE for a zone open 24 hours, FALSE when its hours are in
-- zone_schedules (HU-29). Zones created before HU-29 are open 24 hours
-- The free spots are not stored: they depend on the hours asked, and the API
-- calculates them from the reservations (#373)
-- The zone has no spots or rate of its own: they are the ones of the vehicle
-- types it accepts, in zone_vehicle_types (HU-31)
-- created_at and updated_at: when the zone was created and last changed, in
-- UTC (#391). The zones created before #391 keep NULL, because those dates
-- are not known. The API does not send them
-- contact_phone: the public phone of the parking lot (HU-33, #483), copied
-- from its request when it is approved, and set or changed with POST /zones
-- (the super admin) and PUT /zones/:id (the super admin and the zone admin).
-- NULL without one; when it has one, it is a mobile of 10 digits starting
-- with 3 (CHECK zones_contact_phone_format)
-- Its optional photo is in zone_photos (HU-35, #489)
CREATE TABLE `zones` (
    `id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `name` varchar(100) NOT NULL,
    `address` varchar(255) NOT NULL,
    `latitude` decimal(10,7) NOT NULL,
    `longitude` decimal(10,7) NOT NULL,
    `contact_phone` varchar(20) DEFAULT NULL,
    `is_active` tinyint(1) NOT NULL DEFAULT '1',
    `open_24h` tinyint(1) NOT NULL DEFAULT '1',
    `created_at` datetime DEFAULT (utc_timestamp()),
    `updated_at` datetime DEFAULT (utc_timestamp()),
    PRIMARY KEY (`id`),
    UNIQUE KEY `zones_name_unique` (`name`),
    CONSTRAINT `zones_contact_phone_format` CHECK (((`contact_phone` is null) or regexp_like(`contact_phone`,_utf8mb4'^3[0-9]{9}$')))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 5. Table: zone_schedules
-- Relation: zones (1) - (N) zone_schedules
-- The hours of a zone that is not open 24 hours (HU-29): one row for each day
-- the zone opens, in Colombia time (1 = Monday ... 7 = Sunday). A day without
-- a row is a closed day. The hours never cross midnight (the latest closing
-- time is 23:59), have no seconds, and the zone opens at least 30 minutes
-- before it closes
-- New hours apply to new reservations and extensions: the reservations that
-- already exist keep their times
-- The four rules above are the CHECKs of this table (#372)
CREATE TABLE `zone_schedules` (
    `id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `zone_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `day_of_week` tinyint NOT NULL,
    `opens_at` time NOT NULL,
    `closes_at` time NOT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `zone_schedules_zone_day_unique` (`zone_id`,`day_of_week`),
    CONSTRAINT `zone_schedules_ibfk_1` FOREIGN KEY (`zone_id`) REFERENCES `zones` (`id`) ON DELETE CASCADE,
    CONSTRAINT `zone_schedules_day_of_week_range` CHECK ((`day_of_week` between 1 and 7)),
    CONSTRAINT `zone_schedules_open_30_minutes` CHECK (((time_to_sec(`closes_at`) - time_to_sec(`opens_at`)) >= (30 * 60))),
    CONSTRAINT `zone_schedules_times_in_day` CHECK (((`opens_at` >= '00:00:00') and (`closes_at` <= '23:59:00'))),
    CONSTRAINT `zone_schedules_whole_minutes` CHECK (((second(`opens_at`) = 0) and (second(`closes_at`) = 0)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 6. Table: zone_vehicle_types
-- Relation: zones (1) - (N) zone_vehicle_types
-- The vehicle types a zone accepts (HU-31): one row for each type, with its
-- own spots (1 to 500, CHECK zone_vehicle_types_total_slots_range) and its
-- own hourly rate (greater than 0, CHECK
-- zone_vehicle_types_hourly_rate_positive). is_accepting is FALSE for a type
-- turned off: it takes no new reservations and keeps its spots, its rate and
-- its reservations. The API never deletes a row
CREATE TABLE `zone_vehicle_types` (
    `id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `zone_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `vehicle_type` enum('car','motorcycle','bicycle','tricycle','truck') NOT NULL,
    `total_slots` int NOT NULL,
    `hourly_rate` decimal(10,2) NOT NULL,
    `is_accepting` tinyint(1) NOT NULL DEFAULT '1',
    PRIMARY KEY (`id`),
    UNIQUE KEY `zone_vehicle_types_zone_type_unique` (`zone_id`,`vehicle_type`),
    CONSTRAINT `zone_vehicle_types_ibfk_1` FOREIGN KEY (`zone_id`) REFERENCES `zones` (`id`) ON DELETE CASCADE,
    CONSTRAINT `zone_vehicle_types_hourly_rate_positive` CHECK ((`hourly_rate` > 0)),
    CONSTRAINT `zone_vehicle_types_total_slots_range` CHECK ((`total_slots` between 1 and 500))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 7. Table: parking_spots
-- Relation: zones (1) - (N) parking_spots
-- One row per physical spot. Created automatically when a zone is created,
-- numbered from 1 in each vehicle type of the zone (HU-31), and adjusted when
-- the capacity of a type changes. A spot belongs to a type of its zone
-- (parking_spots_zone_vehicle_type_fk), and a reservation gets a spot of the
-- type of its vehicle. Spots are never
-- deleted — a spot that no longer fits the zone's capacity is Disabled
-- instead, so reservation history keeps its reference intact. A spot is
-- taken only for the hours of its reservations (#373), so its status only
-- says whether it can be reserved.
CREATE TABLE `parking_spots` (
    `id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `zone_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `vehicle_type` enum('car','motorcycle','bicycle','tricycle','truck') NOT NULL,
    `spot_number` int NOT NULL,
    `status` enum('Available','Disabled') NOT NULL DEFAULT 'Available',
    PRIMARY KEY (`id`),
    UNIQUE KEY `parking_spots_zone_type_spot_unique` (`zone_id`,`vehicle_type`,`spot_number`),
    CONSTRAINT `parking_spots_ibfk_1` FOREIGN KEY (`zone_id`) REFERENCES `zones` (`id`) ON DELETE CASCADE,
    CONSTRAINT `parking_spots_zone_vehicle_type_fk` FOREIGN KEY (`zone_id`, `vehicle_type`) REFERENCES `zone_vehicle_types` (`zone_id`, `vehicle_type`) ON DELETE CASCADE ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 8. Table: reservations
-- Relations: users (1) - (N) | zones (1) - (N) | vehicles (1) - (N) | parking_spots (1) - (N)
-- parking_spot_id links the reservation to the exact physical spot assigned
-- automatically at booking time (spot_number is kept as a denormalized
-- copy for quick display, sourced from the assigned spot)
-- applied_hourly_rate freezes the rate of the vehicle type in the zone at
-- booking time (HU-31), so later rate changes never alter the price of an
-- existing reservation
-- hold_expires_at: an unpaid reservation expires and releases its spot (HU-26)
-- A reservation holds its spot only for its hours, while it is Active or
-- Pending with its 15 minutes still running; the index finds the
-- reservations of a spot by status and time, and it is also the index of
-- the foreign key of parking_spot_id (#373)
-- open_ended: a stay without a chosen exit time (HU-27). Its end_time keeps a
-- provisional value until the stay ends: entry + 24 h, or the closing time of
-- that day when the zone is not open 24 hours (HU-29). This flag is what
-- tells it apart from a reservation with an exit time
-- Foreign keys use RESTRICT so removing a user, zone, vehicle, or spot can
-- never destroy the booking history
-- The two jobs find, every minute, the Pending reservations whose 15 minutes
-- ended and the Active ones whose time ended, with the indexes on status and
-- hold_expires_at and on status and end_time (#372)
-- applied_hourly_rate has no default: a reservation without its rate fails
-- instead of charging nothing (#372)
-- created_at: when the reservation was made, in UTC (#391). The reservations
-- made before #391 got one: hold_expires_at minus its 15 minutes for one that
-- was never paid, the date of its initial payment for a paid one (paying
-- clears hold_expires_at), and start_time for one with neither
-- cancelled_at and finished_at: when it became Cancelled or Finished, NULL
-- until then (#391). The ones already finished got their end_time as
-- finished_at; the moment of an old cancellation is not known, so it is NULL
-- The dates of #391 default to UTC_TIMESTAMP() and not CURRENT_TIMESTAMP,
-- which is the time of the MySQL session, so a row written by hand from a
-- client in Colombia time is not 5 hours off
CREATE TABLE `reservations` (
    `id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `user_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `zone_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `vehicle_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `start_time` datetime NOT NULL,
    `end_time` datetime NOT NULL,
    `spot_number` int NOT NULL,
    `status` enum('Pending','Active','Finished','Cancelled','Expired') NOT NULL DEFAULT 'Pending',
    `hold_expires_at` datetime DEFAULT NULL,
    `applied_hourly_rate` decimal(10,2) NOT NULL,
    `parking_spot_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
    `open_ended` tinyint(1) NOT NULL DEFAULT '0',
    `created_at` datetime NOT NULL DEFAULT (utc_timestamp()),
    `cancelled_at` datetime DEFAULT NULL,
    `finished_at` datetime DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `reservations_vehicle_id_fk` (`vehicle_id`),
    KEY `reservations_user_id_fk` (`user_id`),
    KEY `reservations_zone_id_fk` (`zone_id`),
    KEY `reservations_spot_status_times_idx` (`parking_spot_id`,`status`,`start_time`,`end_time`),
    KEY `reservations_status_hold_expires_at_idx` (`status`,`hold_expires_at`),
    KEY `reservations_status_end_time_idx` (`status`,`end_time`),
    CONSTRAINT `reservations_parking_spot_id_foreign_idx` FOREIGN KEY (`parking_spot_id`) REFERENCES `parking_spots` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `reservations_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `reservations_vehicle_id_fk` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `reservations_zone_id_fk` FOREIGN KEY (`zone_id`) REFERENCES `zones` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 9. Table: payments
-- Relation: reservations (1) - (N) payments
-- type: the initial payment pays the whole stay, or the first hour of an open
-- stay (HU-27); later a reservation can get extension payments (HU-28) and
-- the balance of an open stay (HU-27)
-- initial_reservation_id holds the reservation id only for the initial
-- payment (NULL for the others), so the unique index allows one initial
-- payment per reservation and any number of extensions and balances, the
-- same pattern as plate_active on vehicles
-- The full card number is never stored, only the last four digits
-- RESTRICT keeps a reservation from being deleted while it has a payment
-- amount is never negative (CHECK payments_amount_not_negative, SRS 3.5, #372)
-- refunded_at: when the cancellation of its reservation refunded it, the same
-- moment as cancelled_at of the reservation, NULL until then (#391). The
-- refunds made before #391 keep NULL
CREATE TABLE `payments` (
    `id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `reservation_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `amount` decimal(10,2) NOT NULL,
    `payment_status` enum('Pending','Paid','Cancelled','Refunded') NOT NULL DEFAULT 'Pending',
    `payment_method` enum('card','pse') DEFAULT NULL,
    `card_last_four` varchar(4) DEFAULT NULL,
    `paid_at` datetime DEFAULT NULL,
    `refunded_at` datetime DEFAULT NULL,
    `created_at` datetime NOT NULL,
    `type` enum('initial','extension','balance') NOT NULL DEFAULT 'initial',
    `initial_reservation_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin GENERATED ALWAYS AS (if((`type` = _utf8mb4'initial'),rtrim(`reservation_id`),NULL)) STORED,
    PRIMARY KEY (`id`),
    UNIQUE KEY `payments_initial_reservation_unique` (`initial_reservation_id`),
    KEY `payments_reservation_id` (`reservation_id`),
    CONSTRAINT `payments_ibfk_1` FOREIGN KEY (`reservation_id`) REFERENCES `reservations` (`id`),
    CONSTRAINT `payments_amount_not_negative` CHECK ((`amount` >= 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 10. Table: password_reset_tokens
-- Relation: users (1) - (N) password_reset_tokens
-- Single-use tokens, valid for one hour (HU-07)
-- Only the hash of the token is stored, never the token itself
-- A new link, a reset or a password change from the profile marks the other
-- links of the account as used (#199)
-- Opening a link looks the hash up in its index (#372)
CREATE TABLE `password_reset_tokens` (
    `id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `user_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `token_hash` varchar(255) NOT NULL,
    `expires_at` datetime NOT NULL,
    `used_at` datetime DEFAULT NULL,
    `created_at` datetime NOT NULL,
    PRIMARY KEY (`id`),
    KEY `user_id` (`user_id`),
    KEY `password_reset_tokens_token_hash_idx` (`token_hash`),
    CONSTRAINT `password_reset_tokens_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 11. Table: email_verification_tokens
-- Relation: users (1) - (N) email_verification_tokens
-- Links of the verification email (HU-30): single-use, valid for 24 hours. A
-- new link marks the previous ones as used, so only the newest one works. A
-- new password set with a recovery link also marks them as used
-- Only the SHA-256 hash of the token is stored (64 characters), never the
-- token itself; opening a link looks the hash up in the unique index
CREATE TABLE `email_verification_tokens` (
    `id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `user_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `token_hash` varchar(64) NOT NULL,
    `expires_at` datetime NOT NULL,
    `used_at` datetime DEFAULT NULL,
    `created_at` datetime NOT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `email_verification_tokens_token_hash` (`token_hash`),
    KEY `user_id` (`user_id`),
    CONSTRAINT `email_verification_tokens_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 12. Table: admin_action_logs
-- Relation: users (1) - (N) admin_action_logs, twice (admin and target)
-- Relation: zones (1) - (N) admin_action_logs (target zone, HU-32)
-- Audit trail of the changes made by administrators (HU-23, AC-14): roles
-- and account status, since HU-32 (#480) the requests, the administrators
-- of each zone, the photos and the reviews, and since HU-38 (#494) the
-- invitations to administer a zone, where admin_id is the account that
-- acted, also a user who answers its invitation. Some of these
-- point only to a zone, so target_user_id can be NULL, and the CHECK keeps
-- an account or a zone in every row. RESTRICT keeps the trail even if an
-- account or a zone is removed
CREATE TABLE `admin_action_logs` (
    `id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `admin_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `target_user_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
    `target_zone_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
    `action` enum('role_changed','status_changed','request_approved','request_rejected','zone_admin_added','zone_admin_removed','zone_photo_removed','review_hidden','zone_admin_invited','zone_admin_invitation_accepted','zone_admin_invitation_rejected','zone_admin_invitation_approved') NOT NULL,
    `details` varchar(255) NOT NULL,
    `created_at` datetime NOT NULL,
    PRIMARY KEY (`id`),
    KEY `admin_id` (`admin_id`),
    KEY `target_user_id` (`target_user_id`),
    KEY `admin_action_logs_created_at_idx` (`created_at`),
    KEY `admin_action_logs_target_zone_id` (`target_zone_id`),
    CONSTRAINT `admin_action_logs_ibfk_1` FOREIGN KEY (`admin_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `admin_action_logs_ibfk_2` FOREIGN KEY (`target_user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `admin_action_logs_target_zone_id_fk` FOREIGN KEY (`target_zone_id`) REFERENCES `zones` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `admin_action_logs_has_target` CHECK (((`target_user_id` is not null) or (`target_zone_id` is not null)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 13. Table: zone_admins
-- Relation: zones (1) - (N) zone_admins - (N) users (1)
-- The administrators of each zone (HU-32, #480). A zone can have several,
-- and a zone without rows belongs to the platform: only the super admin
-- manages it. The API reads these rows on every request of a zone
-- administrator. The zone and the account take their rows with them
-- (CASCADE); added_by is the super admin who approved the request or added
-- them, NULL for the rows of the seeders
CREATE TABLE `zone_admins` (
    `id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `zone_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `user_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `added_by` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
    `created_at` datetime NOT NULL DEFAULT (utc_timestamp()),
    PRIMARY KEY (`id`),
    UNIQUE KEY `zone_admins_zone_user_unique` (`zone_id`,`user_id`),
    KEY `added_by` (`added_by`),
    KEY `zone_admins_user_id` (`user_id`),
    CONSTRAINT `zone_admins_ibfk_1` FOREIGN KEY (`zone_id`) REFERENCES `zones` (`id`) ON DELETE CASCADE,
    CONSTRAINT `zone_admins_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
    CONSTRAINT `zone_admins_ibfk_3` FOREIGN KEY (`added_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 14. Table: zone_requests
-- Relation: users (1) - (N) zone_requests (N) - (1) zones
-- The requests to register a parking lot (HU-33, #483). A user (or a zone
-- admin who wants one more zone) sends the data of a zone; the super admin
-- approves it, which creates the zone in one transaction (zone_id), or
-- rejects it with a reason. Requests are never deleted, except with the data
-- of their account (#498)
-- pending_user_id is generated by MySQL: user_id while the request is
-- Pending, NULL after. Its unique index keeps one Pending request per
-- account, also when two are sent at the same moment
-- nit: the NIT or RUT with its check digit, kept as 900123456-8
-- reviewed_by is the super admin who answered it; reviewed_at and
-- rejection_reason go with the status (CHECK zone_requests_status_fields)
-- Its optional photo is in zone_request_photos (HU-35, #489)
CREATE TABLE `zone_requests` (
    `id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `user_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `pending_user_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin GENERATED ALWAYS AS (if((`status` = _utf8mb4'Pending'),`user_id`,NULL)) VIRTUAL,
    `name` varchar(100) NOT NULL,
    `address` varchar(255) NOT NULL,
    `latitude` decimal(10,7) NOT NULL,
    `longitude` decimal(10,7) NOT NULL,
    `open_24h` tinyint(1) NOT NULL,
    `contact_phone` varchar(20) DEFAULT NULL,
    `nit` varchar(20) DEFAULT NULL,
    `description` varchar(500) NOT NULL,
    `status` enum('Pending','Approved','Rejected') NOT NULL DEFAULT 'Pending',
    `rejection_reason` varchar(500) DEFAULT NULL,
    `reviewed_by` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
    `reviewed_at` datetime DEFAULT NULL,
    `zone_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
    `created_at` datetime NOT NULL DEFAULT (utc_timestamp()),
    `updated_at` datetime NOT NULL DEFAULT (utc_timestamp()),
    PRIMARY KEY (`id`),
    UNIQUE KEY `zone_requests_one_pending_per_user` (`pending_user_id`),
    KEY `reviewed_by` (`reviewed_by`),
    KEY `zone_id` (`zone_id`),
    KEY `zone_requests_user_created` (`user_id`,`created_at`),
    KEY `zone_requests_status_created` (`status`,`created_at`),
    CONSTRAINT `zone_requests_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `zone_requests_ibfk_2` FOREIGN KEY (`reviewed_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
    CONSTRAINT `zone_requests_ibfk_3` FOREIGN KEY (`zone_id`) REFERENCES `zones` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `zone_requests_contact_phone_format` CHECK (((`contact_phone` is null) or regexp_like(`contact_phone`,_utf8mb4'^3[0-9]{9}$'))),
    CONSTRAINT `zone_requests_rejection_reason_length` CHECK (((`rejection_reason` is null) or (char_length(`rejection_reason`) between 20 and 500))),
    CONSTRAINT `zone_requests_status_fields` CHECK ((((`status` = _utf8mb4'Pending') and (`reviewed_at` is null) and (`rejection_reason` is null) and (`zone_id` is null)) or ((`status` = _utf8mb4'Approved') and (`reviewed_at` is not null) and (`rejection_reason` is null) and (`zone_id` is not null)) or ((`status` = _utf8mb4'Rejected') and (`reviewed_at` is not null) and (`rejection_reason` is not null) and (`zone_id` is null))))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 15. Table: zone_request_vehicle_types
-- Relation: zone_requests (1) - (N) zone_request_vehicle_types
-- The vehicle types of a request, with their spots and rates, with the rules
-- of zone_vehicle_types (HU-31). Approving the request copies them to the
-- zone with its spots
CREATE TABLE `zone_request_vehicle_types` (
    `id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `request_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `vehicle_type` enum('car','motorcycle','bicycle','tricycle','truck') NOT NULL,
    `total_slots` int NOT NULL,
    `hourly_rate` decimal(10,2) NOT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `zone_request_vehicle_types_request_type_unique` (`request_id`,`vehicle_type`),
    CONSTRAINT `zone_request_vehicle_types_ibfk_1` FOREIGN KEY (`request_id`) REFERENCES `zone_requests` (`id`) ON DELETE CASCADE,
    CONSTRAINT `zone_request_vehicle_types_hourly_rate_positive` CHECK ((`hourly_rate` > 0)),
    CONSTRAINT `zone_request_vehicle_types_total_slots_range` CHECK ((`total_slots` between 1 and 500))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 16. Table: zone_request_schedules
-- Relation: zone_requests (1) - (N) zone_request_schedules
-- The opening hours of a request that is not open 24 hours, with the rules
-- and the CHECKs of zone_schedules (HU-29). Approving the request copies
-- them to the zone
CREATE TABLE `zone_request_schedules` (
    `id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `request_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `day_of_week` tinyint NOT NULL,
    `opens_at` time NOT NULL,
    `closes_at` time NOT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `zone_request_schedules_request_day_unique` (`request_id`,`day_of_week`),
    CONSTRAINT `zone_request_schedules_ibfk_1` FOREIGN KEY (`request_id`) REFERENCES `zone_requests` (`id`) ON DELETE CASCADE,
    CONSTRAINT `zone_request_schedules_day_of_week_range` CHECK ((`day_of_week` between 1 and 7)),
    CONSTRAINT `zone_request_schedules_open_30_minutes` CHECK (((time_to_sec(`closes_at`) - time_to_sec(`opens_at`)) >= (30 * 60))),
    CONSTRAINT `zone_request_schedules_times_in_day` CHECK (((`opens_at` >= '00:00:00') and (`closes_at` <= '23:59:00'))),
    CONSTRAINT `zone_request_schedules_whole_minutes` CHECK (((second(`opens_at`) = 0) and (second(`closes_at`) = 0)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 17. Table: zone_photos
-- Relation: zones (1) - (0..1) zone_photos
-- Relation: users (1) - (N) zone_photos (updated_by)
-- The optional photo of a zone (HU-35, #489). It is kept in the database,
-- not on the disk of the App Service, which a deploy can empty. One row for
-- each zone, which goes with its zone (CASCADE)
-- photo is the photo and thumbnail its small version, for the list of
-- zones, the window of the map and "Reservar cupo". content_type is the
-- type found in their first bytes: both JPEG or both WebP. At most 400 KB
-- (409 600 bytes) the photo and 40 KB (40 960 bytes) the small version
-- (CHECKs zone_photos_photo_size and zone_photos_thumbnail_size)
-- version: one more on every upload and every removal (CHECK
-- zone_photos_version_positive). The API sends it as photoVersion, and the
-- address of the photo carries it (?v=), so a changed photo never shows the
-- old one. A removed photo keeps its row with photo, thumbnail and
-- content_type NULL (the three are NULL or none is: CHECK
-- zone_photos_all_or_nothing), so its version keeps counting and an address
-- of an old photo never comes back
-- updated_by: the account that uploaded or removed it last, NULL when that
-- account is deleted. A photo that comes from a request has the account that
-- sent it. The removals of the super admin also go to admin_action_logs
-- (zone_photo_removed)
CREATE TABLE `zone_photos` (
    `zone_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `photo` mediumblob,
    `thumbnail` blob,
    `content_type` enum('image/jpeg','image/webp') DEFAULT NULL,
    `version` int NOT NULL,
    `updated_by` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
    `created_at` datetime NOT NULL DEFAULT (utc_timestamp()),
    `updated_at` datetime NOT NULL DEFAULT (utc_timestamp()),
    PRIMARY KEY (`zone_id`),
    KEY `updated_by` (`updated_by`),
    CONSTRAINT `zone_photos_ibfk_1` FOREIGN KEY (`zone_id`) REFERENCES `zones` (`id`) ON DELETE CASCADE,
    CONSTRAINT `zone_photos_ibfk_2` FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
    CONSTRAINT `zone_photos_all_or_nothing` CHECK ((((`photo` is null) and (`thumbnail` is null) and (`content_type` is null)) or ((`photo` is not null) and (`thumbnail` is not null) and (`content_type` is not null)))),
    CONSTRAINT `zone_photos_photo_size` CHECK (((`photo` is null) or (length(`photo`) between 1 and 409600))),
    CONSTRAINT `zone_photos_thumbnail_size` CHECK (((`thumbnail` is null) or (length(`thumbnail`) between 1 and 40960))),
    CONSTRAINT `zone_photos_version_positive` CHECK ((`version` >= 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 18. Table: zone_request_photos
-- Relation: zone_requests (1) - (0..1) zone_request_photos
-- The optional photo of a request (HU-35, #489), with its small version and
-- their type, with the limits of zone_photos (CHECKs
-- zone_request_photos_photo_size and zone_request_photos_thumbnail_size).
-- Its columns are never NULL, because the row is the photo: a request keeps
-- it only while it is Pending. Approving the request moves it to
-- zone_photos, as version 1 of the new zone, in the same transaction;
-- rejecting it removes it, because it is no longer needed and it can be the
-- reason (people or plates can be seen in it). It goes with its request
-- (CASCADE)
CREATE TABLE `zone_request_photos` (
    `request_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `photo` mediumblob NOT NULL,
    `thumbnail` blob NOT NULL,
    `content_type` enum('image/jpeg','image/webp') NOT NULL,
    `created_at` datetime NOT NULL DEFAULT (utc_timestamp()),
    PRIMARY KEY (`request_id`),
    CONSTRAINT `zone_request_photos_ibfk_1` FOREIGN KEY (`request_id`) REFERENCES `zone_requests` (`id`) ON DELETE CASCADE,
    CONSTRAINT `zone_request_photos_photo_size` CHECK ((length(`photo`) between 1 and 409600)),
    CONSTRAINT `zone_request_photos_thumbnail_size` CHECK ((length(`thumbnail`) between 1 and 40960))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 19. Table: zone_reviews
-- Relations: reservations (1) - (0..1) zone_reviews,
-- users (1) - (N) zone_reviews, zones (1) - (N) zone_reviews
-- HU-36: one review per finished reservation, with a rating from 1 to 5
-- and an optional comment. A zone administrator can reply once.
-- The super administrator can hide a review. Hidden reviews remain in
-- the database but are excluded from public lists and rating statistics.
CREATE TABLE `zone_reviews` (
    `id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `reservation_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `user_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `zone_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `rating` tinyint NOT NULL,
    `comment` varchar(500) DEFAULT NULL,
    `owner_reply` varchar(500) DEFAULT NULL,
    `replied_at` datetime DEFAULT NULL,
    `is_hidden` tinyint(1) NOT NULL DEFAULT '0',
    `hidden_by` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
    `hidden_at` datetime DEFAULT NULL,
    `created_at` datetime NOT NULL DEFAULT (utc_timestamp()),
    `updated_at` datetime NOT NULL DEFAULT (utc_timestamp()),
    PRIMARY KEY (`id`),
    UNIQUE KEY `zone_reviews_reservation_unique` (`reservation_id`),
    KEY `user_id` (`user_id`),
    KEY `hidden_by` (`hidden_by`),
    KEY `zone_reviews_zone_visible_created` (`zone_id`,`is_hidden`,`created_at`),
    CONSTRAINT `zone_reviews_ibfk_1` FOREIGN KEY (`reservation_id`) REFERENCES `reservations` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `zone_reviews_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `zone_reviews_ibfk_3` FOREIGN KEY (`zone_id`) REFERENCES `zones` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `zone_reviews_ibfk_4` FOREIGN KEY (`hidden_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
    CONSTRAINT `zone_reviews_hidden_fields` CHECK ((((`is_hidden` = 0) and (`hidden_at` is null)) or ((`is_hidden` = 1) and (`hidden_at` is not null)))),
    CONSTRAINT `zone_reviews_rating_range` CHECK ((`rating` between 1 and 5)),
    CONSTRAINT `zone_reviews_reply_fields` CHECK ((((`owner_reply` is null) and (`replied_at` is null)) or ((`owner_reply` is not null) and (`replied_at` is not null))))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 20. Table: pqrs
-- Relations: users (1) - (N) pqrs, twice (the author and the super admin who
-- answered), zones (1) - (N) pqrs
-- HU-37 (#492): the petitions, complaints, claims and suggestions (Petition,
-- Complaint, Claim and Suggestion) that a user sends to PARKEA, about a zone
-- or not (zone_id can be NULL)
-- status: New, InReview when the super admin marks it, and Answered, from
-- New or InReview; an answered PQRS does not change again. answer and
-- answered_at only when it is Answered (CHECK pqrs_status_fields)
-- answered_by is the super admin who answered, NULL when that account is
-- deleted. RESTRICT on user_id keeps the PQRS of an account; deleting the data
-- of an account (#498) deletes its PQRS
-- created_at keeps milliseconds: the lists show the newest first
CREATE TABLE `pqrs` (
    `id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `user_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `type` enum('Petition','Complaint','Claim','Suggestion') NOT NULL,
    `subject` varchar(100) NOT NULL,
    `message` varchar(2000) NOT NULL,
    `zone_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
    `status` enum('New','InReview','Answered') NOT NULL DEFAULT 'New',
    `answer` varchar(2000) DEFAULT NULL,
    `answered_by` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
    `answered_at` datetime DEFAULT NULL,
    `created_at` datetime(3) NOT NULL DEFAULT (utc_timestamp(3)),
    `updated_at` datetime NOT NULL DEFAULT (utc_timestamp()),
    PRIMARY KEY (`id`),
    KEY `zone_id` (`zone_id`),
    KEY `answered_by` (`answered_by`),
    KEY `pqrs_user_created` (`user_id`,`created_at`),
    KEY `pqrs_status_created` (`status`,`created_at`),
    CONSTRAINT `pqrs_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `pqrs_ibfk_2` FOREIGN KEY (`zone_id`) REFERENCES `zones` (`id`) ON DELETE SET NULL,
    CONSTRAINT `pqrs_ibfk_3` FOREIGN KEY (`answered_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
    CONSTRAINT `pqrs_status_fields` CHECK ((((`status` in (_utf8mb4'New',_utf8mb4'InReview')) and (`answer` is null) and (`answered_at` is null)) or ((`status` = _utf8mb4'Answered') and (`answer` is not null) and (`answered_at` is not null))))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 21. Table: terms_acceptances
-- Relation: users (1) - (N) terms_acceptances
-- #488: every version of the terms and the personal data policy that an
-- account accepted, with its date, as the proof of the authorization (Ley 1581
-- de 2012, article 17 b). users keeps only the last one, which the gate of the
-- terms reads (#376), so a new version never loses the date of the old one. A
-- row is never changed. Its migration copied the acceptances already in users
-- guardian_consent_at: for TI, the declaration of the legal representative,
-- only with the acceptance of the same moment (CHECK
-- terms_acceptances_guardian_with_acceptance)
-- The rows go with their account (CASCADE); deleting the data of an account
-- (#498) keeps them as proof
CREATE TABLE `terms_acceptances` (
    `id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `user_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `terms_version` varchar(20) NOT NULL,
    `accepted_at` datetime NOT NULL,
    `guardian_consent_at` datetime DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `terms_acceptances_user_accepted` (`user_id`,`accepted_at`),
    CONSTRAINT `terms_acceptances_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
    CONSTRAINT `terms_acceptances_guardian_with_acceptance` CHECK (((`guardian_consent_at` is null) or (`guardian_consent_at` = `accepted_at`)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 22. Table: zone_admin_invitations
-- Relations: zones (1) - (N) zone_admin_invitations, users (1) - (N)
-- zone_admin_invitations, three times (the invited account, who invited and
-- the super admin who reviewed it)
-- HU-38 (#494): a zone administrator (for their zones) or the super admin
-- invites a registered account to administer a zone, and the account accepts
-- or rejects it within 7 days (CHECK zone_admin_invitations_expires_in_7_days).
-- An email without an account leaves no row
-- requires_approval is 1 when a zone administrator invited: once the account
-- accepts (Accepted), the super admin approves it (Approved) or rejects it
-- (Rejected). Expired is saved only when someone answers it after its date, or
-- when a new invitation for the same zone and account replaces it.
-- What each status keeps is in CHECK zone_admin_invitations_status_fields
-- open_user_id is generated by MySQL: invited_user_id while the invitation is
-- Pending or Accepted, NULL after. Its unique index keeps one open invitation
-- for each zone and account, also when two are sent at the same moment
-- invited_by and reviewed_by become NULL when that account is deleted; the
-- zone and the invited account take their invitations with them (CASCADE)
CREATE TABLE `zone_admin_invitations` (
    `id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `zone_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `invited_user_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    `open_user_id` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin GENERATED ALWAYS AS (if((`status` in (_utf8mb4'Pending',_utf8mb4'Accepted')),`invited_user_id`,NULL)) VIRTUAL,
    `invited_by` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
    `requires_approval` tinyint(1) NOT NULL,
    `status` enum('Pending','Accepted','Rejected','Expired','Approved') NOT NULL DEFAULT 'Pending',
    `expires_at` datetime NOT NULL,
    `responded_at` datetime DEFAULT NULL,
    `reviewed_by` char(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
    `reviewed_at` datetime DEFAULT NULL,
    `created_at` datetime NOT NULL DEFAULT (utc_timestamp()),
    PRIMARY KEY (`id`),
    UNIQUE KEY `zone_admin_invitations_one_open` (`zone_id`,`open_user_id`),
    KEY `invited_by` (`invited_by`),
    KEY `reviewed_by` (`reviewed_by`),
    KEY `zone_admin_invitations_user_status` (`invited_user_id`,`status`),
    KEY `zone_admin_invitations_review` (`requires_approval`,`status`,`responded_at`),
    CONSTRAINT `zone_admin_invitations_ibfk_1` FOREIGN KEY (`zone_id`) REFERENCES `zones` (`id`) ON DELETE CASCADE,
    CONSTRAINT `zone_admin_invitations_ibfk_2` FOREIGN KEY (`invited_user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
    CONSTRAINT `zone_admin_invitations_ibfk_3` FOREIGN KEY (`invited_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
    CONSTRAINT `zone_admin_invitations_ibfk_4` FOREIGN KEY (`reviewed_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
    CONSTRAINT `zone_admin_invitations_expires_in_7_days` CHECK ((`expires_at` = (`created_at` + interval 7 day))),
    CONSTRAINT `zone_admin_invitations_status_fields` CHECK ((((`status` = _utf8mb4'Pending') and (`responded_at` is null) and (`reviewed_at` is null)) or ((`status` = _utf8mb4'Accepted') and (`requires_approval` = 1) and (`responded_at` is not null) and (`reviewed_at` is null)) or ((`status` = _utf8mb4'Approved') and (`responded_at` is not null) and ((`reviewed_at` is not null) = (`requires_approval` = 1))) or ((`status` = _utf8mb4'Rejected') and (`responded_at` is not null) and ((`reviewed_at` is null) or (`requires_approval` = 1))) or ((`status` = _utf8mb4'Expired') and (`responded_at` is null) and (`reviewed_at` is null))))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
