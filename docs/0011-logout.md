# Diseño de cierre de sesión de usuarios

## 1. Objetivo y alcance

Permitir que un usuario autenticado cierre su sesión de manera segura, revocando sus refresh tokens activos de modo que no puedan ser reutilizados para renovar el access token.

Este documento propone el diseño y el endpoint; no define la invalidación inmediata y forzosa de JWT de acceso ya emitidos (estos son stateless y expiran naturalmente tras su tiempo de vida configurado).

La funcionalidad complementa el login, el registro, el cambio de contraseña y la renovación de tokens definidos en [el diseño de autenticación](0002-authentication-design.md).

## 2. Endpoint

```http
POST /auth/logout
Authorization: Bearer <access-token>
```

El endpoint solo es accesible para usuarios autenticados. Requiere un access token válido; el usuario se obtiene del `sub` del token mediante `req.auth`, no de un identificador proporcionado por el cliente.

Debe declarar `security: [bearerAuth]` en OpenAPI.

### 2.1 Solicitud

No requiere cuerpo de solicitud.

### 2.2 Respuesta correcta

`204 No Content`.

El cuerpo de respuesta está vacío; no se devuelven tokens, contraseñas ni `passwordHash`.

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
| Falta el access token o es inválido/expirado | `401` | `UNAUTHORIZED` |
| El usuario no existe | `401` | `UNAUTHORIZED` |

Mensajes propuestos:
- token ausente o inválido: `Authentication failed.`
- usuario no encontrado: `Authentication failed.`

## 3. Arquitectura

La funcionalidad seguirá la estructura de dominio ya definida.

```text
src/domain/Auth/
  LogoutUseCase.ts
  Error.ts
  dto/
    LogoutInputDto.ts
```

Se reutilizará `IAuthRepository` y su método existente `revokeActiveRefreshTokens(playerId)`; no se debe crear un repositorio nuevo ni colocar persistencia en el controlador HTTP.

La composición añadirá el caso de uso al router de autenticación:

```text
POST /api/auth/logout
  -> AuthController.logout
  -> LogoutUseCase
  -> IAuthRepository.revokeActiveRefreshTokens
```

El caso de uso se construirá en `createAuthRouter()` junto con `LoginUseCase`, `ChangePasswordUseCase`, `RefreshTokenUseCase` y `RegisterUseCase`.

## 4. DTO y caso de uso

### 4.1 Entrada

`LogoutInputDto` no contiene campos obligatorios; el identificador del usuario proviene de `req.auth` establecido por el middleware de autenticación.

```ts
export interface LogoutInputDto {
  playerId: string;
}
```

### 4.2 Caso de uso

`LogoutUseCase.execute(playerId)` aplicará el siguiente flujo:

1. Recibir el `playerId` obtenido de `req.auth` por el controlador.
2. Invocar `authRepository.revokeActiveRefreshTokens(playerId)` para revocar todos los refresh tokens activos del usuario.
3. Devolver `void`; el controlador responde con `204 No Content` y sin cuerpo.

El caso de uso no emite ni valida JWT directamente; la verificación del access token ocurre una sola vez en el middleware `authenticate`.

## 5. Reglas de negocio

- Solo un usuario autenticado puede invocar el endpoint; se deriva la identidad de `req.auth.playerId`.
- El cierre de sesión revoca todos los refresh tokens activos del usuario, impidiendo futuras renovaciones de access token con esos tokens.
- El JWT de acceso ya emitido sigue siendo válido hasta su expiración natural (por defecto 15 minutos), dado que es stateless y firmado con `jose` (HS256).
- No se genera ni se devuelve ningún token en la respuesta de cierre de sesión.
- El método `revokeActiveRefreshTokens` ya existe en `IAuthRepository` y se usa también en `ChangePasswordUseCase`.

## 6. Errores de dominio

Se añadirán a `src/domain/Auth/Error.ts` los errores específicos necesarios:

```ts
export class AuthenticationFailedError extends Error {
  constructor() {
    super("Authentication failed.");
    this.name = "AuthenticationFailedError";
  }
}
```

`AuthenticationFailedError` ya existe y se reutilizará para token ausente/inválido/expirado y para usuario no encontrado. El controlador HTTP traduce errores de dominio a `{ code, message }` y no accede a repositorios ni lógica de negocio.

El manejo esperado será:
- `AuthenticationFailedError` -> `401 UNAUTHORIZED`.

## 7. Mecanismo de expiración y no reutilización de tokens

### 7.1 Refresh tokens (stateful, revocables)

Cada refresh token se almacena como hash SHA-256 en el repositorio de autenticación, asociado al `playerId`, un `familyId`, una fecha de expiración (`expiresAt`) y un estado `revoked`.

- Al cerrar sesión, `revokeActiveRefreshTokens(playerId)` marca como `revoked: true` todos los refresh tokens activos del usuario.
- Un refresh token revocado no puede ser presentado en `POST /auth/refresh`; `findRefreshTokenByHash` y `rotateRefreshToken` rechazan tokens con `revoked: true` o expirados.
- La expiración de un refresh token se controla mediante el campo `expiresAt` comparado contra el momento actual en la operación de renovación.

### 7.2 JWT de acceso (stateless)

El access token es un JWT firmado con `HS256` y expira tras su `exp` (por defecto 15 minutos). Al no haber una consulta a base de datos por request en el middleware, no se puede invalidar de forma inmediata y forzosa un JWT ya emitido; el cierre de sesión invalida la posibilidad de renovar la sesión mediante refresh token, y el access token expirará naturalmente.

## 8. Integración con OpenAPI

Añadir a `satispadel.openapi.yaml`:

```yaml
/api/auth/logout:
  post:
    tags: [Auth]
    summary: Cerrar sesión
    operationId: logout
    security:
      - bearerAuth: []
    responses:
      '204':
        description: Sesión cerrada correctamente.
      '401':
        $ref: '#/components/responses/Unauthorized'
```

El contrato deberá incluir:
- respuesta `204` sin cuerpo;
- respuesta `401`;
- referencia al esquema de error común existente.

No se añade ningún esquema `LogoutResponse`, ya que la respuesta exitosa no tiene cuerpo.

Las rutas públicas seguirían siendo:

```text
POST /api/auth/login
POST /api/auth/register
POST /api/auth/refresh
```

y las protegidas:

```text
POST /api/auth/logout
POST /api/auth/password
```

## 9. Persistencia

### 9.1 Repositorio en memoria

`InMemoryAuthRepository.revokeActiveRefreshTokens(playerId)` debe:
- marcar como `revoked: true` todos los refresh tokens asociados a `playerId` con `revoked: false`;
- no fallar si el usuario no tiene refresh tokens activos.

### 9.2 Repositorio Prisma

`PrismaAuthRepository.revokeActiveRefreshTokens(playerId)` debe:
- ejecutar un `UPDATE` que establezca `revoked = true` en los registros de refresh token del usuario donde `revoked = false`;
- no fallar si no hay registros que actualizar.

No se debe crear un repositorio específico de logout.

## 10. Seguridad

- La identidad del usuario se deriva siempre de `req.auth` establecido por el middleware, nunca de un identificador enviado por el cliente.
- `Player.passwordHash` nunca se incluye en respuestas.
- Los refresh tokens se almacenan únicamente como hash SHA-256, nunca en texto plano.
- Los refresh tokens revocados no pueden ser reutilizados para renovar el access token.
- El JWT de acceso expira naturalmente tras su tiempo de vida configurado (por defecto 15 minutos).
- El cierre de sesión no genera ni devuelve tokens.

## 11. Pruebas

Las pruebas deben validar los siguientes casos con una aplicación creada por `createApp()` y repositorios en memoria:

1. Cerrar sesión correctamente con un access token válido y recibir `204` sin cuerpo.
2. Rechazar una solicitud sin access token, con `401`.
3. Rechazar una solicitud con access token expirado, con `401`.
4. Comprobar que, tras cerrar sesión, el refresh token del usuario ya no puede renovar el access token.
5. Comprobar que no se devuelven tokens, contraseñas ni `passwordHash` en la respuesta.
6. Comprobar que el cierre de sesión revoca todos los refresh tokens activos del usuario.
7. Comprobar que no se acepta un `playerId` fornzado en el cuerpo; la identidad proviene de `req.auth`.

## 12. Criterios de aceptación

La funcionalidad estará completa cuando:

- `POST /auth/logout` requiera un access token válido y solo sea accesible para usuarios autenticados;
- el endpoint devuelva `204` sin cuerpo al cerrar sesión;
- se revoquen todos los refresh tokens activos del usuario al cerrar sesión;
- los refresh tokens revocados no puedan ser reutilizados para renovar el access token;
- el JWT de acceso expire naturalmente tras su tiempo de vida configurado;
- la identidad del usuario se derive de `req.auth` y no de un identificador del cliente;
- OpenAPI documente el endpoint y sus esquemas;
- existan pruebas para cierre de sesión válido, token ausente, token expirado y no reutilización de refresh tokens.
