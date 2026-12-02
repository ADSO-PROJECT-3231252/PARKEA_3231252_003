const { performance } = require('node:perf_hooks');
const os = require('node:os');

const API = `http://127.0.0.1:${process.env.PORT || 3000}/api`;
const USUARIOS = 50;
const DURACION_MS = 30_000;
const PAUSA_MS = 1_000;
const LIMITE_MS = 3_000;

const zonas = ['Av. Simón Bolívar', 'Centro', 'La Popa', 'Parque Olaya'];
const rutas = {
    login: 'POST /auth/login',
    zonas: 'GET /zones',
    disponibilidad: 'GET /zones/:id/availability',
    reserva: 'POST /reservations',
    pago: 'POST /payments/:id',
    cancelacion: 'PATCH /reservations/:id/cancel',
};

const muestras = new Map(Object.values(rutas).map(ruta => [ruta, []]));
const errores = new Map();
const esperar = ms => new Promise(resolve => setTimeout(resolve, ms));

function horarioDePrueba() {
    const manana = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const fecha = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Bogota',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(manana);

    return {
        startTime: `${fecha}T10:00:00-05:00`,
        endTime: `${fecha}T11:00:00-05:00`,
    };
}

async function solicitar(ruta, path, { method = 'GET', token, body } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body) headers['Content-Type'] = 'application/json';

    const inicio = performance.now();
    let fallo = true;

    try {
        const res = await fetch(`${API}${path}`, {
            method,
            headers,
            body: body ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(10_000),
        });

        const datos = await res.json();
        if (!res.ok) throw new Error(`HTTP ${res.status} ${datos.code || ''}`.trim());

        fallo = false;
        return datos;
    } catch (error) {
        throw new Error(`${ruta || path}: ${error.message}`, { cause: error });
    } finally {
        if (ruta) {
            muestras.get(ruta).push({ ms: performance.now() - inicio, fallo });
        }
    }
}

async function ejecutarUsuario(numero, password, horario, fin) {
    const sufijo = String(numero).padStart(3, '0');
    const zonaAsignada = zonas[(numero - 1) % zonas.length];
    let vehicleId;
    let ciclos = 0;

    // Start journeys during the load window. Finish each journey
    // by cancelling its reservation to free the spot for the next run.
    while (performance.now() < fin) {
        const { token } = await solicitar(rutas.login, '/auth/login', {
            method: 'POST',
            body: { email: `carga.cp060.${sufijo}@example.test`, password },
        });

        if (!vehicleId) {
            const { vehicles } = await solicitar(null, '/vehicles', { token });
            const carro = vehicles.find(v => v.plate === `CPT${sufijo}`);
            if (!carro) throw new Error(`Missing car CPT${sufijo}`);
            vehicleId = carro.id;
        }

        await esperar(PAUSA_MS);
        const { zones } = await solicitar(rutas.zonas, '/zones');
        const zona = zones.find(z => z.name === zonaAsignada);
        if (!zona) throw new Error(`Missing zone ${zonaAsignada}`);

        await esperar(PAUSA_MS);
        const query = new URLSearchParams({ vehicleType: 'car', ...horario });
        await solicitar(rutas.disponibilidad, `/zones/${zona.id}/availability?${query}`);

        await esperar(PAUSA_MS);
        const { reservation } = await solicitar(rutas.reserva, '/reservations', {
            method: 'POST',
            token,
            body: { zoneId: zona.id, vehicleId, ...horario },
        });

        try {
            await esperar(PAUSA_MS);
            await solicitar(rutas.pago, `/payments/${reservation.id}`, {
                method: 'POST',
                token,
                body: { paymentMethod: 'pse' },
            });
        } finally {
            await esperar(PAUSA_MS);
            await solicitar(rutas.cancelacion, `/reservations/${reservation.id}/cancel`, {
                method: 'PATCH',
                token,
            });
        }

        ciclos++;
        if (performance.now() < fin) await esperar(PAUSA_MS);
    }

    return ciclos;
}

async function main() {
    const password = process.env.CP060_PASSWORD;
    if (!password) throw new Error('CP060_PASSWORD is missing in this terminal');

    const horario = horarioDePrueba();
    console.log('CP-060 | Local API:', API);
    console.log('Run date:', new Date().toISOString());
    console.log('Reservation times:', horario);
    console.log('Computer:', os.platform(), os.release(), '|', os.cpus()[0]?.model);
    console.log('Total RAM:', (os.totalmem() / 1024 ** 3).toFixed(1), 'GiB | Node', process.version);

    const inicio = performance.now();
    const fin = inicio + DURACION_MS;
    const resultados = await Promise.allSettled(
        Array.from({ length: USUARIOS }, (_, i) => ejecutarUsuario(i + 1, password, horario, fin)),
    );

    for (const resultado of resultados) {
        if (resultado.status === 'rejected') {
            const mensaje = resultado.reason.message;
            errores.set(mensaje, (errores.get(mensaje) || 0) + 1);
        }
    }

    const tabla = [];
    for (const [ruta, registros] of muestras) {
        const tiempos = registros.map(r => r.ms).sort((a, b) => a - b);
        const p95 = tiempos[Math.ceil(tiempos.length * 0.95) - 1];
        tabla.push({
            route: ruta,
            requests: tiempos.length,
            errors: registros.filter(r => r.fallo).length,
            p95_ms: p95 === undefined ? '—' : Math.round(p95),
            max_ms: tiempos.length ? Math.round(tiempos.at(-1)) : '—',
            over_3s: tiempos.filter(ms => ms >= LIMITE_MS).length,
        });
    }

    console.table(tabla);
    console.log('Virtual users:', USUARIOS);
    console.log(`Load window: ${DURACION_MS / 1000} s`);
    console.log('Total time including final journeys:',
        ((performance.now() - inicio) / 1000).toFixed(1), 's');
    console.log('Users who completed the run:',
        resultados.filter(r => r.status === 'fulfilled').length, '/', USUARIOS);

    for (const [mensaje, cantidad] of errores) {
        console.log(`Error for ${cantidad} user(s): ${mensaje}`);
    }

    if (errores.size || tabla.some(fila => !fila.requests || fila.over_3s)) {
        process.exitCode = 1;
    }
}

main().catch(error => {
    console.error('Error:', error.message);
    process.exitCode = 1;
});
