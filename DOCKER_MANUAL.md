# Manual de Despliegue con Docker y Docker Compose (Minetrace / CanteraGestión ERP)

Este manual detalla los pasos necesarios para desplegar la aplicación **Minetrace_demo** en un servidor propio utilizando **Docker** y **Docker Compose**.

---

## Prerrequisitos en el Servidor
Asegúrate de que tu servidor (Linux Ubuntu/Debian, CentOS, etc.) cuenta con:
1. **Docker Engine** instalado (versión 24.0 o superior).
2. **Docker Compose** instalado (versión v2 o superior).
3. Puerto **4000** libre en el firewall para la aplicación y acceso de red hacia el servidor MariaDB en **192.168.30.100:3306**.

---

## Paso 1: Clonar el Repositorio en `/DATA/AppData/tracemine`
Abre la terminal de tu servidor `192.168.30.100` y clona el repositorio oficial directamente dentro de `/DATA/AppData/tracemine`:

```bash
mkdir -p /DATA/AppData
git clone https://github.com/vpolooro/Minetrace_demo.git /DATA/AppData/tracemine
cd /DATA/AppData/tracemine
```

---

## Paso 2: Configurar Variables de Entorno y Base de Datos
El archivo `docker-compose.yml` ya apunta al servidor MariaDB externo en `192.168.30.100` (puerto `3306`, base de datos `minetracesql`, usuario `root`). Antes de arrancar, asegúrate de haber importado `database/schema_mariadb.sql` en ese servidor MariaDB. Si deseas modificar algún parámetro o secreto JWT, edita el archivo `docker-compose.yml` (o define `MARIADB_PASSWORD` en `.env`):

```yaml
environment:
  - PORT=4000
  - MARIADB_HOST=192.168.30.100
  - MARIADB_PORT=3306
  - MARIADB_USER=root
  - MARIADB_DATABASE=minetracesql
  - JWT_SECRET=tu_secreto_jwt_aleatorio
```

---

## Paso 3: Construir y Levantar el Contenedor
Ejecuta el siguiente comando de Docker Compose para compilar la imagen de producción de Next.js y arrancar la aplicación conectada al servidor MariaDB (`192.168.30.100`):

```bash
docker compose up --build -d
```

### ¿Qué hace este comando?
- Compila la aplicación Next.js en modo optimizado `standalone` (`minetrace_app`) y la expone en el puerto `4000`.
- Conecta la aplicación directamente a la base de datos `minetracesql` en `192.168.30.100:3306`.

---

## Paso 4: Verificar el Estado del Despliegue
Comprueba que el contenedor de la aplicación se esté ejecutando correctamente:

```bash
docker compose ps
```

Para ver los registros (logs) en tiempo real de la aplicación:

```bash
docker compose logs -f app
```

---

## Paso 5: Acceso a la Aplicación
Abre tu navegador web y accede a:
- **`http://192.168.30.100:4000`**

### Credenciales iniciales por defecto (Administrador):
- **Usuario:** `admin`
- **Contraseña:** `admin123` *(Recomendamos cambiarla en la sección de Usuarios ERP tras el primer inicio de sesión).*

---

## Comandos Útiles de Mantenimiento (desde `/DATA/AppData/tracemine`)

- **Detener la aplicación:**
  ```bash
  cd /DATA/AppData/tracemine && docker compose down
  ```
- **Actualizar la aplicación desde GitHub:**
  ```bash
  cd /DATA/AppData/tracemine
  git pull origin main
  docker compose up --build -d
  ```
- **Reiniciar la aplicación:**
  ```bash
  cd /DATA/AppData/tracemine && docker compose restart app
  ```
