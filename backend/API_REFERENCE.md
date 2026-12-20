# PARKEA API — Endpoint Reference

Base URL: `http://localhost:3000/api`

All protected endpoints require the header `Authorization: Bearer <token>`,
obtained from `POST /auth/login` or `POST /auth/login-admin`. Tokens expire
after 1 hour, and stop working as soon as the password of the account changes
(from the profile or with a recovery link): they answer `401 INVALID_TOKEN`,
like a token that is not valid or has expired (#378). Only tokens signed with
HS256 are accepted.

Each token has a kind of session (#481): `POST /auth/login` opens a **user
session** (for the roles `user` and `zone_admin`) and `POST /auth/login-admin`
an **administrator session** (for `admin` and `zone_admin`). A zone admin has
both with the same account. A route that needs the session of the other login
answers 403 `WRONG_SESSION`: the session is still valid, so the web app opens
the other login instead of signing out. A token from before #481 has no kind:
it counts as an administrator session for the role `admin` and as a user
session for the others. When the role is not allowed, the route answers
`FORBIDDEN_ROLE` before looking at the session.

In the Access column, **Authenticated** is any signed-in account with either
session, **User** an account with the role `user` or `zone_admin` and a user
session, and **Admin** only an administrator (the super admin) with an
administrator session. **Zone admin** is an account with the `zone_admin`
role (HU-32), with an administrator session: it manages only the zones of
`zone_admins`, and a zone of someone else
answers 404 `ZONE_NOT_FOUND`, like a zone that does not exist. A zone admin
gets 403 `FORBIDDEN_ROLE` on every `/admin/*` route and on `POST /zones`. The
vehicles, reservations and payments belong to users: an administrator gets
403 `FORBIDDEN_ROLE` there (#316). The role is read from the database on
every request, not from the token. Creating or paying a reservation (#348)
creating, replying to or hiding a zone review (#490), and approving an
invitation to administer a zone or removing a zone admin (HU-38) read the
account again after locking it. If an administrator deactivated the account
while the request waited, the API returns 403 `ACCOUNT_DEACTIVATED`. If the
role changed, it returns 403 `FORBIDDEN_ROLE`. In both cases, nothing is
saved. Answering an invitation reads the account again too, but only refuses
a role that cannot answer it (see
[Zone administrator invitations](#zone-administrator-invitations-hu-38)).

An account that has not accepted the current version of the terms and the
personal data policy (#376, Ley 1581 de 2012) answers 403
`TERMS_NOT_ACCEPTED` on every protected endpoint, user or administrator,
except `GET /users/me` and `POST /users/me/terms`. An account that is
deactivated, or a token from before a password change, gets its own answer
first. The current version is `TERMS_VERSION` in
`src/constants/terms.js`; the web app shows the same one on `/terminos`.
Every version that an account accepts stays in `terms_acceptances` (#488),
with its date and, with `TI`, the date of the declaration of the legal
representative; `users` and `GET /users/me` keep the last one.

Every error response includes a short `code` field (see
`src/constants/errorCodes.js`) in addition to the `message`, so the
frontend can translate messages without comparing English text.
Validation errors answer 400 `VALIDATION_ERROR` with an `errors` list
instead of a `message`.

Request bodies are JSON of up to 100 kB, or 700 kB in the two routes that
take a photo (see [Photo of a zone](#photo-of-a-zone-hu-35)). A body that is
not valid JSON answers 400 `INVALID_JSON`, a larger one 413
`PAYLOAD_TOO_LARGE`, and an
unsupported `Content-Encoding` or charset 415 `UNSUPPORTED_MEDIA_TYPE`.
A route that does not exist answers 404 `ROUTE_NOT_FOUND`.

An unexpected error answers 500 `INTERNAL_ERROR` ("Internal server error"),
the same on every route. The server log gets its method, its path and the
stack, never the query string or the body (#378). The 503 of the health check
and the 500 `ROLE_NOT_CONFIGURED` of the sign-up keep their answers, and are
logged with their method and path too.

---

## Auth

| Method | Route | Access | Description |
|---|---|---|---|
| POST | `/auth/register` | Public | Register a new user (HU-01). A submitted full name containing a blocked whole word returns 400 `NAME_NOT_ALLOWED` (#281). It needs `acceptTerms: true` (only the value `true`; the checkbox also declares that the person is of age) and `termsVersion`, the version of the terms the web app showed: without them it answers 400 `VALIDATION_ERROR`, and with a version that is not the current one 409 `TERMS_VERSION_OUTDATED` (#376). The account saves the version and the date, also as the first row of its history in `terms_acceptances` (#488). With `documentType` `TI` (a minor, from 16 years old, the age of a driving licence) it also needs `guardianConsent: true`, the declaration that the legal representative authorized the processing of the data (Ley 1581, article 7; Decreto 1377 de 2013, article 12); without it 400 `VALIDATION_ERROR`, and its date is saved too. The account is created as not verified and gets a verification email (HU-30). The email and the document of an account that is not verified stay taken while one of its links is valid; after that, a new sign-up takes the place of that account, and the acceptances of the terms of that account are deleted (#488). Two sign-ups with the same data at the same moment answer 201 and 409. Attempt limit, see below |
| POST | `/auth/login` | Public | Log in and receive a JWT with a user session (HU-05, #481), for the roles `user` and `zone_admin`. Answers `{ message, token, user }`, with `user` = `{ id, fullName, email, role, session, termsAccepted }` and `session` = `"user"`. An account that is not verified answers `403 EMAIL_NOT_VERIFIED`, only after the right password (HU-30). The role is checked at the end, after the right password, the deactivated account and the verified email: the super admin gets 403 `USE_ADMIN_LOGIN` (#481). `user.termsAccepted` says whether the account accepted the current version of the terms; if it is `false`, the web app shows them before anything else (#376). Attempt limit, see below |
| POST | `/auth/login-admin` | Public | Log in with an administrator session (`session` = `"admin"`), for the roles `admin` and `zone_admin` (#481); a `user` account gets 403 `NOT_ADMIN_ACCOUNT` (HU-06), and accounts that are not verified get 403 `EMAIL_NOT_VERIFIED` (HU-30). Answers like `/auth/login` (#376). A wrong password answers only 401 `INVALID_CREDENTIALS` in both logins, so nobody learns which accounts are administrators. Shares the attempt limit of `/auth/login` |
| POST | `/auth/forgot-password` | Public | Request a password recovery email (HU-07, phase 1). Always responds the same way, and just as fast, whether the email exists or not. A new link makes the previous ones stop working. Attempt limit, see below |
| POST | `/auth/reset-password` | Public | Set a new password using the emailed token (HU-07, phase 2). Token is single-use, expires in 1 hour. It also verifies an account that was not verified yet, because the link proves the email is the user's (HU-30). The sessions of the account and its other recovery links stop working. The same password as the current one answers `400 PASSWORD_UNCHANGED`, and the link still works after that answer. Attempt limit, see below |
| POST | `/auth/verify-email` | Public | Verify the email with the token of the link `{ token }` (HU-30). Single-use, expires in 24 hours; a used, expired or unknown token answers `400 VERIFICATION_TOKEN_INVALID` |
| POST | `/auth/resend-verification` | Public | Send a new verification link `{ email }`; the previous links stop working (HU-30). Always responds the same way whether the email exists or not. Attempt limit, see below |

### Attempt limits

Over a limit the API answers 429 `TOO_MANY_REQUESTS`, and the `RateLimit`
headers say how many tries are left and when the count starts again. The
counts are kept per network (IP address) and, where it says so, per email
on that network or per account, so on a shared Wi-Fi each person has their
own tries. The sign-up and the recovery link are the exception: they are
counted only per network, so everyone on that network shares their count
(the request of the recovery link has no email).

| Route | Limit | What counts |
|---|---|---|
| `/auth/login` and `/auth/login-admin` | 10 every 15 minutes per email, and 100 every 15 minutes per network | Only failed sign-ins (not the ones that work, not server errors). The user and admin sign-ins share the counts |
| `/auth/forgot-password` and `/auth/resend-verification` | 5 every 15 minutes per email, and 20 every hour per network, each route with its own counts | Every request, because each one can send an email |
| `/auth/register` | 30 every hour per network, and 20 every 15 minutes per network | The 30: only the accounts that are created. The 20: only the sign-ups rejected because the email or the document is already registered (409); not form errors, not an old version of the terms (#376), not created accounts, not server errors (#383) |
| `/auth/reset-password` | 10 every 15 minutes per network | Only failed tries (a link that is not valid, used or expired, a password that is not valid). Not the ones that work, not server errors |
| `/users/me/password` | 5 every 15 minutes per account, from any network | Only failed changes (a wrong current password, a new password that is not valid or is the same). Not the ones that work, not server errors |
| `/reservations/:reservationId/review` | 30 every hour per account, from any network | Every attempt to publish a review after authentication and session checks, including invalid ratings, offensive comments and duplicate reviews (#490) |
| `/pqrs` | 30 every hour per account, from any network | Every attempt after authentication and session checks, including invalid fields and an unknown zone (HU-37, #492) |

## Vehicles

| Method | Route | Access | Description |
|---|---|---|---|
| POST | `/vehicles` | User | Register a vehicle (HU-10). First vehicle is auto-set as default. `vehicleType` is one of `car`, `motorcycle`, `bicycle`, `tricycle` (motocarro) and `truck` (#428, see below). The plate is saved without spaces, hyphens or periods and in capital letters ("ght 42" is `GHT42`). Cars and trucks: 3 letters and 3 digits (`GHT421`). Motorcycles: 3 letters, 2 digits and a letter (`GHT42D`), or no final letter in the old plates (`GHT42`, #427). Motocarros: 3 digits and 3 letters (`123ABC`, #428). Another format answers 400 `INVALID_PLATE_FORMAT`. A bicycle has no plate, needs a `visualDescription` and may have a `frameSerial` (#428, see below). The `brand` is one name of the list of its type, written as the list writes it (#429, see below). Model and color (up to 50 and 30 characters) only accept letters, numbers, spaces, hyphens and periods, with at least one letter or number. The text is checked as it was typed, then saved normalized. A user can have at most 5 active vehicles (a deleted one does not count): with 5, the next one answers 409 `VEHICLE_LIMIT_REACHED` (#299) |
| GET | `/vehicles/brands` | User or admin | The brands of a vehicle type, for the brand field (#429, see below). `?type=` is one of the vehicle types: without it, or with another one, it answers 400 `VALIDATION_ERROR` on `type` |
| GET | `/vehicles` | User | List my vehicles (HU-11). Default vehicle always first. Every vehicle has `frameSerial` (`null` except for a bicycle that has one), and the `plate` of a bicycle is `null` (#428) |
| GET | `/vehicles/:id` | User (owner) | Single vehicle detail, used to prefill the edit form |
| PUT | `/vehicles/:id` | User (owner) | Edit a vehicle (HU-12): its model, color, `visualDescription` and `frameSerial`. Model and color follow the same rules as when registering, so a vehicle saved with other characters answers 400 until that field is corrected. The plate, the `vehicleType` and the `brand` never change (#429, see below): a `vehicleType` or a `brand` that is not the saved one answers 400 `VEHICLE_FIELD_LOCKED`. So the type of a vehicle with a `Pending` or `Active` reservation never changes either, and its reservation keeps a spot of its type (HU-31 AC-13). A bicycle keeps its `visualDescription` required, and its `frameSerial` can be added, changed or removed (see below) |
| PATCH | `/vehicles/:id/default` | User (owner) | Set this vehicle as the default one |
| DELETE | `/vehicles/:id` | User (owner) | Soft-delete a vehicle (HU-13). Blocked if it has a Pending/Active reservation |

### Bicycles and motocarros (#428)

The vehicle types, in the order of every screen, are `car` (Carro),
`motorcycle` (Moto), `bicycle` (Bicicleta), `tricycle` (Motocarro) and
`truck` (Vehículo pesado: trucks, buses, busetas and dump trucks).

- A bicycle has no plate. Sent with one, it answers 400 `VALIDATION_ERROR`
  on `plate`; an empty or `null` plate is no plate. It is saved and sent
  as `plate: null`. Every other type still needs its plate.
- Without a plate, the `visualDescription` is how the attendant recognises
  a bicycle: without one (missing, `null`, empty or only spaces) it
  answers 400 `VALIDATION_ERROR` on `visualDescription`, when registering
  and when editing.
- `frameSerial` is the optional serial number of the frame of a bicycle.
  It is saved without spaces and in capital letters, and keeps its
  hyphens (" wtu 123-x " is `WTU123-X`): letters, numbers and hyphens, with
  at least one letter or number, up to 30 characters. Otherwise it answers
  400 `VALIDATION_ERROR` on `frameSerial`, and so does a serial sent for
  another type. Empty or `null` is no serial. In `PUT`, a serial that is
  not sent is kept, and an empty one removes it.
- A serial is unique among the vehicles that are not deleted, like the
  plate: a repeated one answers 409 `FRAME_SERIAL_ALREADY_REGISTERED`, also
  when two requests send it at the same moment (unique index
  `vehicles_frame_serial_active_unique`). It can be used again once its
  bicycle is deleted.
- In the database, two checks keep these rules even for a row written by
  hand: `vehicles_plate_unless_bicycle` (no plate only for a bicycle) and
  `vehicles_frame_serial_only_bicycle`.

### Brands (#429)

Each vehicle type has its list of brands, in `src/constants/vehicleBrands.js`:
the brands of the FENALCO-ANDI bulletins with RUNT data (2026), the ones of
the importers, and older brands still on the road. The list of bicycles also
has "Ensamblada (sin marca)", for one built from parts.

`GET /vehicles/brands?type=car` gives them in alphabetical order, each with
the other names people use for it (`aliases`), so the brand field can find
Volkswagen when "VW" is typed. Two of the brands of the answer:

```json
{
  "vehicleType": "car",
  "brands": [
    { "name": "Audi", "aliases": [] },
    { "name": "Volkswagen", "aliases": ["VW"] }
  ]
}
```

- `POST /vehicles` takes the `brand` only as one `name` of the list of its
  `vehicleType`, written as the list writes it (spaces at the ends, repeated
  spaces and full-width letters do not count). Any other one, an alias
  included, answers 400 `VALIDATION_ERROR` on `brand`, and its message has
  the closest names of the list when there are some (a brand found by its
  name comes before one found only by an alias). "Suzuqui" for a car:
  `Brand must be one of the list of this vehicle type (GET /api/vehicles/brands?type=car). Did you mean Suzuki?`
  A brand of more than 50 characters answers `Brand must be at most 50 characters`
  instead, without looking for close names: every name of the lists has 50 or
  less.
- `PUT /vehicles/:id` never changes the `vehicleType` or the `brand`: the
  plate, or the frame serial and the description of a bicycle, say it is the
  same vehicle. If they are wrong, the vehicle is deleted and registered
  again. Both can be sent, as the edit form sends them, and a field that is
  not sent or is `null` is kept. The `brand` is compared without capitals,
  accents, spaces, hyphens or periods ("MERCEDES BENZ" is still
  "Mercedes-Benz"), and the saved one stays. A different one answers 400
  with the fields that changed:

```json
{ "code": "VEHICLE_FIELD_LOCKED", "message": "…", "fields": ["vehicleType", "brand"] }
```

- On an edit, the rules of a bicycle (its `visualDescription` is required,
  and only a bicycle has a `frameSerial`) go by the saved type, so the body
  does not need the `vehicleType`.
- A vehicle saved before #429 keeps its brand. The migration
  `20261205100000-write-vehicle-brands-as-the-list` writes a brand that is a
  name of the list of its type, written in another way, as the list writes
  it ("MERCEDES BENZ" of a car becomes "Mercedes-Benz"), deleted vehicles
  included. An alias or a misspelling stays as it was, and that vehicle can
  still be edited.

## Zones

| Method | Route | Access | Description |
|---|---|---|---|
| GET | `/zones` | Public | List active zones only (HU-09), the ones with the largest share of free spots first. Every zone has `open24h` and its `schedule` (HU-29, see below), its `vehicleTypes` (HU-31, see below), and `totalSlots` and `availableSlots`: all its spots and the ones free now, of the types it accepts (#373, see below), and `photoVersion` (HU-35, see below) |
| GET | `/zones/all` | Admin, zone admin | List every zone, active and inactive (HU-19); a zone admin gets only their zones, or an empty list (HU-32). Each one also has `activeReservations` (its `Pending` and `Active` reservations) and `spotsInUse` (#373: the spots with a `Pending` or `Active` reservation from now on), and its `vehicleTypes` as the administrator sees them: the ones turned off too, with the counts of each type (HU-31, see below). This is where the edit screen gets them |
| GET | `/zones/:id` | Public | Single zone detail, with the types it accepts and its `contactPhone` (HU-33, `null` without one; `GET /zones` sends it too). Not filtered by active status, so admins can reach a deactivated zone to edit/reactivate it |
| GET | `/zones/:id/availability` | Public | How many spots of one vehicle type of the zone are free for some hours (#375, HU-31): `?vehicleType=&startTime=&endTime=`, or `?vehicleType=&startTime=&openEnded=true` for an open stay. Same checks and rules as `POST /reservations` (see below) |
| POST | `/zones` | Admin | Create a zone with its vehicle types, auto-generates the parking spots of each type (HU-20, HU-31). Requires valid coordinates inside Colombia (`COORDINATES_OUTSIDE_COLOMBIA` otherwise), its `vehicleTypes` (see below) and its opening hours (HU-29): `open24h: true`, or `open24h: false` with a `schedule`. `contactPhone` is optional (HU-33): the phone of the parking lot, a mobile of 10 digits starting with 3, or `null`; another value answers 400 `VALIDATION_ERROR` with the field. The name must not belong to another zone, without telling capitals or accents apart: 409 `ZONE_NAME_TAKEN`, also when two admins save the same name at the same time (#304, unique index `zones_name_unique`) |
| PUT | `/zones/:id` | Admin, zone admin | Edit a zone and its vehicle types (a zone admin: see below); adjusts the spots of each type whose capacity changes (HU-21, HU-31). Same rules as creation, opening hours included. New hours apply to new reservations and extensions; existing reservations keep their times (HU-29). `contactPhone` (HU-33) changes only when it comes in the body (`null` removes it), also from a zone admin. Lowering the spots of a type disables only spots of that type with no `Pending` or `Active` reservation from now on, the highest numbers first; below the spots of the type in use it answers 400 `CAPACITY_BELOW_IN_USE` with `vehicleType` and `spotsInUse` (#373). A type left out of the list is turned off (see below) |
| PATCH | `/zones/:id/toggle` | Admin, zone admin | Activate/deactivate a zone (HU-19). The body says the state wanted, `{ "isActive": true }` or `false` (#304): repeating it changes nothing, so two admins who deactivate it at the same time both leave it inactive. Without a real boolean it answers 400 `VALIDATION_ERROR` |
| GET, PUT, DELETE | `/zones/:id/photo` | See below | The photo of the zone and its small version (HU-35, see [Photo of a zone](#photo-of-a-zone-hu-35)) |

### Zone review statistics (HU-36)

`GET /zones` and `GET /zones/:id` include the following fields for each zone:

| Field | Type | Description |
|---|---|---|
| `averageRating` | Number or null | Average rating of visible reviews, with up to four decimal places. The frontend handles display rounding. Returns `null` when there are no visible reviews |
| `reviewCount` | Number | Number of visible reviews. Returns `0` when there are none |

Both values are calculated in a single grouped query for all requested zones.
Hidden reviews are excluded from both calculations.

Example:

```json
{
    "averageRating": 4.5,
    "reviewCount": 12
}
```

### Zone administrators (HU-32)

A zone admin changes the vehicle types, the opening hours and the state of
their zones, with the same rules as the admin. The name, the address and the
location are changed only by the admin: `PUT /zones/:id` from a zone admin
does not take `name`, `address`, `latitude` or `longitude`. Sent at all, even
with the saved value or `null`, they answer 400 before anything is read, with
the fields sent:

```json
{ "code": "ZONE_FIELD_LOCKED", "message": "…", "fields": ["name", "latitude"] }
```

So the body of a zone admin is `vehicleTypes`, `open24h` and `schedule`.
Without `vehicleTypes` it answers 400 `MISSING_REQUIRED_FIELDS`.

The zones of each zone admin are the rows of the table `zone_admins` (a zone
can have several, and a zone without rows belongs to the platform). They are
read on every request: a zone they leave is closed to them at once. A row
comes from an approved parking request (HU-33) or an accepted invitation
(HU-38), and only the super admin removes one (see
[Zone administrator invitations](#zone-administrator-invitations-hu-38)).

### Zone administrator panel (HU-34)

"Mi parqueadero" shows a zone admin their zones, and of each one the
occupied spots, the reservations and the income of today, and "Reservas de
hoy", to receive the people who arrive.

| Method | Route | Access | Description |
|---|---|---|---|
| GET | `/zones/all` | Admin, zone admin | The list of the panel: a zone admin gets only their zones, each with `isActive` and its free spots now, `availableSlots` (see [Zones](#zones)) |
| GET | `/my-parking/zones/:id/summary` | Zone admin | The occupied spots of each vehicle type, the reservations of today and the income of today of one of their zones (AC-02) |
| GET | `/my-parking/zones/:id/reservations?search=` | Zone admin | "Reservas de hoy" of one of their zones, with the search by plate or by the serial of a bicycle (AC-03, AC-04) |

The routes of `/my-parking` are only for the role `zone_admin` with an
administrator session: the super admin and a user get 403 `FORBIDDEN_ROLE`,
and a zone admin with a user session 403 `WRONG_SESSION`. A zone of someone
else answers 404 `ZONE_NOT_FOUND`, like a zone that does not exist, and a
zone they leave answers it at once. A deactivated zone of their own still
answers.

"Today" is the day in Colombia (UTC-5), from midnight to midnight, whatever
the time zone of the server: at 11 p.m. it is still that day, and at 1 a.m.
it is already the next one. `date` says which day it is (`"2026-12-14"`).

#### Summary

```json
{
  "zone": { "id": "…", "name": "Centro", "isActive": true },
  "date": "2026-12-14",
  "spots": {
    "totalSlots": 7,
    "availableSlots": 3,
    "occupiedSlots": 4,
    "vehicleTypes": [
      { "vehicleType": "car", "isAccepting": true, "totalSlots": 3, "availableSlots": 1, "occupiedSlots": 2 },
      { "vehicleType": "motorcycle", "isAccepting": true, "totalSlots": 2, "availableSlots": 1, "occupiedSlots": 1 },
      { "vehicleType": "bicycle", "isAccepting": true, "totalSlots": 2, "availableSlots": 1, "occupiedSlots": 1 }
    ]
  },
  "reservationsToday": { "inProgress": 2, "upcoming": 2, "finished": 2, "total": 6 },
  "incomeToday": 28950
}
```

- `spots`: the types of the zone in the order of the vehicle types, the
  same ones as `GET /zones/all`. A type it no longer accepts (HU-31 AC-05)
  still shows with `isAccepting: false`, because it keeps its stays, but
  the totals are only of the types it accepts, as in `GET /zones/all` and
  the dashboard. `availableSlots` is the one of `GET /zones` (free for the
  shortest stay, 30 minutes from now, see [Free spots](#free-spots-373)),
  and `occupiedSlots` is `totalSlots` minus `availableSlots`, the rule of
  the occupancy of the dashboard of the super admin, so both panels give
  the same number. A spot counts as occupied when one of its reservations
  is in progress, starts in the next 40 minutes (the 30 of the shortest
  stay and the 10 kept between two stays) or ended less than 10 minutes
  ago: an `Active` one, a `Pending` one while its 15 minutes to pay run, or
  a `Finished` one in the 10 minutes after its exit time.
- `reservationsToday`: the paid reservations of the zone whose stay is
  today. `inProgress` are `Active` and in the spot now, `upcoming` are
  `Active` and start later today, and `finished` ended today before now
  (`Finished`, or `Active` with its exit time passed before the job marked
  it). `total` is the sum. `Pending`, `Cancelled` and `Expired` never count.
- `incomeToday`: the sum of the payments `Paid` of the reservations of the
  zone whose `paidAt` is today, the initial one, the extensions and the
  balances. A refunded payment is no longer `Paid`. The payments are
  simulated (HU-17), and the screen says so.

#### Reservas de hoy

```json
{
  "zone": { "id": "…", "name": "Centro" },
  "date": "2026-12-14",
  "search": null,
  "reservations": [
    {
      "id": "…",
      "startTime": "2026-12-15T03:00:00.000Z",
      "endTime": "2026-12-15T05:00:00.000Z",
      "openEnded": false,
      "inProgress": true,
      "vehicle": { "vehicleType": "car", "plate": "GHT421", "frameSerial": null },
      "spot": { "number": 1, "vehicleType": "car" },
      "client": { "name": "Laura G.", "phone": "3001234567" }
    }
  ]
}
```

- Only the paid reservations (`Active`) whose stay is today: the ones in
  the spot now (`inProgress: true`) and the ones that start later today,
  the earliest first. Never a `Pending` one, which is only the hold of 15
  minutes waiting for its payment (HU-26), one that starts tomorrow, or one
  that already ended.
- An open stay (HU-27) has `endTime: null` and `openEnded: true`: the
  screen shows "Estadía abierta".
- A bicycle has `plate: null`, and its `frameSerial` or `null` (#428). A
  vehicle deleted after reserving still shows (HU-13).
- `client` has only the name already shortened and the phone (`null`
  without one), never the full name, the document or the email (AC-05).
  The name is the first word and the initial of a surname
  (`utils/shortName.js`): of the second word with two or three words, and
  of the third one with four or more ("Laura Marcela Gómez Ruiz" is
  "Laura G."). The particles "de", "del", "la", "las", "los" and "y" are not
  counted after the first word ("Juan de la Cruz" is "Juan C.").
- `search` finds the reservations whose plate, or whose serial without its
  hyphens, contains it, written with or without spaces, hyphens or periods,
  in small letters or capitals: `ght 421`, `GHT-421` and `421` find
  `GHT421`. The answer brings it as it was looked for (`"GHT421"`), or
  `null` without a search. A character that no plate or serial has (like
  `ñ` or `%`) finds nothing. A search of more than 30 characters, or sent
  twice, answers 400 `VALIDATION_ERROR` with the field `search`.

### Opening hours (HU-29)

A zone is either open 24 hours (`open24h: true`, `schedule: []`) or has its
own hours (`open24h: false`). `schedule` has one item for each day the zone
opens, in Colombia time; a day that is not in the list is closed:

```json
{
  "open24h": false,
  "schedule": [
    { "day": 1, "opensAt": "06:00", "closesAt": "20:00" },
    { "day": 6, "opensAt": "08:00", "closesAt": "14:00" }
  ]
}
```

- `day` goes from 1 (Monday) to 7 (Sunday), with each day at most once.
- `opensAt` and `closesAt` are `HH:MM` from `00:00` to `23:59`, with the
  opening at least 30 minutes before the closing. Hours never cross
  midnight; for the night there is `open24h: true`.
- At least one day must be open. When `open24h` is `true`, `schedule` is
  ignored.
- A missing or wrong `open24h` answers 400 `VALIDATION_ERROR` on `open24h`.
  A wrong schedule answers 400 `VALIDATION_ERROR` with one item for each
  problem on `schedule`; an item about one day also has its `day`.
- Zones created before HU-29 are open 24 hours.

### Vehicle types (HU-31)

A zone accepts one or more vehicle types (`car`, `motorcycle`, `bicycle`,
`tricycle`, `truck`; the bicycles and motocarros came with #428),
each with its own spots and its own hourly rate. The zone has no spots or
rate of its own: its `totalSlots` is the sum of the types it accepts. The
body of `POST` and `PUT /zones` has one item for each type the zone
accepts:

```json
{
  "vehicleTypes": [
    { "vehicleType": "car", "totalSlots": 20, "hourlyRate": 2000 },
    { "vehicleType": "motorcycle", "totalSlots": 10, "hourlyRate": 1000 }
  ]
}
```

- At least one type, each one at most once. `totalSlots` is a whole number
  from 1 to 500, and all the types together have at most 500 spots.
  `hourlyRate` is a number greater than 0 with at most 2 decimals (#316).
- Every error answers 400 `VALIDATION_ERROR` with one item for each
  problem, all at once, on its field: `vehicleTypes`,
  `vehicleTypes[1].totalSlots`, `vehicleTypes[0].hourlyRate`…
- The spots of each type are numbered from 1 (cars 1 to 20, motorcycles 1
  to 10). A spot is always of one type, and a reservation gets a spot of
  the type of its vehicle.
- In `PUT`, a type the zone accepted that is left out of the list is turned
  off: it takes no new reservations, and keeps its spots, its rate and the
  reservations it already has, which go on as they were. Sending it again
  turns it on with the spots it kept. A new type gets its spots from 1.
- A reservation keeps the rate of its type at the moment it was made
  (`appliedHourlyRate`): a new rate is only for new reservations.
- Zones created before HU-31 accept cars, with their spots and their rate.

Every zone the API sends has `vehicleTypes`, in the order car, motorcycle,
bicycle, tricycle, truck, with only the types it accepts:

```json
{
  "totalSlots": 30,
  "availableSlots": 22,
  "vehicleTypes": [
    { "vehicleType": "car", "totalSlots": 20, "availableSlots": 14, "hourlyRate": 2000 },
    { "vehicleType": "motorcycle", "totalSlots": 10, "availableSlots": 8, "hourlyRate": 1000 }
  ]
}
```

The administrator gets every type in `GET /zones/all` and in the answers of
`POST` and `PUT /zones`, the ones turned off too, and each one also has
`isAccepting`, `spotsInUse` (the spots of the type with a `Pending` or
`Active` reservation from now on: the least spots it can have) and
`openReservations` (how many reservations hold those spots from now on).
The sums of the zone always leave out the types turned off.

### Free spots (#373)

A spot is taken only for the hours of its reservations (see
[Spots by time range](#spots-by-time-range-373)), so the free spots of a
zone depend on the hours asked and are not stored.

- Every zone the API sends has `availableSlots`: the spots free now for the
  shortest stay, 30 minutes from now, of each type and, for the zone, of
  all the types it accepts (HU-31). A zone with 0 now can still have room
  for later hours.
- With the 10 minutes kept between two stays (see
  [Spots by time range](#spots-by-time-range-373)), a spot is not free now
  when one of its reservations is in progress, starts in the next 40
  minutes (the 30 of the shortest stay and the 10 between two stays) or
  ended less than 10 minutes ago. Those reservations are the `Active`
  ones, the `Pending` ones while their 15 minutes to pay run (#347) and,
  in the 10 minutes after their exit time, the `Finished` ones; a
  `Cancelled` or `Expired` one never counts. So a reservation that starts
  in 39 minutes takes its spot now, paid or not, and one that starts in 41
  minutes does not.
- `GET /zones` orders the zones by `availableSlots / totalSlots`, the
  largest first, and then by name.
- The status of a spot only says whether it can be reserved: `Available`
  or `Disabled` (a spot left out by a lower capacity).

`GET /zones/:id/availability` gives the free spots for other hours (#375),
so the reserve screen can say whether there is room before sending. HU-31:
the spots of one `vehicleType`, the type of the chosen vehicle, which is
required: without it, or with another value, it answers 400
`VALIDATION_ERROR`. It takes the same `startTime`, `endTime` and
`openEnded` as `POST /reservations`, as text in the query, and checks them
the same way and in the same order: `MISSING_REQUIRED_FIELDS`,
`INVALID_DATE`, `START_TIME_IN_PAST`, `RESERVATION_TOO_FAR_AHEAD`,
`END_BEFORE_START`, `INVALID_DURATION` (400), then 404 `ZONE_NOT_FOUND`,
409 `ZONE_INACTIVE`, 409 `VEHICLE_TYPE_NOT_ACCEPTED` (HU-31) and the hours
of the zone (400 `OUTSIDE_ZONE_HOURS` or `ZONE_CLOSED_THAT_DAY`, with
`hours`). Each of these errors has the same body as in `POST
/reservations` for a vehicle of that type. A repeated value, or an
`openEnded` that is not `true` or `false`, answers 400 `VALIDATION_ERROR`.
With `openEnded=true`, `endTime` is not needed and is ignored, as in the
reservation. It needs no session.

```json
{
  "zoneId": "…",
  "vehicleType": "motorcycle",
  "startTime": "2026-11-23T15:00:00.000Z",
  "endTime": "2026-11-23T17:00:00.000Z",
  "openEnded": false,
  "availableSlots": 3,
  "totalSlots": 10,
  "hourlyRate": 1000
}
```

- `availableSlots` counts the enabled spots of the type that no reservation
  holds in those hours, with the 10 minutes before and after: the spots
  `POST /reservations` could give for that stay. `totalSlots` and
  `hourlyRate` are the ones of the type. An open stay counts them until
  its provisional exit, which is the `endTime` of the answer: 24 hours
  later, or the closing time of the zone that day.
- It only informs. It holds nothing, so the reservation still decides when
  it is sent (409 `NO_SPOTS_AVAILABLE` if the room was taken meanwhile).

### Photo of a zone (HU-35)

Each zone can have one photo, which is optional. It is kept in the database
(`zone_photos`), not on the disk of the App Service, which a deploy can
empty. The photo goes with a small version for the lists: the card of the
zone list, the window of the map and "Reservar cupo" show the small version.

| Method | Route | Access | Description |
|---|---|---|---|
| GET | `/zones/:id/photo?v=` | Public | The photo, as a JPEG or WebP file |
| GET | `/zones/:id/photo/thumbnail?v=` | Public | Its small version, as a JPEG or WebP file |
| PUT | `/zones/:id/photo` | Zone admin | Add or change the photo of one of their zones |
| DELETE | `/zones/:id/photo` | Admin, zone admin | Remove it |

**The version.** `GET /zones`, `GET /zones/:id` and `GET /zones/all`, and the
answers of `POST /zones`, `PUT /zones/:id` and `PATCH /zones/:id/toggle`,
send `photoVersion` with each zone: the version of its photo, or `null`
without one. With it the web builds the address of the photo, for example
`/api/zones/<id>/photo/thumbnail?v=3`, without asking for the photo first.
Each upload and each removal adds one, so the same zone never uses a version
twice, also after removing its photo.

**Uploading it.** The body has the two files in base64:

```json
{ "photo": "<the photo in base64>", "thumbnail": "<the small version in base64>" }
```

- The browser makes them before sending them: the photo of at most 1280 px
  and its small version, both JPEG or both WebP.
- Only base64, without `data:image/jpeg;base64,`, line breaks or spaces.
- The type is the one of the first bytes of the file (JPEG: `FF D8 FF`;
  WebP: `RIFF` at byte 0, `WEBP` at byte 8 and a `VP8 `, `VP8L` or `VP8X`
  chunk after it), never a name or a type that the browser says. A PNG,
  an HTML page or any other file is refused, also if its name says `.jpg`.
- At most 400 KB (409 600 bytes) the photo and 40 KB (40 960 bytes) the
  small version. The database checks them too.
- An error answers 400 `VALIDATION_ERROR`, with each field in `errors`:
  `photo is required`, `photo must be the file in base64`, `photo must be a
  JPEG or WebP image` and `photo must be at most 400 KB`, the same ones for
  `thumbnail` (40 KB), and `thumbnail must be the same type as photo`.
- This route and `POST /zone-requests` read a body of up to 700 kB, the two
  files at their limit in base64 and the rest of a request. A larger one
  answers 413 `PAYLOAD_TOO_LARGE`. The other routes keep the 100 kB.
- Only the zone admin of the zone, with an administrator session: the super
  admin and a user get 403 `FORBIDDEN_ROLE`, a user session 403
  `WRONG_SESSION`, and a zone of someone else 404 `ZONE_NOT_FOUND`.
- Each account can upload 30 every hour, counting the ones refused; then
  429 `TOO_MANY_REQUESTS`.
- The account is locked first and read again (#348): if it was deactivated,
  its role changed or it left the zone while the upload waited, it answers
  403 `ACCOUNT_DEACTIVATED`, 403 `FORBIDDEN_ROLE` or 404 `ZONE_NOT_FOUND`,
  and nothing is saved. Then the zone is locked, so two changes of its photo
  at the same moment wait for each other, and each one gets its own version.
- It answers 200 `{ "message": "Photo saved successfully", "zoneId": "…",
  "photoVersion": 4 }`. `zone_photos.updated_by` keeps the account.

**Removing it.** The zone admin of the zone or the super admin, with an
administrator session, and with the same locks. It answers 200 `{ "message":
"Photo removed successfully", "zoneId": "…", "photoVersion": null }`. The row
stays without the photo and with the next version. A zone without a photo
answers 404 `PHOTO_NOT_FOUND`. A removal by the super admin goes to the
change log (AC-01) as `zone_photo_removed`, with `targetZoneId`, without an
account (`targetUserId` and `targetUser` are `null`) and with `details` like
`Photo removed: zone "Centro"`. The one of a zone admin is not logged:
`updated_by` keeps it.

**Seeing it.** Public, also the photo of a zone that is turned off, like
`GET /zones/:id`. The answer has the file with its `Content-Type`
(`image/jpeg` or `image/webp`), `X-Content-Type-Options: nosniff`, an `ETag`
and `Cross-Origin-Resource-Policy: cross-origin`: the web runs on another
address, and its `<img>` must be able to load it (the other answers of the
API keep `same-origin`). With `?v=` equal to the current version it answers
`Cache-Control: public, max-age=31536000, immutable`: a new photo has a new
address, so the browser never shows an old one (AC-05). Without `v`, with
another version or with `v` sent twice, it sends the current photo with
`Cache-Control: no-cache`, so the browser asks again each time (304 while the
`ETag` is the same). A zone without a photo, or one that does not exist,
answers 404 `PHOTO_NOT_FOUND` (`This zone has no photo`). For the web to show
it, the `img-src` of its CSP (`frontend/public/server.cjs`) must allow the
address of the API.

**The photo of a request.** `POST /zone-requests` can carry `photo` and
`thumbnail`, which are optional, with the same rules: both or neither
(missing or `null`). They are checked after the other fields of the request.
Instead of the photo, each request has `hasPhoto` (`true` or `false`) in
`POST /zone-requests`, `GET /zone-requests/mine` and
`GET /admin/zone-requests`.

| Method | Route | Access | Description |
|---|---|---|---|
| GET | `/zone-requests/:id/photo` and `/zone-requests/:id/photo/thumbnail` | User (a zone admin too) | The photo of one of my requests |
| GET | `/admin/zone-requests/:id/photo` and `/admin/zone-requests/:id/photo/thumbnail` | Admin | The photo of a request |

- They are private: they need the token and answer `Cache-Control:
  no-store`, so the browser never keeps them. The web asks for them with
  axios (`responseType: 'blob'`) and shows them as a `data:` address
  (`FileReader`), which the CSP of the web already allows in `img-src`.
- The request of someone else answers 404 `PHOTO_NOT_FOUND` (`This request
  has no photo`), like a request without one.
- A request keeps its photo only while it is `Pending`. Approving moves it to
  the new zone, as its version 1 with the account of the request in
  `updated_by`, in the same transaction as the zone: if a step fails, nothing
  changes and the request keeps it. Rejecting removes it: it is no longer
  needed, and it can be the reason (people or plates can be seen in it). So
  an answered request has `hasPhoto: false`.

## Parking requests (HU-33)

| Method | Route | Access | Description |
|---|---|---|---|
| POST | `/zone-requests` | User (a zone admin too) | Ask to register a parking lot. 201 with the `request`. It can carry a photo (HU-35, see [Photo of a zone](#photo-of-a-zone-hu-35)) |
| GET | `/zone-requests/mine` | User (a zone admin too) | My requests, newest first, each with its `status` and its `rejectionReason` |
| GET | `/admin/zone-requests?status=&page=&limit=` | Admin | The requests, newest first (at most 100 per page), each with `user` (`{ id, fullName, email, phone }`), and `total` and `pendingCount`. `status` is `Pending`, `Approved` or `Rejected`; another value is left out |
| POST | `/admin/zone-requests/:id/approve` | Admin | Approve it: creates the zone |
| POST | `/admin/zone-requests/:id/reject` | Admin | Reject it with `{ reason }`, 20 to 500 characters without the spaces around, and at least 20 that show something: zero width and control characters (line breaks too) and blank braille do not count for the 20, like in the form (#544). 400 `VALIDATION_ERROR` otherwise, and the request stays `Pending` |

The body of a request is the one of `POST /zones` (`name`, `address`, `latitude`, `longitude`, `vehicleTypes`, `open24h`, `schedule`, with the same rules and errors), plus:

| Field | Rule |
|---|---|
| `contactPhone` | Optional: the phone of the parking lot, a mobile of 10 digits starting with 3, or `null` or empty |
| `nit` | Optional: the NIT or RUT with its check digit (DIAN), with or without dots, spaces and the hyphen before the check digit. Kept as `900123456-8` |
| `description` | Required, at most 500 characters |
| `photo`, `thumbnail` | Optional, together: the photo of the parking lot and its small version (HU-35, see [Photo of a zone](#photo-of-a-zone-hu-35)) |

A request comes like a zone: `vehicleTypes` in the order car, motorcycle, bicycle, tricycle, truck, each with its `totalSlots` and its `hourlyRate`, and `schedule` by day (empty when it opens 24 hours).

The rules of `POST /zones` are checked first, in the same order, and an error of them answers alone, with its own code, like in `POST /zones` (`MISSING_REQUIRED_FIELDS`, `VALIDATION_ERROR`, `INVALID_COORDINATES`, `COORDINATES_OUTSIDE_COLOMBIA`). Then a wrong `contactPhone` or `nit`, a missing or long `description`, and an offensive word in the name or the description (#281) answer together 400 `VALIDATION_ERROR`, with every field in `errors`. A name of a zone that exists answers 409 `ZONE_NAME_TAKEN`. An account has at most one `Pending` request: another one answers 409 `ZONE_REQUEST_PENDING`, also when two are sent at the same moment (the account is locked first, and a unique index keeps it). Like a reservation (#348), the account is read again after its lock: if it was deactivated or its role changed while the request waited, it answers 403 `ACCOUNT_DEACTIVATED` or `FORBIDDEN_ROLE` and nothing is saved. After a rejection a new one can be sent. Each account can send 30 every hour, counting the ones refused; then 429 `TOO_MANY_REQUESTS`.

Approving does, in one transaction: the zone with its vehicle types, spots, opening hours and phone; the account as its administrator (`zone_admins`, with the super admin in `added_by`); the role `user` becomes `zone_admin` (a zone admin keeps it and gets one more zone); the request `Approved` with its `zoneId`; and `request_approved` in the change log. The vehicles, reservations and sessions of the person are not touched. If one step fails, nothing changes. Rejecting saves the reason and logs `request_rejected`. Both lock the two accounts (in the order of their id, like `PATCH /admin/users/:id/role`) and then the request, so two answers at the same moment give one, and the other answers 409 `ZONE_REQUEST_ALREADY_REVIEWED`. Other answers: 404 `ZONE_REQUEST_NOT_FOUND`, 409 `ZONE_REQUEST_ACCOUNT_DEACTIVATED` (the account of the request is deactivated: it cannot be approved), 409 `ZONE_REQUEST_ACCOUNT_IS_ADMIN` (the account was made super admin after sending it: it cannot be approved, because only a user or a zone admin is in `zone_admins`, but it can be rejected), and 409 `ZONE_NAME_TAKEN` if a zone took the name after the request. After the answer, an email tells the person: the approval with a link to the administrator login, the rejection with the reason and a link to `/parking-request`. An email that fails only goes to the server log.

## Zone administrator invitations (HU-38)

A zone admin, or the super admin, invites a registered account to administer a zone by its email, so a person who helps the owner uses their own account and not the owner's password (#494). The account answers in a user session within 7 days. The invitation of a zone admin then waits for the super admin ("Unirse a {zona}" in "Solicitudes"); the one of the super admin only needs the acceptance.

| Method | Route | Access | Description |
|---|---|---|---|
| POST | `/my-parking/zones/:id/invitations` | Zone admin | Invite `{ email }` to one of their zones. Needs the approval of the super admin after the account accepts |
| POST | `/admin/zones/:id/invitations` | Admin | Invite `{ email }` to any zone. The acceptance is enough |
| GET | `/zone-invitations` | User (a zone admin too) | My invitations that I can still answer (`Pending` before their date) and the ones I accepted that wait for the super admin (`Accepted`), newest first. Each has `zone` (`{ id, name, address }`), `requiresApproval` (`false` when the super admin invited) and `inviterName`, the short name of the zone admin who invited, or `null` when the super admin invited or that account was deleted |
| POST | `/zone-invitations/:id/accept` | User (a zone admin too) | Accept it. 200 with `invitation` (`{ id, status }`): `Accepted` when it waits for the super admin, `Approved` when it was of the super admin |
| POST | `/zone-invitations/:id/reject` | User (a zone admin too) | Reject it. 200 with `invitation`, `Rejected` |
| GET | `/admin/zone-invitations?status=&page=&limit=` | Admin | "Unirse a una zona": the invitations of zone admins that the account accepted and the ones a super admin answered, newest accepted first (at most 100 per page), with `total` and `pendingCount` (the `Accepted` ones). `status` is `Accepted`, `Approved` or `Rejected`; another value is left out |
| POST | `/admin/zone-invitations/:id/approve` | Admin | Approve joining the zone |
| POST | `/admin/zone-invitations/:id/reject` | Admin | Reject joining the zone. The zone can invite the account again |
| GET | `/my-parking/zones/:id/admins` | Zone admin | "Administradores" of one of their zones: `admins` (`{ id, name, you, since }`) and `awaitingApproval` (`{ id, name, acceptedAt }`), by short name ("Laura M."), never with an email (HU-34 AC-05). The `Pending` invitations are not listed |
| GET | `/admin/zones/:id/admins` | Admin | The `zone`, its `admins` (`{ id, fullName, email, since }`) and its open `invitations` (`Pending` before their date and `Accepted`), each with `invitedUser` (`{ id, fullName, email }`), `inviter` (`{ id, fullName }`, or `null` when that account was deleted), `requiresApproval`, `createdAt`, `expiresAt` and `respondedAt` |
| DELETE | `/admin/zones/:zoneId/admins/:userId` | Admin | Remove an administrator from that zone only |

**Inviting** answers 202 with the same body whether the email has an account or not, so an invitation never tells who is registered (AC-01):

```json
{ "message": "If the email belongs to an account that can administer this zone, it gets an invitation" }
```

The answer goes out before the invitation is saved, so the answer also takes the same time; the work after it (a transaction that locks the two accounts) only runs for an account. Then, only for an active account with the role `user` or `zone_admin` that does not administer the zone, the invitation is saved with `expires_at` 7 days later, the log gets `zone_admin_invited`, and an email with a link to `/zone-invitations` tells the person who invited (the short name of the zone admin, or "El administrador de PARKEA") and the day it expires, in Colombia time. An email without an account, a deactivated account, a super admin, an administrator of the zone, or an account with an open invitation (`Pending` or `Accepted`) to that zone get the same answer, and nothing is saved or sent. A unique index keeps one open invitation for each zone and account, also with two sent at the same moment. A `Pending` invitation past its date gives way to the new one, and is then saved as `Expired`. The email follows the rules of the sign-up (400 `VALIDATION_ERROR`); the email of the account that invites answers 400 `ZONE_INVITATION_SELF`; a zone of someone else, or one that does not exist, 404 `ZONE_NOT_FOUND`. Each account can send 20 every hour, counting every request (also to emails without an account); then 429 `TOO_MANY_REQUESTS`. Only invitations to registered accounts are kept, in `zone_admin_invitations` (`invited_user_id`).

**Expiring:** a `Pending` invitation past `expiresAt` counts as expired when it is read, and is left out of the lists; the row is saved as `Expired` only by the transaction that tries to answer it (or a new invitation to the same account), never by a `GET`. An `Accepted` invitation that waits for the super admin does not expire. There is no job for this: while the API sleeps on the free plan, the jobs do not run.

**Answering:** only the invited account sees its invitation; any other, or one that does not exist, answers 404 `ZONE_INVITATION_NOT_FOUND`. A `Pending` invitation past its date answers 409 `ZONE_INVITATION_EXPIRED` and is saved as `Expired`; one already answered (`Accepted`, `Approved`, `Rejected`) answers 409 `ZONE_INVITATION_ALREADY_ANSWERED`. Accepting the invitation of a zone admin saves `Accepted` and gives no access yet (AC-03). Accepting the one of the super admin adds the account in one transaction: a row in `zone_admins` (with that super admin in `added_by`), the role `user` becomes `zone_admin` (a zone admin keeps it and gets one more zone), the invitation `Approved`, and `zone_admin_added` in the log (AC-04). The log gets `zone_admin_invitation_accepted` or `zone_admin_invitation_rejected`, with the account that answered in `adminId`. The account (and, when it accepts an invitation of the super admin, that super admin) is locked first; if it was deactivated meanwhile it answers 403 `ACCOUNT_DEACTIVATED`, and if it was made super admin, 403 `FORBIDDEN_ROLE`. An account that became a zone admin by accepting another answer keeps going: an answer that waited for it finds the invitation answered (409).

**Approving** ("Unirse a una zona") works like the answer of a parking request: the two accounts are locked in the order of their id and then the invitation, so two answers at the same moment give one, and the other answers 409 `ZONE_INVITATION_ALREADY_REVIEWED`. An invitation that is not `Accepted` (and not answered by a super admin), or one of the super admin, answers 404 `ZONE_INVITATION_NOT_FOUND`. Approving adds the account like accepting an invitation of the super admin does, with this super admin in `added_by`, the invitation `Approved` with `reviewedBy` and `reviewedAt`, and `zone_admin_invitation_approved` and `zone_admin_added` in the log. Rejecting saves `Rejected` with `reviewedBy` and `reviewedAt` and logs `zone_admin_invitation_rejected`. It cannot be approved, only rejected, when the account is deactivated (409 `ZONE_INVITATION_ACCOUNT_DEACTIVATED`) or was made super admin (409 `ZONE_INVITATION_ACCOUNT_IS_ADMIN`). The invitation goes on if the zone admin who sent it left the zone. No email is sent after an answer: an approved invitation leaves `/zone-invitations`, and the web app shows "Mi parqueadero" once it reads the new role (#482).

**Removing** an administrator from one zone (AC-05) deletes that row of `zone_admins` and logs `zone_admin_removed`; their other zones and their role stay, also with no zones left ("Mi parqueadero" then says so). `PATCH /admin/users/:id/role` is the way back to `user`. Both accounts are locked first, like there. An account that does not administer the zone answers 404 `ZONE_ADMIN_NOT_FOUND`; a zone that does not exist, 404 `ZONE_NOT_FOUND`. A zone admin cannot remove anyone (403 `FORBIDDEN_ROLE`).

## Zone reviews (HU-36)

| Method | Route | Access | Description |
|---|---|---|---|
| POST | `/reservations/:reservationId/review` | User (owner) | Publish one review per finished reservation |
| GET | `/zones/:id/reviews` | Public | List visible reviews and administrator replies, newest first |
| POST | `/my-parking/reviews/:reviewId/reply` | Zone admin | Reply once to a visible review of a managed zone |
| PATCH | `/admin/reviews/:reviewId/hide` | Admin | Hide a review and record the moderation action in the change log |

Creating, replying to or hiding a review locks the account and reads it
again inside the transaction (#348). If the account was deactivated
while the request waited, the API returns 403 `ACCOUNT_DEACTIVATED`.
If the role changed, it returns 403 `FORBIDDEN_ROLE`. In both cases,
nothing is saved.

### POST /reservations/:reservationId/review

Requires a user session. A zone administrator with a user session can review
reservations outside the zones they manage.

Request body:

```json
{
    "rating": 5,
    "comment": "Excellent service"
}
```

| Field | Required | Rules |
|---|---|---|
| `rating` | Yes | Integer between 1 and 5 |
| `comment` | No | Up to 500 characters after trimming. Comments containing only whitespace or invisible characters are stored as `null`. Offensive words are rejected, including those disguised with invisible characters (#281) |

Only the owner of a `Finished` reservation can publish a review.
A reservation can have only one review, even when two requests arrive
at the same time. A zone administrator cannot review their own zone.

| Status | Code | Description |
|---|---|---|
| 201 | — | Review created. Returns `review` with `id`, `reservationId`, `zoneId`, `rating` and `comment` |
| 400 | `VALIDATION_ERROR` | Invalid rating or comment |
| 401 | `NO_TOKEN` | Authentication is required |
| 403 | `ACCOUNT_DEACTIVATED` | The account has been deactivated |
| 403 | `FORBIDDEN_ROLE` | The account does not have a role allowed to publish reviews |
| 403 | `WRONG_SESSION` | A user session is required |
| 403 | `REVIEW_OWN_ZONE` | The author manages this zone |
| 404 | `RESERVATION_NOT_FOUND` | The reservation does not exist or belongs to another user |
| 409 | `RESERVATION_NOT_FINISHED` | The reservation has not finished |
| 409 | `REVIEW_ALREADY_EXISTS` | The reservation already has a review |
| 429 | `TOO_MANY_REQUESTS` | The account has reached 30 attempts in one hour. The response includes `Retry-After` |

### GET /zones/:id/reviews

Public endpoint. Returns visible reviews in descending creation order.
The author's name is shortened using the same rule as the zone
administrator panel (`utils/shortName.js`, AC-04).
Private account information is excluded.

Example response:

```json
{
    "reviews": [
        {
            "id": "33333333-3333-4333-8333-333333333333",
            "rating": 5,
            "comment": "Excellent service",
            "author": "Laura M.",
            "ownerReply": "Thank you for your review",
            "repliedAt": "2026-12-13T15:00:00.000Z",
            "createdAt": "2026-12-13T14:00:00.000Z"
        }
    ]
}
```

A review without a reply has `ownerReply` and `repliedAt` set to `null`.

| Status | Code | Description |
|---|---|---|
| 200 | — | Visible reviews, or an empty `reviews` array |
| 404 | `ZONE_NOT_FOUND` | The zone does not exist |

### POST /my-parking/reviews/:reviewId/reply

Requires a zone administrator with an administrator session.
Only an administrator of the reviewed zone can reply.

Request body:

```json
{
    "reply": "Thank you for your review"
}
```

The reply is required and accepts up to 500 characters after trimming.
Offensive words are rejected, including those disguised with invisible
characters (#281). Each review can receive only one reply.

A reply containing only whitespace or invisible characters returns
400 `VALIDATION_ERROR` with `reply is required`. The rejected attempt
does not consume the administrator's only opportunity to reply.

| Status | Code | Description |
|---|---|---|
| 200 | — | Reply saved. Returns `review` with `id`, `ownerReply` and `repliedAt` |
| 400 | `VALIDATION_ERROR` | Missing, invalid or offensive reply |
| 401 | `NO_TOKEN` | Authentication is required |
| 403 | `ACCOUNT_DEACTIVATED` | The account has been deactivated |
| 403 | `FORBIDDEN_ROLE` | The account is not a zone administrator |
| 403 | `WRONG_SESSION` | An administrator session is required |
| 404 | `REVIEW_NOT_FOUND` | The review does not exist, is hidden or belongs to an unmanaged zone |
| 409 | `REVIEW_ALREADY_ANSWERED` | The review already has a reply |

### PATCH /admin/reviews/:reviewId/hide

Requires a super administrator with an administrator session.
No request body is required.

The review remains in the database with `isHidden`, `hiddenBy` and
`hiddenAt` updated. Both the public list and the rating statistics exclude
the hidden review.

The action is recorded as `review_hidden` in `admin_action_logs`, with
the administrator, the author, the zone and the review identifier.
The review update and the audit entry share one transaction. If the audit
entry fails, the review remains visible.

| Status | Code | Description |
|---|---|---|
| 200 | — | Review hidden. Returns `review` with `id`, `isHidden` and `hiddenAt` |
| 401 | `NO_TOKEN` | Authentication is required |
| 403 | `ACCOUNT_DEACTIVATED` | The account has been deactivated |
| 403 | `FORBIDDEN_ROLE` | Only the super administrator can hide reviews |
| 403 | `WRONG_SESSION` | An administrator session is required |
| 404 | `REVIEW_NOT_FOUND` | The review does not exist |
| 409 | `REVIEW_ALREADY_HIDDEN` | The review is already hidden |

## Reservations

| Method | Route | Access | Description |
|---|---|---|---|
| POST | `/reservations` | User | Reserve a spot, assigns one automatically (HU-14): a spot of the type of the vehicle, at the rate of that type, which the reservation keeps (HU-31). A zone that does not accept the type answers 409 `VEHICLE_TYPE_NOT_ACCEPTED` (see below). 30 min–24h duration, up to 48h in advance, no overlap per vehicle. With `openEnded: true` no `endTime` is needed: it is an open stay without an exit time (HU-27). The whole stay must fit the opening hours of the zone (HU-29, see below). A user with an unpaid balance gets 409 `PENDING_BALANCE`. A user can have at most 2 reservations in `Pending` at the same time: with 2, the next one answers 409 `TOO_MANY_PENDING_RESERVATIONS` until one is paid, cancelled or expires (#299) |
| GET | `/reservations` | User | List my reservations, paginated (HU-18). Optional `?status=` filter: `All` or one of `Pending`, `Active`, `Finished`, `Cancelled`, `Expired`; another one answers 400 `VALIDATION_ERROR` (#378). Optional `?page=&limit=` (at most 100 per page). Each one has `spotVehicleType` (the type of its spot, HU-31), its `vehicle` with `plate` (`null` for a bicycle), `vehicleType` and `frameSerial` (#428), `holdExpiresAt` (until when a `Pending` one can be paid or cancelled, #347; `null` once it is paid), `openEnded`, `latestEndTime` (HU-29), `spotFreeUntil` (#375, see below), `amount` with `amountType` (`estimated`, `paid` or, for an open stay that is running, `so_far`), `extensions`, and `createdAt`, `cancelledAt` and `finishedAt` (#391, see below) |
| GET | `/reservations/:id` | User (owner) | Reservation confirmation details (HU-15), includes `spotVehicleType` (HU-31), its `vehicle` with `plate` (`null` for a bicycle), `vehicleType` and `frameSerial` (#428), `holdExpiresAt`, `createdAt`, `cancelledAt` and `finishedAt` (#391, see below), `latestEndTime` (HU-29), `spotFreeUntil` (#375, see below) and zone coordinates. The rate is the one the reservation keeps, `paymentSummary.hourlyRate`: the zone has none (HU-31). `paymentSummary` has `paidTotal` and `extensions` (HU-28); an open stay that has not ended returns `durationHours: null` and `endTime: null`, and its `paymentSummary.durationHours` is 1, the first hour it charges (HU-27 AC-03) |
| PATCH | `/reservations/:id/cancel` | User (owner) | Cancel a reservation (HU-16). A `Pending` one (not paid) while its 15 minutes to pay last, even after its start time (#316); once they end it answers 400 `RESERVATION_EXPIRED` and changes nothing, like the payment, even if the job has not marked it `Expired` yet (#347). An `Expired` one answers the same. An `Active` one (paid) only before its start time, otherwise 409 `RESERVATION_ALREADY_STARTED` (#316). A `Cancelled` or `Finished` one answers 409 `RESERVATION_NOT_CANCELLABLE`. What was paid is marked Refunded, extensions included |
| PATCH | `/reservations/:id/finish` | User (owner) | Finish an open stay when the user leaves (HU-27). Charges every started hour, subtracts what was paid and creates a pending balance if something is still owed. Optional `expectedHours` (the hours shown to the user): if another hour started meanwhile it answers 409 `STAY_AMOUNT_CHANGED` with the new amount |
| PATCH | `/reservations/:id/extend` | User (owner) | Extend a paid stay that has not ended (HU-28). `{ fromEndTime, newEndTime, paymentMethod, cardLastFour }` pays the added time now; `{ fromEndTime, openEnded: true }` turns it into an open stay, paid when it ends. Never more than 24 hours from the entry, nor past the closing time of the zone (HU-29). If the exit time changed in another tab it answers 409 `RESERVATION_CHANGED`. A stay never changes spot: if another reservation holds it in the added time, it answers 409 `SPOT_RESERVED_LATER` with `freeUntil` (#373) |

### Reservation review status (HU-36)

Both `GET /reservations` and `GET /reservations/:id` include the boolean
field `hasReview` in each reservation.

| Field | Type | Description |
|---|---|---|
| `hasReview` | Boolean | `true` when the reservation already has a review, including a hidden one. Otherwise `false` |

The frontend shows "Calificar" only when the reservation has status
`Finished` and `hasReview` is `false` (#491).

Hiding a review does not allow the user to publish another one for the
same reservation. The API only reads the review identifier and does not
include the review itself in these responses.

Example:

```json
{
    "status": "Finished",
    "hasReview": false
}
```

### Reservations and vehicle types (HU-31)

- The zone must accept the type of the vehicle (a type turned off does
  not). Otherwise it answers 409 `VEHICLE_TYPE_NOT_ACCEPTED` with the
  types the zone accepts, in the order car, motorcycle, bicycle, tricycle,
  truck, so the screen can say which:

```json
{ "code": "VEHICLE_TYPE_NOT_ACCEPTED", "message": "…", "vehicleType": "truck", "acceptedTypes": ["car", "motorcycle"] }
```

- It is checked after `ZONE_NOT_FOUND` and `ZONE_INACTIVE`, and before the
  limit of `Pending` reservations, the hours of the zone and the spots.
- The spot is the free one with the lowest number of that type: with every
  spot of the type taken it answers 409 `NO_SPOTS_AVAILABLE`, even if the
  zone has free spots of other types.
- `appliedHourlyRate` is the rate of the type at that moment, and it is
  what the payment, the extensions and the finish of an open stay charge.
- The answer, the list and the detail say the type of the spot
  (`spotVehicleType`), which is the type of the vehicle it was made for
  (`null` for a reservation without a spot).

### Reservations and opening hours (HU-29)

- The whole stay must fit the hours of the day of the entry: entering at
  the opening time and leaving at the closing time are allowed, and the
  entry must be at least 30 minutes before the closing time. Otherwise it
  answers 400 `OUTSIDE_ZONE_HOURS`; on a closed day, 400
  `ZONE_CLOSED_THAT_DAY`. Both include `hours`, the hours of that day:
  `{ "day": 2, "opensAt": "06:00", "closesAt": "20:00" }` or
  `{ "day": 1, "closed": true }`.
- An open stay ends at the closing time of its day (entry + 24 hours in a
  zone open 24 hours).
- An extension cannot move the exit time past the closing time of the day
  of the entry, with the hours the zone has now, and switching to an open
  stay ends it at that closing time. Otherwise it answers 400
  `OUTSIDE_ZONE_HOURS` or `ZONE_CLOSED_THAT_DAY`.
- `latestEndTime`, while the reservation is `Pending` or `Active`: when an
  open stay ends by itself, or how far a stay with an exit time can be
  extended now. It is `null` once the reservation is over.

### Spots by time range (#373)

- A reservation holds its spot only for its hours: while it is `Active`,
  or `Pending` with its 15 minutes to pay still running. A `Pending` one
  whose 15 minutes ended no longer holds it, even before the job marks it
  `Expired` (#347).
- Two reservations of the same spot keep 10 minutes between them: a spot
  reserved until 10:00 can be reserved again from 10:10. A stay that ended
  keeps those 10 minutes after its exit time too, before and after the job
  marks it `Finished`.
- The check of the vehicle (409 `VEHICLE_RESERVATION_OVERLAP`) follows the
  same rule: a `Pending` reservation whose 15 minutes ended does not block
  its car.
- `POST /reservations` gives the spot with the lowest number that is free
  for the stay. When none is free it answers 409 `NO_SPOTS_AVAILABLE`, even
  if the zone has free spots at other hours. An open stay needs a spot
  free until its provisional exit time (entry + 24 hours, or the closing
  time of the zone).
- An extension needs the same spot free for the added time, with the 10
  minutes after it; switching to an open stay, until its provisional exit
  time. Otherwise it answers 409 `SPOT_RESERVED_LATER`, charges nothing,
  and `freeUntil` says until when the spot is free:

```json
{ "code": "SPOT_RESERVED_LATER", "message": "…", "freeUntil": "2026-11-23T15:50:00.000Z" }
```

- `spotFreeUntil`, in the list and the detail of the reservations (#375):
  for a stay that can still be extended (`Active`, with an exit time that
  has not passed), until when its spot is free after that exit time, 10
  minutes before the next reservation that holds it. It is looked for up to
  the furthest exit the stay can have (24 hours after the entry, or the
  closing time of the zone), with the same rule as the extension, so the
  extension accepts every exit time up to it and answers
  `SPOT_RESERVED_LATER` with that same `freeUntil` after it. When it equals
  the exit time, the stay cannot be extended. It is `null` when no
  reservation holds the spot until then, and for the other reservations.

- Cancelling, expiring or finishing a reservation changes only its status:
  from then its hours are free again (for a finished one, 10 minutes after
  its exit time).
- Every reservation, extension and payment of a zone locks the zone (the
  payment after its reservation), so they never decide on the same spot at
  the same time. A payment checks the 15 minutes after that lock: if they
  ended while it waited, it answers 400 `RESERVATION_EXPIRED`, because a
  new reservation may already have the spot.

### Dates of a reservation (#391)

- `createdAt`: when the reservation was made. The answer of
  `POST /reservations`, which sends the saved reservation as it is, has it
  as `created_at`.
- `cancelledAt`: when it was cancelled, and `null` until then. A payment
  refunded by that cancellation saves the same moment as `refunded_at`,
  which the API does not send yet.
- `finishedAt`: when it became `Finished`, and `null` until then: the moment
  its user finished an open stay, or the run of the job that finishes the
  stays whose exit time passed, at most a minute after that exit time.
- The reservations made before #391 got a `createdAt`: for one that was
  never paid, the end of its 15 minutes to pay minus those 15 minutes,
  which is exact; for a paid one (paying clears `holdExpiresAt`), the moment
  of its first payment, at most 15 minutes after it was made. A reservation that had already finished got
  its exit time as `finishedAt`. The moment of an old cancellation or
  refund is not known, so it stays `null`.
- The zones also save when they were created and last changed, but the API
  does not send it; the zones created before #391 have no dates.

## Payments

| Method | Route | Access | Description |
|---|---|---|---|
| POST | `/payments/:reservationId` | User (owner) | Pay a pending reservation, simulated (HU-17). Card ending in `0002` simulates a decline. It can be paid until its 15 minutes to pay end, even if its start time has passed (#316); after that it answers 400 `RESERVATION_EXPIRED` (HU-26). An open stay pays only its first hour here (HU-27). The reservation of another user answers 404 `RESERVATION_NOT_FOUND`, like one that does not exist (#378) |
| POST | `/payments/:reservationId/balance` | User (owner) | Pay the balance a finished open stay still owes (HU-27). Same payment fields and test card; 400 `NO_PENDING_BALANCE` if nothing is owed, and 404 `RESERVATION_NOT_FOUND` for the reservation of another user (#378) |

## PQRS (HU-37, #492)

A user or a zone administrator signed in through the user login can submit a petition, complaint, claim or suggestion and follow its answer. Only the super administrator in an administrator session can read the inbox or change a request's status.

| Method | Path (after `/api`) | Request | Success |
|---|---|---|---|
| POST | `/pqrs` | `type` (`Petition`, `Complaint`, `Claim` or `Suggestion`), `subject` (1–100 characters), `message` (1–2000), and optional `zoneId` (UUID or null) | 201 `{ pqrs }` with status `New` |
| GET | `/pqrs/mine` | User session | 200 `{ pqrs: [...] }`, newest first, for the signed-in account |
| GET | `/admin/pqrs` | Optional `?status=New`, `InReview` or `Answered` | 200 `{ pqrs: [...] }`, newest first |
| PATCH | `/admin/pqrs/:id/review` | No body required | 200 `{ pqrs }` with status `InReview` |
| PATCH | `/admin/pqrs/:id/answer` | `{ "answer": "Your answer" }`, 1–2000 Unicode code points | 200 `{ pqrs }` with the answer, `answeredBy`, `answeredAt` and status `Answered` |

Each entry identifies its owner (`userId`), optional zone (`zoneId`), type, subject, message, status and dates (`createdAt`, `updatedAt`). The server assigns ownership and the initial status. The subject (100), message (2000) and answer (2000) limits count Unicode code points, including variation selectors. Control characters other than tabs and line breaks are removed before trimming and counting. Each field must contain visible text. Invisible-only input returns 400 before anything is saved or emailed. A submission counts towards a separate limit of 30 attempts per hour per account (429 `TOO_MANY_REQUESTS`).

Both lists include `zone` with `id` and `name`, or null. The administrator inbox also includes `user` with `fullName` and `email`. The user's list omits `answeredBy`. Before creating, reviewing or answering a PQRS, the API locks the account performing the action and checks its current status and role again. A deactivated account gets 403 `ACCOUNT_DEACTIVATED`. If the role changed while the request was waiting, the API returns 403 `FORBIDDEN_ROLE`. In both cases, nothing is saved.

A field error returns 400 `VALIDATION_ERROR` with the field path in `errors`. An unknown zone returns 404 `ZONE_NOT_FOUND`; an unknown PQRS returns 404 `PQRS_NOT_FOUND`. The administrator may answer a new request directly or review it first. Once answered, either action returns 409 `PQRS_ALREADY_ANSWERED`. PARKEA submits the answer to the owner's registered email using its shared email layout. If the mail submission fails, the API returns 500 and rolls back the answer so the administrator can retry.

## User profile

| Method | Route | Access | Description |
|---|---|---|---|
| GET | `/users/me` | Authenticated | Load my profile (HU-08), with `termsAccepted`, `termsVersion`, `termsAcceptedAt` and `guardianConsentAt` (#376). Also before accepting the terms. `role` is the role of the account now (`admin`, `zone_admin` or `user`), and `session` the kind of session of this token (`user` or `admin`, #481) |
| POST | `/users/me/terms` | Authenticated | Accept the current version of the terms `{ termsVersion }` (#376), also before accepting them; an account with `TI` also sends `guardianConsent: true` (400 `VALIDATION_ERROR` without it). Answers `{ termsAccepted, termsVersion, termsAcceptedAt, guardianConsentAt }`. A version that is not the current one answers 409 `TERMS_VERSION_OUTDATED` and saves nothing. Each acceptance also writes a row in `terms_acceptances` (#488); if the version accepted before is not there yet, it is copied first. Accepting again, or twice at the same moment, keeps the date of the first time and writes one row |
| PUT | `/users/me` | Authenticated | Edit full name and phone (HU-08). A submitted full name containing a blocked whole word returns 400 `NAME_NOT_ALLOWED` (#281). Email and document are never editable. At least one of the two must come: without both it answers 400 `MISSING_REQUIRED_FIELDS` (#300) |
| PUT | `/users/me/password` | Authenticated | Change password (HU-08). The other sessions of the account and its recovery links stop working; the answer brings a new `token` so this session goes on, with the same kind of session (#481). Attempt limit, see [Attempt limits](#attempt-limits) |

## Admin

| Method | Route | Access | Description |
|---|---|---|---|
| GET | `/admin/dashboard?range=today\|week\|month` | Admin | Summary metrics: active reservations, revenue, active zones and registered users, which is the total number of accounts and not the new ones (HU-22). The active reservations are the `Active` and `Finished` ones whose time crosses the range, so a stay used 3 days ago counts in `week` and `month` like its payment does in the revenue; `Pending`, `Cancelled` and `Expired` never count (#377). Ranges, see below |
| GET | `/admin/dashboard/reservations-by-zone?range=today\|week\|month` | Admin | Reservation count per active zone, including zero. As in `activeReservations`, count only `Active` and `Finished` reservations that start at or before the end of the range and end at or after its start. The counts add up to the metric when all zones are active (HU-22 AC-05, #501) |
| GET | `/admin/dashboard/occupancy` | Admin | Occupied vs. total slots per active zone, now (HU-22): the occupied ones are the ones not free now, that is, `totalSlots` minus `availableSlots` (#373): a spot with a reservation in progress, one that starts in the next 40 minutes or one that ended less than 10 minutes ago (see [Free spots](#free-spots-373)). HU-31: of the types the zone accepts, and each type in `vehicleTypes`, as `{ vehicleType, totalSlots, occupiedSlots }` |
| GET | `/admin/dashboard/payments-status?range=today\|week\|month` | Admin | Payment count by status (HU-22), as `{ Pending, Paid, Cancelled, Refunded }`. No payment is ever saved as `Cancelled`, so it is always 0 and the admin panel shows only the other three (#377) |
| GET | `/admin/dashboard/recent-payments` | Admin | Last 5 payments (HU-22) |
| GET | `/admin/dashboard/alerts` | Admin | Operational alerts, e.g. zones at full capacity: a type that an active zone accepts with no spot free now, one alert for each type (HU-22, #373, HU-31). Each alert brings `type` (`zone_full`), `severity`, `zoneId`, `zoneName` and `vehicleType`, and no text: the frontend writes the sentence (#313) |
| GET | `/admin/users?search=&role=&status=&page=&limit=` | Admin | List users with filters, pagination (at most 100 per page), and reservation count per user (HU-23). `role` is `admin`, `zone_admin` or `user` (HU-32); another value is left out, like another `status`. `search` looks for `%`, `_` and `\` as written (#304). Each user includes `emailVerified`, which is `true` once the email has been verified and `false` otherwise (#379) |
| GET | `/admin/users/logs` | Admin | Last 10 changes made by admins (HU-23), each with `admin` and `targetUser` (`{ fullName }`) and, since HU-32, `targetZoneId` and `targetZone` (`{ name }`). `action` is `role_changed`, `status_changed`, `request_approved`, `request_rejected`, `zone_admin_added`, `zone_admin_removed`, `zone_photo_removed`, `review_hidden`, or one of the invitations of HU-38 (`zone_admin_invited`, `zone_admin_invitation_accepted`, `zone_admin_invitation_rejected`, `zone_admin_invitation_approved`). In the lines of an invitation that the account accepted or rejected, `admin` is that account. When accepting an invitation of the super admin adds the account, `zone_admin_added` has that super admin as `admin` (the account itself if that super admin was deleted). A line can point only to a zone: then `targetUserId` and `targetUser` are `null` |
| PATCH | `/admin/users/:id/role` | Admin | Grant/revoke admin role (HU-23). Can't self-modify; keeps at least one active admin. The role it already has answers 200 and writes no line in the log (#304). An account with an `Active` reservation, a `Pending` one whose 15 minutes to pay are still running, or a balance to pay answers 409 `USER_HAS_OPEN_RESERVATIONS` (#348). Both accounts (the admin and the one changed) are locked first, in the order of their id; if the other admin deactivated this one or removed its role meanwhile, 403 `ACCOUNT_DEACTIVATED` or `FORBIDDEN_ROLE`. HU-32: `role` is only `admin` or `user` (`zone_admin` answers 400 `VALIDATION_ERROR`: a zone admin comes only from an approved request or an accepted invitation, HU-38). A zone admin only goes back to `user` (`admin` answers 400 `ZONE_ADMIN_ONLY_TO_USER`): they leave all their zones, which stay as they are, and keep their reservations and their balance, so the 409 of #348 does not apply. The log gets one `role_changed` and one `zone_admin_removed` for each zone, with its `targetZoneId` |
| PATCH | `/admin/users/:id/status` | Admin | Activate/deactivate an account (HU-23). Same protections as above. The status it already has answers 200 and writes no line in the log (#304). Deactivating has the same 409 `USER_HAS_OPEN_RESERVATIONS` (#348); activating is never blocked |

### Dashboard ranges (HU-22)

The `range` of the dashboard endpoints is `today`, `week` or `month`. It is
`today` when it is missing, and any other value answers 400 `INVALID_RANGE`.
Every range ends at the moment of the request and starts at midnight
(12:00 a. m.) in Colombia time, whatever the time zone of the server:

| `range` | Name on the screen | Starts at midnight of |
|---|---|---|
| `today` | Hoy | today |
| `week` | Últimos 7 días | 6 days ago (today and the 6 days before) |
| `month` | Últimos 30 días | 29 days ago (today and the 29 days before) |

- They are rolling days, not calendar periods: `week` does not start on
  Monday and `month` does not start on day 1.
- What each endpoint compares with the range: active reservations that
  overlap it, revenue by payment date (`paidAt`), reservations per zone by
  start time, and payments by status by creation date.
- Active zones, registered users, occupancy, recent payments and alerts
  show the situation right now and do not change with the range.

---

## Health check

| Method | Route | Access | Description |
|---|---|---|---|
| GET | `/health` | Public | Confirms the server is running and the database answers: 200 `{ "status": "ok", "service": "PARKEA API" }`, or 503 `{ "status": "error", "service": "PARKEA API" }` while the database does not answer (#378) |

---

## Notes

- Deleted resources (vehicles, zones, user accounts) are never actually
  removed from the database — they're soft-deleted or deactivated, so
  reservation and payment history always keeps its references intact.
- Parking spot assignment is fully automatic; there is no endpoint for a
  user to choose a specific spot.
- Unpaid (`Pending`) reservations expire automatically 15 minutes after
  creation, and from then their spot is free for their hours (HU-26).
  Until then they can be paid or cancelled, even if their start time has
  passed (#316).
  The job runs every minute, but the 15 minutes decide: from that moment
  paying or cancelling answers 400 `RESERVATION_EXPIRED`, even if the job
  has not marked the reservation `Expired` yet (#347).
- Paid (`Active`) reservations are automatically marked `Finished` once
  their end time passes. Their spot is free 10 minutes after that time,
  before and after the job runs (#373).
- An open stay keeps a provisional exit time: entry + 24 hours, or the
  closing time of its zone (HU-29). If it is not finished by then, it
  closes automatically, the hours up to that time are charged and what was
  not paid stays as a pending balance (HU-27).
- Until a pending balance is paid, the user cannot make new reservations.
- Every user has two limits, each answered with a 409 and its own code: at
  most 2 reservations in `Pending` at the same time
  (`TOO_MANY_PENDING_RESERVATIONS`) and at most 5 active vehicles
  (`VEHICLE_LIMIT_REACHED`). Both are checked in the same transaction that
  locks the row of the user, so two requests at the same moment cannot go
  over either limit (#299).
- Every role/status change made through the admin endpoints is recorded
  in an internal audit log (`GET /admin/users/logs`), and so is every zone
  a zone admin leaves (HU-32) and every photo of a zone the super admin
  removes (HU-35).
- The primary administrator account can never be deactivated or have its
  role revoked, by anyone, including itself.
