require('dotenv').config();

// #378: before anything reads them (the models read DATABASE_URL when they
// load), so the message names the variable that is wrong
const { configErrors } = require('./config/checkEnv');
const problems = configErrors(process.env);
if (problems.length > 0) {
    console.error(`PARKEA cannot start: ${problems.join('; ')}.`);
    process.exit(1);
}

const app = require('./app');
const { sequelize } = require('./models');
const { iniciarJobExpiracion } = require('./jobs/expirar-reservas.job');
const { iniciarJobFinalizacion } = require('./jobs/finalizar-reservas.job');

const PORT = process.env.PORT || 3000;

async function start() {
    try {
        await sequelize.authenticate();
        console.log('MySQL connection established successfully.');

        app.listen(PORT, () => {
            console.log(`PARKEA server running on http://localhost:${PORT}`);
            iniciarJobExpiracion();
            iniciarJobFinalizacion();
        });
    } catch (error) {
        console.error('Unable to start the server:', error);
        process.exit(1);
    }
}

start();
