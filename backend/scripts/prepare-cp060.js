const bcrypt = require('bcrypt');
const { TERMS_VERSION } = require('../src/constants/terms');

async function prepararUsuarios() {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing');
    const dbUrl = new URL(process.env.DATABASE_URL);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(dbUrl.hostname)) {
        throw new Error('CP-060 requires a local MySQL database');
    }

    const password = process.env.CP060_PASSWORD;
    if (!password) throw new Error('CP060_PASSWORD is missing in this terminal');

    dbUrl.pathname = '/parkea_cp060';
    process.env.DATABASE_URL = dbUrl.href;

    const { sequelize, Rol, Usuario, Vehiculo } = require('../src/models');

    try {
        const hash = await bcrypt.hash(password, 10);

        await sequelize.transaction(async (transaction) => {
            const rol = await Rol.findOne({ where: { name: 'user' }, transaction });
            if (!rol) throw new Error('The user role is missing in parkea_cp060');

            for (let numero = 1; numero <= 50; numero++) {
                const sufijo = String(numero).padStart(3, '0');
                const email = `carga.cp060.${sufijo}@example.test`;

                const [usuario, creado] = await Usuario.findOrCreate({
                    where: { email },
                    defaults: {
                        fullName: `Usuario de prueba ${sufijo}`,
                        documentType: 'CC',
                        documentNumber: `9906100${sufijo}`,
                        phone: `3006100${sufijo}`,
                        password: hash,
                        roleId: rol.id,
                        emailVerifiedAt: new Date(),
                        // #376: an account without the current terms gets 403
                        // TERMS_NOT_ACCEPTED, so the test accounts accept them
                        termsVersion: TERMS_VERSION,
                        termsAcceptedAt: new Date(),
                    },
                    transaction,
                });

                if (!creado) {
                    await usuario.update({ password: hash, termsVersion: TERMS_VERSION, termsAcceptedAt: new Date() }, { transaction });
                }

                await Vehiculo.findOrCreate({
                    where: { userId: usuario.id, plate: `CPT${sufijo}` },
                    defaults: {
                        vehicleType: 'car',
                        brand: 'Renault',
                        model: 'Logan',
                        color: 'Gris',
                        isDefault: true,
                    },
                    transaction,
                });
            }
        });

        console.log('CP-060: 50 users with one car each are ready in parkea_cp060');
    } finally {
        await sequelize.close();
    }
}

prepararUsuarios().catch(error => {
    console.error('Error preparing CP-060:', error.message);
    process.exitCode = 1;
});
