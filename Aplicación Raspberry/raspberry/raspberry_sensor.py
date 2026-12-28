#!/usr/bin/env python3
"""RehabVR: Arduino -> Raspberry -> Supabase.

Versión para pruebas de integración supervisadas. Solo registra distancia, no ROM.
Modo automático por paciente o manual por UUID; no toma sesiones de otra persona.
Usa HTTPS REST de Supabase y pySerial. No necesita instalar supabase ni realtime.
Entrega v16+: soporte dinámico para Ejercicio 1, Ejercicio 2 y omisión segura de Ejercicio 3.
"""
from __future__ import annotations

# 1. BIBLIOTECAS
# Todas son de Python salvo pySerial, importada únicamente al abrir Arduino.
import argparse
import base64
from dataclasses import dataclass
from datetime import datetime, timezone
import getpass
import json
import math
import os
from pathlib import Path
import re
import sqlite3
import sys
import threading
import time
from typing import Any
from urllib import error, parse, request
from uuid import UUID, uuid4

ROOT = Path(__file__).resolve().parent
STOP = threading.Event()
PRINT_LOCK = threading.Lock()


def log(text: str) -> None:
    """Imprime diagnósticos sin mostrar contraseñas, claves o tokens."""
    with PRINT_LOCK:
        print(f'{utc_now()} | {text}', flush=True)


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec='milliseconds')


def uuid_text(value: str) -> str:
    try:
        return str(UUID(value))
    except (ValueError, TypeError, AttributeError):
        raise ValueError('Se necesita un UUID real, no el nombre ni el número de sesión.') from None


# 2. CONFIGURACIÓN
# config.env contiene URL y clave PUBLICABLE. La contraseña se pide al ejecutar.
# No se ejecuta el contenido del archivo como comandos de terminal.
def load_config(path: Path) -> dict[str, str]:
    config: dict[str, str] = {}
    allowed = {
        'SUPABASE_URL', 'SUPABASE_KEY', 'SUPABASE_EMAIL',
        'SERIAL_PORT', 'BAUD_RATE', 'INTERVAL_SECONDS',
        'STATE_TTL_SECONDS', 'PATIENT_ID', 'EXERCISE_NAME'
    }
    if path.exists():
        for line in path.read_text(encoding='utf-8').splitlines():
            line = line.strip()
            if not line or line.startswith('#'):
                continue
            key, sep, value = line.partition('=')
            if not sep or key.strip() not in allowed:
                raise ValueError('Línea no admitida en config.env. Revisar el ejemplo incluido.')
            config[key.strip()] = value.strip().strip('"\'')
    for key in allowed:
        if key in os.environ:
            config[key] = os.environ[key]
    return config


def validate_public_key(key: str) -> None:
    if key.startswith('sb_publishable_'):
        return
    # Se admite anon antigua, pero se rechazan credenciales administrativas.
    try:
        middle = key.split('.')[1]
        claims = json.loads(base64.urlsafe_b64decode(middle + '=' * (-len(middle) % 4)))
        if claims.get('role') == 'anon':
            return
    except (ValueError, IndexError, UnicodeError):
        pass
    raise ValueError('Usa una clave publishable o anon. No se admite secret/service_role.')


# 3. CONEXIÓN A SUPABASE Y AUTENTICACIÓN
# La clave publicable identifica el proyecto. El login autoriza al usuario según
# las políticas RLS existentes. No se crean usuarios ni se cambian permisos.
class ApiError(Exception):
    def __init__(self, status: int, code: str = '', message: str = ''):
        self.status, self.code = status, code
        # No mostramos cuerpos completos de respuestas que podrían contener datos.
        super().__init__(f'Supabase HTTP {status}, código {code or "sin código"}.')

    @property
    def retryable(self) -> bool:
        return self.status == 0 or self.status in (408, 425, 429) or self.status >= 500


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # Evita reenviar credenciales a otra dirección por una redirección.
        return None


class SupabaseRest:
    def __init__(self, url: str, public_key: str):
        url = url.rstrip('/')
        parts = parse.urlsplit(url)
        if parts.scheme != 'https' or not parts.hostname or parts.path or parts.query or parts.fragment or parts.username:
            raise ValueError('SUPABASE_URL debe ser la URL HTTPS base del proyecto.')
        validate_public_key(public_key)
        self.url, self.key = url, public_key
        self.access = self.refresh = self.user_id = ''
        self.expires_at = 0.0
        self.auth_lock = threading.Lock()

    def _raw(self, method: str, path: str, data=None, token: str = ''):
        headers = {'apikey': self.key, 'Accept': 'application/json'}
        if token:
            headers['Authorization'] = 'Bearer ' + token
        body = None
        if data is not None:
            headers['Content-Type'] = 'application/json'
            body = json.dumps(data, allow_nan=False).encode('utf-8')
        req = request.Request(self.url + path, data=body, method=method, headers=headers)
        try:
            with request.build_opener(NoRedirect()).open(req, timeout=8) as response:
                content = response.read()
                return json.loads(content) if content else None
        except error.HTTPError as exc:
            try:
                payload = json.loads(exc.read())
                code = str(payload.get('code', payload.get('error_code', '')))
            except (ValueError, AttributeError):
                code = ''
            raise ApiError(exc.code, code) from None
        except (error.URLError, TimeoutError, OSError):
            raise ApiError(0, 'conexion') from None
        except ValueError:
            raise ApiError(502, 'respuesta_no_json') from None

    def _set_auth(self, data: dict):
        user_id = str(data['user']['id'])
        if self.user_id and self.user_id != user_id:
            raise ValueError('La renovación cambió de usuario; se detiene la conexión.')
        self.access, self.refresh = data['access_token'], data['refresh_token']
        self.expires_at = time.monotonic() + float(data.get('expires_in', 3600))
        self.user_id = user_id

    def login(self, email: str, password: str):
        self._set_auth(self._raw('POST', '/auth/v1/token?grant_type=password',
                                {'email': email, 'password': password}))

    def _token(self, rejected: str | None = None) -> str:
        # Solo la renovación se serializa. Lectura de estado y envíos son separados.
        with self.auth_lock:
            if not self.access:
                raise ValueError('Primero debe iniciar sesión una cuenta autorizada.')
            if time.monotonic() >= self.expires_at - 60 or (rejected is not None and rejected == self.access):
                self._set_auth(self._raw('POST', '/auth/v1/token?grant_type=refresh_token',
                                        {'refresh_token': self.refresh}))
            return self.access

    def api(self, method: str, path: str, data=None):
        token = self._token()
        try:
            return self._raw(method, '/rest/v1/' + path, data, token)
        except ApiError as exc:
            if exc.status != 401:
                raise
            return self._raw(method, '/rest/v1/' + path, data, self._token(rejected=token))

    def select(self, table: str, fields: str, **filters):
        query = parse.urlencode({'select': fields, **filters})
        return self.api('GET', table + '?' + query)

    def session(self, session_id: str, known_session: dict | None = None):
        # El modo automático acaba de consultar esta fila con RLS. Evitar una
        # segunda consulta idéntica antes de pedir el permiso de captura.
        if known_session is None:
            rows = self.select('sessions', 'id,patient_id,exercise_id,status,started_at,ended_at', id='eq.' + session_id)
            if len(rows) != 1:
                raise ValueError('Sesión no visible. Revisar UUID y permisos de la cuenta.')
            known_session = rows[0]
        row = known_session.copy()
        if row.get('id') != session_id:
            raise ValueError('La identidad consultada no corresponde a esta sesión.')
        # La vigencia comienza con ESTA consulta, no con el descubrimiento ni
        # la búsqueda del sensor. Nunca usar la llegada para rejuvenecerla.
        requested_at = time.monotonic()
        state = self.api('POST', 'rpc/estado_captura_vr', {'p_session_id': session_id})
        elapsed = time.monotonic() - requested_at
        if not isinstance(state, dict) or state.get('session_id') != session_id:
            raise ValueError('No se pudo confirmar el protocolo VR de esta sesión.')
        row['capture_allowed'] = state.get('capture_allowed') is True
        row['phase'] = state.get('phase', 'desconocida')
        row['status'] = state.get('status', row['status'])
        row['_state_requested_at'] = requested_at
        row['_state_roundtrip'] = elapsed
        row['vr_ready'] = state.get('ready') is True
        age = heartbeat_age(state)
        row['vr_pulse_age'] = age
        # Descontar la edad que el pulso YA tenía en el servidor. Un permiso
        # cercano a caducar no autoriza otros tres segundos de datos locales.
        row['_capture_valid_for'] = max(0.0, 3.0 - age) if age is not None else 0.0
        return row

    def send(self, reading: dict):
        # La función SQL conserva RLS y devuelve el ID también ante un reintento.
        return self.api('POST', 'rpc/registrar_lectura_raspberry', {'p_lectura': reading})


# 4. INTERPRETACIÓN DEL TEXTO QUE ENTREGA ARDUINO
# Conserva el formato del compañero: Distancia: 12.5 cm -> [OK].
# [OK] no decide validez clínica. El rango se obtiene del catálogo en Supabase.
DISTANCE = re.compile(r'Distancia:\s*([+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][+-]?\d+)?)\s*cm\b', re.I)


def parse_distance(line: str) -> float | None:
    if '[ERROR]' in line.upper():
        return None
    match = DISTANCE.search(line)
    if not match:
        return None
    value = float(match.group(1).replace(',', '.'))
    return value if math.isfinite(value) and value > 0 else None


def latest_distance(lines: list[str]) -> float | None:
    # Un diagnóstico posterior no borra una medida. Pero un ERROR/medida inválida
    # posterior sí invalida este bloque: no se rescata una lectura vieja.
    for line in reversed(lines):
        if 'distancia:' in line.lower() or '[ERROR]' in line.upper():
            return parse_distance(line)
    return None


class LineDecoder:
    """Reconstruye líneas partidas por USB; descarta líneas excesivamente largas."""
    def __init__(self):
        self.buffer = bytearray()
        self.discarding = False

    def feed(self, chunk: bytes) -> list[str]:
        lines = []
        for byte in chunk:
            if byte == 10:
                if not self.discarding:
                    try:
                        lines.append(self.buffer.decode('utf-8').strip())
                    except UnicodeDecodeError:
                        pass
                self.buffer.clear()
                self.discarding = False
            elif not self.discarding:
                self.buffer.append(byte)
                if len(self.buffer) > 512:
                    self.buffer.clear()
                    self.discarding = True
        return lines


# 5. COLA LOCAL DURABLE
# Primero confirma SQLite en la Raspberry; luego intenta enviar. Cada mensaje
# conserva su UUID al reintentarse. Nunca se cambia la sesión de una lectura.
class Outbox:
    def __init__(self, path: Path, project: str, user_id: str):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.lock = threading.Lock()
        self.db.execute('PRAGMA journal_mode=WAL')
        self.db.execute('CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
        self.db.execute('''CREATE TABLE IF NOT EXISTS outbox (
            id TEXT PRIMARY KEY, payload TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
            attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT, created_at TEXT NOT NULL)''')
        identity = json.dumps([project, user_id])
        existing = self.db.execute("SELECT value FROM metadata WHERE key='identity'").fetchone()
        if existing and existing[0] != identity:
            self.db.close()
            raise ValueError('Esta cola pertenece a otro proyecto o usuario. Usa otra ruta --cola.')
        self.db.execute("INSERT OR IGNORE INTO metadata VALUES ('identity', ?)", (identity,))
        self.db.commit()
        try:
            os.chmod(path, 0o600)
        except OSError:
            pass

    def put(self, reading: dict):
        encoded = json.dumps(reading, allow_nan=False)
        with self.lock:
            count = self.db.execute('SELECT count(*) FROM outbox').fetchone()[0]
            if count >= 100000:
                raise ValueError('La cola alcanzó 100000 registros. Exportar y archivar antes de continuar.')
            self.db.execute('INSERT INTO outbox (id,payload,created_at) VALUES (?,?,?)',
                            (reading['client_reading_id'], encoded, utc_now()))
            self.db.commit()

    def next(self):
        with self.lock:
            row = self.db.execute("SELECT payload FROM outbox WHERE status='pending' ORDER BY rowid LIMIT 1").fetchone()
            return json.loads(row[0]) if row else None

    def mark(self, reading_id: str, status: str, detail: str = ''):
        with self.lock:
            self.db.execute('UPDATE outbox SET status=?, attempts=attempts+1,last_error=? WHERE id=?',
                            (status, detail, reading_id))
            self.db.commit()

    def retry_blocked(self):
        with self.lock:
            self.db.execute("UPDATE outbox SET status='pending' WHERE status='blocked'")
            self.db.commit()

    def counts(self) -> dict:
        with self.lock:
            return dict(self.db.execute('SELECT status,count(*) FROM outbox GROUP BY status'))

    def export(self, path: Path):
        with self.lock, path.open('w', encoding='utf-8') as target:
            for payload, status, detail in self.db.execute("SELECT payload,status,last_error FROM outbox WHERE status!='sent' ORDER BY rowid"):
                target.write(json.dumps({'reading': json.loads(payload), 'status': status, 'error': detail}, ensure_ascii=False) + '\n')
        os.chmod(path, 0o600)

    def close(self):
        self.db.close()


# 6. ESTADO DE UNA ÚNICA SESIÓN
# La consulta por ID evita que otro paciente arranque/detenga esta captura.
# Si no podemos verificar el estado, no atribuimos nuevas lecturas a la sesión.
def heartbeat_age(state: dict) -> float | None:
    try:
        server = datetime.fromisoformat(state['server_now'].replace('Z', '+00:00'))
        pulse = datetime.fromisoformat(state['updated_at'].replace('Z', '+00:00'))
        if server.tzinfo is None or pulse.tzinfo is None:
            return None
        age = (server - pulse).total_seconds()
        return max(0.0, age) if math.isfinite(age) else None
    except (KeyError, TypeError, ValueError, AttributeError):
        return None


class SessionGate:
    def __init__(self, session_id: str, ttl: float):
        self.session_id, self.ttl = session_id, ttl
        self.lock = threading.Lock()
        self.status = 'desconocida'
        self.confirmed = -math.inf
        self.allowed = False
        self.generation = 0
        self.valid_for = ttl
        self.reason = 'estado todavía no confirmado'
        self.last_valid_serial = -math.inf

    def update(self, row: dict, now: float):
        if row.get('id') != self.session_id:
            raise ValueError('Respuesta de una sesión diferente; no se acepta.')
        with self.lock:
            if self.status in ('completada', 'cancelada') and row.get('status') == 'en_progreso':
                return  # Un resultado atrasado nunca reabre una sesión cerrada.
            allowed = row.get('capture_allowed') is True
            if row.get('status') != self.status or allowed != self.allowed:
                self.generation += 1
            self.allowed = allowed
            self.status = row.get('status', 'desconocida')
            self.confirmed = row.get('_state_requested_at', now)
            self.valid_for = min(self.ttl, row.get('_capture_valid_for', self.ttl))
            phase = row.get('phase', 'desconocida')
            if self.status != 'en_progreso':
                self.reason = 'sesión ' + self.status
            elif phase != 'trabajo':
                self.reason = 'fase ' + phase
            elif not allowed:
                age = row.get('vr_pulse_age')
                if age is not None and age > 3:
                    self.reason = 'pulso del visor vencido (más de 3 s)'
                elif row.get('vr_ready') is False:
                    self.reason = 'visor no confirma postura/listo; revisar manos, seguimiento y sesión seleccionada'
                else:
                    self.reason = 'Supabase no autoriza captura'
            else:
                self.reason = 'trabajo y postura confirmados'

    def unknown(self):
        with self.lock:
            if self.status not in ('completada', 'cancelada'):
                self.status = 'desconocida'
                self.generation += 1
                self.confirmed = -math.inf
                self.reason = 'no se pudo confirmar el estado'

    def snapshot(self, now: float):
        with self.lock:
            active = self.status == 'en_progreso' and self.allowed and now - self.confirmed < self.valid_for
            return active, self.generation

    def explanation(self, now: float) -> str:
        with self.lock:
            if self.status == 'en_progreso' and self.allowed and self.valid_for <= 0:
                return 'pulso vencido o sin fechas verificables en Supabase'
            if self.status == 'en_progreso' and self.allowed and now - self.confirmed >= self.valid_for:
                return 'permiso local vencido: revisar demora de red/consulta; no se amplía la vigencia del visor'
            return self.reason


def capture_message(row: dict, gate: SessionGate) -> str:
    now = time.monotonic()
    active, _ = gate.snapshot(now)
    return ('CAPTURA habilitada: ' if active else 'STAND BY: ') + gate.explanation(now) + '.'


def protocol_diagnostic(row: dict, gate: SessionGate) -> str:
    age = row.get('vr_pulse_age')
    elapsed = row.get('_state_roundtrip')
    age_text = f'{age:.2f} s' if age is not None else 'no disponible'
    delay_text = f'{elapsed:.2f} s' if elapsed is not None else 'no disponible'
    return (f"CONTROL: fase={row.get('phase', 'desconocida')}; "
            f"permiso_servidor={row.get('capture_allowed') is True}; "
            f"pulso_edad={age_text}; consulta={delay_text}; "
            + gate.explanation(time.monotonic()))


def observe_session(client: SupabaseRest, gate: SessionGate):
    # Usar el INICIO de la consulta evita rejuvenecer un estado por red lenta.
    started = time.monotonic()
    row = client.session(gate.session_id)
    gate.update(row, started)
    return row


@dataclass(frozen=True)
class CaptureConfig:
    session_id: str
    sensor_id: str
    exercise_id: str
    port: str
    baud: int = 9600
    interval: float = 1.0


def make_reading(config: CaptureConfig, value: float, captured: str, run_id: str, sequence: int):
    return {'client_reading_id': str(uuid4()), 'session_id': config.session_id,
            'sensor_id': config.sensor_id, 'value': value,
            'recorded_at': captured, 'timestamp_source': 'raspberry_serial_receive',
            'acquisition_run_id': run_id, 'sample_sequence': sequence}


def open_serial(port: str, baud: int):
    try:
        import serial
    except ImportError:
        raise ValueError('Falta pySerial: ejecuta python -m pip install -r requirements.txt') from None
    return serial.Serial(port, baud, timeout=0.2)


# 7. LECTURA CONTINUA DE ARDUINO EN UN HILO INDEPENDIENTE
# El reloj marcado aquí es recepción serie en Raspberry, NO reloj del Arduino.
# No se conoce el instante exacto del ultrasonido si Arduino no lo envía.
def serial_worker(config: CaptureConfig, gate: SessionGate, outbox: Outbox, stop: threading.Event):
    run_id = str(uuid4())
    sequence = 0
    while not stop.is_set():
        try:
            with open_serial(config.port, config.baud) as serial_port:
                # Muchos Arduino reinician al abrir USB; luego vaciamos lo previo.
                if stop.wait(2):
                    return
                serial_port.reset_input_buffer()
                decoder = LineDecoder()
                previous_active = False
                generation = -1
                next_sample = 0.0
                last_report = -math.inf
                health_start = time.monotonic()
                byte_count = line_count = valid_count = sample_count = 0
                while not stop.is_set():
                    active, current_gen = gate.snapshot(time.monotonic())
                    if current_gen != generation or (active and not previous_active):
                        # No etiquetar datos antiguos como parte de una sesión nueva.
                        serial_port.reset_input_buffer()
                        decoder = LineDecoder()
                        generation, next_sample = current_gen, time.monotonic()
                    previous_active = active
                    chunk = serial_port.read(min(max(serial_port.in_waiting, 1), 4096))
                    lines = decoder.feed(chunk)
                    byte_count += len(chunk)
                    line_count += len(lines)
                    valid_count += sum(parse_distance(line) is not None for line in lines)
                    health_now = time.monotonic()
                    # Diagnóstico local antes del permiso VR: NO entra en outbox.
                    if latest_distance(lines) is not None:
                        with gate.lock:
                            gate.last_valid_serial = health_now
                    if health_now - health_start >= 10:
                        log(f'ARDUINO últimos {health_now-health_start:.0f} s: '
                            f'{byte_count} bytes, {line_count} líneas, {valid_count} distancias válidas, '
                            f'{sample_count} muestras en cola. '
                            + gate.explanation(health_now) + '.')
                        health_start = health_now
                        byte_count = line_count = valid_count = sample_count = 0
                    if not lines:
                        continue
                    now = time.monotonic()
                    active_after, gen_after = gate.snapshot(now)
                    if not active or not active_after or generation != gen_after:
                        continue
                    # Conservar solo la lectura más reciente de este bloque.
                    value = latest_distance(lines)
                    if value is None:
                        if now - last_report >= 5:
                            log('Lectura no válida o texto no reconocido; no se envía un cero.')
                            last_report = now
                        continue
                    if now < next_sample:
                        continue
                    reading = make_reading(config, value, utc_now(), run_id, sequence)
                    outbox.put(reading)
                    sequence += 1
                    sample_count += 1
                    next_sample = now + config.interval
                    log(f'Lectura local #{sequence}: {value:g} cm; pendiente de confirmar en Supabase.')
        except (sqlite3.Error, ValueError) as exc:
            log(f'Captura detenida: {exc}')
            stop.set()
        except Exception as exc:
            # pySerial puede lanzar SerialException al retirar el cable.
            with gate.lock:
                gate.last_valid_serial = -math.inf
            log(f'Arduino desconectado o no disponible ({type(exc).__name__}); reintento en 2 s.')
            stop.wait(2)


# 8. ENVÍO Y REINTENTOS
# Se ejecuta separado de la lectura serie. Los errores permanentes se conservan
# como blocked para revisar; los transitorios se reintentan con el mismo UUID.
def upload_one(client: SupabaseRest, outbox: Outbox) -> str:
    row = outbox.next()
    if row is None:
        return 'empty'
    try:
        returned_id = client.send(row)
        if not isinstance(returned_id, int) or isinstance(returned_id, bool):
            raise ApiError(502, 'confirmacion_invalida')
        outbox.mark(row['client_reading_id'], 'sent')
        log(f'Supabase confirmó lectura ID {returned_id}.')
        return 'sent'
    except ApiError as exc:
        status = 'pending' if exc.retryable else 'blocked'
        outbox.mark(row['client_reading_id'], status, str(exc))
        log(f'{exc} Lectura conservada localmente como {status}.')
        if exc.status in (401, 403, 404) or exc.code == 'PGRST202':
            log('Revisar autenticación, permisos y migración SQL antes de continuar.')
            return 'fatal'
        return 'retry' if exc.retryable else 'blocked'


def sender_worker(client: SupabaseRest, outbox: Outbox, stop: threading.Event):
    delay = 1.0
    try:
        while not stop.is_set():
            result = upload_one(client, outbox)
            if result == 'fatal':
                stop.set()
                return
            if result == 'retry':
                stop.wait(delay)
                delay = min(delay * 2, 30)
            else:
                delay = 1.0
                stop.wait(0.05 if result in ('sent', 'blocked') else 0.2)
    except Exception as exc:
        log(f'Envío detenido ({type(exc).__name__}). La cola local se conserva.')
        stop.set()


def drain_pending(client: SupabaseRest, outbox: Outbox, seconds: float = 20) -> None:
    # Tras el cierre normal, intentar los últimos envíos. Una petición en curso
    # puede agregar hasta su timeout HTTP al plazo; nunca se borra un pendiente.
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if upload_one(client, outbox) in ('empty', 'retry', 'fatal'):
            break


# 9. DESCUBRIMIENTO DE UUID Y SELECCIÓN DEL SENSOR
# El UUID es la columna sensors.id en Supabase, no viene de Arduino.
# Aquí se habilitan las tablas de Ejercicio 1 (estabilización) y Ejercicio 2 (protracción).
EXERCISE_TABLES = {'protraccion_sensor_readings', 'estabilizacion_sensor_readings'}


def resolve_exercise(client: SupabaseRest, name: str | None = None, exercise_id: str | None = None) -> dict:
    """Resuelve el catálogo, sin inventar UUID a partir del número del ejercicio."""
    filters = {'id': 'eq.' + uuid_text(exercise_id)} if exercise_id else {'name': 'eq.' + (name or '').strip()}
    rows = client.select('exercises', 'id,name,active', limit='2', **filters)
    if len(rows) != 1 or rows[0].get('active') is not True:
        raise ValueError('Ejercicio ausente, duplicado, inactivo o sin acceso. Ejecuta listar-ejercicios y usa su UUID exacto.')
    row = rows[0]
    if exercise_id and row.get('id') != uuid_text(exercise_id):
        raise ValueError('El ejercicio recibido no corresponde al UUID solicitado.')
    if not exercise_id and row.get('name') != (name or '').strip():
        raise ValueError('El nombre recibido no corresponde al ejercicio solicitado.')
    uuid_text(row['id'])
    routes = client.select('exercise_data_routes', 'exercise_id,reading_table', exercise_id='eq.' + row['id'])
    if len(routes) != 1 or routes[0].get('exercise_id') != row['id'] or routes[0].get('reading_table') not in EXERCISE_TABLES:
        raise ValueError('Este ejercicio no admite captura Raspberry o no tiene una ruta habilitada. Solo se permiten protracción y estabilización; revisa SQL 16.')
    client.select(routes[0]['reading_table'], 'id', limit='0')
    log('Ejercicio fijado: ' + row['name'] + ' | UUID: ' + row['id'] + ' | tabla: ' + routes[0]['reading_table'])
    return row


def inspect_exercise(client: SupabaseRest, exercise_id: str) -> dict:
    """Obtiene metadatos del ejercicio e indica si usa captura por Raspberry."""
    ex_id = uuid_text(exercise_id)
    rows = client.select('exercises', 'id,name,active', id='eq.' + ex_id, limit='2')
    if len(rows) != 1 or rows[0].get('active') is not True:
        raise ValueError('El ejercicio de la sesión está inactivo, ausente o sin permisos RLS.')
    row = rows[0]
    routes = client.select('exercise_data_routes', 'exercise_id,reading_table', exercise_id='eq.' + ex_id)
    uses_sensor = (
        len(routes) == 1
        and routes[0].get('exercise_id') == ex_id
        and routes[0].get('reading_table') in EXERCISE_TABLES
    )
    reading_table = routes[0]['reading_table'] if uses_sensor else None
    if uses_sensor:
        client.select(reading_table, 'id', limit='0')
    return {
        'id': row['id'],
        'name': row['name'],
        'uses_sensor': uses_sensor,
        'reading_table': reading_table,
    }


def ask_switch_exercise(new_exercise: dict, session_id: str) -> bool:
    """Pregunta al operador si desea cambiar la Raspberry al nuevo ejercicio activo."""
    if not sys.stdin or not sys.stdin.isatty():
        return False
    with PRINT_LOCK:
        print(
            f'\n{utc_now()} | NUEVA SESIÓN ACTIVA: "{new_exercise["name"]}" (ID: {session_id}).\n'
            '¿Deseas actualizar la Raspberry a este ejercicio y su sensor? [s/N]: ',
            end='',
            flush=True,
        )
        try:
            answer = input().strip().lower()
        except EOFError:
            return False
    return answer in ('s', 'si', 'sí', 'y', 'yes')


def get_sensors(client: SupabaseRest, exercise_id: str | None = None):
    fields = 'id,exercise_id,name,body_zone,unit,min_value,max_value'
    filters = {'order': 'name.asc', 'limit': '1000'}
    if exercise_id:
        filters['exercise_id'] = 'eq.' + uuid_text(exercise_id)
    return client.select('sensors', fields, **filters)


def show_sensors(rows: list[dict]):
    if not rows:
        log('No hay sensores visibles. Puede faltar el registro o permiso de lectura.')
    for row in rows:
        log(f"UUID: {row['id']}\n  Nombre: {row['name']} | unidad: {row['unit']}\n  Ejercicio UUID: {row['exercise_id']}")


def choose_sensor(rows: list[dict], sensor_id: str | None):
    if sensor_id:
        matches = [r for r in rows if r['id'] == uuid_text(sensor_id)]
    else:
        matches = [r for r in rows if r['unit'] == 'cm']
    if len(matches) != 1:
        show_sensors(rows)
        raise ValueError('Indica --sensor-id UUID. No se elegirá entre varios sensores automáticamente.')
    if matches[0]['unit'] != 'cm':
        raise ValueError('El sensor debe estar configurado en cm; Arduino entrega cm. No se modifica automáticamente.')
    return matches[0]


def authenticate(config: dict) -> SupabaseRest:
    client = SupabaseRest(config.get('SUPABASE_URL', ''), config.get('SUPABASE_KEY', ''))
    log('Proyecto destino: ' + client.url)
    email = config.get('SUPABASE_EMAIL') or input('Correo de la cuenta autorizada de RehabVR: ').strip()
    password = getpass.getpass('Contraseña (no se muestra ni se guarda): ')
    client.login(email, password)
    password = ''
    log('Autenticación completada. Se respetan los permisos de esta cuenta.')
    return client


# Automático: se vincula a UN paciente, nunca a la última sesión global.
def automatic_patient(client: SupabaseRest, requested: str | None = None) -> str:
    rows = client.select('profiles', 'id,role,active', id='eq.' + client.user_id)
    if len(rows) != 1 or rows[0].get('id') != client.user_id or rows[0].get('active') is not True:
        raise ValueError('La cuenta no tiene un perfil activo.')
    role = rows[0].get('role')
    patient_id = uuid_text(requested) if requested else None
    if role == 'paciente':
        if patient_id and patient_id != client.user_id:
            raise ValueError('Con cuenta de paciente solo se capturan sus propias sesiones.')
        return uuid_text(client.user_id)
    if role not in ('kinesiologo', 'admin') or not patient_id:
        raise ValueError('Con cuenta profesional indica --paciente-id una vez, o configura PATIENT_ID.')
    patients = client.select('profiles', 'id,role,active', id='eq.' + patient_id)
    if (len(patients) != 1 or patients[0].get('id') != patient_id
            or patients[0].get('role') != 'paciente' or patients[0].get('active') is not True):
        raise ValueError('Paciente no disponible para esta cuenta.')
    return patient_id


def discover_session(client: SupabaseRest, patient_id: str) -> dict | None:
    rows = client.select('sessions', 'id,patient_id,exercise_id,status',
                         patient_id='eq.' + patient_id, status='eq.en_progreso', limit='2')
    if not isinstance(rows, list):
        raise ValueError('No se pudo interpretar la lista de sesiones.')
    if len(rows) > 1:
        raise ValueError('Hay más de una sesión activa de este paciente. Cierra la anterior en la tablet.')
    if not rows:
        return None
    row = rows[0]
    if row.get('patient_id') != patient_id or row.get('status') != 'en_progreso':
        raise ValueError('La respuesta no corresponde al paciente y estado solicitados.')
    uuid_text(row.get('id'))
    uuid_text(row.get('exercise_id'))
    return row


def authorize_multi_patient(client):
    rows = client.select('profiles', 'id,role,active', id='eq.' + client.user_id)
    if (len(rows) != 1 or rows[0].get('id') != client.user_id
            or rows[0].get('active') is not True or rows[0].get('role') != 'kinesiologo'):
        raise ValueError('El modo multipaciente requiere una cuenta activa de kinesiólogo.')


def discover_professional_session(client):
    # RLS sigue vigente; además limitamos a sesiones del profesional autenticado.
    rows = client.select('sessions', 'id,patient_id,exercise_id,status,kinesiologo_id',
                         kinesiologo_id='eq.' + client.user_id, status='eq.en_progreso', limit='2')
    if not isinstance(rows, list):
        raise ValueError('Respuesta de sesiones inválida.')
    if len(rows) > 1:
        raise ValueError('Hay varias sesiones activas de este kinesiólogo. Cierra las anteriores; no se eligió un paciente automáticamente.')
    if not rows:
        return None
    row = rows[0]
    if row.get('kinesiologo_id') != client.user_id or row.get('status') != 'en_progreso':
        raise ValueError('Sesión fuera del profesional autorizado.')
    for field in ('id', 'patient_id', 'exercise_id'):
        uuid_text(row.get(field))
    return row


class AutomaticCapture:
    def __init__(self, client, outbox, patient_id, port, baud, interval, ttl,
                 sensor_id=None, exercise_id=None, auto_switch=False):
        self.client, self.outbox, self.patient_id = client, outbox, patient_id
        self.port, self.baud, self.interval, self.ttl = port, baud, interval, ttl
        self.sensor_id = sensor_id
        self.exercise_id = uuid_text(exercise_id) if exercise_id else None
        self.auto_switch = auto_switch
        self.capture = self.gate = self.worker = self.capture_stop = None
        self.finished = set()
        self.ignored_sessions = set()
        self.exercise_cache: dict[str, dict] = {}
        self.last_diagnostic = -math.inf

    def detach(self):
        if self.gate:
            self.gate.unknown()
        if self.capture_stop:
            self.capture_stop.set()
        if self.worker:
            self.worker.join()
        self.capture = self.gate = self.worker = self.capture_stop = None

    def _get_exercise_info(self, exercise_id: str) -> dict:
        if exercise_id not in self.exercise_cache:
            self.exercise_cache[exercise_id] = inspect_exercise(self.client, exercise_id)
        return self.exercise_cache[exercise_id]

    def poll(self):
        if self.capture_stop and self.capture_stop.is_set():
            raise RuntimeError('El hilo de captura se detuvo por un error. Revisar Arduino y la cola.')
        row = (discover_professional_session(self.client) if self.patient_id is None
               else discover_session(self.client, self.patient_id))
        if row is None:
            self.detach()
            return 'STAND BY: esperando una sesión autorizada.'
        if self.capture and self.capture.session_id != row['id']:
            self.detach()
        if row['id'] in self.finished:
            return 'STAND BY: sesión ya cerrada; esperando una sesión nueva.'
        if row['id'] in self.ignored_sessions:
            self.detach()
            return 'STAND BY: sesión de otro ejercicio omitida por el operador.'

        ex_info = self._get_exercise_info(row['exercise_id'])

        if self.exercise_id is None and self.auto_switch:
            self.exercise_id = row['exercise_id']
            log(f'Ejercicio detectado automáticamente -> {ex_info["name"]} ({row["exercise_id"]}).')
        elif self.exercise_id and row['exercise_id'] != self.exercise_id:
            # Detener captura previa antes de evaluar cambio para no mezclar datos.
            self.detach()
            if self.auto_switch:
                log(f'Cambio automático de ejercicio -> {ex_info["name"]} ({row["exercise_id"]}).')
                self.exercise_id = row['exercise_id']
                self.sensor_id = None
            elif ask_switch_exercise(ex_info, row['id']):
                log(f'Operador confirmó cambio de ejercicio -> {ex_info["name"]} ({row["exercise_id"]}).')
                self.exercise_id = row['exercise_id']
                self.sensor_id = None
            else:
                self.ignored_sessions.add(row['id'])
                return f'STAND BY: sesión de "{ex_info["name"]}" omitida. Esperando ejercicio configurado.'

        # Ejercicio 3 u otro ejercicio sin tabla de sensor en Raspberry:
        if not ex_info['uses_sensor']:
            self.detach()
            return f'STAND BY: sesión activa de "{ex_info["name"]}" (no requiere sensor Raspberry).'

        if self.capture and (self.capture.session_id != row['id'] or self.capture.exercise_id != row['exercise_id']):
            self.detach()

        if self.capture is None:
            sensor = choose_sensor(get_sensors(self.client, row['exercise_id']), self.sensor_id)
            if sensor.get('exercise_id') != row['exercise_id']:
                raise ValueError('El sensor no pertenece al ejercicio de esta sesión.')
            self.capture = CaptureConfig(row['id'], sensor['id'], row['exercise_id'],
                                         self.port, self.baud, self.interval)
            self.gate = SessionGate(row['id'], self.ttl)
            self.capture_stop = threading.Event()
            self.worker = threading.Thread(target=serial_worker,
                args=(self.capture, self.gate, self.outbox, self.capture_stop), name='Arduino-auto')
            self.worker.start()
            log(f'Sesión detectada: {row["id"]} | ejercicio: {ex_info["name"]} | sensor: {sensor["id"]}')

        started = time.monotonic()
        current = self.client.session(row['id'], known_session=row)
        if (current.get('id') != row['id'] or current.get('patient_id') != row['patient_id']
                or current.get('exercise_id') != self.capture.exercise_id):
            raise ValueError('Cambió la identidad del paciente, ejercicio o sesión; captura suspendida.')
        if current['status'] in ('completada', 'cancelada'):
            self.finished.add(row['id'])
            self.detach()
            return 'STAND BY: sesión cerrada. Se enviarán pendientes con su UUID original.'
        self.gate.update(current, started)

        # Pulso de disponibilidad para que Unity habilite el inicio de sesión:
        with self.gate.lock:
            age = time.monotonic() - self.gate.last_valid_serial
        if 0 <= age <= 2:
            try:
                self.client.api('POST', 'rpc/sensor_presence_ping', {
                    'p_session_id': self.capture.session_id,
                    'p_sensor_id': self.capture.sensor_id, 'p_age_seconds': age})
            except ApiError as exc:
                log(f'No se confirmó disponibilidad del sensor: HTTP {exc.status}. Revisar SQL 23/conexión.')
        if time.monotonic() - self.last_diagnostic >= 10:
            log(protocol_diagnostic(current, self.gate))
            self.last_diagnostic = time.monotonic()
        return capture_message(current, self.gate)

    def step(self):
        try:
            return self.poll()
        except (ApiError, ValueError):
            self.detach()
            raise


def run_automatic(client, outbox, patient_id, port, baud, interval, ttl,
                  sensor_id=None, stop=STOP, exercise_id=None, auto_switch=False):
    controller = AutomaticCapture(client, outbox, patient_id, port, baud, interval, ttl,
                                  sensor_id, exercise_id, auto_switch=auto_switch)
    uploader = threading.Thread(target=sender_worker, args=(client, outbox, stop), name='Supabase-auto')
    uploader.start()
    previous = None
    modo = 'cambio automático de ejercicio' if auto_switch else 'confirmación de cambio de ejercicio'
    log(f'Modo automático ({modo}): ' + ('pacientes del kinesiólogo autenticado' if patient_id is None else f'paciente {patient_id}') + '. Ctrl+C detiene el programa.')
    try:
        while not stop.is_set():
            cycle_started = time.monotonic()
            try:
                message = controller.step()
            except ApiError as exc:
                if not exc.retryable:
                    raise
                message = 'STAND BY: sin conexión; reintentando sin cambiar de paciente.'
            except ValueError as exc:
                message = 'STAND BY: ' + str(exc)
            if message != previous:
                log(message)
                previous = message
            stop.wait(max(0.05, 1.0 - (time.monotonic() - cycle_started)))
        return 1
    finally:
        controller.detach()
        stop.set()
        uploader.join()
        log('Cola conservada: ' + str(outbox.counts()))


# 10. COMANDOS PARA EL COMPAÑERO
# probar-arduino funciona sin Internet, Supabase ni credenciales.
# capturar pide una sesión explícita; no crea/termina sesiones ni calcula gráficos.
def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--version', action='version', version='RehabVR Raspberry v16+ (cambio dinámico de ejercicio)')
    parser.add_argument('--config', type=Path, default=ROOT / 'config.env')
    parser.add_argument('--cola', type=Path, default=ROOT / 'datos' / 'pendientes.sqlite3')
    commands = parser.add_subparsers(dest='command', required=True)
    commands.add_parser('listar-ejercicios', help='Mostrar los nombres exactos y UUID visibles del catálogo')
    p = commands.add_parser('listar-sensores', help='Mostrar nombres y UUID registrados en sensors')
    p.add_argument('--ejercicio-id')
    p = commands.add_parser('listar-sesiones', help='Mostrar hasta 30 sesiones activas visibles para la cuenta')
    p.add_argument('--ejercicio-id')
    p = commands.add_parser('probar-arduino', help='Leer distancias por consola sin enviarlas')
    p.add_argument('--puerto')
    p.add_argument('--baudios', type=int)
    p = commands.add_parser('capturar', help='Guardar lecturas de UNA sesión en progreso')
    g = p.add_mutually_exclusive_group()
    g.add_argument('--ejercicio-id')
    g.add_argument('--ejercicio-nombre')
    p.add_argument('--session-id', '--sesion-id', dest='session_id', required=True)
    p.add_argument('--sensor-id')
    p.add_argument('--puerto')
    p.add_argument('--baudios', type=int)
    p = commands.add_parser('capturar-auto', help='Esperar sesiones nuevas de UN paciente, sin escribir UUID de sesión')
    g = p.add_mutually_exclusive_group()
    g.add_argument('--ejercicio-id')
    g.add_argument('--ejercicio-nombre')
    p.add_argument('--cambio-automatico', action='store_true',
                   help='Cambiar automáticamente de ejercicio y sensor al detectar una nueva sesión activa')
    p.add_argument('--paciente-id', help='Solo para cuenta profesional; queda fijo durante esta ejecución')
    p.add_argument('--multipaciente', action='store_true', help='Cuenta kinesiólogo: detectar una única sesión activa entre sus pacientes')
    p.add_argument('--sensor-id', help='Opcional: fijar un sensor; sin esto se exige un único sensor cm por ejercicio')
    p.add_argument('--puerto')
    p.add_argument('--baudios', type=int)
    p = commands.add_parser('reenviar', help='Reintentar pendientes de este mismo proyecto/usuario')
    p.add_argument('--incluir-bloqueadas', action='store_true')
    p = commands.add_parser('exportar-pendientes', help='Exportar localmente sin conexión ni login')
    p.add_argument('--salida', type=Path, default=ROOT / 'pendientes.jsonl')
    args = parser.parse_args()
    log('RehabVR Raspberry v16+: soporte automático para Ejercicio 1, Ejercicio 2 y omisión segura de Ejercicio 3.')
    os.umask(0o077)
    config = load_config(args.config)
    if args.command == 'exportar-pendientes':
        # Lectura local, no sube ni cambia las filas.
        if not args.cola.is_file():
            raise ValueError('No existe la cola indicada.')
        with sqlite3.connect(f'file:{args.cola.resolve()}?mode=ro', uri=True) as db, args.salida.open('w', encoding='utf-8') as out:
            for payload, status, detail in db.execute("SELECT payload,status,last_error FROM outbox WHERE status!='sent' ORDER BY rowid"):
                out.write(json.dumps({'reading': json.loads(payload), 'status': status, 'error': detail}) + '\n')
        log('Exportación local: ' + str(args.salida))
        return 0
    port = getattr(args, 'puerto', None) or config.get('SERIAL_PORT', '/dev/ttyACM0')
    baud = getattr(args, 'baudios', None) or int(config.get('BAUD_RATE', '9600'))
    if args.command == 'probar-arduino':
        with open_serial(port, baud) as ser:
            time.sleep(2)
            ser.reset_input_buffer()
            decoder = LineDecoder()
            log('Prueba local. Ctrl+C para salir. No se envían datos a Supabase.')
            while True:
                for line in decoder.feed(ser.read(min(max(ser.in_waiting, 1), 4096))):
                    value = parse_distance(line)
                    log(f'{utc_now()} | distancia: {value:g} cm' if value is not None else 'Línea no válida para distancia; omitida.')
    client = authenticate(config)
    if args.command == 'listar-ejercicios':
        for row in client.select('exercises', 'id,name,active', order='name.asc', limit='1000'):
            log(f"Ejercicio: {row['name']} | UUID: {row['id']} | activo: {row['active']}")
        return 0
    if args.command == 'listar-sensores':
        show_sensors(get_sensors(client, args.ejercicio_id))
        return 0
    if args.command == 'listar-sesiones':
        filters = {'status': 'eq.en_progreso', 'order': 'started_at.desc', 'limit': '30'}
        if args.ejercicio_id:
            filters['exercise_id'] = 'eq.' + uuid_text(args.ejercicio_id)
        rows = client.select('sessions', 'id,exercise_id,started_at,status', **filters)
        for row in rows:
            log(f"Sesión UUID: {row['id']}\n  Ejercicio UUID: {row['exercise_id']} | Inicio: {row['started_at']}")
        if not rows:
            log('No hay sesiones activas visibles. Conectar RehabVR en el visor e iniciar una sesión desde la tablet y revisar permisos.')
        return 0
    if args.command == 'capturar-auto':
        if args.multipaciente:
            if args.paciente_id or args.sensor_id or args.ejercicio_id or args.ejercicio_nombre:
                raise ValueError('--multipaciente no se combina con paciente, sensor o ejercicio fijos.')
            authorize_multi_patient(client)
            patient_id = None
            log('MULTIPACIENTE: se ignoran PATIENT_ID y EXERCISE_NAME del config; solo sesiones del kinesiólogo autenticado.')
        else:
            patient_id = automatic_patient(client, args.paciente_id or config.get('PATIENT_ID'))
        configured_name = '' if args.multipaciente else (args.ejercicio_nombre or config.get('EXERCISE_NAME', '')).strip()
        if args.ejercicio_id or configured_name:
            exercise = resolve_exercise(client, configured_name or None, args.ejercicio_id)
            initial_exercise_id = exercise['id']
            auto_switch = args.cambio_automatico
        else:
            initial_exercise_id = None
            auto_switch = True
        interval = float(config.get('INTERVAL_SECONDS', '1'))
        ttl = float(config.get('STATE_TTL_SECONDS', '3'))
        if not math.isfinite(interval) or interval < 0.1 or not math.isfinite(ttl) or not 1 <= ttl <= 10:
            raise ValueError('Intervalo debe ser >=0.1 s y caducidad de estado entre 1 y 10 s.')
        # Verificar las migraciones sin insertar muestras ni crear sesiones.
        client.select('sensor_readings', 'client_reading_id,timestamp_source,received_at,capture_validated', limit='0')
        client.select('session_protocol', 'session_id', limit='0')
        outbox = Outbox(args.cola, client.url, client.user_id)
        try:
            return run_automatic(
                client, outbox, patient_id, port, baud, interval, ttl,
                args.sensor_id, exercise_id=initial_exercise_id, auto_switch=auto_switch
            )
        finally:
            outbox.close()
    outbox = Outbox(args.cola, client.url, client.user_id)
    workers: list[threading.Thread] = []
    closed_normally = False
    try:
        if args.command == 'reenviar':
            if args.incluir_bloqueadas:
                outbox.retry_blocked()
            while not STOP.is_set():
                result = upload_one(client, outbox)
                if result in ('empty', 'retry', 'fatal'):
                    break
            log('Estado local: ' + str(outbox.counts()))
            return 0 if not outbox.counts().get('pending') and not outbox.counts().get('blocked') else 2
        session_id = uuid_text(args.session_id)
        session = client.session(session_id)
        exercise = resolve_exercise(client, args.ejercicio_nombre or config.get('EXERCISE_NAME', 'Estabilización escapular'), args.ejercicio_id)
        if session.get('exercise_id') != exercise['id']:
            raise ValueError('La sesión no corresponde al ejercicio configurado. No se abrió Arduino ni se cambiaron los UUID.')
        if session['status'] != 'en_progreso':
            raise ValueError('La sesión elegida ya terminó o todavía no está en progreso.')
        sensor = choose_sensor(get_sensors(client, session['exercise_id']), args.sensor_id)
        log('Sensor seleccionado: ' + sensor['name'] + ' | UUID: ' + sensor['id'])
        interval = float(config.get('INTERVAL_SECONDS', '1'))
        ttl = float(config.get('STATE_TTL_SECONDS', '3'))
        if not math.isfinite(interval) or interval < 0.1 or not math.isfinite(ttl) or ttl < 1 or ttl > 10:
            raise ValueError('Intervalo debe ser >=0.1 s y caducidad de estado entre 1 y 10 s.')
        # Comprobar columnas de migración sin insertar una lectura inventada.
        client.select('sensor_readings', 'client_reading_id,timestamp_source,received_at', limit='0')
        gate = SessionGate(session_id, ttl)
        # Empieza desconocida. Solo la siguiente consulta habilita captura;
        # la consulta anterior pudo envejecer durante la selección del sensor.
        capture = CaptureConfig(session_id, sensor['id'], session['exercise_id'], port, baud, interval)
        workers = [threading.Thread(target=serial_worker, args=(capture, gate, outbox, STOP), name='Arduino'),
                   threading.Thread(target=sender_worker, args=(client, outbox, STOP), name='Supabase')]
        for worker in workers:
            worker.start()
        log('Captura iniciada. Consulta de estado cada segundo; Ctrl+C detiene este programa, no cancela la sesión.')
        last_error = None
        last_capture = None
        last_diagnostic = -math.inf
        while not STOP.is_set():
            cycle_started = time.monotonic()
            try:
                current = observe_session(client, gate)
                capture_state = capture_message(current, gate)
                if capture_state != last_capture:
                    log(capture_state)
                    last_capture = capture_state
                if time.monotonic() - last_diagnostic >= 10:
                    log(protocol_diagnostic(current, gate))
                    last_diagnostic = time.monotonic()
                if last_error:
                    log('Estado de sesión recuperado; se aceptarán nuevas muestras frescas.')
                last_error = None
                if current['status'] in ('completada', 'cancelada'):
                    closed_normally = True
                    log('Sesión cerrada en Supabase; se detiene la captura y se intentan los últimos envíos.')
                    break
            except (ApiError, ValueError) as exc:
                gate.unknown()
                if str(exc) != last_error:
                    log(f'No se puede confirmar la sesión: {exc} Se suspenden nuevas lecturas.')
                    last_error = str(exc)
                if isinstance(exc, ValueError) or (isinstance(exc, ApiError) and not exc.retryable):
                    raise
            STOP.wait(max(0.05, 1.0 - (time.monotonic() - cycle_started)))
    finally:
        STOP.set()
        for worker in workers:
            worker.join()  # HTTP tiene timeout y Arduino lectura breve.
        if closed_normally:
            drain_pending(client, outbox)
        counts = outbox.counts()
        log('Estado de la cola local: ' + str(counts))
        if counts.get('pending') or counts.get('blocked'):
            log('Hay datos sin confirmar. Ejecutar reenviar; no borrar la carpeta datos.')
        outbox.close()
    if not closed_normally:
        return 1  # Un hilo detuvo el proceso por un error; no informar éxito.
    return 2 if counts.get('pending') or counts.get('blocked') else 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        STOP.set()
        log('\nPrograma detenido por el operador. La sesión de Oculus no se cancela automáticamente.')
    except (ApiError, ValueError, RuntimeError, OSError, sqlite3.Error) as exc:
        STOP.set()
        log(f'No se completó la operación: {exc}')
        sys.exit(1)
