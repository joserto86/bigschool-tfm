# Diseño de registro de usuarios

## 1. Objetivo

Permitir que una persona pueda crear una cuenta mediante el formulario de registro.

La solicitud debe incluir:

- nombre;
- apellidos;
- correo electrónico;
- teléfono;
- contraseña.

Todas las cuentas creadas mediante registro público nacen inactivas y no tienen privilegios de administración:

```text
active = false
isAdmin = false
```

Una cuenta inactiva no puede iniciar sesión hasta que un administrador cambie su estado mediante la operación existente de administración.

Esta funcionalidad complementa el login, el cambio de contraseña y la renovación de tokens definidos en [el diseño de autenticación](0002-authentication-design.md). No activa al usuario automáticamente ni genera tokens en el momento del registro.

## 2. Endpoint

```http
POST /api/auth/register
```

El endpoint es público y debe declarar `security: []` en OpenAPI.

### 2.1 Solicitud

```json
{
  "name": "Alex",
  "surname": "Jugador",
  "email": "jugador@example.com",
  "phone": "+34600111222",
  "password": "contraseña-segura"
}
```

Campos:

| Campo | Tipo | Reglas |
| --- | --- | --- |
| `name` | string | Obligatorio, sin espacios externos y mínimo 1 carácter |
| `surname` | string | Obligatorio, sin espacios externos y mínimo 1 carácter |
| `email` | string | Obligatorio, formato válido, se normaliza a minúsculas |
| `phone` | string | Obligatorio, sin espacios externos y mínimo 1 carácter |
| `password` | string | Obligatorio, entre `MIN_PASSWORD_LENGTH` y `MAX_PASSWORD_LENGTH` |

No se permiten campos adicionales en el cuerpo.

### 2.2 Respuesta correcta

`201 Created`:

```json
{
  "playerId": "player-123",
  "name": "Alex",
  "surname": "Jugador",
  "email": "jugador@example.com",
  "phone": "+34600111222",
  "active": false,
  "isAdmin": false
}
```

La respuesta nunca incluye `password` ni `passwordHash`.

### 2.3 Errores

Se debe conservar el formato existente:

```json
{
  "code": "CODIGO",
  "message": "Descripción"
}
```

| Situación | HTTP | Código |
| --- | --- | --- |
| Falta un campo o contiene un valor inválido | `400` | `INVALID_REQUEST` |
| El correo electrónico ya está registrado | `409` | `CONFLICT` |
| El teléfono ya está registrado | `409` | `CONFLICT` |

Mensajes propuestos:

- email duplicado: `Email already exists.`
- teléfono duplicado: `Phone already exists.`
- datos inválidos: el mensaje específico de validación, por ejemplo `Enter a valid email address.` o `Password must be between 8 and 128 characters.`

Ante una duplicidad no se revelan datos de la cuenta existente. Las condiciones de unicidad deben comprobarse tanto en dominio como en base de datos.

## 3. Arquitectura

La funcionalidad seguirá la estructura de dominio ya definida.

```text
src/domain/Auth/
  RegisterUseCase.ts
  Error.ts
  Constants.ts
  dto/
    RegisterInputDto.ts
    RegisterResultDto.ts
  Util/
    Password.ts
```

Se reutilizará `IPlayerRepository`; no se debe crear un repositorio específico de registro ni colocar persistencia en el controlador HTTP.

La composición añadirá el caso de uso al router de autenticación:

```text
POST /api/auth/register
  -> AuthController.register
  -> RegisterUseCase
  -> IPlayerRepository
```

El caso de uso se construirá en `createAuthRouter()` junto con `LoginUseCase`, `ChangePasswordUseCase` y `RefreshTokenUseCase`.

## 4. DTO y caso de uso

### 4.1 Entrada

`RegisterInputDto` contendrá campos opcionales o desconocidos, tal como reciben otros DTO de entrada para permitir validar de forma centralizada:

```ts
export interface RegisterInputDto {
  name?: unknown;
  surname?: unknown;
  email?: unknown;
  phone?: unknown;
  password?: unknown;
}
```

### 4.2 Resultado

`RegisterResultDto` expondrá únicamente datos seguros del jugador:

```ts
export interface RegisterResultDto {
  playerId: string;
  name: string;
  surname: string;
  email: string;
  phone: string;
  active: boolean;
  isAdmin: boolean;
}
```

### 4.3 Validación

`RegisterUseCase.execute(input)` debe aplicar Zod con esquemas estrictos:

- `name`: texto recortado y no vacío;
- `surname`: texto recortado y no vacío;
- `email`: texto recortado y convertido a minúsculas, validado con `z.email()`;
- `phone`: texto recortado y no vacío;
- `password`: longitud entre `MIN_PASSWORD_LENGTH` y `MAX_PASSWORD_LENGTH`.

Debe rechazarse cualquier cuerpo que no tenga exactamente los cinco campos admitidos.

### 4.4 Reglas de negocio

El flujo será:

1. Validar todos los campos.
2. Normalizar el email y el teléfono con sus recortes.
3. Comprobar que no exista otro jugador con ese email.
4. Comprobar que no exista otro jugador con ese teléfono.
5. Crear el hash de contraseña con `hashPassword()`.
6. Crear el jugador con `active=false` e `isAdmin=false`.
7. Devolver solamente `RegisterResultDto`.

Debido a que dos registros concurrentes pueden llegar al mismo tiempo, no basta con comprobar antes de escribir:

- `email` debe tener una restricción única en base de datos;
- `phone` debe tener una restricción única en base de datos;
- los adaptadores deben traducir conflictos únicos a resultados controlados.

No se debe crear una cuenta si falla la comprobación de email o teléfono.

## 5. Errores de dominio

Se añadirán a `src/domain/Auth/Error.ts` o a un módulo de errores adyacente los errores específicos necesarios:

```ts
export class InvalidRegisterRequestError extends Error {}
export class EmailAlreadyExistsError extends Error {}
export class PhoneAlreadyExistsError extends Error {}
```

El controlador HTTP seguirá traduciendo errores de dominio a `{ code, message }` y no accederá a repositorios ni lógica de negocio.

El manejo esperado será:

- `InvalidRegisterRequestError` -> `400 INVALID_REQUEST`;
- `EmailAlreadyExistsError` -> `409 CONFLICT`;
- `PhoneAlreadyExistsError` -> `409 CONFLICT`.

## 6. Cambios en la entidad `Player`

La entidad `Player` debe conservar los campos actuales y añadir la siguiente restricción al campo `phone`:

```prisma
phone  String  @unique
```

El diseño definitivo del modelo será:

```prisma
model Player {
  id            String   @id @default(cuid())
  email         String   @unique
  name          String
  surname       String
  nickname      String?  @unique
  position      PlayerPosition?
  passwordHash  String   @map("password_hash")
  phone         String   @unique
  isAdmin       Boolean  @default(false) @map("is_admin")
  active        Boolean  @default(true) @map("active")
  createdAt     DateTime @default(now()) @map("created_at")
  updatedAt     DateTime @updatedAt @map("updated_at")
}
```

Nota: este documento afecta al registro público. No cambia el valor por defecto global de `active`; debe mantenerse `@default(true)` para no alterar cuentas o altas administrativas existentes. Una vez registrado, `RegisterUseCase` asignará explícitamente `active=false`.

`phone` es obligatorio para todas las cuentas de `Player`, no sólo para el registro público. La columna no admite `NULL` ni valores vacíos y debe ser única; las operaciones de creación deben proporcionarlo y las actualizaciones parciales no pueden borrarlo.

El repositorio usará un tipo de creación que exige teléfono:

```ts
export interface PlayerRegistrationCreate {
  name: string;
  surname: string;
  email: string;
  phone: string;
  passwordHash: string;
  isAdmin: false;
  active: false;
}
```

No es necesario exponer un campo `active` ni `isAdmin` en el formulario; el caso de uso los fija.

La función `IPlayerRepository.create()` puede seguir usando `AdminPlayerCreate` si se amplía para exigir `phone: string`, o puede añadirse un contrato específico de registro. La primera opción minimiza cambios y reutiliza el adaptador existente, siempre que `create()` respete `active=false` e `isAdmin=false` para el registro público.

El adaptador en memoria debe comprobar también:

```text
email normalizado no existe
phone normalizado no existe
```

El adaptador Prisma debe capturar `P2002` y devolver `null`; el caso de uso distinguirá si el conflicto pertenece a email o teléfono mediante una comprobación previa o una consulta posterior controlada.

## 7. Migración Prisma

La restricción `UNIQUE` de `phone` ya se establece en la migración del registro. La migración pendiente debe convertir la columna en obligatoria:

```sql
ALTER TABLE "players" ALTER COLUMN "phone" SET NOT NULL;
```

Antes de ejecutarla en una base con datos reales se deben resolver los teléfonos ausentes o vacíos y comprobar que la normalización no generará duplicados:

```sql
SELECT "id", "email"
FROM "players"
WHERE "phone" IS NULL OR BTRIM("phone") = '';
```

```sql
SELECT BTRIM("phone") AS normalized_phone, COUNT(*)
FROM "players"
WHERE "phone" IS NOT NULL AND BTRIM("phone") <> ''
GROUP BY BTRIM("phone")
HAVING COUNT(*) > 1;
```

Los teléfonos existentes deben normalizarse y los registros sin teléfono deben corregirse con datos reales antes de aplicar la migración. No se deben inventar teléfonos, ocultar duplicados ni continuar automáticamente: el despliegue debe bloquearse hasta una limpieza explícita aprobada.

Orden correcto del despliegue:

1. Revisar y resolver datos ausentes, vacíos y duplicados tras normalización.
2. Añadir y aplicar la migración `NOT NULL`, conservando la restricción única existente.
3. Ejecutar `prisma generate`.
4. Actualizar repositorios e implementaciones.
5. Añadir las pruebas del endpoint y de las operaciones CRUD afectadas.

## 8. Integración con OpenAPI

Añadir a `satispadel.openapi.yaml`:

```yaml
/api/auth/register:
  post:
    tags: [Auth]
    summary: Registrar usuario
    operationId: register
    security: []
```

El contrato deberá incluir:

- esquema `RegisterRequest` con los cinco campos obligatorios;
- esquema `RegisterResponse` con los datos públicos y sin contraseña;
- respuestas `400`, `409` y `201`;
- referencia al esquema de error común existente;
- una descripción que indique que el usuario nace con `active=false`.

También debe añadirse en la respuesta de login que una cuenta inactiva no puede autenticarse.

Las rutas públicas quedarían así:

```text
POST /api/auth/login
POST /api/auth/register
POST /api/auth/refresh
```

## 9. Persistencia

### 9.1 Repositorio en memoria

`InMemoryPlayerRepository.create()` debe:

- normalizar email a minúsculas;
- comprobar tanto email como teléfono;
- devolver `null` si cualquiera ya existe;
- generar el jugador con `active=false` e `isAdmin=false` cuando la entrada provenga del registro público;
- añadir el teléfono al objeto creado.

### 9.2 Repositorio Prisma

`PrismaPlayerRepository.create()` debe guardar `name`, `surname`, `email`, `phone`, `passwordHash`, `active=false` e `isAdmin=false`.

Debe seguir manejando `P2002` como conflicto y devolver `null`, sin exponer detalles de la restricción de PostgreSQL al controlador.

## 10. Seguridad

- La contraseña se transforma con Scrypt mediante `hashPassword()`.
- Nunca se almacenan ni devuelven contraseñas en texto plano.
- Nunca se devuelve `passwordHash`.
- El registro público no permite seleccionar `isAdmin`.
- El registro público no permite seleccionar `active=true`.
- El email se normaliza antes de comprobar y almacenar.
- La respuesta no incluye tokens ni inicia una sesión.
- La activación continúa siendo una operación administrativa independiente.
- Las validaciones de formato y unicidad no sustituyen las restricciones de base de datos.

## 11. Pruebas

Las pruebas deben validar los siguientes casos con una aplicación creada por `createApp()` y repositorios en memoria:

1. Registrar correctamente los cinco campos.
2. Responder `201` con datos públicos y `active=false`.
3. Rechazar un registro sin alguno de los cinco campos.
4. Rechazar un email inválido.
5. Rechazar una contraseña demasiado corta o demasiado larga.
6. Rechazar un email ya existente, con código `CONFLICT`.
7. Rechazar un teléfono ya existente, con código `CONFLICT`.
8. Comprobar que el usuario registrado no puede iniciar sesión mientras está inactivo.
9. Comprobar que un administrador puede activar después la cuenta y que el login comienza a funcionar.
10. Comprobar que no aparecen `password` ni `passwordHash` en la respuesta.
11. Comprobar que el teléfono se conserva normalizado con espacios externos eliminados.
12. Comprobar que no se aceptan campos desconocidos.

Debido a la importancia de la concurrencia, se recomienda añadir una prueba de integración Prisma que invoque dos registros simultáneos con el mismo email o teléfono y confirme que sólo uno puede crear la cuenta.

## 12. Criterios de aceptación

La funcionalidad estará completa cuando:

- el formulario pueda enviar nombre, apellidos, email, teléfono y contraseña;
- `POST /api/auth/register` sea público y devuelva `201` al registrar;
- el nuevo jugador se cree con `active=false` e `isAdmin=false`;
- no pueda iniciar sesión hasta ser activado;
- no se devuelva la contraseña ni su hash;
- email y teléfono sean únicos tanto en memoria como en PostgreSQL;
- las respuestas respeten `{ code, message }`;
- OpenAPI documente el endpoint y sus esquemas;
- existan pruebas para datos válidos, datos inválidos y conflictos.