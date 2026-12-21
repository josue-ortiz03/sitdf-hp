-- 1. Limpiar posibles tablas en public
DROP TABLE IF EXISTS public.dispensacion, public.receta, public.lote, public.medicamento, public.profesional, public.paciente CASCADE;

-- 2. Forzar uso del esquema public
SET search_path TO public;

-- 3. Crear las 6 tablas explícitamente en public
CREATE TABLE public.paciente (
    id_paciente SERIAL PRIMARY KEY,
    dni VARCHAR(20) UNIQUE NOT NULL,
    nombre VARCHAR(100) NOT NULL,
    apellido VARCHAR(100) NOT NULL,
    fecha_nacimiento DATE NOT NULL,
    historia_clinica VARCHAR(50) UNIQUE NOT NULL,
    activo BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE public.profesional (
    id_profesional SERIAL PRIMARY KEY,
    dni VARCHAR(20) UNIQUE NOT NULL,
    matricula VARCHAR(30) UNIQUE NOT NULL,
    nombre VARCHAR(100) NOT NULL,
    apellido VARCHAR(100) NOT NULL,
    rol VARCHAR(20) NOT NULL CHECK (rol IN ('MEDICO', 'FARMACEUTICO')),
    activo BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE public.medicamento (
    id_medicamento SERIAL PRIMARY KEY,
    codigo_vademecum VARCHAR(50) UNIQUE NOT NULL,
    principio_activo VARCHAR(150) NOT NULL,
    nombre_comercial VARCHAR(150) NOT NULL,
    concentracion VARCHAR(50) NOT NULL,
    forma_farmaceutica VARCHAR(50) NOT NULL,
    stock_minimo INT NOT NULL DEFAULT 10
);

CREATE TABLE public.lote (
    id_lote SERIAL PRIMARY KEY,
    id_medicamento INT NOT NULL REFERENCES public.medicamento(id_medicamento) ON DELETE RESTRICT,
    numero_lote VARCHAR(50) NOT NULL,
    fecha_vencimiento DATE NOT NULL,
    cantidad_disponible INT NOT NULL CHECK (cantidad_disponible >= 0),
    estado VARCHAR(20) NOT NULL DEFAULT 'DISPONIBLE' CHECK (estado IN ('DISPONIBLE', 'AGOTADO', 'VENCIDO'))
);

CREATE TABLE public.receta (
    id_receta SERIAL PRIMARY KEY,
    id_paciente INT NOT NULL REFERENCES public.paciente(id_paciente) ON DELETE RESTRICT,
    id_profesional INT NOT NULL REFERENCES public.profesional(id_profesional) ON DELETE RESTRICT,
    id_medicamento INT NOT NULL REFERENCES public.medicamento(id_medicamento) ON DELETE RESTRICT,
    codigo_receta VARCHAR(30) UNIQUE NOT NULL,
    fecha_emision TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    fecha_vencimiento DATE NOT NULL,
    cantidad_prescripta INT NOT NULL CHECK (cantidad_prescripta > 0),
    cantidad_retirada INT NOT NULL DEFAULT 0 CHECK (cantidad_retirada >= 0),
    posologia VARCHAR(255) NOT NULL,
    estado VARCHAR(20) NOT NULL DEFAULT 'EMITIDA' CHECK (estado IN ('EMITIDA', 'PARCIAL', 'DISPENSADA', 'VENCIDA', 'ANULADA'))
);

CREATE TABLE public.dispensacion (
    id_dispensacion SERIAL PRIMARY KEY,
    id_receta INT NOT NULL REFERENCES public.receta(id_receta) ON DELETE RESTRICT,
    id_lote INT NOT NULL REFERENCES public.lote(id_lote) ON DELETE RESTRICT,
    id_profesional INT NOT NULL REFERENCES public.profesional(id_profesional) ON DELETE RESTRICT,
    fecha_dispensacion TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    cantidad_entregada INT NOT NULL CHECK (cantidad_entregada > 0),
    dni_retira VARCHAR(20) NOT NULL,
    es_titular BOOLEAN NOT NULL DEFAULT TRUE
);

-- 4. Insertar datos de prueba en public
INSERT INTO public.profesional (dni, matricula, nombre, apellido, rol) VALUES
('50283918', 'MP-4501', 'Josue', 'Ortiz', 'MEDICO'),
('31789456', 'MP-5120', 'Laura', 'Fernández', 'MEDICO'),
('50283919', 'MF-8810', 'Gadiel', 'Escalante', 'FARMACEUTICO'),
('35123789', 'MF-9022', 'Sofía', 'Mendoza', 'FARMACEUTICO');

INSERT INTO public.paciente (dni, nombre, apellido, fecha_nacimiento, historia_clinica) VALUES
('40111222', 'Juan', 'Pérez', '1995-04-12', 'HC-1001'),
('38222333', 'María', 'López', '1990-08-25', 'HC-1002'),
('42333444', 'Lucas', 'Torres', '2001-11-03', 'HC-1003'),
('29444555', 'Ana', 'Sosa', '1982-02-19', 'HC-1004');

INSERT INTO public.medicamento (codigo_vademecum, principio_activo, nombre_comercial, concentracion, forma_farmaceutica, stock_minimo) VALUES
('VAD-001', 'Amoxicilina', 'Amoxidal', '500 mg', 'Comprimidos', 30),
('VAD-002', 'Ibuprofeno', 'Actron 600', '600 mg', 'Cápsulas blandas', 25),
('VAD-003', 'Enalapril', 'Lotrial', '10 mg', 'Comprimidos', 40),
('VAD-004', 'Metformina', 'Glucophage', '850 mg', 'Comprimidos', 20);

INSERT INTO public.lote (id_medicamento, numero_lote, fecha_vencimiento, cantidad_disponible, estado) VALUES
(1, 'LOT-AMX-01', CURRENT_DATE - INTERVAL '10 days', 15, 'VENCIDO'),
(1, 'LOT-AMX-02', CURRENT_DATE + INTERVAL '15 days', 12, 'DISPONIBLE'),
(1, 'LOT-AMX-03', CURRENT_DATE + INTERVAL '180 days', 50, 'DISPONIBLE'),
(2, 'LOT-IBU-01', CURRENT_DATE + INTERVAL '20 days', 10, 'DISPONIBLE'),
(2, 'LOT-IBU-02', CURRENT_DATE + INTERVAL '240 days', 60, 'DISPONIBLE'),
(3, 'LOT-ENA-01', CURRENT_DATE + INTERVAL '45 days', 18, 'DISPONIBLE'),
(4, 'LOT-MET-01', CURRENT_DATE + INTERVAL '90 days', 0, 'AGOTADO'),
(4, 'LOT-MET-02', CURRENT_DATE + INTERVAL '150 days', 35, 'DISPONIBLE');

INSERT INTO public.receta (id_paciente, id_profesional, id_medicamento, codigo_receta, fecha_emision, fecha_vencimiento, cantidad_prescripta, cantidad_retirada, posologia, estado) VALUES
(1, 1, 1, 'RX-2026-001', CURRENT_TIMESTAMP - INTERVAL '1 day', CURRENT_DATE + INTERVAL '29 days', 21, 0, '1 comprimido cada 8 horas por 7 días', 'EMITIDA'),
(2, 1, 2, 'RX-2026-002', CURRENT_TIMESTAMP - INTERVAL '3 days', CURRENT_DATE + INTERVAL '27 days', 20, 10, '1 cápsula cada 12 horas', 'PARCIAL'),
(3, 2, 3, 'RX-2026-003', CURRENT_TIMESTAMP - INTERVAL '15 days', CURRENT_DATE + INTERVAL '15 days', 30, 30, '1 comprimido por día en ayunas', 'DISPENSADA'),
(4, 2, 4, 'RX-2026-004', CURRENT_TIMESTAMP - INTERVAL '40 days', CURRENT_DATE - INTERVAL '10 days', 60, 0, '1 comprimido con el almuerzo', 'VENCIDA');

INSERT INTO public.dispensacion (id_receta, id_lote, id_profesional, fecha_dispensacion, cantidad_entregada, dni_retira, es_titular) VALUES
(2, 4, 3, CURRENT_TIMESTAMP - INTERVAL '2 days', 10, '38222333', TRUE),
(3, 6, 4, CURRENT_TIMESTAMP - INTERVAL '14 days', 30, '25999888', FALSE);