const { validationResult } = require('express-validator');
const { Op, UniqueConstraintError } = require('sequelize');
const { Vehiculo, Reserva, Usuario, sequelize } = require('../models');
const ErrorCodes = require('../constants/errorCodes');
const { plateMatchesType } = require('../utils/plateRules');
const { brandsOf } = require('../constants/vehicleBrands');

// A user can have at most this many active vehicles at the same time
const MAX_ACTIVE_VEHICLES = 5;

// #428: a bicycle has no plate, and only a bicycle has a frame serial
const BICYCLE = 'bicycle';
const FRAME_SERIAL_INDEX = 'vehicles_frame_serial_active_unique';

// Only active vehicles have a unique plate (plate_active index), so a unique
// violation here always means the plate is already registered. It can happen
// even after the existence check below when two requests arrive together.
function plateAlreadyRegistered(res) {
    return res.status(409).json({ code: ErrorCodes.PLATE_ALREADY_REGISTERED, message: 'This plate is already registered' });
}

// #428: the frame serial is also unique among the active vehicles
// (frame_serial_active index)
function frameSerialAlreadyRegistered(res) {
    return res.status(409).json({ code: ErrorCodes.FRAME_SERIAL_ALREADY_REGISTERED, message: 'This frame serial is already registered' });
}

// Which of the two unique indexes stopped the write: MySQL names the index in
// its message, and Sequelize keeps it in `fields`
function isFrameSerialConflict(error) {
    const fields = Object.keys(error.fields ?? {});
    const message = error.parent?.sqlMessage ?? error.original?.sqlMessage ?? '';
    return fields.some((field) => field.includes(FRAME_SERIAL_INDEX)) || message.includes(FRAME_SERIAL_INDEX);
}

function uniqueConflict(res, error) {
    return isFrameSerialConflict(error) ? frameSerialAlreadyRegistered(res) : plateAlreadyRegistered(res);
}

// HU-10: Register Vehicle
async function registrar(req, res, next) {
    try {
        const errores = validationResult(req);
        if (!errores.isEmpty()) {
            return res.status(400).json({ code: ErrorCodes.VALIDATION_ERROR, errors: errores.array() });
        }

        // The plate already comes normalized from the route (plateRules.js, #427):
        // without spaces, hyphens or periods, and in capital letters. So does
        // the frame serial (frameSerialRules.js, #428).
        const { vehicleType, brand, model, color, visualDescription } = req.body;
        const userId = req.usuario.id;
        // #428: a bicycle has no plate (the route rejects one), and an empty
        // serial is no serial (the route accepts one only for a bicycle)
        const plate = vehicleType === BICYCLE ? null : req.body.plate;
        const frameSerial = req.body.frameSerial || null;

        if (vehicleType !== BICYCLE && !plateMatchesType(plate, vehicleType)) {
            return res.status(400).json({
                code: ErrorCodes.INVALID_PLATE_FORMAT,
                message: 'The plate format does not match the selected vehicle type',
            });
        }

        // #428: a bicycle has no plate to look for. `where: { plate: null }`
        // would be IS NULL, and would find the other bicycles.
        if (plate) {
            const existente = await Vehiculo.findOne({ where: { plate } });
            if (existente) {
                return plateAlreadyRegistered(res);
            }
        }
        if (frameSerial) {
            const conSerial = await Vehiculo.findOne({ where: { frameSerial } });
            if (conSerial) {
                return frameSerialAlreadyRegistered(res);
            }
        }

        // Counting and creating happen in one transaction that holds the user's
        // row locked. Without it, two simultaneous requests from the same user
        // both count 0 vehicles and both become the default (HU-10, AC-09), or
        // both count 4 vehicles and both register the sixth one. The second
        // request waits at the lock and then counts the first one. The count
        // only has the active vehicles: the model is paranoid, so a deleted
        // vehicle is left out. The transaction returns the vehicle, or the
        // error code to answer with.
        const resultado = await sequelize.transaction(async (t) => {
            const usuario = await Usuario.findByPk(userId, {
                attributes: ['id'],
                transaction: t,
                lock: t.LOCK.UPDATE,
            });
            if (!usuario) {
                return { fallo: ErrorCodes.USER_NOT_FOUND };
            }

            const cantidadExistente = await Vehiculo.count({ where: { userId }, transaction: t });
            if (cantidadExistente >= MAX_ACTIVE_VEHICLES) {
                return { fallo: ErrorCodes.VEHICLE_LIMIT_REACHED };
            }

            // First vehicle for this user is automatically the default (HU-10, AC-09)
            const isDefault = cantidadExistente === 0;

            const creado = await Vehiculo.create({
                plate,
                frameSerial,
                vehicleType,
                brand,
                model,
                color,
                visualDescription,
                isDefault,
                userId,
            }, { transaction: t });
            return { vehiculo: creado };
        });

        if (resultado.fallo === ErrorCodes.USER_NOT_FOUND) {
            return res.status(404).json({ code: ErrorCodes.USER_NOT_FOUND, message: 'User not found' });
        }
        if (resultado.fallo === ErrorCodes.VEHICLE_LIMIT_REACHED) {
            return res.status(409).json({
                code: ErrorCodes.VEHICLE_LIMIT_REACHED,
                message: `You can have at most ${MAX_ACTIVE_VEHICLES} active vehicles. Delete one before registering another`,
            });
        }

        return res.status(201).json({
            message: 'Vehicle registered successfully',
            vehicle: resultado.vehiculo,
        });
    } catch (error) {
        if (error instanceof UniqueConstraintError) {
            return uniqueConflict(res, error);
        }
        next(error);
    }
}

// HU-11: View My Registered Vehicles
async function misVehiculos(req, res, next) {
    try {
        const userId = req.usuario.id;

        const vehiculos = await Vehiculo.findAll({
            where: { userId },
            order: [
                ['isDefault', 'DESC'],
                ['created_at', 'DESC'],
            ],
        });

        return res.status(200).json({ vehicles: vehiculos });
    } catch (error) {
        next(error);
    }
}

// HU-12: Edit Vehicle Information
async function editar(req, res, next) {
    try {
        const errores = validationResult(req);
        if (!errores.isEmpty()) {
            return res.status(400).json({ code: ErrorCodes.VALIDATION_ERROR, errors: errores.array() });
        }

        const { id } = req.params;
        const userId = req.usuario.id;

        const vehiculo = await Vehiculo.findOne({ where: { id, userId } });
        if (!vehiculo) {
            return res.status(404).json({ code: ErrorCodes.VEHICLE_NOT_FOUND, message: 'Vehicle not found' });
        }

        const { vehicleType, brand, model, color, visualDescription } = req.body;

        // #428: a bicycle has no plate and the plate cannot be edited, so a
        // vehicle cannot become a bicycle (it would keep its plate) or stop
        // being one (it would have no plate). Checked before the format of the
        // plate, which no bicycle has, so these two cases do not answer
        // INVALID_PLATE_FORMAT. Until #429 locks the type on every edit.
        if ((vehicleType === BICYCLE) !== (vehiculo.vehicleType === BICYCLE)) {
            return res.status(400).json({
                code: ErrorCodes.VALIDATION_ERROR,
                errors: [{
                    type: 'field',
                    value: vehicleType,
                    msg: 'A vehicle cannot become a bicycle or stop being one, because a bicycle has no plate',
                    path: 'vehicleType',
                    location: 'body',
                }],
            });
        }

        // If the vehicle type changes, the existing plate must still be valid
        // for the new type (HU-12, AC-05)
        if (vehicleType !== BICYCLE && !plateMatchesType(vehiculo.plate, vehicleType)) {
            return res.status(400).json({
                code: ErrorCodes.INVALID_PLATE_FORMAT,
                message: "The current plate does not match the new vehicle type's format",
            });
        }

        const cambios = { vehicleType, brand, model, color, visualDescription };
        // #428: a serial that is not sent is kept, and an empty one is removed
        if (Object.hasOwn(req.body, 'frameSerial')) {
            cambios.frameSerial = req.body.frameSerial || null;
        }
        if (cambios.frameSerial) {
            const conSerial = await Vehiculo.findOne({ where: { frameSerial: cambios.frameSerial, id: { [Op.ne]: id } } });
            if (conSerial) {
                return frameSerialAlreadyRegistered(res);
            }
        }

        if (vehicleType === vehiculo.vehicleType) {
            await vehiculo.update(cambios);
            return res.status(200).json({ message: 'Vehicle updated successfully', vehicle: vehiculo });
        }

        // HU-31 AC-13: a reservation has a spot of the type of its vehicle, so
        // the type cannot change while the vehicle has a Pending or Active
        // reservation, the same rule as deleting it (HU-13, AC-02). Checked
        // with the lock of the user held: crear takes the same lock first
        // (#288), so a reservation created at the same time is either seen
        // here or waits until the type has changed, and then gets a spot of
        // the new type.
        let guardado = null;
        const fallo = await sequelize.transaction(async (t) => {
            const usuario = await Usuario.findByPk(userId, { attributes: ['id'], transaction: t, lock: t.LOCK.UPDATE });
            if (!usuario) {
                return ErrorCodes.USER_NOT_FOUND;
            }
            const actual = await Vehiculo.findOne({ where: { id, userId }, transaction: t });
            if (!actual) {
                return ErrorCodes.VEHICLE_NOT_FOUND;
            }
            const reservaActiva = await Reserva.findOne({
                where: { vehicleId: id, status: ['Pending', 'Active'] },
                transaction: t,
            });
            if (reservaActiva) {
                return ErrorCodes.VEHICLE_HAS_ACTIVE_RESERVATION;
            }
            guardado = await actual.update(cambios, { transaction: t });
            return null;
        });

        if (fallo === ErrorCodes.USER_NOT_FOUND) {
            return res.status(404).json({ code: ErrorCodes.USER_NOT_FOUND, message: 'User not found' });
        }
        if (fallo === ErrorCodes.VEHICLE_NOT_FOUND) {
            return res.status(404).json({ code: ErrorCodes.VEHICLE_NOT_FOUND, message: 'Vehicle not found' });
        }
        if (fallo === ErrorCodes.VEHICLE_HAS_ACTIVE_RESERVATION) {
            return res.status(409).json({
                code: ErrorCodes.VEHICLE_HAS_ACTIVE_RESERVATION,
                message: 'This vehicle has an active reservation. Its type can change when the reservation ends or is cancelled.',
            });
        }

        return res.status(200).json({ message: 'Vehicle updated successfully', vehicle: guardado });
    } catch (error) {
        if (error instanceof UniqueConstraintError) {
            return uniqueConflict(res, error);
        }
        next(error);
    }
}

// PATCH /api/vehicles/:id/default — set this vehicle as the default one
async function marcarPredeterminado(req, res, next) {
    try {
        const { id } = req.params;
        const userId = req.usuario.id;

        const vehiculo = await Vehiculo.findOne({ where: { id, userId } });
        if (!vehiculo) {
            return res.status(404).json({ code: ErrorCodes.VEHICLE_NOT_FOUND, message: 'Vehicle not found' });
        }

        // Only one default per user: clear the previous one first (HU-11, AC-06).
        // The two updates happen in one transaction that first locks the user's
        // row, the same lock registrar and eliminar use (#267, #268, #288).
        // Without it, setting a default while the default is deleted can leave
        // two defaults, or none. The transaction returns the vehicle, or null
        // when another request deleted it while this one was waiting.
        const actualizado = await sequelize.transaction(async (t) => {
            const usuario = await Usuario.findByPk(userId, {
                attributes: ['id'],
                transaction: t,
                lock: t.LOCK.UPDATE,
            });
            if (!usuario) {
                return null;
            }

            // Read the vehicle again now that the lock is held
            const actual = await Vehiculo.findOne({ where: { id, userId }, transaction: t });
            if (!actual) {
                return null;
            }

            // Clear every other default. This vehicle is left out: if it is
            // already the default (another tab, a second click), clearing it
            // too would leave the user without one, because update() below
            // sends nothing when the value it holds is already true.
            await Vehiculo.update(
                { isDefault: false },
                { where: { userId, isDefault: true, id: { [Op.ne]: id } }, transaction: t }
            );
            await actual.update({ isDefault: true }, { transaction: t });
            return actual;
        });

        if (!actualizado) {
            return res.status(404).json({ code: ErrorCodes.VEHICLE_NOT_FOUND, message: 'Vehicle not found' });
        }

        return res.status(200).json({ message: 'Default vehicle updated successfully', vehicle: actualizado });
    } catch (error) {
        next(error);
    }
}

// HU-13: Delete a Vehicle
async function eliminar(req, res, next) {
    try {
        const { id } = req.params;
        const userId = req.usuario.id;

        const vehiculo = await Vehiculo.findOne({ where: { id, userId } });
        if (!vehiculo) {
            return res.status(404).json({ code: ErrorCodes.VEHICLE_NOT_FOUND, message: 'Vehicle not found' });
        }

        // The deletion and the default reassignment happen in one transaction
        // that holds the user's row locked, the same lock registrar, marcarPredeterminado
        // and crear (reservations) take first (#267, #288).
        // Without it, a deletion running at the same time as a registration or
        // another deletion can leave the user without exactly one default
        // vehicle (HU-13 AC-04, HU-10 AC-09). The transaction returns null when
        // everything went well, or the error code to answer with.
        const fallo = await sequelize.transaction(async (t) => {
            const usuario = await Usuario.findByPk(userId, {
                attributes: ['id'],
                transaction: t,
                lock: t.LOCK.UPDATE,
            });
            if (!usuario) {
                return ErrorCodes.USER_NOT_FOUND;
            }

            // Read the vehicle again now that the lock is held: another request
            // may have deleted it, or changed which one is the default, while
            // this one was waiting.
            const actual = await Vehiculo.findOne({ where: { id, userId }, transaction: t });
            if (!actual) {
                return ErrorCodes.VEHICLE_NOT_FOUND;
            }

            // Block deletion if the vehicle has an active or pending reservation
            // (HU-13, AC-02). Checked here, with the lock held: crear takes the
            // same lock first (#288), so a reservation created at the same time
            // is either seen here or waits until the vehicle is gone.
            const reservaActiva = await Reserva.findOne({
                where: { vehicleId: id, status: ['Pending', 'Active'] },
                transaction: t,
            });
            if (reservaActiva) {
                return ErrorCodes.VEHICLE_HAS_ACTIVE_RESERVATION;
            }

            const eraDefault = actual.isDefault;
            await actual.destroy({ transaction: t }); // soft delete (paranoid: true on the model)

            // Reassign the default to the most recently registered remaining vehicle (HU-13, AC-04)
            if (eraDefault) {
                const siguiente = await Vehiculo.findOne({
                    where: { userId },
                    order: [['created_at', 'DESC']],
                    transaction: t,
                });
                if (siguiente) {
                    await siguiente.update({ isDefault: true }, { transaction: t });
                }
            }

            return null;
        });

        if (fallo === ErrorCodes.USER_NOT_FOUND) {
            return res.status(404).json({ code: ErrorCodes.USER_NOT_FOUND, message: 'User not found' });
        }
        if (fallo === ErrorCodes.VEHICLE_NOT_FOUND) {
            return res.status(404).json({ code: ErrorCodes.VEHICLE_NOT_FOUND, message: 'Vehicle not found' });
        }
        if (fallo === ErrorCodes.VEHICLE_HAS_ACTIVE_RESERVATION) {
            return res.status(409).json({
                code: ErrorCodes.VEHICLE_HAS_ACTIVE_RESERVATION,
                message: 'This vehicle has an active reservation. Please cancel the reservation before removing the vehicle.',
            });
        }

        return res.status(200).json({ message: 'Vehicle deleted successfully' });
    } catch (error) {
        next(error);
    }
}

// GET /api/vehicles/brands?type= — #429: the brands of a vehicle type, in
// alphabetical order, each with its aliases
function listarMarcas(req, res) {
    const errores = validationResult(req);
    if (!errores.isEmpty()) {
        return res.status(400).json({ code: ErrorCodes.VALIDATION_ERROR, errors: errores.array() });
    }

    const vehicleType = req.query.type;
    return res.status(200).json({ vehicleType, brands: brandsOf(vehicleType) });
}

// GET /api/vehicles/:id — single vehicle detail (needed to prefill the edit form)
async function obtenerVehiculo(req, res, next) {
    try {
        const { id } = req.params;
        const userId = req.usuario.id;

        const vehiculo = await Vehiculo.findOne({ where: { id, userId } });
        if (!vehiculo) {
            return res.status(404).json({ code: ErrorCodes.VEHICLE_NOT_FOUND, message: 'Vehicle not found' });
        }

        return res.status(200).json({ vehicle: vehiculo });
    } catch (error) {
        next(error);
    }
}

module.exports = { registrar, misVehiculos, obtenerVehiculo, editar, marcarPredeterminado, eliminar, listarMarcas };
