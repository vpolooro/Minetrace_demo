# Manual de Despliegue con Docker y Docker Compose (Minetrace / CanteraGestión ERP)

Este manual detalla los pasos necesarios para desplegar la aplicación **Minetrace_demo** en un servidor propio utilizando **Docker** y **Docker Compose**.

---

## Prerrequisitos en el Servidor
Asegúrate de que tu servidor (Linux Ubuntu/Debian, CentOS, etc.) cuenta con:
1. **Docker Engine** instalado (versión 24.0 o superior).
2. **Docker Compose** instalado (versión v2 o superior).
3. Puerto **3000** (para la aplicación) y opcionalmente **3306** (para MariaDB) libres en el firewall.

---

## Paso 1: Clonar el Repositorio
Abre la terminal de tu servidor y clona el repositorio oficial:

```bash
git clone https://github.com/vpolooro/Minetrace_demo.git
cd Minetrace_demo
```

---

## Paso 2: Configurar Variables de Entorno (Opcional)
El archivo `docker-compose.yml` ya incluye una configuración optimizada con credenciales por defecto para MariaDB y la aplicación. Si deseas modificarlas (contraseñas seguras, puertos o secretos JWT), edita el archivo `docker-compose.yml`:

```yaml
environment:
  - MARIADB_HOST=db
  - MARIADB_USER=erp_user
  - MARIADB_PASSWORD=tu_contraseña_segura
  - MARIADB_DATABASE=minetrace_erp
  - JWT_SECRET=tu_secreto_jwt_aleatorio
```

---

## Paso 3: Construir y Levantar los Contenedores
Ejecuta el siguiente comando de Docker Compose para compilar la imagen de producción de Next.js y arrancar el servidor de base de datos MariaDB:

```bash
docker compose up --build -d
```

### ¿Qué hace este comando?
- Levanta el contenedor de **MariaDB** (`minetrace_db`) con persistencia de datos en un volumen Docker (`mariadb_data`).
- Espera a que la base de datos esté lista mediante un healthcheck.
- Compila la aplicación Next.js en modo optimizado `standalone` (`minetrace_app`) y la expone en el puerto `3000`.

---

## Paso 4: Verificar el Estado del Despliegue
Comprueba que ambos contenedores se estén ejecutando correctamente:

```bash
docker compose ps
```

Para ver los registros (logs) en tiempo real de la aplicación o la base de datos:

```bash
docker compose logs -f app
```

---

## Paso 5: Acceso a la Aplicación
Abre tu navegador web y accede a:
- **`http://<IP_DE_TU_SERVIDOR>:3000`**

### Credenciales iniciales por defecto (Administrador):
- **Usuario:** `admin`
- **Contraseña:** `admin123` *(Recomendamos cambiarla en la sección de Usuarios ERP tras el primer inicio de sesión).*

---

## Comandos Útiles de Mantenimiento

- **Detener la aplicación:**
  ```bash
  docker compose down
  ```
- **Actualizar la aplicación desde GitHub:**
  ```bash
  git pull origin main
  docker compose up --build -d
  ```
- **Ver respaldos o reiniciar base de datos:**
  ```bash
  docker compose restart db
  ```
