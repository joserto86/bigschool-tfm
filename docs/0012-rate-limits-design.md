# Diseño de Rate Limits para endpoints de autenticación

## 1. Objetivo y alcance

Protege los endpoints públicos de autenticación frente a ataques de fuerza bruta y enumeración de cuentas mediante rate limiting con el middleware `express-rate-limit`.

La funcionalidad se aplica exclusivamente a:

- `POST /api/auth/login`
- `POST /api/auth/register`
- `POST /api/auth/refresh`

El rate limiting se basa en el identificador del intento (email para login y registro, hash del refresh token para renovación) y no requiere autenticación previa.

Fuera de alcance de esta versión: rate limiting para endpoints autenticados (`/api/auth/password`, `/api/auth/logout`, `/api/matches/**`, `/api/admin/**`), paginación global, límites por IP o ventanas deslizantes por endpoint distintos. La posibilidad de extender el rate limiting a estos endpoints queda abierta para versiones futuras, pero no se implementa en esta entrega.

## 2. Reglas de negocio

### RN-RL-01 — Límite de intentos por ventana de tiempo

Cada identificador de intento (email o refresh token) dispone de un número máximo de intentos permitidos dentro de una ventana de tiempo configurable (por minuto). Cuando se alcanza el límite, el identificador recibe `429` durante el tiempo de bloqueo configurado.

### RN-RL-02 — Intento fallido

Se considera intento fallido:

- En `login`: credenciales inválidas, cuenta inactiva o usuario inexistente (respuesta `401`).
- En `register`: email o teléfono duplicado (respuesta `409`) o datos inválidos (respuesta `400`).
- En `refresh`: refresh token ausente, expirado, revocado o reutilizado (respuesta `401`).

### RN-RL-03 — Intento exitoso

Un intento exitoso (respuesta `2xx`) no incrementa el conteo de fallos.

### RN-RL-04 — Bloqueo por exceder el límite

Cuando el número de intentos alcanza el máximo configurado, el identificador queda limitado durante el tiempo de bloqueo configurado. Cualquier intento posterior mientras el límite esté activo recibe `429 Too Many Requests` sin procesar la operación subyacente.

### RN-RL-05 — Expiración del límite

El límite expira automáticamente cuando transcurre el tiempo de bloqueo configurado desde el momento en que se impuso. Tras la expiración, el identificador puede realizar nuevos intentos.

### RN-RL-06 — Contador independiente por identificador

Cada identificador de intento mantiene su propio estado de límite. Un intento en `login` para `emailA` no afecta a `emailB` ni al contador de `refresh`.

## 3. Configuración

Se introducen las siguientes variables de entorno:

| Variable | Descripción | Valor por defecto |
|---|---|---|
| `RATE_LIMIT_WINDOW_SECONDS` | Ventana de tiempo en segundos para contar intentos | `60` |
| `RATE_LIMIT_MAX_ATTEMPTS` | Número máximo de intentos permitidos por ventana | `5` |
| `RATE_LIMIT_LOCKOUT_SECONDS` | Tiempo de bloqueo en segundos tras exceder el límite | `300` |

Todas las variables son opcionales y se leen desde `process.env`. En desarrollo pueden ajustarse a valores reducidos para facilitar las pruebas.

`express-rate-limit` se configura con:

- `windowMs`: `RATE_LIMIT_WINDOW_SECONDS * 1000`
- `max`: `RATE_LIMIT_MAX_ATTEMPTS`
- `keyGenerator`: identificador del intento (email normalizado o hash del refresh token) en lugar de la IP.
- `standardHeaders`: `true` (`RateLimit-*` encabezados).
- `legacyHeaders`: `false`.

## 4. Estructura de implementación

El middleware de rate limiting se conecta en las factories de rutas de `src/infrastructure/transport/routes/`, aplicando `express-rate-limit` a las tres rutas públicas de autenticación:

```
src/infrastructure/transport/routes/
  authRoutes.ts        (registra rateLimiter en login/register/refresh)
```

Se conserva el error de dominio en `src/domain/Auth/Error.ts`:

```ts
export class RateLimitExceededError extends Error {
  constructor() {
    super("Too many attempts. Please try again later.");
    this.name = "RateLimitExceededError";
  }
}
```

## 5. Integración en las rutas de autenticación

Se crea una instancia de `express-rate-limit` por endpoint (o una compartida con `keyGenerator` diferenciado) y se monta como middleware antes del controlador:

### `POST /api/auth/login`

1. `keyGenerator` extrae el email del cuerpo, lo normaliza (trim + lowercase) y lo usa como clave.
2. `express-rate-limit` aplica la ventana y el máximo configurados.
3. Si se excede, el middleware responde `429` sin invocar el controlador.
4. Si no se excede, se ejecuta la lógica de login existente.

### `POST /api/auth/register`

1. `keyGenerator` extrae el email del cuerpo, lo normaliza (trim + lowercase) y lo usa como clave.
2. `express-rate-limit` aplica la ventana y el máximo configurados.
3. Si se excede, el middleware responde `429` sin invocar el controlador.
4. Si no se excede, se ejecuta la lógica de registro existente.

### `POST /api/auth/refresh`

1. `keyGenerator` calcula el hash SHA-256 del refresh token presentado y lo usa como clave.
2. `express-rate-limit` aplica la ventana y el máximo configurados.
3. Si se excede, el middleware responde `429` sin invocar el controlador.
4. Si no se excede, se ejecuta la lógica de renovación existente.

## 6. Manejo de expiración del límite

`express-rate-limit` gestiona la ventana de tiempo internamente: una vez transcurrida `windowMs`, el contador del identificador se reinicia automáticamente, sin necesidad de tareas programadas ni limpieza externa.

## 7. Extensibilidad futura

El `keyGenerator` de `express-rate-limit` es agnóstico al identificador, por lo que deja abierta la posibilidad de extender el rate limiting a otros endpoints de la API en versiones futuras (por ejemplo, `POST /api/auth/password`, `POST /api/auth/logout`, rutas de `/api/matches/**` y `/api/admin/**`). En ese caso, bastaría con montar el middleware en esas rutas y determinar la clave (por ejemplo, el `playerId` obtenido de `req.auth`). Esta extensión no forma parte de la implementación actual y no se realiza en esta entrega.

## 8. Respuestas HTTP

El handler personalizado de `express-rate-limit` traduce el exceso de intentos a:

```http
429 Too Many Requests
```

```json
{
  "code": "RATE_LIMIT_EXCEEDED",
  "message": "Too many attempts. Please try again later."
}
```

Se incluye el encabezado `Retry-After` con los segundos restantes de bloqueo cuando esté disponible, junto con los encabezados `RateLimit-Limit`, `RateLimit-Remaining` y `RateLimit-Reset` de `express-rate-limit`.

## 9. OpenAPI

Añadir a `satispadel.openapi.yaml`:

```yaml
components:
  responses:
    TooManyRequests:
      description: Demasiados intentos. Inténtelo de nuevo más tarde.
      content:
        application/json:
          schema:
            $ref: '#/components/schemas/Error'
```

Y declarar `'429': $ref: '#/components/responses/TooManyRequests'` en `POST /api/auth/login`, `POST /api/auth/register` y `POST /api/auth/refresh`.

## 10. Criterios de aceptación

- `POST /api/auth/login`, `POST /api/auth/register` y `POST /api/auth/refresh` respetan el límite de intentos configurado por ventana de tiempo mediante `express-rate-limit`.
- Al exceder el límite, el identificador recibe `429` durante el tiempo de bloqueo configurado.
- Tras expirar la ventana, el identificador puede realizar nuevos intentos.
- Cada identificador (email o refresh token) mantiene su propio estado de límite.
- La configuración se realiza mediante variables de entorno con valores por defecto sensatos.
- El middleware se conecta en las factories de rutas sin crear repositorios nuevos.
- No se revelan datos de cuentas existentes ni se distingue entre email inexistente y contraseña incorrecta bajo rate limiting.
- Queda abierta la posibilidad de extender el rate limiting a otros endpoints en el futuro, sin implementarlo en esta entrega.
