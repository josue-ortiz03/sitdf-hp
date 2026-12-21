const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

// CONFIGURACIÓN DE POSTGRESQL (Ajustar clave de tu PC)
const DB = {
    host: 'localhost',
    port: '5432',
    user: 'postgres',
    password: 'ies6039',
    name: 'sitdf_hp',
    psqlPath: 'C:\\Program Files\\PostgreSQL\\18\\bin\\psql.exe' 
};

function queryDB(sql) {
    const wrapped = "SELECT COALESCE(json_agg(t), '[]'::json) FROM (" + sql + ") t;";
    const out = execFileSync(DB.psqlPath, [
        '-h', DB.host, '-p', DB.port, '-U', DB.user, '-d', DB.name,
        '-t', '-A', '-c', wrapped
    ], { env: { ...process.env, PGPASSWORD: DB.password } }).toString().trim();
    return out ? JSON.parse(out) : [];
}

function execSQL(sql) {
    execFileSync(DB.psqlPath, [
        '-h', DB.host, '-p', DB.port, '-U', DB.user, '-d', DB.name,
        '-v', 'ON_ERROR_STOP=1', '-c', sql
    ], { env: { ...process.env, PGPASSWORD: DB.password } });
}

function esc(val) {
    return String(val ?? '').replace(/'/g, "''").trim();
}

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8'
};

const server = http.createServer((req, res) => {
    const parsed = url.parse(req.url, true);
    const pathname = parsed.pathname;

    // Servir páginas HTML y CSS
    if (req.method === 'GET' && !pathname.startsWith('/api/')) {
        const filePath = path.join(__dirname, 'public', pathname === '/' ? 'index.html' : pathname);
        const ext = path.extname(filePath);
        if (fs.existsSync(filePath) && MIME[ext]) {
            res.writeHead(200, { 'Content-Type': MIME[ext] });
            return res.end(fs.readFileSync(filePath));
        }
    }

    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
        const data = body ? JSON.parse(body) : {};
        res.setHeader('Content-Type', 'application/json');

        try {
            // Actualización automática de vencimientos
            execSQL(
                "UPDATE lote SET estado = 'VENCIDO' WHERE fecha_vencimiento < CURRENT_DATE AND estado = 'DISPONIBLE'; " +
                "UPDATE receta SET estado = 'VENCIDA' WHERE fecha_vencimiento < CURRENT_DATE AND estado IN ('EMITIDA', 'PARCIAL');"
            );

            // LOGIN DE PROFESIONAL POR DNI Y MATRÍCULA
            if (req.method === 'POST' && pathname === '/api/login') {
                if (!data.dni || !data.matricula) {
                    res.writeHead(400);
                    return res.end(JSON.stringify({ error: 'Ingresá DNI y Matrícula.' }));
                }
                const profs = queryDB(
                    "SELECT id_profesional, dni, matricula, nombre, apellido, rol FROM profesional " +
                    "WHERE dni = '" + esc(data.dni) + "' AND matricula = '" + esc(data.matricula) + "' AND activo = TRUE"
                );
                if (profs.length === 0) {
                    res.writeHead(401);
                    return res.end(JSON.stringify({ error: 'Credenciales inválidas o profesional inactivo.' }));
                }
                return res.end(JSON.stringify(profs[0]));
            }

            // LOGIN DE PACIENTE POR DNI E HISTORIA CLÍNICA
            if (req.method === 'POST' && pathname === '/api/login-paciente') {
                if (!data.dni || !data.historia_clinica) {
                    res.writeHead(400);
                    return res.end(JSON.stringify({ error: 'Ingrese DNI y Numero de Historia Clínica.' }));
                }
                const pacs = queryDB(
                    "SELECT id_paciente, dni, nombre, apellido, historia_clinica FROM paciente " +
                    "WHERE dni = '" + esc(data.dni) + "' AND historia_clinica = '" + esc(data.historia_clinica) + "' AND activo = TRUE"
                );
                if (pacs.length === 0) {
                    res.writeHead(401);
                    return res.end(JSON.stringify({ error: 'Paciente no encontrado o datos incorrectos.' }));
                }
                return res.end(JSON.stringify(pacs[0]));
            }


            // SPRINT 1A: PACIENTES
            if (pathname === '/api/pacientes') {
                if (req.method === 'GET') {
                    return res.end(JSON.stringify(queryDB("SELECT * FROM paciente ORDER BY id_paciente DESC")));
                }
                if (req.method === 'POST') {
                    if (!data.dni || !data.nombre || !data.apellido || !data.fecha_nacimiento || !data.historia_clinica) {
                        res.writeHead(400);
                        return res.end(JSON.stringify({ error: 'Todos los campos del paciente son obligatorios.' }));
                    }
                    execSQL(
                        "INSERT INTO paciente (dni, nombre, apellido, fecha_nacimiento, historia_clinica) VALUES ('" +
                        esc(data.dni) + "', '" + esc(data.nombre) + "', '" + esc(data.apellido) + "', '" +
                        esc(data.fecha_nacimiento) + "', '" + esc(data.historia_clinica) + "')"
                    );
                    res.writeHead(201);
                    return res.end(JSON.stringify({ ok: true }));
                }
            }

            // SPRINT 1B: PROFESIONALES
            if (pathname === '/api/profesionales') {
                if (req.method === 'GET') {
                    return res.end(JSON.stringify(queryDB("SELECT * FROM profesional ORDER BY id_profesional DESC")));
                }
                if (req.method === 'POST') {
                    if (!data.dni || !data.matricula || !data.nombre || !data.apellido || !data.rol) {
                        res.writeHead(400);
                        return res.end(JSON.stringify({ error: 'Completá todos los datos del profesional.' }));
                    }
                    execSQL(
                        "INSERT INTO profesional (dni, matricula, nombre, apellido, rol) VALUES ('" +
                        esc(data.dni) + "', '" + esc(data.matricula) + "', '" + esc(data.nombre) + "', '" +
                        esc(data.apellido) + "', '" + esc(data.rol) + "')"
                    );
                    res.writeHead(201);
                    return res.end(JSON.stringify({ ok: true }));
                }
            }
            // SPRINT 1C: MEDICAMENTOS DEL VADEMÉCUM
            if (pathname === '/api/medicamentos') {
                if (req.method === 'GET') {
                    const sql =
                        "SELECT m.*, COALESCE((SELECT SUM(l.cantidad_disponible) FROM lote l " +
                        "WHERE l.id_medicamento = m.id_medicamento AND l.estado = 'DISPONIBLE'), 0) AS stock_actual " +
                        "FROM medicamento m ORDER BY m.id_medicamento ASC";
                    return res.end(JSON.stringify(queryDB(sql)));
                }
                if (req.method === 'POST') {
                    if (!data.codigo_vademecum || !data.principio_activo || !data.nombre_comercial) {
                        res.writeHead(400);
                        return res.end(JSON.stringify({ error: 'Faltan datos obligatorios del medicamento.' }));
                    }
                    execSQL(
                        "INSERT INTO medicamento (codigo_vademecum, principio_activo, nombre_comercial, concentracion, forma_farmaceutica, stock_minimo) VALUES ('" +
                        esc(data.codigo_vademecum) + "', '" + esc(data.principio_activo) + "', '" + esc(data.nombre_comercial) + "', '" +
                        esc(data.concentracion) + "', '" + esc(data.forma_farmaceutica) + "', " + Number(data.stock_minimo || 10) + ")"
                    );
                    res.writeHead(201);
                    return res.end(JSON.stringify({ ok: true }));
                }
            }

            // SPRINT 1D: LOTES DE MEDICAMENTOS (Ordenados por fecha_vencimiento ASC)
            if (pathname === '/api/lotes') {
                if (req.method === 'GET') {
                    const sql =
                        "SELECT l.*, m.nombre_comercial, m.principio_activo, m.concentracion " +
                        "FROM lote l JOIN medicamento m ON l.id_medicamento = m.id_medicamento " +
                        "ORDER BY l.fecha_vencimiento ASC";
                    return res.end(JSON.stringify(queryDB(sql)));
                }
                if (req.method === 'POST') {
                    if (!data.id_medicamento || !data.numero_lote || !data.fecha_vencimiento || !data.cantidad_disponible) {
                        res.writeHead(400);
                        return res.end(JSON.stringify({ error: 'Completá todos los datos del lote.' }));
                    }
                    const cant = Number(data.cantidad_disponible);
                    const est = cant === 0 ? 'AGOTADO' : 'DISPONIBLE';
                    execSQL(
                        "INSERT INTO lote (id_medicamento, numero_lote, fecha_vencimiento, cantidad_disponible, estado) VALUES (" +
                        Number(data.id_medicamento) + ", '" + esc(data.numero_lote) + "', '" + esc(data.fecha_vencimiento) + "', " + cant + ", '" + est + "')"
                    );
                    res.writeHead(201);
                    return res.end(JSON.stringify({ ok: true }));
                }
            }

            // SPRINT 2A: BÚSQUEDA Y FILTRO DE RECETAS (DNI, Código o Estado)
            if (req.method === 'GET' && pathname === '/api/recetas') {
                const { dni, codigo, estado } = parsed.query;
                let sql =
                    "SELECT r.*, p.dni AS paciente_dni, p.nombre AS paciente_nombre, p.apellido AS paciente_apellido, " +
                    "pr.nombre AS medico_nombre, pr.apellido AS medico_apellido, pr.matricula, " +
                    "m.nombre_comercial, m.principio_activo, m.concentracion " +
                    "FROM receta r " +
                    "JOIN paciente p ON r.id_paciente = p.id_paciente " +
                    "JOIN profesional pr ON r.id_profesional = pr.id_profesional " +
                    "JOIN medicamento m ON r.id_medicamento = m.id_medicamento WHERE 1=1";
                if (dni) sql += " AND p.dni ILIKE '%" + esc(dni) + "%'";
                if (codigo) sql += " AND r.codigo_receta ILIKE '%" + esc(codigo) + "%'";
                if (estado) sql += " AND r.estado = '" + esc(estado) + "'";
                sql += " ORDER BY r.fecha_emision DESC";
                return res.end(JSON.stringify(queryDB(sql)));
            }

            // SPRINT 2B: EMISIÓN DE RECETA (Solo rol MEDICO + Código Aleatorio)
            if (req.method === 'POST' && pathname === '/api/recetas') {
                const prof = queryDB("SELECT rol FROM profesional WHERE id_profesional = " + Number(data.id_profesional));
                if (prof.length === 0 || prof[0].rol !== 'MEDICO') {
                    res.writeHead(403);
                    return res.end(JSON.stringify({ error: 'Acceso denegado: solo un MEDICO puede emitir recetas.' }));
                }
                if (!data.id_paciente || !data.id_medicamento || !data.fecha_vencimiento || !data.cantidad_prescripta || !data.posologia) {
                    res.writeHead(400);
                    return res.end(JSON.stringify({ error: 'Todos los campos de la receta son obligatorios.' }));
                }
                const codigo = 'RX-' + new Date().getFullYear() + '-' + crypto.randomBytes(2).toString('hex').toUpperCase();
                execSQL(
                    "INSERT INTO receta (id_paciente, id_profesional, id_medicamento, codigo_receta, fecha_vencimiento, cantidad_prescripta, posologia, estado) VALUES (" +
                    Number(data.id_paciente) + ", " + Number(data.id_profesional) + ", " + Number(data.id_medicamento) + ", '" +
                    codigo + "', '" + esc(data.fecha_vencimiento) + "', " + Number(data.cantidad_prescripta) + ", '" + esc(data.posologia) + "', 'EMITIDA')"
                );
                res.writeHead(201);
                return res.end(JSON.stringify({ ok: true, codigo_receta: codigo }));
            }

            // SPRINT 2C: ANULAR RECETA VIGENTE
            if (req.method === 'PUT' && pathname.match(/^\/api\/recetas\/\d+\/anular$/)) {
                const id = Number(pathname.split('/')[3]);
                execSQL("UPDATE receta SET estado = 'ANULADA' WHERE id_receta = " + id + " AND estado IN ('EMITIDA', 'PARCIAL')");
                return res.end(JSON.stringify({ ok: true }));
            }
            // SPRINT 3A: DISPENSACIÓN CON ALGORITMO FEFO Y TRANSACCIÓN ATÓMICA
            if (req.method === 'POST' && pathname === '/api/dispensaciones') {
                const idReceta = Number(data.id_receta);
                const idProf = Number(data.id_profesional);
                const cantPedida = Number(data.cantidad_entregada);
                const dniRetira = esc(data.dni_retira);
                const esTitular = Boolean(data.es_titular);

                // 1. Validar que quien dispensa tenga rol FARMACEUTICO
                const prof = queryDB("SELECT rol FROM profesional WHERE id_profesional = " + idProf);
                if (prof.length === 0 || prof[0].rol !== 'FARMACEUTICO') {
                    res.writeHead(403);
                    return res.end(JSON.stringify({ error: 'Solo un FARMACEUTICO puede dispensar medicamentos.' }));
                }

                // 2. Validar existencia, estado de receta y saldo pendiente
                const recetas = queryDB("SELECT * FROM receta WHERE id_receta = " + idReceta);
                if (recetas.length === 0) {
                    res.writeHead(404);
                    return res.end(JSON.stringify({ error: 'Receta no encontrada.' }));
                }
                const rec = recetas[0];
                if (!['EMITIDA', 'PARCIAL'].includes(rec.estado)) {
                    res.writeHead(400);
                    return res.end(JSON.stringify({ error: 'La receta está en estado ' + rec.estado + ' y no admite retiros.' }));
                }
                const pendiente = rec.cantidad_prescripta - rec.cantidad_retirada;
                if (cantPedida <= 0 || cantPedida > pendiente) {
                    res.writeHead(400);
                    return res.end(JSON.stringify({ error: 'Cantidad inválida. Saldo pendiente: ' + pendiente + ' unidades.' }));
                }

                // 3. Regla FEFO: Lotes DISPONIBLES, NO VENCIDOS y ordenados por vencimiento más próximo
                const lotes = queryDB(
                    "SELECT * FROM lote WHERE id_medicamento = " + rec.id_medicamento +
                    " AND estado = 'DISPONIBLE' AND fecha_vencimiento >= CURRENT_DATE AND cantidad_disponible > 0 " +
                    "ORDER BY fecha_vencimiento ASC, id_lote ASC"
                );

                const stockTotal = lotes.reduce((acc, l) => acc + l.cantidad_disponible, 0);
                if (stockTotal < cantPedida) {
                    res.writeHead(400);
                    return res.end(JSON.stringify({ error: 'Stock insuficiente en lotes vigentes (Disponible: ' + stockTotal + ').' }));
                }

                // 4. Transacción SQL Atómica (BEGIN ... COMMIT)
                let restante = cantPedida;
                let sqlTx = 'BEGIN; ';
                const lotesUsados = [];

                for (const lote of lotes) {
                    if (restante <= 0) break;
                    const tomar = Math.min(lote.cantidad_disponible, restante);
                    const nuevoStockLote = lote.cantidad_disponible - tomar;
                    const nuevoEstadoLote = nuevoStockLote === 0 ? 'AGOTADO' : 'DISPONIBLE';

                    sqlTx +=
                        "UPDATE lote SET cantidad_disponible = " + nuevoStockLote +
                        ", estado = '" + nuevoEstadoLote + "' WHERE id_lote = " + lote.id_lote + "; " +
                        "INSERT INTO dispensacion (id_receta, id_lote, id_profesional, cantidad_entregada, dni_retira, es_titular) VALUES (" +
                        idReceta + ", " + lote.id_lote + ", " + idProf + ", " + tomar + ", '" + dniRetira + "', " + esTitular + "); ";

                    lotesUsados.push(lote.numero_lote + ' (-' + tomar + ' u.)');
                    restante -= tomar;
                }

                const nuevaRetirada = rec.cantidad_retirada + cantPedida;
                const nuevoEstadoReceta = nuevaRetirada >= rec.cantidad_prescripta ? 'DISPENSADA' : 'PARCIAL';

                sqlTx +=
                    "UPDATE receta SET cantidad_retirada = " + nuevaRetirada +
                    ", estado = '" + nuevoEstadoReceta + "' WHERE id_receta = " + idReceta + "; COMMIT;";

                execSQL(sqlTx);
                res.writeHead(201);
                return res.end(JSON.stringify({
                    ok: true,
                    estado_receta: nuevoEstadoReceta,
                    lotes_afectados: lotesUsados
                }));
            }

            // SPRINT 3B: HISTORIAL DE DISPENSACIONES
            if (req.method === 'GET' && pathname === '/api/dispensaciones') {
                const sql =
                    "SELECT d.*, r.codigo_receta, l.numero_lote, m.nombre_comercial, " +
                    "pr.nombre AS farmaceutico_nombre, pr.apellido AS farmaceutico_apellido " +
                    "FROM dispensacion d " +
                    "JOIN receta r ON d.id_receta = r.id_receta " +
                    "JOIN lote l ON d.id_lote = l.id_lote " +
                    "JOIN medicamento m ON r.id_medicamento = m.id_medicamento " +
                    "JOIN profesional pr ON d.id_profesional = pr.id_profesional " +
                    "ORDER BY d.fecha_dispensacion DESC";
                return res.end(JSON.stringify(queryDB(sql)));
            }

            // SPRINT 3C: ALERTAS DE CONTROL DE INVENTARIO
            if (req.method === 'GET' && pathname === '/api/alertas') {
                const proximosVencer = queryDB(
                    "SELECT l.*, m.nombre_comercial, m.concentracion FROM lote l " +
                    "JOIN medicamento m ON l.id_medicamento = m.id_medicamento " +
                    "WHERE l.estado = 'DISPONIBLE' AND l.fecha_vencimiento <= CURRENT_DATE + INTERVAL '30 days' " +
                    "ORDER BY l.fecha_vencimiento ASC"
                );
                const bajoStock = queryDB(
                    "SELECT m.id_medicamento, m.codigo_vademecum, m.nombre_comercial, m.concentracion, m.stock_minimo, " +
                    "COALESCE((SELECT SUM(l.cantidad_disponible) FROM lote l WHERE l.id_medicamento = m.id_medicamento AND l.estado = 'DISPONIBLE'), 0) AS stock_actual " +
                    "FROM medicamento m " +
                    "WHERE COALESCE((SELECT SUM(l.cantidad_disponible) FROM lote l WHERE l.id_medicamento = m.id_medicamento AND l.estado = 'DISPONIBLE'), 0) <= m.stock_minimo"
                );
                return res.end(JSON.stringify({ proximosVencer, bajoStock }));
            }

            res.writeHead(404);
            res.end(JSON.stringify({ error: 'Ruta de API no encontrada' }));
        } catch (err) {
            console.error('Error en servidor:', err.message);
            res.writeHead(500);
            res.end(JSON.stringify({ error: 'Error interno SQL: ' + err.message }));
        }
    });
});

server.listen(3000, () => console.log('Servidor SITDF-HP activo en http://localhost:3000'));